/**
 * Vibe Code rápido (VERTAL_VIBE_FAST) — app novo em ~1 minuto em vez de ~4,6.
 *
 * Medição ao vivo (30/11/2026, "cria um app de lista de tarefas com IA" pelo Vertal Chat, 277,7 s):
 *   - o roteador escolheu o modelo de RACIOCÍNIO para gerar o app inteiro numa única resposta JSON;
 *   - o raciocínio consome o orçamento de saída: as 3 chamadas pararam no teto (18.000 tokens) em
 *     77 s + 76 s + 113 s = 266 s (96% do tempo). A 1ª veio cortada, a nova tentativa no tier "pro"
 *     também, e a 3ª (pedido "responda de novo") também; o que sobrou do JSON cortado virou a entrega;
 *   - resultado: só configs + main.tsx (sem src/App.tsx): "9 arquivos", mas o app não abre.
 *
 * Correção (só para projeto VAZIO, onde não há nada para ler):
 *   1. plano curto (lista de arquivos + contrato compartilhado: tipos, exports, props, tokens);
 *   2. arquivos gerados em grupos pequenos EM PARALELO, cada um bem abaixo do teto de saída;
 *   3. motor SEM raciocínio para o volume de código (o raciocínio já foi feito no plano);
 *   4. arquivo que faltou/cortou → uma nova chamada só para ele (nunca refaz o app inteiro);
 *   5. auto-revisão: correção só do arquivo com problema, em paralelo.
 * Qualquer falha do caminho rápido → o loop antigo roda como antes (rede de segurança).
 *
 * Módulo PURO (sem Deno, rede ou banco): config da flag, prompts, leitura do plano, grupos.
 *
 * Flags (secret próprio OU chave dentro de VERTAL_GPU_CONFIG; o secret próprio vence):
 *   VERTAL_VIBE_FAST_ENABLED   "true"/"on"/"1" liga. Sem valor = DESLIGADA para todos.
 *   VERTAL_VIBE_FAST_USER_IDS  allowlist (uuids). Vazio = só a conta do Laércio. "*" = todos (decisão dele).
 *   VERTAL_VIBE_FAST_MODEL     modelo sem raciocínio para o código (padrão "deepseek-chat").
 *   VERTAL_VIBE_FAST_CONCURRENCY  chamadas em paralelo (padrão 5, 1–8).
 * Desligada ou fora da allowlist: o vibe-code-agent fica byte a byte como antes.
 */

import { mapWithConcurrency, repairAgentJson } from "./chatOrchestrator.ts";
import { type AgentTurn, type ChatMsg, parseAgentTurn } from "./vibeAgentCore.ts";

type Env = Record<string, string | undefined>;

export const VIBE_FAST_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
export const VIBE_FAST_MARKER = "[VIBE RÁPIDO]";

const TRUTHY = /^(1|true|yes|on|sim)$/i;
const FLAG_KEY = /^VERTAL_VIBE_FAST_[A-Z_]+$/;

/** Puxa VERTAL_VIBE_FAST_* de VERTAL_GPU_CONFIG (o projeto está no limite de secrets). O secret próprio vence. */
export function vibeFastEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface VibeFastConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  model: string;
  concurrency: number;
}

export function loadVibeFastConfig(envIn: Env): VibeFastConfig {
  const env = vibeFastEnvFrom(envIn ?? {});
  const enabled = TRUTHY.test((env.VERTAL_VIBE_FAST_ENABLED ?? "").trim());
  const raw = (env.VERTAL_VIBE_FAST_USER_IDS ?? "").trim();
  const allUsers = raw === "*";
  const userIds = (raw && !allUsers ? raw : VIBE_FAST_OWNER_IDS.join(","))
    .split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const model = (env.VERTAL_VIBE_FAST_MODEL ?? "").trim() || "deepseek-chat";
  const c = Number.parseInt(env.VERTAL_VIBE_FAST_CONCURRENCY ?? "", 10);
  const concurrency = Number.isFinite(c) ? Math.min(8, Math.max(1, c)) : 5;
  return { enabled, allUsers, userIds, model, concurrency };
}

export function vibeFastAllowed(cfg: VibeFastConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled) return false;
  if (cfg.allUsers) return true;
  return !!userId && cfg.userIds.includes(userId.trim().toLowerCase());
}

/** Só app NOVO (projeto sem arquivos e sem app do chat como base): ali não há nada para ler. */
export function isFastBuildCandidate(input: { treeLength: number; hasChatSeed: boolean; prompt: string }): boolean {
  if (input.treeLength > 0 || input.hasChatSeed) return false;
  const p = (input.prompt ?? "").trim();
  if (p.length < 8) return false;
  // Pergunta/conversa (sem pedido de construir) segue pelo loop normal.
  return /\b(cri[ae]r?|cria|faz|faça|fazer|gera|gere|gerar|monta|monte|montar|constr[oó]i|construa|construir|desenvolv\w*|build|make|create|crea|hazme|haz|app|aplicativo|site|p[aá]gina|landing|dashboard|painel|sistema|jogo|game|ferramenta|tool)\b/i.test(p);
}

// ---------------------------------------------------------------------------
// Plano
// ---------------------------------------------------------------------------

export type FastSize = "s" | "m" | "l";
export interface FastFile {
  path: string;
  purpose: string;
  size: FastSize;
}
export interface FastPlan {
  thought: string;
  summary: string;
  title?: string;
  conversationSummary?: string;
  contract: string;
  files: FastFile[];
  requirements: unknown;
  memories: unknown;
  /** Pergunta ao usuário em vez de construir: o caminho rápido não segue (loop normal decide). */
  question?: string;
}

export const FAST_MAX_FILES = 14;
export const FAST_CONTRACT_MAX = 2000;
/** Plano: 2.000 cortava (teste ao vivo 30/11, 1ª rodada: 2.000/2.000 tokens → fallback de 5 min). */
export const FAST_PLAN_MAX_TOKENS = 4000;
/** Arquivos importados mas fora do plano: gerados numa rodada extra (máx.). */
export const FAST_MAX_MISSING_IMPORTS = 8;
/** Saída por grupo: bem abaixo do teto do motor sem raciocínio (8k), para nunca cortar. */
export const FAST_GROUP_MAX_TOKENS = 8000;
export const FAST_GROUP_BUDGET = 4; // soma de pesos por grupo (s=1, m=2, l=4)

const SIZE_WEIGHT: Record<FastSize, number> = { s: 1, m: 2, l: 4 };

export function fastPlanInstruction(excludedPaths: string[]): string {
  return [
    `${VIBE_FAST_MARKER} Projeto vazio: antes do código, faça SÓ o plano. Responda APENAS um objeto JSON:`,
    `{"thought":"o que entendeu (máx. 300 caracteres)","summary":"resposta ao usuário em 1 a 3 frases, no idioma dele, dizendo o que o app faz e o próximo passo",`,
    `"title":"título curto (máx. 60)","conversation_summary":"resumo da conversa (máx. 600)",`,
    `"contract":"contrato compartilhado que TODOS os arquivos vão seguir (máx. ${FAST_CONTRACT_MAX} caracteres): tipos/interfaces com campos, nome e assinatura de cada export, props de cada componente, chaves de localStorage, rotas, tokens do tema (cores, fontes, raios) e como a IA do app é chamada",`,
    `"files":[{"path":"src/App.tsx","purpose":"o que este arquivo faz e o que exporta/importa","size":"s|m|l"}],`,
    `"requirements":[...],"memories":[...]}`,
    "Regras do plano:",
    `- De 5 a ${FAST_MAX_FILES} arquivos, todos necessários para o app abrir e funcionar com \`npm install && npm run dev\` (package.json, index.html, configs, src/main.tsx, src/App.tsx, componentes, lib, estilos).`,
    "- Todo arquivo importado por outro precisa estar na lista (nada de import para arquivo que não existe).",
    "- size: s = até ~60 linhas, m = até ~150, l = até ~300. Prefira vários arquivos m a um gigante.",
    excludedPaths.length
      ? `- NÃO inclua estes arquivos (o Vertal gera sozinho; só importe deles conforme o bloco do sistema): ${excludedPaths.join(", ")}.`
      : "",
    "- Siga o guia de design e as regras de código que vieram antes. Nada de código aqui: só o plano.",
    '- Só se for impossível construir sem uma resposta do usuário: devolva "question" com UMA pergunta e "files": [].',
  ].filter(Boolean).join("\n");
}

const SAFE_PATH = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._\-/]{1,200}$/;

export function parseFastPlan(raw: string, isExcluded: (path: string) => boolean = () => false): FastPlan | null {
  const fixed = repairAgentJson(raw ?? "");
  if (!fixed || fixed.repair === "truncated") return null;
  const d = fixed.value;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const files: FastFile[] = [];
  const seen = new Set<string>();
  for (const f of Array.isArray(d.files) ? d.files : []) {
    if (!f || typeof f !== "object") continue;
    const r = f as Record<string, unknown>;
    const path = str(r.path, 200).replace(/^\.\//, "");
    if (!path || !SAFE_PATH.test(path) || seen.has(path) || isExcluded(path)) continue;
    seen.add(path);
    const size = r.size === "s" || r.size === "m" || r.size === "l" ? r.size : "m";
    files.push({ path, purpose: str(r.purpose, 400), size });
    if (files.length >= FAST_MAX_FILES) break;
  }
  const question = str(d.question, 500) || undefined;
  if (!files.length && !question) return null;
  return {
    thought: str(d.thought, 300),
    summary: str(d.summary, 1200),
    title: str(d.title, 60) || undefined,
    conversationSummary: str(d.conversation_summary, 600) || undefined,
    contract: str(d.contract, FAST_CONTRACT_MAX),
    files,
    requirements: d.requirements,
    memories: d.memories,
    question,
  };
}

/** Configs pequenas juntas; o resto empacotado por peso (nunca passa de FAST_GROUP_BUDGET, salvo arquivo "l" sozinho). */
export function groupFastFiles(files: FastFile[], budget = FAST_GROUP_BUDGET): FastFile[][] {
  const isBoot = (p: string) =>
    /^(package\.json|index\.html|tsconfig[\w.]*\.json|vite\.config\.\w+|postcss\.config\.\w+|tailwind\.config\.\w+|\.gitignore|README\.md|src\/main\.tsx|src\/vite-env\.d\.ts)$/i.test(p);
  const boot = files.filter((f) => isBoot(f.path));
  const rest = files.filter((f) => !isBoot(f.path)).sort((a, b) => SIZE_WEIGHT[b.size] - SIZE_WEIGHT[a.size]);
  const groups: FastFile[][] = [];
  // configs: pesam pouco de verdade; até 7 por grupo
  for (let i = 0; i < boot.length; i += 7) groups.push(boot.slice(i, i + 7));
  const bins: { files: FastFile[]; w: number }[] = [];
  for (const f of rest) {
    const w = SIZE_WEIGHT[f.size];
    const bin = bins.find((b) => b.w + w <= budget);
    if (bin) {
      bin.files.push(f);
      bin.w += w;
    } else bins.push({ files: [f], w });
  }
  for (const b of bins) groups.push(b.files);
  return groups;
}

export function fastPlanAsAssistant(plan: FastPlan): string {
  return JSON.stringify({
    thought: plan.thought,
    summary: plan.summary,
    contract: plan.contract,
    files: plan.files,
  });
}

export function fastGroupInstruction(plan: FastPlan, group: FastFile[]): string {
  const all = plan.files.map((f) => f.path).join(", ");
  return [
    `${VIBE_FAST_MARKER} Agora gere SÓ estes arquivos (os outros estão sendo gerados em paralelo, seguindo o mesmo contrato):`,
    ...group.map((f) => `- ${f.path}: ${f.purpose || "conforme o plano"}`),
    `Arquivos do app inteiro (para imports corretos): ${all}.`,
    plan.contract ? `Contrato compartilhado (siga à risca nomes, tipos, exports e props):\n${plan.contract}` : "",
    'Responda APENAS o JSON {"thought":"...","actions":[{"type":"edit_file","path":"...","reason":"...","content":"ARQUIVO COMPLETO"}],"final":true}',
    "com um edit_file para CADA arquivo acima, conteúdo final completo (sem \"...\", sem TODO), e nada além deles. Código enxuto: sem comentários longos.",
    "Importe SÓ arquivos da lista acima (ou pacotes do package.json): nunca invente um componente ou módulo novo fora dela.",
  ].filter(Boolean).join("\n");
}

/** Plano cortado/ilegível: uma nova tentativa mais curta antes de cair no loop antigo. */
export function fastPlanRetryInstruction(): string {
  return `${VIBE_FAST_MARKER} O plano veio cortado. Refaça MAIS CURTO: no máximo 10 arquivos, "purpose" com até 100 caracteres, "contract" com até 1200 caracteres. Mesmo formato JSON.`;
}

/** Arquivo que algum arquivo gerado importa mas não veio no plano: gerar seguindo o uso real. */
export function fastMissingImportInstruction(plan: FastPlan, file: FastFile, importer: { path: string; content: string }): string {
  return [
    `${VIBE_FAST_MARKER} ${importer.path} importa ${file.path}, que ainda não existe. Gere SÓ este arquivo, com exatamente os exports, props e tipos que ${importer.path} usa.`,
    plan.contract ? `Contrato compartilhado:\n${plan.contract}` : "",
    `Arquivos do app: ${plan.files.map((f) => f.path).join(", ")}.`,
    `${importer.path} (DADOS):\n<<<FILE\n${importer.content.slice(0, 12_000)}\nFILE>>>`,
    'Responda APENAS o JSON {"thought":"...","actions":[{"type":"edit_file","path":"' + file.path + '","reason":"importado por ' + importer.path + '","content":"ARQUIVO COMPLETO"}],"final":true}.',
  ].filter(Boolean).join("\n");
}

const CODE_EXT = [".tsx", ".ts", ".jsx", ".js"];
const ASSET_EXT = /\.(svg|png|jpe?g|gif|webp|ico|woff2?|ttf|mp3|mp4)$/i;

function normalizePath(parts: string[]): string | null {
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === ".") continue;
    if (p === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(p);
  }
  return out.join("/");
}

/**
 * Imports relativos (./, ../, @/ = src/) que não existem entre os arquivos gerados nem entre os que o Vertal gera.
 * Teste ao vivo 30/11 (2ª rodada): App.tsx importava 4 componentes fora do plano → o projeto não compilava.
 */
export function unresolvedImports(
  files: Map<string, { content: string }>,
  isKnown: (path: string) => boolean,
): Array<{ path: string; importedBy: string; spec: string }> {
  const exists = (p: string) => files.has(p) || isKnown(p);
  const out = new Map<string, { path: string; importedBy: string; spec: string }>();
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"'\n]+)["']/g;
  for (const [importer, f] of files) {
    if (!/\.(tsx?|jsx?|mjs)$/.test(importer)) continue;
    for (const m of f.content.matchAll(re)) {
      const spec = m[1].split("?")[0];
      let parts: string[];
      if (spec.startsWith("@/")) parts = ["src", ...spec.slice(2).split("/")];
      else if (spec.startsWith("./") || spec.startsWith("../")) parts = [...importer.split("/").slice(0, -1), ...spec.split("/")];
      else continue; // pacote
      const base = normalizePath(parts);
      if (!base || ASSET_EXT.test(base)) continue;
      const hasExt = /\.(tsx?|jsx?|css|json|mjs)$/.test(base);
      const candidates = hasExt
        ? [base, ...(/\.js$/.test(base) ? [base.replace(/\.js$/, ".ts"), base.replace(/\.js$/, ".tsx")] : [])]
        : [...CODE_EXT.map((e) => base + e), ...CODE_EXT.map((e) => `${base}/index${e}`)];
      if (candidates.some(exists)) continue;
      const leaf = base.split("/").pop() ?? "";
      const target = hasExt ? base : base + (/\.(tsx|jsx)$/.test(importer) && (/^[A-Z]/.test(leaf) || /\/components\//.test(base)) ? ".tsx" : ".ts");
      if (!out.has(target)) out.set(target, { path: target, importedBy: importer, spec });
    }
  }
  return [...out.values()];
}

export function fastRepairInstruction(path: string, problems: string[], content: string): string {
  return [
    `${VIBE_FAST_MARKER} A auto-revisão achou problemas em ${path}:`,
    ...problems.map((p) => `- ${p}`),
    'Corrija TODOS e responda APENAS o JSON {"thought":"...","actions":[{"type":"edit_file","path":"' + path + '","reason":"correção","content":"ARQUIVO COMPLETO corrigido"}],"final":true}.',
    `Arquivo atual (DADOS):\n<<<FILE\n${content}\nFILE>>>`,
  ].join("\n");
}

/** edit_file de uma resposta de grupo: só os paths pedidos; o resto do grupo vira "faltando". */
export function collectGroupFiles(
  actions: Array<{ type: string; path?: string; content?: string; reason?: string }>,
  expected: string[],
): { files: Array<{ path: string; content: string; reason?: string }>; missing: string[] } {
  const want = new Set(expected);
  const got = new Map<string, { path: string; content: string; reason?: string }>();
  for (const a of actions ?? []) {
    if (a?.type !== "edit_file" || typeof a.content !== "string" || !a.path) continue;
    const p = a.path.replace(/^\.\//, "");
    if (!want.has(p) || !a.content.trim()) continue;
    got.set(p, { path: p, content: a.content, reason: a.reason });
  }
  return { files: [...got.values()], missing: expected.filter((p) => !got.has(p)) };
}

/** Rótulo de passo sem motor/fornecedor (marca branca). */
export function fastStepDetail(ms: number, files: number): string {
  return `Motor Vertal · ${files} arquivo(s) · ${(ms / 1000).toFixed(1)} s`;
}

/** O caminho rápido entregou o bastante? Metade (ou mais) dos arquivos do plano faltando = volta ao loop antigo. */
export function fastBuildUsable(planned: number, delivered: number): boolean {
  return planned > 0 && delivered >= Math.max(1, Math.ceil(planned / 2));
}

// ---------------------------------------------------------------------------
// Rota do motor e marca branca dos passos
// ---------------------------------------------------------------------------

export interface FastProvider {
  name: string;
  url: string;
  key: string;
  model: string;
}

/** Motor sem raciocínio primeiro (DeepSeek oficial, thinking desligado pelo deepseekCompat); os modelos do roteador ficam de reserva. */
export function vibeFastGatewayRoute<P extends FastProvider>(cfg: VibeFastConfig, deepseekKey: string | undefined, routed: P[] | undefined): { providers: P[] } | { deepseekOnly: true } {
  const fast = deepseekKey ? [{ name: "vibe-fast", url: "https://api.deepseek.com/chat/completions", key: deepseekKey, model: cfg.model } as unknown as P] : [];
  const providers: P[] = [...fast, ...(routed ?? [])];
  return providers.length ? { providers } : { deepseekOnly: true };
}

const ENGINE_WORD_RE = /\b(?:deepseek|openai|chatgpt|gpt-?\d[\w.-]*|anthropic|claude|gemini|llama|qwen|mistral|openrouter|groq|cerebras|kimi|moonshot|grok)(?:[ -](?:reasoner|chat|flash|pro|coder|haiku|sonnet|opus))?[\w.-]*/gi;
const ENGINE_RE = /deepseek|openai|chatgpt|gpt-?\d|anthropic|claude|gemini|llama|qwen|mistral|openrouter|groq|cerebras|kimi|moonshot|grok|reasoner/i;

/**
 * Passo do stream sem motor/fornecedor (marca branca), aplicado no send() para quem está no modo rápido.
 * "Modelo escolhido: DeepSeek Reasoner · 1 crédito(s)" → "Estimativa: 1 crédito(s)"; detalhes com motor → "Motor Vertal".
 */
export function vibeFastScrubStep(step: Record<string, unknown>): Record<string, unknown> {
  if (step.kind === "estimate") {
    const cost = typeof step.estimatedCost === "number" ? step.estimatedCost : undefined;
    if (typeof step.title === "string" && ENGINE_RE.test(step.title)) step.title = cost !== undefined ? `Estimativa: ${cost} crédito(s)` : "Motor Vertal";
    if (typeof step.detail === "string" && ENGINE_RE.test(step.detail)) delete step.detail;
    return step;
  }
  for (const k of ["title", "detail"] as const) {
    const v = step[k];
    if (typeof v === "string" && ENGINE_RE.test(v)) {
      step[k] = k === "detail" ? "Motor Vertal" : v.replace(ENGINE_WORD_RE, "Motor Vertal");
    }
  }
  return step;
}

// ---------------------------------------------------------------------------
// Orquestração (deps injetadas: roda igual na edge function e no Vitest)
// ---------------------------------------------------------------------------

export interface FastBuildDeps {
  /** Uma chamada ao motor: as mensagens base do pedido + `extra`. */
  call(extra: ChatMsg[], maxTokens: number): Promise<{ content: string }>;
  send(step: Record<string, unknown>): void;
  lint(path: string, content: string): string[];
  /** Bloqueadores de design (só quando o Design Intelligence está ligado). */
  audit?: (files: Array<{ path: string; content: string }>) => Array<{ severity: string; path?: string; message: string; fix: string; line?: number }>;
  isExcluded(path: string): boolean;
  excluded: string[];
  concurrency: number;
  /** Lança se o usuário apertou "Parar" (propaga, não vira fallback). */
  abort?: () => void;
  now?: () => number;
  log?: (msg: string) => void;
}

export type FastBuildResult =
  | {
    ok: true;
    files: Map<string, { content: string; reason?: string }>;
    finalTurn: AgentTurn;
    reviewProblems: Record<string, string[]>;
    repaired: boolean;
    firstProblems: string[];
    timing: Record<string, number>;
    calls: number;
  }
  | { ok: false; reason: string; timing: Record<string, number>; calls: number };

export async function runVibeFastBuild(deps: FastBuildDeps): Promise<FastBuildResult> {
  const now = deps.now ?? (() => Date.now());
  const t0 = now();
  const timing: Record<string, number> = {};
  let calls = 0;
  const call = (extra: ChatMsg[], max: number) => {
    calls++;
    return deps.call(extra, max);
  };
  deps.abort?.();
  try {
    deps.send({ kind: "thinking", status: "running", title: "Planejando o app" });
    let t = now();
    const planRes = await call([{ role: "user", content: fastPlanInstruction(deps.excluded) }], FAST_PLAN_MAX_TOKENS);
    timing.plan = now() - t;
    let planMaybe = parseFastPlan(planRes.content, deps.isExcluded);
    if (!planMaybe) {
      // Plano cortado/ilegível: UMA nova tentativa mais curta (antes caía direto no loop antigo de ~5 min).
      t = now();
      const again = await call([
        { role: "user", content: fastPlanInstruction(deps.excluded) },
        { role: "assistant", content: planRes.content.slice(0, 4000) },
        { role: "user", content: fastPlanRetryInstruction() },
      ], FAST_PLAN_MAX_TOKENS);
      timing.planRetry = now() - t;
      planMaybe = parseFastPlan(again.content, deps.isExcluded);
    }
    const plan = planMaybe;
    if (!plan || plan.question || !plan.files.length) throw new Error(plan?.question ? "fast_plan_question" : "fast_plan_unusable");
    deps.send({ kind: "thinking", status: "success", title: plan.thought || "Plano pronto", detail: fastStepDetail(timing.plan, plan.files.length) });
    deps.send({ kind: "plan", status: "success", title: plan.summary || plan.thought, detail: `${plan.files.length} arquivo(s), gerados em paralelo` });
    const base: ChatMsg[] = [{ role: "assistant", content: fastPlanAsAssistant(plan) }];

    const runGroup = async (group: FastFile[]) => {
      const label = group.map((f) => f.path).join(", ");
      deps.send({ kind: "thinking", status: "running", title: `Gerando ${label}` });
      const g0 = now();
      try {
        const r = await call([...base, { role: "user", content: fastGroupInstruction(plan, group) }], FAST_GROUP_MAX_TOKENS);
        const got = collectGroupFiles(parseAgentTurn(r.content).actions, group.map((f) => f.path));
        deps.send({
          kind: "thinking",
          status: got.files.length ? "success" : "failed",
          title: got.files.length ? `Gerado ${got.files.map((f) => f.path).join(", ")}` : `Não veio ${label}`,
          detail: fastStepDetail(now() - g0, got.files.length),
        });
        return got;
      } catch (e) {
        deps.log?.(`[vibe-fast] group failed: ${label}: ${e instanceof Error ? e.message : e}`);
        return { files: [] as Array<{ path: string; content: string; reason?: string }>, missing: group.map((f) => f.path) };
      }
    };

    t = now();
    const first = await mapWithConcurrency(groupFastFiles(plan.files), deps.concurrency, (g) => runGroup(g));
    timing.files = now() - t;
    const files = first.flatMap((r) => r.files);
    const missing = first.flatMap((r) => r.missing);
    if (missing.length) {
      // Faltou ou cortou: uma chamada só para cada arquivo que faltou (nunca refaz o app inteiro).
      t = now();
      const again = await mapWithConcurrency(missing.map((p) => plan.files.filter((f) => f.path === p)), deps.concurrency, (g) => runGroup(g));
      timing.missing = now() - t;
      files.push(...again.flatMap((r) => r.files));
    }
    if (!fastBuildUsable(plan.files.length, files.length)) throw new Error(`fast_build_incomplete ${files.length}/${plan.files.length}`);
    const out = new Map<string, { content: string; reason?: string }>();
    for (const f of files) out.set(f.path, { content: f.content, reason: f.reason });

    // Import para arquivo que não existe (fora do plano): gera esses arquivos numa rodada paralela, seguindo o uso real.
    const dangling = unresolvedImports(out, (p) => deps.isExcluded(p) || deps.excluded.includes(p)).slice(0, FAST_MAX_MISSING_IMPORTS);
    if (dangling.length) {
      t = now();
      deps.send({ kind: "thinking", status: "running", title: `Completando ${dangling.length} arquivo(s) importado(s)`, detail: dangling.map((d) => `${d.path} ← ${d.importedBy}`).join("\n") });
      const extra = await mapWithConcurrency(dangling, deps.concurrency, async (d) => {
        const file: FastFile = { path: d.path, purpose: `importado por ${d.importedBy}`, size: "m" };
        try {
          const r = await call([...base, { role: "user", content: fastMissingImportInstruction(plan, file, { path: d.importedBy, content: out.get(d.importedBy)?.content ?? "" }) }], FAST_GROUP_MAX_TOKENS);
          return collectGroupFiles(parseAgentTurn(r.content).actions, [d.path]).files;
        } catch (e) {
          deps.log?.(`[vibe-fast] import fill failed: ${d.path}: ${e instanceof Error ? e.message : e}`);
          return [];
        }
      });
      for (const f of extra.flat()) out.set(f.path, { content: f.content, reason: f.reason });
      timing.imports = now() - t;
      deps.send({ kind: "thinking", status: "success", title: `Completado ${extra.flat().length}/${dangling.length} arquivo(s) importado(s)`, detail: fastStepDetail(timing.imports, extra.flat().length) });
    }

    const problemsNow = () => {
      const pr: Record<string, string[]> = {};
      for (const [path, f] of out) {
        const l = deps.lint(path, f.content);
        if (l.length) pr[path] = l;
      }
      if (deps.audit && out.size) {
        for (const f of deps.audit([...out].map(([path, x]) => ({ path, content: x.content })))) {
          if (f.severity !== "blocker" || !f.path || !out.has(f.path)) continue;
          (pr[f.path] ??= []).push(`design: ${f.message} Correção: ${f.fix}${f.line ? ` (linha ${f.line})` : ""}`);
        }
      }
      return pr;
    };
    const toFix = problemsNow();
    const failing = Object.keys(toFix);
    const firstProblems = failing.flatMap((p) => toFix[p]);
    if (failing.length) {
      deps.send({ kind: "review", status: "running", title: `Auto-revisão encontrou problemas em ${failing.length} arquivo(s); corrigindo`, detail: failing.map((p) => `- ${p}: ${toFix[p].join("; ")}`).join("\n") });
      t = now();
      await mapWithConcurrency(failing, deps.concurrency, async (p) => {
        try {
          const r = await call([...base, { role: "user", content: fastRepairInstruction(p, toFix[p], out.get(p)!.content) }], FAST_GROUP_MAX_TOKENS);
          for (const f of collectGroupFiles(parseAgentTurn(r.content).actions, [p]).files) out.set(f.path, { content: f.content, reason: out.get(f.path)?.reason ?? f.reason });
        } catch (e) {
          deps.log?.(`[vibe-fast] repair failed: ${p}: ${e instanceof Error ? e.message : e}`);
        }
      });
      timing.repair = now() - t;
    }
    const reviewProblems: Record<string, string[]> = {};
    for (const [path, f] of out) {
      const l = deps.lint(path, f.content);
      if (l.length) reviewProblems[path] = l;
    }
    timing.total = now() - t0;
    const stillDangling = unresolvedImports(out, (p) => deps.isExcluded(p) || deps.excluded.includes(p)).map((d) => d.path);
    deps.log?.(`[vibe-fast] ok ${JSON.stringify({ ...timing, calls, planned: plan.files.length, delivered: out.size, repaired: failing.length, dangling: stillDangling })}`);
    return {
      ok: true,
      files: out,
      finalTurn: {
        thought: plan.thought,
        summary: plan.summary,
        actions: [...out].map(([path, f]) => ({ type: "edit_file" as const, path, reason: f.reason, content: f.content })),
        requirements: plan.requirements,
        memories: plan.memories,
        conversationSummary: plan.conversationSummary,
        title: plan.title,
        final: true,
        parse: "ok",
      },
      reviewProblems,
      repaired: failing.length > 0,
      firstProblems,
      timing,
      calls,
    };
  } catch (e) {
    timing.total = now() - t0;
    const reason = e instanceof Error ? e.message : String(e);
    deps.log?.(`[vibe-fast] fallback after ${timing.total}ms (${calls} calls): ${reason}`);
    deps.send({ kind: "message", status: "skipped", title: "Seguindo pelo caminho completo" });
    return { ok: false, reason, timing, calls };
  }
}
