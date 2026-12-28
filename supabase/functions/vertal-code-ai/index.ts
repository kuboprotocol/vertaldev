// VERTAL Code AI · edge function (nuvem). Modo NOVO, ao lado do Vibe Code — não substitui nada.
//
//   POST {action:"status"}                       → {enabled, allowed} (200 só para quem está liberado)
//   POST {action:"models"}                       → modelos disponíveis (só nomes Vertal)
//   POST {action:"run", mode, effort, prompt...}  → SSE: status/read/model/verify/diff/plan/reply/done
//   POST {action:"apply", projectId, changes}     → grava versões novas no cofre de código do projeto
//   run aceita também option ("auto"|"code"|"livre"|"turbo"|"pro") e modelId (id Vertal, fixa um modelo da opção)
//   POST {action:"image", prompt, images?}        → {images:[dataUrl], text, model, estimate}  (só com VERTAL_CODE_AI_MEDIA_ENABLED)
//   POST {action:"video", prompt}                 → {job, model, estimate}; depois {action:"video_status", job}
//   POST {action:"video_content", job}            → bytes do vídeo (quando o provedor não devolve link assinado)
//   POST {action:"senses", op:"status|decide|photo|frames|hear|speak"} → Vertal Decide / Visão / Ouvir (só com mídia ligada e endpoint próprio)
//   POST {action:"novela", op:"submit|status|result"}  → Vertal Novela (~2 min); job assinado como o vídeo
//   POST {action:"free_quota", op?:"status"|"probe"} → monitor de cota grátis (só admin; uso vs limite por provedor, quem está pulado)
//   run aceita skipModels:[id|provedor|custo] só de admin (teste de queda da cadeia)
//   POST {action:"prospector", op, ...}           → Vertal Prospector (só com VERTAL_PROSPECTOR_ENABLED e o usuário em VERTAL_PROSPECTOR_USER_IDS)
//   POST {action:"growth", op, ...}               → Vertal Growth Team (só com VERTAL_GROWTH_TEAM_ENABLED e o mesmo usuário liberado no Prospector)
//   POST {action:"mailbox", op, ...}             → Vertal Mail (só com VERTAL_GPU_CONFIG.VERTAL_MAILBOX ligado e o usuário em userIds)
//   POST ?app=crm {op, ...}                       → Vertal CRM (só com VERTAL_CRM_ENABLED e o usuário em VERTAL_CRM_USER_IDS;
//                                                   aceita JWT do usuário, chave da API "x-vertal-crm-key: vcrm_…" ou a chave vfk1 do Vertal Fluxos)
//
// Liga só com VERTAL_CODE_AI_ENABLED=true (padrão: desligado → 404).
// Com VERTAL_CODE_AI_USER_IDS (lista de ids separada por vírgula), só esses usuários; os demais recebem 404.
// Não escreve em ai_gateway_runs (para não mexer na saúde/roteamento do Vibe Code) e
// não cobra créditos na v1 (modelos grátis). Chaves só por variável de ambiente.

import { aspectFromPrompt, aspectPixels, mediaV2Allowed, normalizeAspect } from "../_shared/media/mediaV2.ts"; // MEDIA_V2
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { memoryImportVcaHistory } from "../_shared/memoryImport/server.ts"; // MEMORY_IMPORT: Configurações → Memória (flag VERTAL_MEMORY_IMPORT_*)
import {
  buildChain,
  buildOptionChain,
  extractImages,
  imageRequestBody,
  isVcaMediaEnabled,
  mediaCostUsd,
  parseVcaOption,
  retailCredits,
  VCA_MEDIA_OPTIONS,
  VCA_OPTION_LABEL,
  VCA_TEXT_OPTIONS,
  videoRequestBody,
  expandVcaEnv,
  extractOwnImage,
  imageModels,
  ownImageRequestBody,
  ownVideoRequestBody,
  ownVideoStatus,
  VCA_OWN_JOB_PREFIX,
  videoModels,
  isVcaEnabled,
  isVcaUserAllowed,
  publicModelInfo,
  type VcaChatMessage,
  type VcaEffort,
  type VcaMode,
  type VcaModel,
} from "../_shared/vertalCodeAi/router.ts";
import { isSafePath } from "../_shared/vibeAgentCore.ts";
import { type ModelReply, runVertalCodeAi, type VcaEvent, type VcaPlan } from "../_shared/vertalCodeAi/core.ts";
import { modelLatency, ownHealth, runChain } from "../_shared/vertalCodeAi/chainRunner.ts";
import type { TurboCacheStore } from "../_shared/vertalCodeAi/llmTurbo.ts"; // VERTAL_LLM_TURBO (desligado por padrão)
import {
  CEREBRAS_MODELS_URL,
  FreeQuotaMonitor,
  freeTierModels,
  GEMINI_MODELS_URL,
  QUOTA_BUCKET_PREFIX,
  type QuotaStore,
} from "../_shared/vertalCodeAi/freeQuota.ts";
import { sensesConfig } from "../_shared/vertalCodeAi/senses.ts";
import { handleNovela, handleSenses, type SensesHandlerDeps } from "../_shared/vertalCodeAi/sensesHandler.ts";
// Equipe Vertal (3 núcleos + 5 papéis), memória expansiva e Vertal Decide — aditivo, desligado por padrão:
// VERTAL_CODE_AI_TEAM_ENABLED + VERTAL_CODE_AI_TEAM_USER_IDS (lista própria; vazia = ninguém).
import {
  expandTeamEnv,
  isVcaTeamEnabled,
  isVcaTeamMemoryEnabled,
  isVcaTeamSandboxEnabled,
  runVertalTeam,
  teamBudgetFromEnv,
  VcaBudgetGuard,
} from "../_shared/vertalCodeAi/team.ts";
import { deleteMemories, listMemories, type MemoryStoreDeps, rememberRun, retrieveMemories } from "../_shared/vertalCodeAi/memory.ts";
import { analyzeWithDecide, type DecisionQuestions, makeDecider } from "../_shared/vertalCodeAi/decide.ts";
import { runSandboxTest } from "../_shared/vertalCodeAi/sandbox.ts";
import { repairAgentJson } from "../_shared/chatOrchestrator.ts";
// Vertal · conector MetaMask (aditivo, desligado por padrão: VERTAL_METAMASK_ENABLED + VERTAL_METAMASK_USER_IDS
// dentro do VERTAL_GPU_CONFIG). Ação "wallet": SIWE, leitura de saldo/rede, Starter Web3 e Trader por prompt (testnet).
// Nada é assinado no servidor; nunca recebe nem guarda frase-semente ou chave privada.
import { expandWalletEnv, isWeb3HintEnabled } from "../_shared/vertalWallet/core.ts";
import { handleWallet } from "../_shared/vertalWallet/handler.ts";
import { withWeb3Hint } from "../_shared/vertalWallet/web3Template.ts";
import { handleWalletFluxos } from "../_shared/vertalWallet/fluxos.ts";
import { recoverPersonalSign, supabaseWalletStore } from "../_shared/vertalWallet/deno.ts";
// Vertal Trade AI (aditivo, desligado: VERTAL_TRADE_* no VERTAL_GPU_CONFIG). Ação "trade_ai". Nunca assina nada.
import { expandTradeEnv } from "../_shared/vertalTrade/config.ts";
import { handleTradeAi } from "../_shared/vertalTrade/handler.ts";
import { supabasePhase3Store, supabasePhase4Store, supabasePhase5Store, supabasePhase7Store, supabaseTradeStore, verifyEd25519 } from "../_shared/vertalTrade/deno.ts";
import { cronAuthorized, runScheduledTick } from "../_shared/vertalTrade/phase5.ts";
import type { TradeDeps } from "../_shared/vertalTrade/handler.ts";
import { safeFrom, sendViaResend, VERTAL_EMAIL_REPLY_TO } from "../_shared/vertalEmail/resend.ts";
// Picucho (aditivo, desligado: VERTAL_PICUCHO_* no VERTAL_GPU_CONFIG). Ação "picucho". Não cobra, não envia, não compra.
import { expandPicuchoEnv } from "../_shared/picucho/config.ts";
import { handlePicucho, type PicuchoTier } from "../_shared/picucho/handler.ts";
// LOUCA · Crazy Woman Chat (aditivo, desligado: VERTAL_LOUCA_* no VERTAL_GPU_CONFIG). Ação "louca". Não cobra, só lê o saldo.
import { expandLoucaEnv } from "../_shared/louca/config.ts";
import { handleLouca } from "../_shared/louca/handler.ts";
import { gameAgentAllowed } from "../_shared/gameAgent/core.ts"; // GAME_AGENTS
import { buildLoucaFilesContext, isLoucaFilesEnabled } from "../_shared/louca/files.ts"; // LOUCA_FILES: "+" da LOUCA
import { chatFilesAllowed, loadChatFilesConfig } from "../_shared/chatFiles/config.ts"; // LOUCA_FILES
import { supabaseChatFilesStore } from "../_shared/chatFiles/store.ts"; // LOUCA_FILES
import { referenceTopUp } from "../_shared/louca/persona.ts";
// Persona Kit · aviso de crédito baixo no Vertal Chat (VERTAL_CHAT_LOW_CREDIT_*; desligado; só lê o saldo).
import { expandChatCreditEnv, handleChatCredit, isChatLowCreditEnabled } from "../_shared/personaKit/chatCredit.ts";
// Vertal Chat · extensão do navegador (aditivo, desligado: VERTAL_CHAT_EXTENSION_* no VERTAL_GPU_CONFIG). Ação
// "chat_extension": status, código de uso único para a extensão abrir a própria sessão, passo do agente nas abas do usuário.
import { expandChatExtEnv } from "../_shared/vertalChatExtension/config.ts";
import { handleChatExtension } from "../_shared/vertalChatExtension/handler.ts";
import { isTradeEnabled as isTradeEnabledForChatExt } from "../_shared/vertalTrade/config.ts";
// Vertal Agent Kit (aditivo, desligado: VERTAL_AGENT_KIT_* no VERTAL_GPU_CONFIG). Ação "agent_kit". Não cobra, não envia, não compra.
import { expandAgentKitEnv } from "../_shared/agentKit/core.ts";
import { handleAgentKit, type AgentKitStore } from "../_shared/agentKit/handler.ts";
// Vertal Prospector (aditivo, desligado por padrão: VERTAL_PROSPECTOR_ENABLED + VERTAL_PROSPECTOR_USER_IDS).
import { isProspectorEnabled } from "../_shared/vertalProspector/core.ts";
import { handleProspector } from "../_shared/vertalProspector/handler.ts";
import { getFreshAccessToken, loadAccount } from "../_shared/gmailToken.ts";
// Vertal Growth Team (aditivo, desligado por padrão: VERTAL_GROWTH_TEAM_ENABLED + allowlist do Prospector).
import { growthChargeAdmins, isGrowthEnabled } from "../_shared/vertalGrowth/core.ts";
import { handleGrowth, type DebitResult } from "../_shared/vertalGrowth/handler.ts";
import { listVisibleSecrets, resolveEnvForRun } from "../_shared/kuboSecrets.ts";
// Vertal CRM (aditivo, desligado por padrão: VERTAL_CRM_ENABLED + VERTAL_CRM_USER_IDS). Não depende das flags do VERTAL Code AI.
import { crmChargeAdmins, crmChargeOn, isApiKeyShape as isVertalCrmApiKey, isCrmEnabled, isPaidCrmPlan } from "../_shared/vertalCrm/core.ts";
import { autoImport as vertalCrmAutoImport, handleCrm, hashApiKey as hashVertalCrmKey, type CrmDeps } from "../_shared/vertalCrm/handler.ts";
import { verifyFluxosKey as verifyVertalCrmFluxosKey } from "../_shared/fluxosBroker.ts";
import { makeEngine as makeVertalCrmEngine, whiteLabel as fluxosWhiteLabel } from "../_shared/fluxosApps.ts";
// Vertal Mail (caixa profissional + Gmail/Outlook → CRM): aditivo, desligado por padrão (VERTAL_GPU_CONFIG.VERTAL_MAILBOX).
import { isMailboxEnabled, mailboxConfig } from "../_shared/vertalMailbox/core.ts";
import { handleMailbox } from "../_shared/vertalMailbox/handler.ts";
import { feedMailToCrm } from "../_shared/vertalCrm/handler.ts";
import { vertalPersonaEnabled } from "../_shared/vertalPersona.ts";
import { loadConnectorConfig, withVertalAiHint } from "../_shared/vertalAiConnector.ts";
import { loadSniperPayConfig, withSniperPayHint } from "../_shared/sniperpay.ts"; // Maria Pay: app brasileiro com pagamento (flag VERTAL_SNIPERPAY_ENABLED)
// VERTAL Code AI → Vertal Data Library (Vertaldephin): desligado por padrão (config VERTAL_DATA_LIBRARY); só com consentimento gravado.
import {
  dataLibraryConfig as vcaDataLibraryConfig,
  decideConsent as vcaDlDecideConsent,
  parseCookieClaim as vcaDlCookieClaim,
  rewardsConsentFromRows as vcaDlRewardsConsent,
  trackMedia as vcaDlTrackMedia,
  type VcaConsentDecision,
  VcaDataLibrarySender,
  VcaRunTracker,
} from "../_shared/vertalCodeAi/dataLibrary.ts";
import { type CostClass, inAppChargeKey, inAppCredits, loadPricing, worstClass } from "../_shared/vertalCodeAi/pricing.ts";
// Cobrança v2 (custo real × markup, grátis, aviso de crédito baixo, extrato) — tudo desligado por padrão.
import { billingFlags, billingV2For, expandBillingEnv, loadBilling, wholesaleBalanceGate } from "../_shared/vertalCodeAi/billing.ts";
import { type BillingRuntime, chargeUsage, listNotices, markNoticeRead, usageStatement } from "../_shared/vertalCodeAi/billingRuntime.ts";
import { anticloneTrap } from "../_shared/anticlone/edge.ts";
// DNS_TOOLS: ferramentas de DNS do cliente no VERTAL Code AI (flag VERTAL_CODE_DNS_TOOLS_*, desligada por padrão).
import { dnsToolsCodeAiEdge } from "../_shared/vertalDns/edge.ts";
import { videoFreeAllowed, videoPricePerSecond, videoSeconds } from "../_shared/media/videoFree.ts"; // VIDEO_FREE_DAILY + VIDEO_PER_SECOND
import { loadVideoApiConfig, planVideo, videoEnvFrom } from "../_shared/vertalCodeAi/videoApi.ts"; // VIDEO_PER_SECOND: vídeo de 5–10 s na rota /video
import { imageCredits, isVcaOpenFor, sensesCredits, textCredits, VCA_OPEN_ACTIONS, vcaOpenInsufficient, vcaOpenPrices, vcaOpenPriceTable } from "../_shared/vertalCodeAi/openAccess.ts"; // VCA_OPEN
import { videoAttach, videoJobExpired, videoJobRow, videoQuoteFor, videoSettleById, videoSettleRow, videoStart } from "../_shared/media/videoFreeEdge.ts"; // VIDEO_FREE_DAILY
import { domainBuyCodeAiEdge } from "../_shared/vertalDomainBuy/edge.ts"; // DOMAIN_BUY: {action:"domain_buy", op, …} (flag VERTAL_DOMAIN_BUY_*, desligada por padrão)

// Cliente do Supabase e módulo TypeScript sem tipos gerados (mesmo padrão do vibe-code-agent).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EFFORTS: VcaEffort[] = ["auto", "low", "high", "max"];
const ORIGINS = ["vertal_code_ai", "vibe_code", "vertal_chat"] as const;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Chaves dos grátis extras (VERTAL_GEMINI_KEY / VERTAL_CEREBRAS_KEY) que não couberem como segredo da função
// (o projeto está no limite de 100): lidas do cofre de segredos da conta dona (kubo_secrets, auditado como
// "inject"), dona = VERTAL_FREE_KEYS_OWNER no VERTAL_GPU_CONFIG. Segredo avulso com o mesmo nome sempre vence.
const FREE_KEY_NAMES = ["VERTAL_GEMINI_KEY", "VERTAL_CEREBRAS_KEY"];
let freeKeys: { at: number; env: Record<string, string> } | null = null;
async function loadFreeKeys(admin: Loose): Promise<void> {
  if (freeKeys && Date.now() - freeKeys.at < 600_000) return;
  const base = expandVcaEnv(Deno.env.toObject());
  const owner = (base.VERTAL_FREE_KEYS_OWNER ?? "").trim();
  const missing = FREE_KEY_NAMES.filter((k) => !(base[k] ?? "").trim());
  if (!UUID_RE.test(owner) || !missing.length) {
    freeKeys = { at: Date.now(), env: {} };
    return;
  }
  try {
    const r = await resolveEnvForRun(admin, owner, missing, { target: "vertal_code_ai_free_tier" });
    freeKeys = { at: Date.now(), env: r.env };
  } catch (e) {
    console.warn(`[vertal-code-ai] free keys: ${e instanceof Error ? e.message : "err"}`);
    freeKeys = { at: Date.now() - 540_000, env: freeKeys?.env ?? {} }; // tenta de novo em ~1 min
  }
}

// VERTAL_GPU_CONFIG (um só segredo) expande só as chaves da GPU própria; o resto do ambiente fica igual.
const env = () => expandVcaEnv({ ...(freeKeys?.env ?? {}), ...Deno.env.toObject() });

// Catálogo grátis ao vivo do OpenRouter (cache por isolate, 1 h). Falha = mantém a lista configurada.
let liveFree: { at: number; ids: string[] } | null = null;
async function liveFreeIds(): Promise<string[] | null> {
  if (liveFree && Date.now() - liveFree.at < 3_600_000) return liveFree.ids;
  try {
    const r = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(3_000) });
    if (!r.ok) return null;
    const d = await r.json();
    const ids = ((d?.data ?? []) as Array<{ id: string }>).map((m) => m.id).filter((id) => id.endsWith(":free"));
    liveFree = { at: Date.now(), ids };
    return ids;
  } catch {
    return null;
  }
}

// Equipe Vertal: config própria (também aceita as chaves VERTAL_CODE_AI_TEAM_* / VERTAL_DECIDE_* dentro de VERTAL_GPU_CONFIG).
const teamEnv = () => expandTeamEnv(env());

/** Embedding local do Edge Runtime (gte-small, 384 dimensões, sem custo). Sem ele, a memória busca por palavras. */
let gteSession: Loose = null;
async function embedText(text: string): Promise<number[] | null> {
  if (/^(0|false|off|no)$/i.test(Deno.env.get("VERTAL_CODE_AI_TEAM_EMBEDDINGS") ?? "")) return null;
  const S = (globalThis as Loose).Supabase;
  if (!S?.ai?.Session || !text.trim()) return null;
  gteSession ??= new S.ai.Session("gte-small");
  const out = await gteSession.run(text, { mean_pool: true, normalize: true });
  return Array.from(out as ArrayLike<number>);
}

/** Checagem de sintaxe real com o compilador TypeScript (carregado só quando preciso). */
let tsMod: Loose = null;
async function checkSyntax(path: string, content: string): Promise<string[]> {
  if (/^(0|false|off)$/i.test(Deno.env.get("VERTAL_CODE_AI_TS_CHECK") ?? "")) return [];
  tsMod ??= (await import("npm:typescript@5.8.3")).default;
  const ts = tsMod;
  const out = ts.transpileModule(content, {
    fileName: path,
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return (out.diagnostics ?? []).slice(0, 5).map((d: Loose) => {
    const msg = ts.flattenDiagnosticMessageText(d.messageText, "\n");
    if (d.file && typeof d.start === "number") {
      const { line } = d.file.getLineAndCharacterOfPosition(d.start);
      return `linha ${line + 1}: ${msg}`;
    }
    return msg;
  });
}

// LLM própria que falhou por erro/tempo fica de fora por um minuto (por isolate), para não atrasar cada turno.
const selfHostedCooldown = new Map<string, number>();

// ── Monitor de cota grátis (freeQuota.ts). Contadores do dia/mês e esperas na tabela JÁ EXISTENTE
// ai_gateway_cache (chave/valor com validade, sem gatilhos; sem migração): key "vcaq:…", content = contagem,
// task_kind "vca_quota", expires_at = fim da janela. (rate_limit_counters não serve: o gatilho de INSERT dela
// referencia uma coluna created_at que não existe, então todo INSERT/UPSERT falha.)
let quotaAdmin: Loose = null;
const quotaDb = (): Loose =>
  (quotaAdmin ??= createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } }));
const quotaStore: QuotaStore = {
  async load() {
    const { data, error } = await quotaDb()
      .from("ai_gateway_cache")
      .select("key, content, expires_at")
      .eq("task_kind", "vca_quota")
      .like("key", `${QUOTA_BUCKET_PREFIX}%`)
      .gte("expires_at", new Date(Date.now() - 3_600_000).toISOString())
      .limit(500);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Array<{ key: string; content: string; expires_at: string }>).map((r) => ({
      bucket: r.key,
      count: Number(r.content) || 0,
      until: Date.parse(r.expires_at),
    }));
  },
  async add(bucket, until, delta) {
    const db = quotaDb();
    const { data } = await db.from("ai_gateway_cache").select("content").eq("key", bucket).maybeSingle();
    const count = Math.min(9e15, (Number(data?.content) || 0) + delta);
    const { error } = await db.from("ai_gateway_cache").upsert(
      { key: bucket, content: String(count), task_kind: "vca_quota", model: "vertal-code-ai", expires_at: new Date(until).toISOString() },
      { onConflict: "key" },
    );
    if (error) throw new Error(error.message);
  },
};
const freeQuota = new FreeQuotaMonitor({
  env: () => env(),
  store: /^(0|false|off|no)$/i.test(Deno.env.get("VERTAL_FREE_QUOTA_STORE") ?? "") ? null : quotaStore,
  defer: (p) => (globalThis as Loose).EdgeRuntime?.waitUntil?.(p),
  log: (m) => console.warn(m),
});

// VERTAL_LLM_TURBO.cache (desligado por padrão): cache de resposta exata na tabela JÁ EXISTENTE ai_gateway_cache
// (task_kind "vca_resp_cache", chave = SHA-256 do pedido; sem migração). Só é usado se a config ligar o cache.
const turboCache: TurboCacheStore = {
  async get(key) {
    const { data } = await quotaDb()
      .from("ai_gateway_cache")
      .select("content, expires_at")
      .eq("key", key)
      .gte("expires_at", new Date().toISOString())
      .maybeSingle();
    return typeof data?.content === "string" ? data.content : null;
  },
  async set(key, value, ttlS) {
    await quotaDb().from("ai_gateway_cache").upsert(
      { key, content: value, task_kind: "vca_resp_cache", model: "vertal-code-ai", expires_at: new Date(Date.now() + ttlS * 1_000).toISOString() },
      { onConflict: "key" },
    );
  },
};

/** Executa a cadeia (lógica em _shared/vertalCodeAi/chainRunner.ts, testada no Vitest). */
async function callChain(
  chain: VcaModel[],
  messages: VcaChatMessage[],
  opts: { json: boolean; maxTokens: number; effort: VcaEffort; deadline: number },
): Promise<ModelReply> {
  // Retrato do banco (cache de 20 s por isolate; falha = segue só com a memória). Teto de 1,5 s.
  await Promise.race([freeQuota.refresh(), new Promise((r) => setTimeout(r, 1_500))]);
  return runChain(chain, messages, opts, {
    fetch: (url, init) => fetch(url, init),
    env: env(),
    cooldown: selfHostedCooldown,
    // Própria fria vai para depois do Ollama Cloud + ping de aquecimento (VERTAL_CODE_AI_OWN_HEALTH_SKIP="false" desliga).
    health: ownHealth,
    // Própria mais lenta (p50) que o Ollama Cloud vai para depois dele (VERTAL_CODE_AI_LATENCY_ORDER="false" desliga).
    latency: modelLatency,
    defer: (p) => (globalThis as Loose).EdgeRuntime?.waitUntil?.(p),
    quota: freeQuota,
    // VERTAL_LLM_TURBO.cache: só lido/gravado quando a config liga o cache (padrão: desligado).
    turboCache,
    log: (m) => console.log(m),
    warn: (m) => console.warn(m),
  });
}

/** Lista os ids de modelo que a chave de cada provedor grátis enxerga (só ids; para conferir a config). */
async function probeFreeModels(e: Record<string, string | undefined>): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const get = async (url: string, headers: Record<string, string>) => {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(8_000) });
    if (!r.ok) return { status: r.status };
    return { status: r.status, body: await r.json() };
  };
  const ck = (e.VERTAL_CEREBRAS_KEY ?? "").trim();
  if (ck) {
    try {
      const r = await get(CEREBRAS_MODELS_URL, { Authorization: `Bearer ${ck}` });
      out.cerebras = { status: r.status, ids: ((r as Loose).body?.data ?? []).map((m: Loose) => m.id).filter((x: unknown) => typeof x === "string").slice(0, 60) };
    } catch (err) {
      out.cerebras = { error: err instanceof Error ? err.name : "err" };
    }
  } else out.cerebras = { configured: false };
  const gk = (e.VERTAL_GEMINI_KEY ?? "").trim();
  if (gk) {
    try {
      const r = await get(`${GEMINI_MODELS_URL}?pageSize=200`, { "x-goog-api-key": gk });
      out.gemini = {
        status: r.status,
        ids: ((r as Loose).body?.models ?? [])
          .filter((m: Loose) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
          .map((m: Loose) => String(m.name ?? "").replace(/^models\//, ""))
          .filter((x: string) => /flash|lite|gemma/i.test(x))
          .slice(0, 80),
      };
    } catch (err) {
      out.gemini = { error: err instanceof Error ? err.name : "err" };
    }
  } else out.gemini = { configured: false };
  return out;
}

// ── VERTAL Code AI → Data Library (Vertaldephin). Sem config = null = nada muda (nem consulta ao banco). ──
let vcaDlSender: { sig: string; sender: VcaDataLibrarySender } | null = null;
const vcaDlDefer = (p: Promise<unknown>) => (globalThis as Loose).EdgeRuntime?.waitUntil?.(p);
function vcaDataLibrary(admin: Loose, userId: string, body: Record<string, Loose>): { sender: VcaDataLibrarySender; consent: Promise<VcaConsentDecision> } | null {
  try {
    const cfg = vcaDataLibraryConfig(Deno.env.toObject());
    if (!cfg) return null;
    const sig = `${cfg.endpoint}|${cfg.key}|${cfg.policy}`;
    if (vcaDlSender?.sig !== sig) vcaDlSender = { sig, sender: new VcaDataLibrarySender(cfg, { fetch, warn: (m) => console.warn(m) }) };
    const cookie = vcaDlCookieClaim(body.dataConsent);
    // Consulta em paralelo (o pedido não espera): aceite do Vertal Node no painel de recompensas (vertal_nodes.opted_in).
    const consent = (async () => {
      if (!cfg.sources.includes("rewards_panel")) return vcaDlDecideConsent(cfg, "none", cookie);
      const { data, error } = await admin.from("vertal_nodes").select("opted_in").eq("user_id", userId);
      return vcaDlDecideConsent(cfg, error ? "none" : vcaDlRewardsConsent(data), cookie);
    })().catch(() => vcaDlDecideConsent(cfg, "none", cookie));
    return { sender: vcaDlSender.sender, consent };
  } catch {
    return null;
  }
}
function vcaDlMedia(admin: Loose, userId: string, body: Record<string, Loose>, m: Parameters<typeof vcaDlTrackMedia>[1]): void {
  const dl = vcaDataLibrary(admin, userId, body);
  if (dl) vcaDlTrackMedia({ ...dl, userId, runId: crypto.randomUUID(), defer: vcaDlDefer }, m);
}

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Id do trabalho de vídeo amarrado ao usuário (HMAC): ninguém consulta o vídeo de outro. */
async function hmacHex(msg: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "vca"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
async function signJob(userId: string, jobId: string): Promise<string> {
  return `${jobId}.${await hmacHex(`${userId}:${jobId}`)}`;
}
async function verifyJob(userId: string, token: string): Promise<string | null> {
  const i = token.lastIndexOf(".");
  if (i <= 0 || token.length > 300) return null;
  const jobId = token.slice(0, i);
  if (!/^[A-Za-z0-9_-]+$/.test(jobId)) return null;
  return (await hmacHex(`${userId}:${jobId}`)) === token.slice(i + 1) ? jobId : null;
}

// ─── Vertal CRM ───────────────────────────────────────────────────────────────
const vertalCrmCors = { ...corsHeaders, "Access-Control-Allow-Headers": `${corsHeaders["Access-Control-Allow-Headers"]}, x-vertal-crm-key, x-vertal-fluxos-key` };
const vertalCrmJson = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...vertalCrmCors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** Créditos do Vertal CRM: mesmas funções atômicas e idempotentes da plataforma (débito + devolução). */
function vertalCrmCredits(admin: Loose, userId: string): CrmDeps["credits"] {
  return {
    debit: async (amount, key, metadata) => {
      if (!crmChargeOn(env())) return { ok: true, charged: 0, free: true };
      const { data: isAdmin } = await admin.rpc("is_admin", { p_user_id: userId });
      if (isAdmin && !crmChargeAdmins(env())) return { ok: true, charged: 0, free: true };
      const { data, error } = await admin.rpc("execute_atomic_credit_deduction", {
        _user_id: userId, _amount: amount, _reason: String(metadata.source ?? "vertal_crm"), _category: "creative_economy", _metadata: metadata, _idempotency_key: key,
      });
      if (error) return { ok: false, error: /insufficient_credits/.test(error.message ?? "") ? "insufficient_credits" : "charge_failed" };
      if (!(data as Loose)?.success) return { ok: false, error: "charge_failed" };
      if ((data as Loose)?.replayed) return { ok: false, error: "duplicate_request" };
      return { ok: true, charged: amount, balanceAfter: (data as Loose)?.balance_after ?? null };
    },
    refund: async (amount, key, metadata) => {
      const { error } = await admin.rpc("execute_atomic_credit_topup", {
        _user_id: userId, _amount: amount, _reason: `refund:${String(metadata.source ?? "vertal_crm")}`, _category: "creative_refund",
        _metadata: { ...metadata, charge_idempotency_key: key }, _idempotency_key: `refund:${key}`,
      });
      if (error) console.error("[vertal-crm] devolução falhou:", error.message);
      return !error;
    },
  };
}

function vertalCrmDeps(admin: Loose, userId: string, via: CrmDeps["via"], extra: Partial<CrmDeps> = {}): CrmDeps {
  const fluxosUrl = Deno.env.get("FLUXOS_INTERNAL_URL");
  const fluxosKey = Deno.env.get("FLUXOS_INTERNAL_KEY");
  return {
    admin, userId, env: env(), fetch, via,
    // Roteador do VERTAL Code AI (LLM própria → OpenRouter grátis → DeepSeek), sem mudar nada nele.
    callModel: async (messages, o) => {
      const chain = buildChain(env(), { effort: "low", liveFreeIds: await liveFreeIds() });
      if (!chain.length) throw new Error("no_model_configured");
      return callChain(chain, messages as VcaChatMessage[], { ...o, effort: "low", deadline: Date.now() + 90_000 });
    },
    credits: vertalCrmCredits(admin, userId),
    engine: fluxosUrl && fluxosKey ? makeVertalCrmEngine(fluxosUrl, fluxosKey) : null,
    gmailToken: async (accountId) => {
      const acct = await loadAccount(admin, userId, accountId);
      return { token: await getFreshAccessToken(admin, acct), email: acct.email };
    },
    // IA do CRM só com plano pago (VERTAL_CRM_AI_REQUIRES_PLAN, padrão ligado): lê a assinatura ativa.
    hasPaidPlan: async () => {
      const { data } = await admin.from("subscriptions").select("plan, is_active").eq("user_id", userId).eq("is_active", true).limit(5);
      return (data ?? []).some((s: Loose) => isPaidCrmPlan(s));
    },
    ...extra,
  };
}

async function handleVertalCrmRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: vertalCrmCors });
  if (req.method !== "POST") return vertalCrmJson(405, { error: "method_not_allowed" });
  const admin: Loose = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let body: Record<string, Loose>;
  try {
    body = await req.json();
  } catch {
    return vertalCrmJson(400, { error: "invalid_json_body" });
  }
  let userId: string | null = null;
  let via: CrmDeps["via"] = "user";
  const extra: Partial<CrmDeps> = {};
  const apiKey = req.headers.get("x-vertal-crm-key");
  const fluxosKey = req.headers.get("x-vertal-fluxos-key");
  if (apiKey) {
    if (!isVertalCrmApiKey(apiKey)) return vertalCrmJson(401, { error: "invalid_api_key" });
    const { data: k } = await admin.from("crm_api_keys").select("id, workspace_id, scopes, created_by, revoked_at").eq("key_hash", await hashVertalCrmKey(apiKey)).maybeSingle();
    if (!k || k.revoked_at || !k.created_by) return vertalCrmJson(401, { error: "invalid_api_key" });
    userId = k.created_by;
    via = "api";
    extra.apiWorkspaceId = k.workspace_id;
    extra.apiScopes = k.scopes ?? ["read"];
    admin.from("crm_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", k.id).then(() => {});
  } else if (fluxosKey) {
    userId = await verifyVertalCrmFluxosKey(fluxosKey, Deno.env.get("FLUXOS_BROKER_SECRET"));
    if (!userId) return vertalCrmJson(401, { error: "invalid_fluxos_key" });
    via = "fluxos";
  } else {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return vertalCrmJson(401, { error: "missing_authorization" });
    const { data: u, error } = await admin.auth.getUser(token);
    if (error || !u?.user) return vertalCrmJson(401, { error: "invalid_token" });
    userId = u.user.id;
  }
  // Mesma resposta de "desligado" para quem não está liberado.
  if (!isCrmEnabled(env(), userId)) return vertalCrmJson(404, { error: "vertal_crm_disabled" });
  try {
    const r = await handleCrm(body, vertalCrmDeps(admin, userId!, via, extra));
    return vertalCrmJson(r.status, r.body);
  } catch (e) {
    console.error("[vertal-crm] falhou:", e instanceof Error ? e.message : e);
    return vertalCrmJson(500, { error: "crm_failed" });
  }
}

// Vertal · conector MetaMask → Vertal Fluxos (?app=wallet): SÓ LEITURA, só com a chave vfk1 do próprio usuário.
// 404 se VERTAL_METAMASK_ENABLED / VERTAL_METAMASK_USER_IDS / VERTAL_METAMASK_FLUXOS_ENABLED não liberarem. Nada assina nem envia.
async function handleVertalWalletFluxosRequest(req: Request): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const fluxosKey = req.headers.get("x-vertal-fluxos-key");
  if (!fluxosKey) return json(401, { error: "missing_fluxos_key" });
  const userId = await verifyVertalCrmFluxosKey(fluxosKey, Deno.env.get("FLUXOS_BROKER_SECRET"));
  if (!userId) return json(401, { error: "invalid_fluxos_key" });
  let body: Record<string, Loose>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_json_body" });
  }
  try {
    const admin: Loose = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const r = await handleWalletFluxos(body ?? {}, { env: expandWalletEnv(env()), userId, store: supabaseWalletStore(admin), fetch });
    return json(r.status, r.body);
  } catch (e) {
    console.error("[vertal-wallet-fluxos] falhou:", e instanceof Error ? e.message : e);
    return json(500, { error: "wallet_failed" });
  }
}

/**
 * Estimativa de mídia (sempre) + cobrança v2 quando ligada (VERTAL_CODE_AI_CHARGE_ENABLED + v2).
 * Imagem cobra no sucesso; vídeo cobra quando o job conclui (idempotente pelo job).
 */
async function mediaEstimate(admin: Loose, userId: string, kind: "image" | "video", usd: number, requestKey: string, extra: Record<string, unknown> = {}) {
  const base = { usd: Math.round(usd * 1e6) / 1e6, credits: retailCredits(usd, kind), charged: false, ...extra };
  const rt = billingFlags(expandBillingEnv(env())).retailCharge ? vcaBillingRuntime(admin, userId) : null;
  if (!rt) return base;
  const r = await chargeUsage(rt, { userId, channel: "retail", kind, costUsd: usd, requestKey: `vcai-${kind}-${userId}-${requestKey}`.slice(0, 200) });
  return { ...base, credits: r.credits, charged: r.status === "charged" || r.status === "accrued", free: r.status === "free" || undefined };
}

/**
 * LOUCA / Persona Kit: saldo existente (subscriptions) + recarga de referência (maior entrada dos últimos 30 dias em
 * credit_transactions, sem devoluções/recompensas). Só leitura; null quando não há assinatura ativa.
 */
async function readCreditState(admin: Loose, userId: string): Promise<{ balance: number; reference: number | null } | null> {
  const { data: sub } = await admin.from("subscriptions").select("edits_limit, edits_used").eq("user_id", userId).eq("is_active", true).maybeSingle();
  if (!sub) return null;
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data: tx } = await admin.from("credit_transactions").select("delta, reason").eq("user_id", userId).gt("delta", 0).gte("created_at", since).order("created_at", { ascending: false }).limit(60);
  const balance = (Number(sub.edits_limit) || 0) - (Number(sub.edits_used) || 0);
  return { balance, reference: referenceTopUp(((tx ?? []) as Loose[]).map((x) => ({ delta: Number(x.delta), reason: x.reason })), Number(sub.edits_limit) || null) };
}

/** Cobrança v2 para esta conta, ou null (interruptor desligado / conta fora da lista). */
function vcaBillingRuntime(admin: Loose, userId: string): BillingRuntime | null {
  const benv = expandBillingEnv(env());
  const flags = billingFlags(benv);
  if (!billingV2For(flags, userId)) return null;
  const fluxosUrl = Deno.env.get("FLUXOS_INTERNAL_URL");
  const fluxosKey = Deno.env.get("FLUXOS_INTERNAL_KEY");
  return {
    admin,
    cfg: loadBilling(benv.VERTAL_BILLING_CONFIG).config,
    flags,
    engine: fluxosUrl && fluxosKey ? makeVertalCrmEngine(fluxosUrl, fluxosKey) : null,
    env: (k) => benv[k],
  };
}

const vcaHandle = async (req: Request): Promise<Response> => {
  // Anti-clone canary (VERTAL_CANARY_ENABLED, off by default; docs/VERTAL-ANTICLONE.md): off = null right away.
  const trap = await anticloneTrap(req, "vertal-code-ai", () => json(401, { error: "invalid_token" }));
  if (trap) return trap;
  // Vertal CRM: rota própria (?app=crm), com as próprias flags; com VERTAL_CRM_ENABLED desligado responde 404.
  if (new URL(req.url).searchParams.get("app") === "crm") return handleVertalCrmRequest(req);
  // MetaMask → Vertal Fluxos (só leitura, chave vfk1); desligado = 404.
  if (new URL(req.url).searchParams.get("app") === "wallet") return handleVertalWalletFluxosRequest(req);
  // Vertal Trade AI · Fase 5: disparo do pg_cron (agentes do paper agendados + avisos por e-mail). Sem a chave certa = 404.
  if (new URL(req.url).searchParams.get("app") === "trade_cron") return handleTradeCronRequest(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (!isVcaEnabled(env())) return json(404, { error: "vertal_code_ai_disabled" });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "missing_authorization" });
  const userClient: Loose = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false },
  });
  const { data: userRes, error: userErr } = await userClient.auth.getUser(token);
  if (userErr || !userRes?.user) return json(401, { error: "invalid_token" });
  const userId: string = userRes.user.id;
  // Lista de liberação: quem não está nela não vê nada (mesma resposta de "desligado").
  // VCA_OPEN: fora da lista entra como conta "aberta" (VERTAL_GPU_CONFIG.VERTAL_CODE_AI_OPEN="all"), com cobrança em créditos.
  const vcaFull = isVcaUserAllowed(env(), userId);
  if (!vcaFull && !isVcaOpenFor(Deno.env.toObject(), userId)) return json(404, { error: "vertal_code_ai_disabled" });
  const admin: Loose = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  // Conta aberta e não-admin = paga em créditos. Lista antiga e admin seguem exatamente como antes.
  const vcaOpenCharged = !vcaFull && !(await admin.rpc("is_admin", { p_user_id: userId }).then((r: Loose) => !!r?.data).catch(() => false));
  const vcaOpenP = vcaOpenPrices(Deno.env.toObject());
  await loadFreeKeys(admin);

  let body: Record<string, Loose>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "invalid_json_body" });
  }
  const action = body.action ?? "run";
  if (!vcaFull && !VCA_OPEN_ACTIONS.has(String(action))) return json(404, { error: "vertal_code_ai_disabled" }); // VCA_OPEN
  if (action === "status") {
    return json(200, { enabled: true, allowed: true, ...(vcaOpenCharged ? { open: true, prices: vcaOpenPriceTable(vcaOpenP, videoPricePerSecond(Deno.env.toObject())) } : {}) });
  }
  // VCA_OPEN: Sentidos / Novela / Decide cobram antes (preço fixo da tabela); erro na resposta devolve (vcaOpenPre).
  if (vcaOpenCharged && ["senses", "novela", "decide", "decide_analyze"].includes(String(action))) {
    const credits = sensesCredits(vcaOpenP, String(action), body.op);
    if (credits > 0) {
      const key = `vca_open:${action}:${String(body.op ?? "")}:${userId}:${typeof body.requestId === "string" && /^[\w-]{8,64}$/.test(body.requestId) ? body.requestId : crypto.randomUUID()}`.slice(0, 200);
      const d = await vcaDebit(admin, userId, credits, `vertal_code_ai:${action}${body.op ? `:${String(body.op).slice(0, 16)}` : ""}`, key, { op: body.op ?? null });
      if (!d.ok) {
        const bal = await vcaBalance(admin, userId);
        return d.insufficient || bal < credits ? json(402, vcaOpenInsufficient(credits, bal, String(body.lang ?? "pt"))) : json(500, { error: "charge_failed" });
      }
      vcaOpenPre.set(req, { userId, credits, key, action: String(action) });
    }
  }

  // DNS_TOOLS: {action:"dns", op:"call", name, args} | {action:"dns", op:"confirm", pending, userText}.
  // A confirmação só aplica com "sim" explícito escrito pelo cliente (userText = a mensagem dele, nunca do modelo).
  if (action === "dns") {
    const out = await dnsToolsCodeAiEdge(userId, body, Deno.env.toObject(), admin);
    return json(out.status, out.body);
  }

  if (action === "domain_buy") { const out = await domainBuyCodeAiEdge(userId, body, Deno.env.toObject(), admin, req.headers.get("cf-ipcountry")); return json(out.status, out.body); } // DOMAIN_BUY: quote/prepare/confirm (cobra só com approved:true; "sim" digitado só com VERTAL_DOMAIN_BUY_CODE_TYPED_YES)

  // Vertal Mail: desligado (404) se VERTAL_MAILBOX (dentro de VERTAL_GPU_CONFIG) não liberar este usuário. Não muda nada do resto.
  if (action === "mailbox") {
    if (!isMailboxEnabled(env(), userId)) return json(404, { error: "vertal_mailbox_disabled" });
    try {
      const fluxosUrl = Deno.env.get("FLUXOS_INTERNAL_URL");
      const fluxosKey = Deno.env.get("FLUXOS_INTERNAL_KEY");
      const crmOn = isCrmEnabled(env(), userId);
      const r = await handleMailbox(body, {
        admin, userId, cfg: mailboxConfig(env())!, fetch,
        // Mesmo provedor de envio que o app já usa (contact-request); nenhum segredo novo.
        resendKey: Deno.env.get("RESEND_API_KEY") ?? null,
        gmailToken: async (accountId) => {
          const acct = await loadAccount(admin, userId, accountId);
          return { token: await getFreshAccessToken(admin, acct), email: acct.email };
        },
        // Outlook: a conexão que o usuário JÁ tem no Vertal Fluxos (sem cobrança, sem escopo novo).
        outlook: fluxosUrl && fluxosKey
          ? async (kind, key, parameters) => {
            const { data: row } = await admin.from("fluxos_connections").select("status, fluxos_connection_id")
              .eq("user_id", userId).eq("app_key", "microsoft-outlook").maybeSingle();
            if (!row || row.status !== "connected") return { ok: false, error: "not_connected" };
            const e = await makeVertalCrmEngine(fluxosUrl, fluxosKey).call("POST", "/run", {
              appKey: "microsoft-outlook", kind, key, connectionId: row.fluxos_connection_id, parameters,
            });
            if (e.status !== 200 || !e.data?.ok) {
              return { ok: false, error: "outlook_failed", message: fluxosWhiteLabel(String(e.data?.message ?? e.data?.error ?? "")).slice(0, 300) };
            }
            return { ok: true, data: kind === "trigger" ? e.data.items : e.data.data };
          }
          : undefined,
        crmEnabled: crmOn,
        crmFeed: crmOn ? (items) => feedMailToCrm(vertalCrmDeps(admin, userId, "user"), items) : undefined,
      });
      return json(r.status, r.body);
    } catch (e) {
      console.error("[vertal-mailbox] falhou:", e instanceof Error ? e.message : e);
      return json(500, { error: "mailbox_failed" });
    }
  }

  // Extrato e avisos da cobrança v2 (só do próprio usuário). Desligado: 404 igual ao resto.
  if (action === "usage_statement" || action === "billing_notices" || action === "billing_notice_read") {
    if (!billingV2For(billingFlags(expandBillingEnv(env())), userId)) return json(404, { error: "billing_v2_disabled" });
    if (action === "usage_statement") return json(200, await usageStatement(admin, userId, Number(body.days) || 30));
    if (action === "billing_notices") return json(200, { notices: await listNotices(admin, userId) });
    return json(200, { ok: await markNoticeRead(admin, userId, body.id) });
  }

  // Vertal Prospector: desligado (404) se o interruptor/lista não liberar este usuário. Não muda nada do resto.
  if (action === "prospector") {
    if (!isProspectorEnabled(env(), userId)) return json(404, { error: "vertal_prospector_disabled" });
    const chain = buildChain(env(), { effort: "low", liveFreeIds: await liveFreeIds() });
    if (!chain.length) return json(503, { error: "no_model_configured" });
    try {
      const r = await handleProspector(body, {
        admin,
        userId,
        env: env(),
        fetch,
        callModel: (messages, o) => callChain(chain, messages as VcaChatMessage[], { ...o, effort: "low", deadline: Date.now() + 100_000 }),
        gmailToken: async (accountId) => {
          const acct = await loadAccount(admin, userId, accountId);
          return { token: await getFreshAccessToken(admin, acct), email: acct.email };
        },
      });
      // Vertal CRM como CRM padrão: leads novos/atualizados do Prospector entram no CRM (só com o CRM liberado para o usuário).
      if (r.status === 200 && isCrmEnabled(env(), userId) && ["find_leads", "enrich_lead", "check_replies", "update_lead"].includes(String(body.op))) {
        await vertalCrmAutoImport(vertalCrmDeps(admin, userId, "user"), "prospector", typeof body.campaignId === "string" ? body.campaignId : null);
      }
      return json(r.status, r.body);
    } catch (e) {
      console.error("[vertal-prospector] falhou:", e instanceof Error ? e.message : e);
      return json(500, { error: "prospector_failed" });
    }
  }
  // Vertal Growth Team: desligado (404) se o interruptor/lista não liberar este usuário. Não muda nada do resto.
  if (action === "growth") {
    if (!isGrowthEnabled(env(), userId)) return json(404, { error: "vertal_growth_disabled" });
    const chain = buildChain(env(), { effort: "low", liveFreeIds: await liveFreeIds() });
    if (!chain.length) return json(503, { error: "no_model_configured" });
    const callModel = (messages: unknown[], o: { json: boolean; maxTokens: number }) =>
      callChain(chain, messages as VcaChatMessage[], { ...o, effort: "low", deadline: Date.now() + 100_000 });
    const gmailToken = async (accountId: string) => {
      const acct = await loadAccount(admin, userId, accountId);
      return { token: await getFreshAccessToken(admin, acct), email: acct.email };
    };
    try {
      const r = await handleGrowth(body, {
        admin, userId, env: env(), fetch, callModel, gmailToken,
        // Créditos: mesmas funções atômicas e idempotentes do resto da plataforma (débito + devolução).
        credits: {
          debit: async (amount, key, metadata): Promise<DebitResult> => {
            const { data: isAdmin } = await admin.rpc("is_admin", { p_user_id: userId });
            if (isAdmin && !growthChargeAdmins(env())) return { ok: true, charged: 0, free: true };
            const { data, error } = await admin.rpc("execute_atomic_credit_deduction", {
              _user_id: userId, _amount: amount, _reason: "vertal_growth_team", _category: "creative_economy", _metadata: metadata, _idempotency_key: key,
            });
            if (error) return { ok: false, error: /insufficient_credits/.test(error.message ?? "") ? "insufficient_credits" : "charge_failed" };
            if (!(data as Loose)?.success) return { ok: false, error: "charge_failed" };
            if ((data as Loose)?.replayed) return { ok: false, error: "duplicate_request" };
            return { ok: true, charged: amount, balanceAfter: (data as Loose)?.balance_after ?? null };
          },
          refund: async (amount, key, metadata) => {
            const { error } = await admin.rpc("execute_atomic_credit_topup", {
              _user_id: userId, _amount: amount, _reason: "refund:vertal_growth_team", _category: "creative_refund",
              _metadata: { ...metadata, charge_idempotency_key: key }, _idempotency_key: `refund:${key}`,
            });
            if (error) console.error("[vertal-growth] devolução falhou:", error.message);
            return !error;
          },
        },
        stripeKey: async () => (await resolveEnvForRun(admin, userId, ["STRIPE_SECRET_KEY"], { target: "vertal_growth_stripe_read" })).env.STRIPE_SECRET_KEY ?? null,
        hasSecrets: async (keys) => {
          const names = new Set((await listVisibleSecrets(admin, userId)).map((s) => s.env_key));
          return keys.every((k) => names.has(k));
        },
        prospector: (b) => handleProspector(b as Record<string, Loose>, { admin, userId, env: env(), fetch, callModel, gmailToken }),
      });
      // Vertal CRM como CRM padrão: contatos do Growth Team entram no CRM depois de "Atualizar etapas"/novo contato (só com o CRM liberado).
      if (r.status === 200 && isCrmEnabled(env(), userId) && ["sync", "add_contact", "update_contact"].includes(String(body.op))) {
        await vertalCrmAutoImport(vertalCrmDeps(admin, userId, "user"), "growth", typeof body.growthId === "string" ? body.growthId : typeof body.id === "string" ? body.id : null);
      }
      return json(r.status, r.body);
    } catch (e) {
      console.error("[vertal-growth] falhou:", e instanceof Error ? e.message : e);
      return json(500, { error: "growth_failed" });
    }
  }
  // Vertal · conector MetaMask: 404 se VERTAL_METAMASK_ENABLED/lista não liberar este usuário. Não muda nada do resto.
  if (action === "wallet") {
    try {
      const r = await handleWallet(body, {
        env: expandWalletEnv(env()),
        userId,
        origin: req.headers.get("Origin"),
        hmac: hmacHex,
        recover: async (message, signature) => recoverPersonalSign(message, signature),
        store: supabaseWalletStore(admin),
        fetch,
      });
      return json(r.status, r.body);
    } catch (e) {
      console.error("[vertal-wallet] falhou:", e instanceof Error ? e.message : e);
      return json(500, { error: "wallet_failed" });
    }
  }
  // Vertal Trade AI: 404 se VERTAL_TRADE_ENABLED/lista não liberar este usuário. Não muda nada do resto.
  if (action === "trade_ai") {
    try {
      const r = await handleTradeAi(body, {
        ...tradePhase5Deps(admin, userId),
        env: expandTradeEnv(expandWalletEnv(env())),
        userId,
        store: supabaseTradeStore(admin),
        phase3Store: supabasePhase3Store(admin), // Fase 3 (paper, alertas, laboratório, monitoramento; cada um com flag)
        phase4Store: supabasePhase4Store(admin), // Fase 4 (histórico verificável; flag VERTAL_TRADE_TRACK_RECORD)
        phase7Store: supabasePhase7Store(admin), // Fase 7 (recibos da taxa na rede + painel admin; flags VERTAL_TRADE_FEE_RECONCILE / _ADMIN_FEES)
        evmWallet: supabaseWalletStore(admin),
        fetch,
        hmac: hmacHex,
        verifyEd25519,
        origin: req.headers.get("Origin"),
        // Analista com IA (Fase 2, VERTAL_TRADE_AI_ANALYST): mesma cadeia grátis-primeiro da Vertal AI Gateway; só monta a
        // cadeia se o analista for chamado. Falha = texto determinístico.
        // Fase 4: o Trade Chat (VERTAL_TRADE_CHAT) usa a mesma cadeia só para traduzir o texto em JSON (sem decidir nada).
        // Fase 6: o analista com fontes citadas (VERTAL_TRADE_AI_ANALYST_V2) usa a mesma cadeia.
        callModel: body.op === "analyst" || body.op === "analyst_v2" || body.op === "chat_intent" ? async (messages, o) => {
          const chain = buildChain(env(), { effort: "low", liveFreeIds: await liveFreeIds() });
          if (!chain.length) throw new Error("no_model_configured");
          return callChain(chain, messages as VcaChatMessage[], { ...o, effort: "low", deadline: Date.now() + 45_000 });
        } : undefined,
      });
      return json(r.status, r.body);
    } catch (e) {
      console.error("[vertal-trade-ai] falhou:", e instanceof Error ? e.message : e);
      return json(500, { error: "trade_ai_failed" });
    }
  }
  // Persona Kit · crédito baixo no Vertal Chat: 404 se VERTAL_CHAT_LOW_CREDIT_ENABLED/lista não liberar. Só leitura.
  if (action === "persona_kit") {
    try {
      const lang = typeof body.lang === "string" && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(body.lang) ? body.lang : null;
      const ccEnv = expandChatCreditEnv(env());
      const r = handleChatCredit(ccEnv, userId, isChatLowCreditEnabled(ccEnv, userId) ? await readCreditState(admin, userId) : null, lang);
      return json(r.status, r.body);
    } catch (e) {
      console.error("[persona-kit] falhou:", e instanceof Error ? e.message : e);
      return json(502, { error: "persona_kit_failed" });
    }
  }
  // LOUCA: 404 se VERTAL_LOUCA_ENABLED/lista não liberar este usuário. Mesma cadeia de modelos do Picucho (só lida).
  if (action === "louca") {
    try {
      const loucaEnv = expandLoucaEnv(env());
      // LOUCA_FILES: anexos do "+" (mesmo Vertal Chat · Arquivos). Precisa das duas listas: LOUCA_FILES e CHAT_FILES.
      const filesOn = !!userId && isLoucaFilesEnabled(loucaEnv, userId) && chatFilesAllowed(loadChatFilesConfig(Deno.env.toObject()), userId);
      const filesStore = filesOn ? supabaseChatFilesStore(admin) : null;
      const r = await handleLouca(body, {
        env: loucaEnv,
        userId,
        ...(userId && gameAgentAllowed(Deno.env.toObject(), userId, "louca") ? { gameAgent: true } : {}), // GAME_AGENTS: jogo pedido à LOUCA → agente de jogos (allowlist da LOUCA continua valendo)
        ...(filesStore && userId ? {
          files: {
            context: (ids: string[]) => buildLoucaFilesContext(ids, {
              getFile: (id) => filesStore.getFile(id, userId),
              readChunks: (id, from, count) => filesStore.readChunks(id, userId, from, count),
              listChildren: (parentId, limit) => filesStore.listFiles(userId, { parentId, limit, offset: 0 }),
            }),
          },
        } : {}),
        // Só leitura do saldo que já existe (subscriptions) e das entradas dos últimos 30 dias (credit_transactions).
        credits: () => readCreditState(admin, userId),
        llm: async (messages, o) => {
          const promptTokens = Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4) + o.maxTokens;
          const opt = { promptTokens, liveFreeIds: await liveFreeIds() };
          const seenIds = new Set<string>();
          const chain = [...buildOptionChain(env(), { ...opt, option: "code", effort: o.serious ? "high" : "low" }), ...buildOptionChain(env(), { ...opt, option: "livre", effort: "low" })]
            .filter((m) => m.id !== "vca-self-hosted")
            .filter((m) => (seenIds.has(m.id) ? false : (seenIds.add(m.id), true)));
          if (!chain.length) throw new Error("no_model");
          const reply = await callChain(chain, messages as VcaChatMessage[], { json: false, maxTokens: o.maxTokens, effort: o.serious ? "high" : "low", deadline: Date.now() + o.timeoutMs });
          return { content: reply.content, label: reply.label };
        },
      });
      return json(r.status, r.body);
    } catch (e) {
      console.error("[louca] falhou:", e instanceof Error ? e.message : e);
      return json(502, { error: "louca_failed" });
    }
  }
  // Picucho: 404 se VERTAL_PICUCHO_ENABLED/lista não liberar este usuário. Não muda nada do resto (cadeias só lidas).
  if (action === "picucho") {
    try {
      const r = await handlePicucho(body, {
        env: expandPicuchoEnv(env()),
        userId,
        fetch,
        llm: async (tier: PicuchoTier, messages, o) => {
          const promptTokens = Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4) + o.maxTokens;
          const live = await liveFreeIds();
          // A LLM pequena da VM (1,5B) não segura HTML/JSON longos: o Picucho começa nos modelos maiores da opção.
          // PICUCHO_FAST_CHAIN (09/12): "fast" falhava na hora só com a cadeia "livre" (grátis ocupados) → Agente e Enxame
          // davam "picucho_failed". Agora: cadeia "code" com esforço baixo (Ollama Cloud rápido → grátis com cota) e a
          // "livre" no fim como reserva. Só o Picucho usa isto; as opções do VERTAL Code AI/Vibe Code não mudam.
          const opt = { promptTokens, liveFreeIds: live };
          const primary = buildOptionChain(env(), { ...opt, option: "code", effort: tier === "build" ? "high" : "low" });
          const reserve = tier === "fast" ? buildOptionChain(env(), { ...opt, option: "livre", effort: "low" }) : [];
          const seenIds = new Set<string>();
          const chain = [...primary, ...reserve]
            .filter((m) => m.id !== "vca-self-hosted")
            .filter((m) => (seenIds.has(m.id) ? false : (seenIds.add(m.id), true)));
          if (!chain.length) throw new Error("no_model");
          const reply = await callChain(chain, messages as VcaChatMessage[], { json: o.json, maxTokens: o.maxTokens, effort: tier === "build" ? "high" : "low", deadline: Date.now() + o.timeoutMs });
          return { content: reply.content, label: reply.label };
        },
      });
      return json(r.status, r.body);
    } catch (e) {
      console.error("[picucho] falhou:", e instanceof Error ? e.message : e);
      return json(502, { error: "picucho_failed" });
    }
  }
  // Vertal Chat · extensão: 404 se VERTAL_CHAT_EXTENSION_ENABLED/lista não liberar este usuário. Não muda nada do resto.
  if (action === "chat_extension") {
    try {
      const chatExtEnv = expandChatExtEnv(env());
      const r = await handleChatExtension(body, {
        env: chatExtEnv,
        userId,
        // Código de uso único (magic link gerado SEM enviar e-mail): a extensão troca por uma sessão PRÓPRIA dela,
        // separada da sessão do site (sair na extensão não derruba o site e vice-versa). Nunca senha.
        createPairToken: async () => {
          const email = userRes.user.email as string | undefined;
          if (!email) return null;
          const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
          const tokenHash = data?.properties?.hashed_token as string | undefined;
          if (error || !tokenHash) {
            console.error("[chat-extension] pair falhou:", error?.message ?? "sem hashed_token");
            return null;
          }
          return { tokenHash, email };
        },
        tradeAllowed: () => isTradeEnabledForChatExt(expandTradeEnv(env()), userId),
        callModel: body.op === "agent_step" ? async (messages, o) => {
          const chain = buildChain(env(), { effort: "low", liveFreeIds: await liveFreeIds() });
          if (!chain.length) throw new Error("no_model_configured");
          return callChain(chain, messages as VcaChatMessage[], { ...o, effort: "low", deadline: Date.now() + 40_000 });
        } : undefined,
      });
      return json(r.status, r.body);
    } catch (e) {
      console.error("[chat-extension] falhou:", e instanceof Error ? e.message : e);
      return json(500, { error: "chat_extension_failed" });
    }
  }
  // Vertal Agent Kit: 404 se VERTAL_AGENT_KIT_ENABLED/lista não liberar este usuário. Projeto novo pela sessão do usuário (RLS),
  // GitMoon pelo gitmoon-sync com a sessão do dono, Vertal.app Pages pela chave vt_ do config. Cadeias de modelo só lidas.
  if (action === "agent_kit") {
    try {
      const store: AgentKitStore = {
        insertProject: async (row) => {
          const { data, error } = await userClient.from("projects").insert({ ...row, user_id: userId }).select("id").maybeSingle();
          if (error) console.error("[agent-kit] projeto:", error.message);
          return data ?? null;
        },
        addFiles: async (projectId, files) => {
          await admin.from("vibe_project_files").insert(files.map((f) => ({ user_id: userId, project_id: projectId, path: f.path, content: f.content, version: 1, source: "agent_kit" })));
        },
        markPublished: async (projectId, url) => {
          await userClient.from("projects").update({ is_published: true, published_url: url, published_at: new Date().toISOString() }).eq("id", projectId);
        },
        listAgentProjects: async () => {
          const { data } = await userClient.from("projects").select("id, title, generated_code, updated_at, published_url")
            .eq("user_id", userId).like("title", "Agente · %").like("generated_code", '%id="vertal-agent"%')
            .order("created_at", { ascending: true }).limit(200);
          return data ?? [];
        },
        gitmoonState: async (projectId) => {
          const { data } = await admin.from("gitmoon_sync").select("repository_id, repository_full_name, head_sha").eq("project_id", projectId).maybeSingle();
          return data ?? null;
        },
      };
      const r = await handleAgentKit(body, {
        env: expandAgentKitEnv(env()),
        userId,
        store,
        fetch,
        newId: () => crypto.randomUUID(),
        origin: "https://vertal.dev",
        gitmoonSync: async (projectId) => {
          const resp = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/gitmoon-sync`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "", "Content-Type": "application/json" },
            body: JSON.stringify({ project_id: projectId }),
          });
          const b = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
          return { ok: resp.ok && !b.error, status: resp.status, body: b };
        },
        llm: async (messages, o) => {
          const promptTokens = Math.ceil(messages.reduce((n, m) => n + m.content.length, 0) / 4) + o.maxTokens;
          const live = await liveFreeIds();
          const opt = { promptTokens, liveFreeIds: live };
          const seenIds = new Set<string>();
          const chain = [...buildOptionChain(env(), { ...opt, option: "code", effort: "low" }), ...buildOptionChain(env(), { ...opt, option: "livre", effort: "low" })]
            .filter((m) => m.id !== "vca-self-hosted")
            .filter((m) => (seenIds.has(m.id) ? false : (seenIds.add(m.id), true)));
          if (!chain.length) throw new Error("no_model");
          const reply = await callChain(chain, messages as VcaChatMessage[], { json: o.json, maxTokens: o.maxTokens, effort: "low", deadline: Date.now() + o.timeoutMs });
          return { content: reply.content, label: reply.label };
        },
      });
      return json(r.status, r.body);
    } catch (e) {
      console.error("[agent-kit] falhou:", e instanceof Error ? e.message : e);
      return json(502, { error: "agent_kit_failed" });
    }
  }
  const origin = ORIGINS.includes(body.origin) ? body.origin : "vertal_code_ai";

  // Projeto do usuário (RLS decide se ele pode ver). Sem projeto = cofre pessoal (project_id nulo).
  let projectId: string | null = null;
  if (typeof body.projectId === "string" && UUID_RE.test(body.projectId)) {
    const { data: proj } = await userClient.from("projects").select("id").eq("id", body.projectId).maybeSingle();
    if (!proj) return json(404, { error: "project_not_found" });
    projectId = proj.id;
  }
  const scope = (q: Loose) => (projectId ? q.eq("project_id", projectId) : q.is("project_id", null));

  if (action === "models") {
    const effort: VcaEffort = EFFORTS.includes(body.effort) ? body.effort : "auto";
    const option = parseVcaOption(body.option);
    const live = await liveFreeIds();
    const chain = option === "auto" ? buildChain(env(), { effort, liveFreeIds: live }) : buildOptionChain(env(), { effort, option, liveFreeIds: live });
    const mediaEnabled = isVcaMediaEnabled(env());
    const options = [...VCA_TEXT_OPTIONS, ...(mediaEnabled ? VCA_MEDIA_OPTIONS : [])].map((id) => ({ id, label: VCA_OPTION_LABEL[id] }));
    return json(200, { models: chain.map(publicModelInfo), paidEnabled: chain.some((m) => m.cost === "paid"), options, mediaEnabled });
  }

  // ─── Monitor de cota grátis: só leitura, só admin (is_admin). op "status" (padrão) ou "probe". ───
  if (action === "free_quota") {
    const { data: isAdm } = await admin.rpc("is_admin", { p_user_id: userId });
    if (!isAdm) return json(404, { error: "unknown_action" });
    const e = env();
    if (body.op === "probe") return json(200, { probe: await probeFreeModels(e) });
    await freeQuota.refresh(true);
    const tracked = [
      ...freeTierModels(e),
      ...buildChain(e, { effort: "auto", liveFreeIds: await liveFreeIds() }),
    ];
    return json(200, {
      ...freeQuota.snapshot(tracked),
      chainAuto: buildChain(e, { effort: "auto", liveFreeIds: await liveFreeIds() }).map((m) => ({ id: m.id, provider: m.provider, model: m.model, cost: m.cost })),
    });
  }

  // ─── Equipe Vertal: status e memória (só para quem está na lista da Equipe; os demais, 404) ───
  const teamActions = ["team_status", "team_run", "memory_list", "memory_delete", "decide", "decide_analyze"];
  if (teamActions.includes(action) && !isVcaTeamEnabled(teamEnv(), userId)) return json(404, { error: "vertal_code_ai_team_disabled" });
  const memDeps = (): MemoryStoreDeps => ({
    admin,
    userClient,
    userId,
    projectId,
    embed: embedText,
    warn: (m) => console.warn(m),
  });
  if (action === "team_status") {
    const te = teamEnv();
    return json(200, { team: true, memory: isVcaTeamMemoryEnabled(te), sandbox: isVcaTeamSandboxEnabled(te), decide: true });
  }
  if (action === "memory_list") {
    if (!isVcaTeamMemoryEnabled(teamEnv())) return json(200, { available: false, items: [] });
    return json(200, await listMemories(memDeps(), { allProjects: body.allProjects === true }));
  }
  if (action === "memory_delete") {
    if (!isVcaTeamMemoryEnabled(teamEnv())) return json(200, { available: false, deleted: 0 });
    return json(200, await deleteMemories(memDeps(), { ids: body.ids, clear: body.clear === true, clearAll: body.clearAll === true }));
  }

  // Limite por usuário (balde próprio; não divide cota com o Vibe Code).
  try {
    const { data: rl } = await admin.rpc("bump_rate_limit", { _bucket: "vertal_code_ai", _user: userId, _window_seconds: 60 });
    if (typeof rl === "number" && rl > 12) return json(429, { error: "rate_limited" });
  } catch (e) {
    console.warn("[vertal-code-ai] rate-limit check failed:", e instanceof Error ? e.message : e);
  }

  // Últimas versões dos arquivos do projeto no cofre de código (mesma tabela do Vibe Code, só leitura aqui).
  const latestFiles = async (): Promise<Map<string, string>> => {
    const { data } = await scope(
      admin.from("vibe_project_files").select("path, content, version").eq("user_id", userId)
        .order("version", { ascending: false }).limit(4000),
    );
    const out = new Map<string, string>();
    for (const r of (data ?? []) as Array<{ path: string; content: string }>) if (!out.has(r.path)) out.set(r.path, r.content ?? "");
    return out;
  };

  // Cadeia barata/própria (coordenação e Vertal Decide): própria → grátis → reserva; nunca paga.
  const coordinatorChain = async (promptTokens: number) =>
    buildOptionChain(env(), { option: "livre", effort: "low", promptTokens, liveFreeIds: await liveFreeIds() });

  if (action === "decide" || action === "decide_analyze") {
    const coord = await coordinatorChain(1_000);
    const deadline = Date.now() + 60_000;
    const callLlm = coord.length ? (m: VcaChatMessage[], o: { json: boolean; maxTokens: number }) => callChain(coord, m, { ...o, effort: "low", deadline }) : undefined;
    const decide = makeDecider({ fetch: (u, i) => fetch(u, i), env: teamEnv(), callLlm, log: (m) => console.log(m) });
    if (action === "decide") {
      const state = body.state && typeof body.state === "object" && !Array.isArray(body.state) ? body.state : null;
      const questions = body.questions && typeof body.questions === "object" ? (body.questions as DecisionQuestions) : null;
      if (!state || !questions || JSON.stringify(state).length > 120_000) return json(400, { error: "invalid_decision_request" });
      const r = await decide(state, questions);
      return json(200, { ...r, source: r.source === "none" ? "none" : "vertal_decide", engine: r.source });
    }
    if (!body.dossier) return json(400, { error: "invalid_decision_request" });
    const r = await analyzeWithDecide(
      { dossier: body.dossier, question: typeof body.question === "string" ? body.question.slice(0, 500) : undefined, causes: Array.isArray(body.causes) ? body.causes : undefined },
      {
        decide,
        proposeCauses: callLlm
          ? async (dossier, question) => {
            const reply = await callLlm([
              { role: "system", content: 'Você é analista de negócios. Liste de 3 a 5 causas candidatas, curtas e distintas, para o problema do dossiê. Responda só JSON: {"causes":["..."]}. Português do Brasil.' },
              { role: "user", content: `${question ? `Pergunta: ${question}\n\n` : ""}Dossiê:\n${dossier}` },
            ], { json: true, maxTokens: 400 });
            const fixed = repairAgentJson(reply.content);
            const list = fixed && Array.isArray(fixed.value.causes) ? fixed.value.causes : [];
            return list.filter((c: unknown): c is string => typeof c === "string").map((c: string) => c.slice(0, 200));
          }
          : undefined,
      },
    );
    return json(200, { ...r, source: r.source === "none" ? "none" : "vertal_decide", engine: r.source });
  }

  if (action === "team_run") {
    const te = teamEnv();
    const mode: VcaMode = body.mode === "plan" ? "plan" : "build";
    const effort: VcaEffort = EFFORTS.includes(body.effort) ? body.effort : "auto";
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) return json(400, { error: "empty_prompt" });
    const images: string[] = (Array.isArray(body.images) ? body.images : [])
      .filter((u: unknown): u is string => typeof u === "string" && (/^data:image\/(png|jpe?g|webp|gif);base64,/.test(u) || /^https:\/\//.test(u)) && u.length < 6_000_000)
      .slice(0, 4);
    const attachments = (Array.isArray(body.attachments) ? body.attachments : [])
      .filter((a: Loose) => a && typeof a.path === "string" && typeof a.content === "string")
      .slice(0, 10)
      .map((a: Loose) => ({ path: a.path.slice(0, 300), content: a.content.slice(0, 200_000) }));
    const history = (Array.isArray(body.history) ? body.history : [])
      .filter((h: Loose) => h && (h.role === "user" || h.role === "assistant") && typeof h.content === "string")
      .slice(-8);
    const option = parseVcaOption(body.option);
    if (option === "imagem" || option === "video") return json(400, { error: "use_media_action" });
    const modelId = typeof body.modelId === "string" ? body.modelId.slice(0, 64) : null;
    const deadlineMs = Number(Deno.env.get("VERTAL_CODE_AI_DEADLINE_MS")) || 140_000;
    const deadline = Date.now() + deadlineMs;
    const chainOpts = { effort, needsVision: images.length > 0, promptTokens: Math.ceil(prompt.length / 3.5), liveFreeIds: await liveFreeIds() };
    // Engenheiros: a cadeia de sempre da opção escolhida (própria primeiro, grátis, pago só com ALLOW_PAID).
    const engineerChain = option === "auto" && !modelId ? buildChain(env(), chainOpts) : buildOptionChain(env(), { ...chainOpts, option, modelId, userRun: true });
    if (!engineerChain.length) return json(503, { error: "no_model_configured" });
    const coordChain = await coordinatorChain(chainOpts.promptTokens);
    const coord = coordChain.length ? coordChain : engineerChain;
    const runId = crypto.randomUUID();
    const memoryOn = isVcaTeamMemoryEnabled(te);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (e: unknown) => {
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
          } catch {
            /* cliente fechou */
          }
        };
        send({ kind: "status", title: mode === "plan" ? "Equipe Vertal planejando" : "Equipe Vertal construindo", origin, team: true });
        try {
          let files: Map<string, string> | null = null;
          const getFiles = async () => (files ??= await latestFiles());
          const callCoordinator = (m: VcaChatMessage[], o: { json: boolean; maxTokens: number }) => callChain(coord, m, { ...o, effort: "low", deadline });
          const result = await runVertalTeam(
            {
              mode,
              effort,
              // Conector Vertal AI: regra anexada ao pedido só com a flag + allowlist (ver withVertalAiHint).
              prompt: withSniperPayHint(withVertalAiHint(prompt, loadConnectorConfig(Deno.env.toObject()), userId), loadSniperPayConfig(Deno.env.toObject()), userId),
              history,
              images,
              attachments,
              plan: body.plan && typeof body.plan === "object" ? (body.plan as VcaPlan) : null,
              persona: vertalPersonaEnabled(Deno.env.get("VERTAL_PERSONA_ENABLED")),
              runId,
              maxEngineers: Number(te.VERTAL_CODE_AI_TEAM_MAX_ENGINEERS) || 3,
              maxReviewRounds: te.VERTAL_CODE_AI_TEAM_REVIEW_ROUNDS !== undefined ? Number(te.VERTAL_CODE_AI_TEAM_REVIEW_ROUNDS) : 1,
            },
            {
              callCoordinator,
              callEngineer: (m, o) => callChain(engineerChain, m, { ...o, effort, deadline }),
              listPaths: async () => [...(await getFiles()).keys()],
              readFile: async (p) => (await getFiles()).get(p),
              indexSource: async () => [...(await getFiles())].filter(([, c]) => c.length < 60_000).map(([path, content]) => ({ path, content })),
              checkSyntax,
              sandboxTest: isVcaTeamSandboxEnabled(te)
                ? async (changes) => {
                  const orch = await import("../_shared/orchestrator.ts");
                  if (orch.orchestratorDriver() !== "e2b") return { ran: false, ok: false, issues: [] };
                  return runSandboxTest(changes, {
                    provision: (sid, t) => orch.provisionContainer(sid, "vertal-code-ai", userId, t),
                    exec: (ref, cmd, ms) => orch.execInContainer(ref, cmd, "vertal_code_ai_check", ms),
                    destroy: (ref) => orch.destroyContainer(ref),
                  }, { runId, timeoutMs: Number(te.VERTAL_CODE_AI_TEAM_E2B_TIMEOUT_MS) || 45_000 });
                }
                : undefined,
              memory: memoryOn
                ? {
                  retrieve: (q) => retrieveMemories(memDeps(), q),
                  remember: (drafts, summary) => rememberRun(memDeps(), drafts, summary, { runId }),
                }
                : undefined,
              decide: makeDecider({ fetch: (u, i) => fetch(u, i), env: te, callLlm: callCoordinator, log: (m) => console.log(m) }),
              emit: send,
              budget: new VcaBudgetGuard(teamBudgetFromEnv(te, Math.max(20_000, deadline - Date.now() - 2_000))),
            },
          );
          send({
            kind: "base_hashes",
            hashes: Object.fromEntries(await Promise.all(result.changes.map(async (c) => [c.path, await sha256(c.before)]))),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          send({
            kind: "error",
            message: msg === "vca_all_models_failed"
              ? "Todos os modelos estão ocupados ou sem cota agora. Tente em alguns minutos."
              : "A Equipe Vertal não conseguiu concluir o pedido.",
          });
          console.error("[vertal-code-ai] team_run failed:", msg);
        } finally {
          try {
            controller.close();
          } catch {
            /* já fechado */
          }
        }
      },
    });
    return new Response(stream, { headers: { ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
  }

  if (action === "apply") {
    const changes = Array.isArray(body.changes) ? body.changes.slice(0, 40) : [];
    if (!changes.length) return json(400, { error: "no_changes" });
    const current = await latestFiles();
    const applied: string[] = [];
    const conflicts: string[] = [];
    const skipped: string[] = [];
    for (const c of changes) {
      const path = typeof c?.path === "string" ? c.path : "";
      if (!isSafePath(path)) {
        skipped.push(path);
        continue;
      }
      if (typeof c.after !== "string") {
        skipped.push(path); // apagar arquivo: v1 só sinaliza; o dev apaga no Vibe Code.
        continue;
      }
      const base = typeof c.baseHash === "string" ? c.baseHash : null;
      if (base !== null && base !== (await sha256(current.get(path) ?? ""))) {
        conflicts.push(path);
        continue;
      }
      // Versionamento igual ao do cofre do Vibe Code: nova versão = última + 1.
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        const { data: latest } = await scope(
          admin.from("vibe_project_files").select("version").eq("user_id", userId).eq("path", path)
            .order("version", { ascending: false }).limit(1),
        );
        const version = ((latest?.[0]?.version as number | undefined) ?? 0) + 1;
        const { error } = await admin.from("vibe_project_files").insert({
          user_id: userId,
          project_id: projectId,
          conversation_id: null,
          path,
          content: c.after.slice(0, 500_000),
          version,
          commit_sha: null,
        });
        if (!error) ok = true;
        else if (error.code !== "23505") break;
      }
      (ok ? applied : skipped).push(path);
    }
    return json(200, { applied, conflicts, skipped });
  }

  // VIDEO_FREE_DAILY: preço/aviso antes de gerar {action:"video_quote", seconds?} → {cost, balance, enough, free_today_available, max_free_seconds:10, …}.
  // Fora da flag (VERTAL_VIDEO_FREE_DAILY_*; vazio = só a conta do Laércio) → 404 e o vídeo segue como antes.
  if (action === "video_quote") {
    const e = env();
    if (!isVcaMediaEnabled(e)) return json(404, { error: "vertal_code_ai_media_disabled" });
    if (!videoFreeAllowed(e, userId)) return json(404, { error: "video_free_daily_disabled" });
    const m0 = videoModels(e)[0];
    const qSecs = videoSeconds(body.seconds, m0?.seconds ?? 4); // VIDEO_PER_SECOND: cotação da duração pedida (2–10 s)
    return json(200, await videoQuoteFor(admin, e, userId, { requestedSeconds: Number(body.seconds) || null, modelSeconds: qSecs, retailCredits: m0 ? retailCredits(mediaCostUsd(m0), "video") : 0 }));
  }

  if (action === "image" || action === "video" || action === "video_status" || action === "video_content") {
    const e = env();
    if (!isVcaMediaEnabled(e)) return json(404, { error: "vertal_code_ai_media_disabled" });
    const key = (e.OPENROUTER_API_KEY ?? "").trim();
    const orHeaders = { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": "https://vertal.dev", "X-Title": "VERTAL Code AI" };
    const mprompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 2_000) : "";

    if (action === "image") {
      if (!mprompt) return json(400, { error: "empty_prompt" });
      const refs: string[] = (Array.isArray(body.images) ? body.images : [])
        .filter((u: unknown): u is string => typeof u === "string" && (/^data:image\/(png|jpe?g|webp);base64,/.test(u) || /^https:\/\//.test(u)) && u.length < 6_000_000)
        .slice(0, 2);
      const fails: string[] = [];
      const imgStart = Date.now();
      // MEDIA_V2: proporção pedida (1:1, 9:16, 16:9…) — só com a flag; sem ela, quadrado como antes.
      const v2Aspect = mediaV2Allowed(e, userId) ? (normalizeAspect(body.aspect) ?? aspectFromPrompt(mprompt)) : null;
      // VCA_OPEN: conta aberta só tenta os modelos que o saldo paga (própria 1, reserva paga 3); cobra depois do sucesso.
      const imgPrice = (m: { provider?: string } & Parameters<typeof mediaCostUsd>[0]) => imageCredits(vcaOpenP, m.provider === "own" ? "own" : "paid", mediaCostUsd(m));
      let imgChain = imageModels(e);
      if (vcaOpenCharged) {
        const bal = await vcaBalance(admin, userId);
        const affordable = imgChain.filter((m) => imgPrice(m) <= bal);
        if (!affordable.length) return json(402, vcaOpenInsufficient(Math.min(...imgChain.map(imgPrice)), bal, String(body.lang ?? "pt")));
        imgChain = affordable;
      }
      const imgReq = typeof body.requestId === "string" && /^[\w-]{8,64}$/.test(body.requestId) ? body.requestId : crypto.randomUUID();
      const openImageCharge = async (m: Parameters<typeof imgPrice>[0]) => {
        if (!vcaOpenCharged) return {};
        const credits = imgPrice(m);
        const d = await vcaDebit(admin, userId, credits, "vertal_code_ai:image", `vca_open:image:${userId}:${imgReq}`.slice(0, 200), { model: (m as { id?: string }).id ?? null });
        return { charged: d.ok ? credits : 0, credits };
      };
      for (const m of imgChain) {
        const t0 = Date.now();
        if (m.provider === "own") {
          // Própria (GPU): só texto → imagem; com imagem de referência vai direto para a de sempre.
          if (refs.length) {
            fails.push(`${m.id}:skip(refs)`);
            continue;
          }
          try {
            const r = await fetch(`${m.url}/generate`, {
              method: "POST",
              headers: { Authorization: `Bearer ${(e[m.keyEnv ?? ""] ?? "").trim()}`, "Content-Type": "application/json" },
              signal: AbortSignal.timeout(Number(e.VERTAL_OWN_IMAGE_TIMEOUT_MS) || 70_000),
              body: JSON.stringify(ownImageRequestBody(mprompt, v2Aspect ? aspectPixels(v2Aspect) : null)),
            });
            if (!r.ok) {
              fails.push(`${m.id}:${r.status}`);
              await r.body?.cancel();
              continue;
            }
            const img = extractOwnImage(await r.json());
            if (!img) {
              fails.push(`${m.id}:no_image`);
              continue;
            }
            const usd = mediaCostUsd(m);
            console.log(`[vertal-code-ai] image ok ${m.id} (${m.model}) ms=${Date.now() - t0} est_usd=${usd.toFixed(6)}`);
            vcaDlMedia(admin, userId, body, { mediaType: "image", ok: true, latencyMs: Date.now() - imgStart, cost: "self_hosted", label: m.label, fellBack: fails.some((f) => !f.includes(":skip(")), costUsd: usd, referenceImages: refs.length, outputs: 1, videoSeconds: null });
            const oc = await openImageCharge(m); // VCA_OPEN
            return json(200, {
              ...oc,
              images: [img],
              text: "",
              model: { id: m.id, label: m.label, cost: "self_hosted" },
              estimate: await mediaEstimate(admin, userId, "image", usd, (typeof body.requestId === "string" && /^[\w-]{8,64}$/.test(body.requestId) ? body.requestId : crypto.randomUUID())),
            });
          } catch (err) {
            fails.push(`${m.id}:${err instanceof Error ? err.name : "err"}`);
          }
          continue;
        }
        try {
          const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
            method: "POST",
            headers: orHeaders,
            // Se a própria já gastou tempo, a de sempre fica com o que sobra (nunca mais de 90 s).
            signal: AbortSignal.timeout(Math.max(20_000, Math.min(90_000, 140_000 - (Date.now() - imgStart)))),
            body: JSON.stringify({ ...imageRequestBody(m, mprompt, refs, v2Aspect), usage: { include: true } }),
          });
          if (!r.ok) {
            fails.push(`${m.id}:${r.status}`);
            await r.body?.cancel();
            continue;
          }
          const d = await r.json();
          const out = extractImages(d);
          if (!out.images.length) {
            fails.push(`${m.id}:no_image`);
            continue;
          }
          const usd = typeof d?.usage?.cost === "number" ? d.usage.cost : mediaCostUsd(m);
          console.log(`[vertal-code-ai] image ok ${m.id} (${m.model}) ms=${Date.now() - t0} cost_usd=${usd.toFixed(6)}`);
          vcaDlMedia(admin, userId, body, { mediaType: "image", ok: true, latencyMs: Date.now() - imgStart, cost: "paid", label: m.label, fellBack: fails.some((f) => !f.includes(":skip(")), costUsd: usd, referenceImages: refs.length, outputs: Math.min(2, out.images.length), videoSeconds: null });
          const oc = await openImageCharge(m); // VCA_OPEN
          return json(200, {
            ...oc,
            images: out.images.slice(0, 2),
            text: out.text.slice(0, 2_000),
            model: { id: m.id, label: m.label, cost: "paid" },
            estimate: await mediaEstimate(admin, userId, "image", usd, (typeof body.requestId === "string" && /^[\w-]{8,64}$/.test(body.requestId) ? body.requestId : crypto.randomUUID())),
          });
        } catch (err) {
          fails.push(`${m.id}:${err instanceof Error ? err.name : "err"}`);
        }
      }
      console.warn(`[vertal-code-ai] image failed: ${fails.join(",")}`);
      vcaDlMedia(admin, userId, body, { mediaType: "image", ok: false, latencyMs: Date.now() - imgStart, cost: null, label: null, fellBack: fails.length > 1, costUsd: 0, referenceImages: refs.length, outputs: 0, videoSeconds: null });
      return json(502, { error: "vca_media_failed" });
    }

    if (action === "video") {
      if (!mprompt) return json(400, { error: "empty_prompt" });
      // VIDEO_FREE_DAILY: reserva o grátis do dia ou debita o preço de sempre ANTES do motor; sem saldo → 402 insufficient_credits.
      const vfM0 = videoModels(e)[0];
      const vSecs = videoSeconds(body.seconds, vfM0?.seconds ?? 4); // VIDEO_PER_SECOND
      const vf = videoFreeAllowed(e, userId) ? await videoStart(admin, e, userId, { requestedSeconds: Number(body.seconds) || null, modelSeconds: vSecs, retailCredits: vfM0 ? retailCredits(mediaCostUsd(vfM0), "video") : 0, app: typeof body.app === "string" ? body.app : null }) : null;
      if (vf && !vf.ok) return json(vf.status, vf.body);
      const vfOut = vf?.ok ? { billing: vf.quote, charged: vf.credits, free: vf.mode === "free" } : {}; // VIDEO_FREE_DAILY
      const fails: string[] = [];
      const vidStart = Date.now(); // VERTAL Code AI · Data Library (latência até o envio do trabalho)
      for (const m0 of videoModels(e)) {
        // VIDEO_PER_SECOND: a própria gera a duração cobrada (até 5 s em /submit; 6–10 s em /video, cenas de 5 s com teto de GPU).
        // Os modelos pagos de reserva só fazem 4 s: entram apenas quando o pedido é de 4 s.
        if (m0.provider !== "own" && vSecs !== (m0.seconds ?? 4)) {
          fails.push(`${m0.id}:skip(seconds)`);
          continue;
        }
        const m = m0.provider === "own" ? { ...m0, seconds: vSecs } : m0;
        if (m.provider === "own") {
          try {
            let ownPath = "/submit";
            let ownBody: Record<string, unknown> = ownVideoRequestBody(m, mprompt);
            if (vSecs > 5) {
              const vcfg = loadVideoApiConfig(videoEnvFrom(Deno.env.toObject()));
              const planned = planVideo(vcfg, "ai", vSecs);
              if (!planned.ok) {
                fails.push(`${m.id}:${planned.code}`);
                continue;
              }
              ownPath = "/video";
              ownBody = { mode: "ai", seconds: vSecs, prompt: mprompt.slice(0, 1_500), budget_gpu_s: planned.plan.budgetGpuS, max_clips: planned.plan.clips, steps: planned.plan.steps, clip_seconds: planned.plan.clipSeconds };
            }
            const r = await fetch(`${m.url}${ownPath}`, {
              method: "POST",
              headers: { Authorization: `Bearer ${(e[m.keyEnv ?? ""] ?? "").trim()}`, "Content-Type": "application/json" },
              signal: AbortSignal.timeout(30_000),
              body: JSON.stringify(ownBody),
            });
            if (!r.ok) {
              fails.push(`${m.id}:${r.status}`);
              await r.body?.cancel();
              continue;
            }
            const d = await r.json();
            if (typeof d?.id !== "string" || !d.id) {
              fails.push(`${m.id}:no_job`);
              continue;
            }
            const usd = mediaCostUsd(m);
            console.log(`[vertal-code-ai] video submitted ${m.id} (${m.model}) est_usd=${usd.toFixed(4)}`);
            vcaDlMedia(admin, userId, body, { mediaType: "video", ok: true, latencyMs: Date.now() - vidStart, cost: "self_hosted", label: m.label, fellBack: fails.length > 0, costUsd: usd, referenceImages: 0, outputs: 1, videoSeconds: m.seconds ?? null });
            if (vf?.ok) await videoAttach(admin, vf.rowId, `${VCA_OWN_JOB_PREFIX}${d.id}`); // VIDEO_FREE_DAILY
            return json(202, {
              ...vfOut,
              job: await signJob(userId, `${VCA_OWN_JOB_PREFIX}${d.id}`),
              status: "pending",
              model: { id: m.id, label: m.label, cost: "self_hosted" },
              estimate: { usd: Math.round(usd * 1e6) / 1e6, credits: retailCredits(usd, "video"), charged: false, seconds: m.seconds },
            });
          } catch (err) {
            fails.push(`${m.id}:${err instanceof Error ? err.name : "err"}`);
          }
          continue;
        }
        try {
          const r = await fetch("https://openrouter.ai/api/v1/videos", {
            method: "POST",
            headers: orHeaders,
            signal: AbortSignal.timeout(30_000),
            body: JSON.stringify({ ...videoRequestBody(m, mprompt), user: userId }),
          });
          if (!r.ok) {
            fails.push(`${m.id}:${r.status}`);
            await r.body?.cancel();
            continue;
          }
          const d = await r.json();
          if (typeof d?.id !== "string") {
            fails.push(`${m.id}:no_job`);
            continue;
          }
          const usd = mediaCostUsd(m);
          console.log(`[vertal-code-ai] video submitted ${m.id} (${m.model}) est_usd=${usd.toFixed(4)}`);
          vcaDlMedia(admin, userId, body, { mediaType: "video", ok: true, latencyMs: Date.now() - vidStart, cost: "paid", label: m.label, fellBack: fails.length > 0, costUsd: usd, referenceImages: 0, outputs: 1, videoSeconds: m.seconds ?? null });
          if (vf?.ok) await videoAttach(admin, vf.rowId, d.id); // VIDEO_FREE_DAILY
          return json(202, {
            ...vfOut,
            job: await signJob(userId, d.id),
            status: d.status ?? "pending",
            model: { id: m.id, label: m.label, cost: "paid" },
            estimate: { usd: Math.round(usd * 1e6) / 1e6, credits: retailCredits(usd, "video"), charged: false, seconds: m.seconds },
          });
        } catch (err) {
          fails.push(`${m.id}:${err instanceof Error ? err.name : "err"}`);
        }
      }
      console.warn(`[vertal-code-ai] video failed: ${fails.join(",")}`);
      const vfBack = vf?.ok ? await videoSettleById(admin, vf.rowId, "failed") : null; // VIDEO_FREE_DAILY: devolve crédito/cota
      vcaDlMedia(admin, userId, body, { mediaType: "video", ok: false, latencyMs: Date.now() - vidStart, cost: null, label: null, fellBack: fails.length > 1, costUsd: 0, referenceImages: 0, outputs: 0, videoSeconds: null });
      return json(502, { error: "vca_media_failed", ...(vfBack ? { refunded: vfBack.refunded, free_restored: vfBack.released } : {}) });
    }

    const jobId = await verifyJob(userId, typeof body.job === "string" ? body.job : "");
    if (!jobId) return json(404, { error: "job_not_found" });
    // VIDEO_FREE_DAILY: trabalho reservado pela regra nova → fecha no fim (devolve se falhar ou passar de 15 min) e não cobra de novo.
    const vfRow = action === "video_status" && videoFreeAllowed(e, userId) ? await videoJobRow(admin, userId, jobId) : null;
    if (vfRow && videoJobExpired(vfRow)) {
      const s = await videoSettleRow(admin, vfRow, "failed");
      return json(200, { status: "failed", url: null, needsProxy: false, error: "video_timeout", refunded: s.refunded, free_restored: s.released });
    }
    const vfEnd = async (st: string) => (vfRow && ["completed", "failed", "cancelled", "expired"].includes(st) ? await videoSettleRow(admin, vfRow, st === "completed" ? "done" : "failed") : null); // VIDEO_FREE_DAILY
    if (jobId.startsWith(VCA_OWN_JOB_PREFIX)) {
      // Job do vídeo próprio (GPU): status e bytes vêm do endpoint próprio, sempre pelo nosso proxy.
      const own = videoModels(e).find((m) => m.provider === "own");
      if (!own?.url) return json(404, { error: "job_not_found" });
      const ownId = encodeURIComponent(jobId.slice(VCA_OWN_JOB_PREFIX.length));
      const ownHeaders = { Authorization: `Bearer ${(e[own.keyEnv ?? ""] ?? "").trim()}` };
      if (action === "video_status") {
        const r = await fetch(`${own.url}/status?id=${ownId}`, { headers: ownHeaders, signal: AbortSignal.timeout(20_000) });
        if (!r.ok) {
          await r.body?.cancel();
          return json(502, { error: "vca_media_failed", status: r.status });
        }
        const status = ownVideoStatus(await r.json());
        const vfS = await vfEnd(status); // VIDEO_FREE_DAILY
        const ownEstimate = status === "completed" && !vfRow ? await mediaEstimate(admin, userId, "video", mediaCostUsd(own), jobId) : undefined;
        return json(200, {
          ...(vfS ? { refunded: vfS.refunded, free_restored: vfS.released } : {}),
          status,
          estimate: ownEstimate,
          url: null,
          needsProxy: status === "completed",
          error: status === "failed" || status === "expired" ? "vca_media_failed" : undefined,
        });
      }
      const r = await fetch(`${own.url}/result?id=${ownId}`, { headers: ownHeaders, signal: AbortSignal.timeout(60_000) });
      if (!r.ok || !r.body) {
        await r.body?.cancel();
        return json(502, { error: "vca_media_failed", status: r.status });
      }
      return new Response(r.body, { headers: { ...corsHeaders, "Content-Type": "video/mp4", "Cache-Control": "private, max-age=3600" } });
    }
    if (action === "video_status") {
      const r = await fetch(`https://openrouter.ai/api/v1/videos/${encodeURIComponent(jobId)}`, { headers: orHeaders, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) {
        await r.body?.cancel();
        return json(502, { error: "vca_media_failed", status: r.status });
      }
      const d = await r.json();
      const status = typeof d?.status === "string" ? d.status : "unknown";
      const signed = Array.isArray(d?.urls) && typeof d.urls[0] === "string" ? d.urls[0] : null;
      const usd = typeof d?.usage?.cost === "number" ? d.usage.cost : null;
      if (status === "completed" && usd !== null) console.log(`[vertal-code-ai] video done cost_usd=${usd}`);
      const vfS = await vfEnd(status); // VIDEO_FREE_DAILY
      return json(200, {
        ...(vfS ? { refunded: vfS.refunded, free_restored: vfS.released } : {}),
        status,
        url: status === "completed" ? signed : null,
        needsProxy: status === "completed" && !signed,
        error: ["failed", "cancelled", "expired"].includes(status) ? "vca_media_failed" : undefined,
        estimate: usd !== null ? (status === "completed" && !vfRow ? await mediaEstimate(admin, userId, "video", usd, jobId) : { usd, credits: retailCredits(usd, "video"), charged: false }) : undefined,
      });
    }
    // video_content: repassa os bytes (o link sem assinatura exige a nossa chave).
    const r = await fetch(`https://openrouter.ai/api/v1/videos/${encodeURIComponent(jobId)}/content?index=0`, { headers: { Authorization: `Bearer ${key}` } });
    if (!r.ok || !r.body) {
      await r.body?.cancel();
      return json(502, { error: "vca_media_failed", status: r.status });
    }
    return new Response(r.body, { headers: { ...corsHeaders, "Content-Type": r.headers.get("Content-Type") ?? "video/mp4", "Cache-Control": "private, max-age=3600" } });
  }

  if (action === "senses" || action === "novela") {
    // Vertal Decide / Visão / Ouvir / Novela: aditivo; sem endpoint próprio configurado responde 404 (desligado).
    const deps: SensesHandlerDeps = {
      fetch: (u, i) => fetch(u, i),
      rawFetch: (u, i) => fetch(u, i),
      signJob: (id) => signJob(userId, id),
      verifyJob: (t) => verifyJob(userId, t),
      log: (m) => console.log(m),
    };
    const r = action === "senses" ? await handleSenses(body, sensesConfig(env()), deps) : await handleNovela(body, sensesConfig(env()), deps);
    if ("response" in r) {
      const h = new Headers(r.response.headers);
      for (const [k, v] of Object.entries(corsHeaders)) h.set(k, v);
      return new Response(r.response.body, { status: r.response.status, headers: h });
    }
    return json(r.status, r.body);
  }

  if (action !== "run") return json(400, { error: "unknown_action" });

  const mode: VcaMode = body.mode === "plan" ? "plan" : "build";
  const effort: VcaEffort = EFFORTS.includes(body.effort) ? body.effort : "auto";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) return json(400, { error: "empty_prompt" });
  const images: string[] = (Array.isArray(body.images) ? body.images : [])
    .filter((u: unknown): u is string => typeof u === "string" && (/^data:image\/(png|jpe?g|webp|gif);base64,/.test(u) || /^https:\/\//.test(u)))
    .filter((u: string) => u.length < 6_000_000)
    .slice(0, 4);
  const attachments = (Array.isArray(body.attachments) ? body.attachments : [])
    .filter((a: Loose) => a && typeof a.path === "string" && typeof a.content === "string")
    .slice(0, 10)
    .map((a: Loose) => ({ path: a.path.slice(0, 300), content: a.content.slice(0, 200_000) }));
  const history = (Array.isArray(body.history) ? body.history : [])
    .filter((h: Loose) => h && (h.role === "user" || h.role === "assistant") && typeof h.content === "string")
    .slice(-8);

  const deadlineMs = Number(Deno.env.get("VERTAL_CODE_AI_DEADLINE_MS")) || 140_000;
  const deadline = Date.now() + deadlineMs;
  const option = parseVcaOption(body.option);
  if (option === "imagem" || option === "video") return json(400, { error: "use_media_action" });
  const modelId = typeof body.modelId === "string" ? body.modelId.slice(0, 64) : null;
  const chainOpts = {
    effort,
    needsVision: images.length > 0,
    promptTokens: Math.ceil(prompt.length / 3.5),
    liveFreeIds: await liveFreeIds(),
  };
  // Sem opção/modelo fixo: exatamente a cadeia de antes.
  let chain = option === "auto" && !modelId ? buildChain(env(), chainOpts) : buildOptionChain(env(), { ...chainOpts, option, modelId, userRun: true });
  // Teste (só admin): skipModels pula ids, provedores ("ollama", "ollama_cloud"…) ou custos ("self_hosted")
  // para provar que a cadeia cai para o próximo. Ignorado para quem não é admin.
  if (Array.isArray(body.skipModels) && body.skipModels.length) {
    const { data: isAdm } = await admin.rpc("is_admin", { p_user_id: userId });
    if (isAdm) {
      const skip = new Set((body.skipModels as unknown[]).slice(0, 20).map((x) => String(x)));
      chain = chain.filter((m) => !skip.has(m.id) && !skip.has(m.provider) && !skip.has(m.cost));
    }
  }
  if (!chain.length) return json(503, { error: "no_model_configured" });
  // VCA_OPEN: texto nos grátis e na própria da VM = grátis. Com saldo abaixo do mínimo, a cadeia fica só com eles.
  const vcaFreeModel = (m: { cost: string; id: string }) => m.cost === "free" || m.id === "vca-self-hosted";
  if (vcaOpenCharged) {
    const bal = await vcaBalance(admin, userId);
    if (bal < vcaOpenP.textMin) {
      const freeOnly = chain.filter(vcaFreeModel);
      if (!freeOnly.length) return json(402, vcaOpenInsufficient(vcaOpenP.textMin, bal, String(body.lang ?? "pt")));
      chain = freeOnly;
    }
  }
  const vcaOpenUse = { paidCalls: 0, paidUsd: 0, gpuCalls: 0 };

  // VERTAL Code AI → Data Library: null sem config (padrão). Consentimento consultado em paralelo; o pedido não espera.
  const vcaDl = vcaDataLibrary(admin, userId, body);
  const vcaDlRun = vcaDl
    ? new VcaRunTracker(
      { mode, option, effort, modelPinned: !!modelId, prompt, images: images.length, attachments: attachments.length, historyTurns: history.length, surface: origin },
      { ...vcaDl, userId, runId: crypto.randomUUID(), defer: vcaDlDefer },
    )
    : null;
  vcaDlRun?.started();
  history.splice(0, history.length, ...(await memoryImportVcaHistory(admin, Deno.env.toObject(), userId, history))); // MEMORY_IMPORT: memória importada vira o 1º turno de DADOS (cabe nos 8 turnos); fora da allowlist ou sem memória → igual
  // Varejo em créditos (desligado por padrão: VERTAL_CODE_AI_CHARGE_ENABLED=true). Preço da tabela
  // (VERTAL_CODE_AI_PRICING); checa o saldo para o pior caso da cadeia ANTES e cobra uma vez DEPOIS,
  // pelo modelo mais caro que respondeu, com idempotência por pedido.
  // Interruptores lidos também de dentro do VERTAL_GPU_CONFIG (sem segredo novo); seguem desligados.
  const benv = expandBillingEnv(env());
  const chargeOn = billingFlags(benv).retailCharge;
  const pricing = loadPricing(benv.VERTAL_CODE_AI_PRICING).pricing;
  // Cobrança v2: NOSSO custo real × markup (código 1,69), com piso; débito fracionário com "carry".
  const billingRt = vcaBillingRuntime(admin, userId);
  const priceAction = mode === "plan" ? "plan" : "build";
  const requestId = typeof body.requestId === "string" && /^[\w-]{8,64}$/.test(body.requestId) ? body.requestId : crypto.randomUUID();
  if (chargeOn && billingRt) {
    // v2: saldo zerado pausa a IA até a recarga (mesma regra do aviso de crédito baixo).
    const { data: sub } = await admin.from("subscriptions").select("edits_limit, edits_used").eq("user_id", userId).eq("is_active", true).maybeSingle();
    const balance = sub ? (sub.edits_limit ?? 0) - (sub.edits_used ?? 0) : 0;
    const gate = wholesaleBalanceGate(balance);
    if (gate.ok === false) return json(402, { error: "credits_exhausted", balance });
  } else if (chargeOn) {
    const worst = inAppCredits(pricing, priceAction, worstClass(chain.map((m) => m.cost)));
    if (worst > 0) {
      const { data: sub } = await admin.from("subscriptions").select("edits_limit, edits_used").eq("user_id", userId).eq("is_active", true).maybeSingle();
      const balance = sub ? (sub.edits_limit ?? 0) - (sub.edits_used ?? 0) : 0;
      if (balance < worst) return json(402, { error: "insufficient_credits", needed: worst, balance });
    }
  }
  const usedCosts: CostClass[] = [];
  let usedUsd = 0;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (e: VcaEvent | Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          /* cliente fechou */
        }
      };
      send({ kind: "status", title: mode === "plan" ? "Planejando" : "Construindo", origin });
      try {
        let files: Map<string, string> | null = null;
        const getFiles = async () => (files ??= await latestFiles());
        const result = await runVertalCodeAi(
          {
            mode,
            effort,
            // Starter Web3 (VERTAL_METAMASK_CODE_HINT, padrão desligado): só anexa uma dica ao PEDIDO quando ele fala
            // de carteira/dApp. Desligado = o mesmo prompt de sempre. O prompt de sistema não muda.
            // Conector Vertal AI (VERTAL_AI_CONNECTOR_ENABLED + allowlist, padrão desligado): só anexa a regra ao PEDIDO
            // quando ele fala de IA no app. Desligado = o mesmo prompt de sempre.
            prompt: withSniperPayHint(withVertalAiHint(isWeb3HintEnabled(expandWalletEnv(env()), userId) ? withWeb3Hint(prompt) : prompt, loadConnectorConfig(Deno.env.toObject()), userId), loadSniperPayConfig(Deno.env.toObject()), userId),
            history,
            images,
            attachments,
            plan: body.plan && typeof body.plan === "object" ? (body.plan as VcaPlan) : null,
            persona: vertalPersonaEnabled(Deno.env.get("VERTAL_PERSONA_ENABLED")),
          },
          {
            callModel: async (messages, o) => {
              const reply = await callChain(chain, messages, { ...o, effort, deadline });
              vcaDlRun?.modelCall(reply);
              usedCosts.push(reply.cost as CostClass);
              usedUsd += Number(reply.usage?.costUsd ?? 0) || 0;
              if (vcaOpenCharged) { // VCA_OPEN: o que este pedido gastou de verdade (grátis/VM não contam)
                const used = chain.find((m) => m.label === reply.label);
                if (used?.id === "vca-self-hosted-2") vcaOpenUse.gpuCalls++;
                else if (used ? !vcaFreeModel(used) : reply.cost === "paid") {
                  vcaOpenUse.paidCalls++;
                  vcaOpenUse.paidUsd += Number(reply.usage?.costUsd ?? 0) || 0;
                }
              }
              return reply;
            },
            listPaths: async () => [...(await getFiles()).keys()],
            readFile: async (p) => (await getFiles()).get(p),
            indexSource: async () => [...(await getFiles())].filter(([, c]) => c.length < 60_000).map(([path, content]) => ({ path, content })),
            checkSyntax,
            emit: send,
          },
        );
        vcaDlRun?.finished({ ok: true, filesChanged: result.changes.length, verified: result.verified, codeExcerpt: result.changes.find((c) => c.after)?.after ?? null });
        if (vcaOpenCharged) { // VCA_OPEN: cobra uma vez no fim, pelo que foi usado (mín. 1 crédito; custo real × 1,69 se maior)
          const credits = textCredits(vcaOpenP, vcaOpenUse);
          if (credits > 0) {
            const d = await vcaDebit(admin, userId, credits, `vertal_code_ai:${mode}`, `vca_open:run:${inAppChargeKey(userId, mode, requestId)}`.slice(0, 200), { mode, origin, request_id: requestId, ...vcaOpenUse });
            send({ kind: "charge", status: d.ok ? "ok" : "failed", credits });
          } else send({ kind: "charge", status: "ok", credits: 0 });
        }
        if (chargeOn && billingRt && usedCosts.length) {
          const r = await chargeUsage(billingRt, {
            userId,
            channel: "retail",
            kind: "code",
            costUsd: usedUsd,
            requestKey: inAppChargeKey(userId, mode, requestId),
            meta: { mode, origin, request_id: requestId },
          });
          send({ kind: "charge", status: r.status === "charged" || r.status === "accrued" || r.status === "free" ? "ok" : "failed", credits: r.credits, billing: "v2" });
        } else if (chargeOn && usedCosts.length) {
          const credits = inAppCredits(pricing, priceAction, worstClass(usedCosts));
          if (credits > 0) {
            const { error: chErr } = await admin.rpc("execute_atomic_credit_deduction", {
              _user_id: userId,
              _amount: credits,
              _reason: `vertal_code_ai:${mode}`,
              _category: "vertal_code_ai",
              _metadata: { mode, origin, cost_class: worstClass(usedCosts), request_id: requestId },
              _idempotency_key: inAppChargeKey(userId, mode, requestId),
            });
            send(chErr ? { kind: "charge", status: "failed", credits } : { kind: "charge", status: "ok", credits });
          }
        }
        // Hash do "antes" de cada arquivo: o apply recusa se o arquivo mudou no meio do caminho.
        send({
          kind: "base_hashes",
          hashes: Object.fromEntries(await Promise.all(result.changes.map(async (c) => [c.path, await sha256(c.before)]))),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        send({
          kind: "error",
          message: msg === "vca_all_models_failed"
            ? "Todos os modelos grátis estão ocupados ou sem cota agora. Tente em alguns minutos ou ative o servidor próprio Vertal."
            : "Não consegui concluir o pedido.",
        });
        console.error("[vertal-code-ai] run failed:", msg);
        vcaDlRun?.finished({ ok: false, errorCode: msg === "vca_all_models_failed" ? "all_models_failed" : "internal" });
      } finally {
        try {
          controller.close();
        } catch {
          /* já fechado */
        }
      }
    },
  });
  return new Response(stream, { headers: { ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
};

// VCA_OPEN: crédito cobrado antes de uma ação de Sentidos/Novela/Decide volta se a ação responder erro (≥ 400).
const vcaOpenPre = new WeakMap<Request, { userId: string; credits: number; key: string; action: string }>();
Deno.serve(async (req) => {
  const res = await vcaHandle(req);
  const pre = vcaOpenPre.get(req);
  if (pre && res.status >= 400) {
    const admin: Loose = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    await vcaRefund(admin, pre.userId, pre.credits, pre.key, { action: pre.action, status: res.status });
  }
  return res;
});

// ─── VCA_OPEN: saldo / débito / devolução (mesmas RPCs atômicas do vídeo, com chave de idempotência) ───
async function vcaBalance(admin: Loose, userId: string): Promise<number> {
  const { data: sub } = await admin.from("subscriptions").select("edits_limit, edits_used").eq("user_id", userId).eq("is_active", true).maybeSingle();
  return sub ? (Number(sub.edits_limit) || 0) - (Number(sub.edits_used) || 0) : 0;
}

async function vcaDebit(admin: Loose, userId: string, amount: number, reason: string, key: string, meta: Record<string, unknown>): Promise<{ ok: boolean; insufficient: boolean }> {
  if (!(amount > 0)) return { ok: true, insufficient: false };
  const { data, error } = await admin.rpc("execute_atomic_credit_deduction", {
    _user_id: userId, _amount: amount, _reason: reason, _category: "vertal_code_ai", _metadata: { ...meta, vca_open: true }, _idempotency_key: key,
  });
  if (error || !(data as { success?: boolean } | null)?.success) {
    const insufficient = /insufficient_credits|subscription_not_found/i.test(String(error?.message ?? (data as Loose)?.error ?? ""));
    if (!insufficient) console.error("[vca-open] debit failed:", error?.message ?? data);
    return { ok: false, insufficient: insufficient || !error };
  }
  return { ok: true, insufficient: false };
}

async function vcaRefund(admin: Loose, userId: string, amount: number, key: string, meta: Record<string, unknown>): Promise<boolean> {
  if (!(amount > 0)) return true;
  const { error } = await admin.rpc("execute_atomic_credit_topup", {
    _user_id: userId, _amount: amount, _reason: "refund:vertal_code_ai", _category: "vertal_code_ai_refund", _metadata: { ...meta, vca_open: true }, _idempotency_key: `${key}:refund`,
  });
  if (error) console.error("[vca-open] refund failed:", error.message ?? error);
  return !error;
}

// ─── Vertal Trade AI · Fase 5 ───
/** Peças da Fase 5 por usuário: banco, is_admin, e-mail pelo Resend que já existe (nenhum segredo novo). */
function tradePhase5Deps(admin: Loose, userId: string): Pick<TradeDeps, "phase5Store" | "isAdmin" | "sendEmail" | "userEmail"> {
  return {
    phase5Store: supabasePhase5Store(admin),
    isAdmin: async () => {
      const { data } = await admin.rpc("is_admin", { p_user_id: userId });
      return data === true;
    },
    sendEmail: async (m) => {
      const key = (Deno.env.get("RESEND_API_KEY") ?? "").trim();
      const r = await sendViaResend(key, { from: safeFrom("Vertal Trade AI"), to: m.to, subject: m.subject, text: m.text, html: m.html, replyTo: VERTAL_EMAIL_REPLY_TO, idempotencyKey: m.idempotencyKey, tags: { feature: "trade_alert" } }, fetch as never);
      return r.sent ? { sent: true } : { sent: false, reason: r.reason };
    },
    userEmail: async () => {
      const { data } = await admin.auth.admin.getUserById(userId);
      return data?.user?.email ?? null;
    },
  };
}

/** POST ?app=trade_cron com x-vertal-trade-cron = VERTAL_TRADE_CRON_KEY (dentro do VERTAL_GPU_CONFIG). Só simulado/aviso. */
async function handleTradeCronRequest(req: Request): Promise<Response> {
  const tenv = expandTradeEnv(expandWalletEnv(env()));
  if (req.method !== "POST" || !cronAuthorized(tenv, req.headers.get("x-vertal-trade-cron"))) return json(404, { error: "not_found" });
  const admin: Loose = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    const out = await runScheduledTick({
      env: tenv, p5: supabasePhase5Store(admin), now: Date.now,
      runFor: (userId, body) => handleTradeAi({ ...body }, {
        ...tradePhase5Deps(admin, userId),
        env: tenv, userId,
        store: supabaseTradeStore(admin), phase3Store: supabasePhase3Store(admin), phase4Store: supabasePhase4Store(admin),
        evmWallet: supabaseWalletStore(admin), fetch, hmac: hmacHex, verifyEd25519, origin: null,
      }),
    });
    return json(200, out);
  } catch (e) {
    console.error("[vertal-trade-cron] falhou:", e instanceof Error ? e.message : e);
    return json(500, { error: "trade_cron_failed" });
  }
}
