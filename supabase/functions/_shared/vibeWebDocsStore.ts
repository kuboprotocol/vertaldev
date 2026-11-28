// Vibe Code: busca de documentação na web (parte com rede, Deno).
//
// Reaproveita o caminho grátis do Vertal Chat: busca na página HTML do DuckDuckGo lida
// pelo Jina Reader e leitura das páginas também pelo Jina Reader (funções puras de
// chatWeb.ts). Não usa Firecrawl (sem gasto de créditos) e não toca no motor do chat.
//
// Flag desligada (padrão) ou usuário fora da allowlist → devolve vazio SEM rede e SEM
// passos no chat: o Vibe Code fica idêntico ao comportamento atual.
// Qualquer falha ou demora → fallback silencioso (passo "skipped", geração segue normal).

import { validatePublicUrl } from "./security.ts";
import { ddgHtmlUrl, jinaReaderUrl, normalizeWebUrl, parseDdgMarkdown, parseJinaReader, type WebPage, type WebResult } from "./chatWeb.ts";
import {
  buildDocQueries,
  detectDocTopics,
  formatDocsBlock,
  formatDocSources,
  loadVibeWebChargeConfig,
  loadVibeWebConfig,
  pickDocPages,
  vibeWebChargedTitle,
  vibeWebChargeKeys,
  vibeWebHasBalance,
  vibeWebLowBalanceDetail,
  vibeWebUseful,
  type VibeWebChargeConfig,
  VIBE_WEB_DONE_TITLE,
  VIBE_WEB_LIMITS,
  VIBE_WEB_STEP_TITLE,
  vibeWebAllowed,
} from "./vibeWebDocs.ts";

type Env = Record<string, string | undefined>;
type Step =
  | { kind: "thinking"; status: "running" | "success" | "skipped"; title: string; detail?: string }
  | { kind: "credits"; status: "success"; title: string; creditsCharged: number; balanceAfter?: number };

export interface VibeWebDocsResult {
  block: string;
  sources: Array<{ title: string; url: string }>;
  /** Só com a cobrança ligada: créditos debitados neste pedido (0 = replay/sem cobrança). */
  creditsCharged?: number;
}

const EMPTY: VibeWebDocsResult = { block: "", sources: [] };

/** Jina Reader (sem chave; JINA_API_KEY opcional dá limite maior). Null em qualquer falha. */
async function jina(url: string, timeoutMs: number, env: Env): Promise<unknown | null> {
  try {
    const headers: Record<string, string> = { Accept: "application/json", "X-Return-Format": "markdown" };
    const key = (env.JINA_API_KEY ?? "").trim();
    if (key) headers.Authorization = `Bearer ${key}`;
    const res = await fetch(jinaReaderUrl(url), { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Só URLs públicas (sem IP interno, sem credenciais) e fora do próprio Supabase. */
function safeTarget(raw: unknown, env: Env): string | null {
  const url = normalizeWebUrl(raw);
  if (!url) return null;
  try {
    const target = validatePublicUrl(url);
    const ownHost = new URL(env.SUPABASE_URL ?? "https://invalid.local").host;
    if (target.host === ownHost || /(^|\.)supabase\.(co|in)$/i.test(target.hostname)) return null;
    return target.toString();
  } catch {
    return null;
  }
}

function whenNow(): string {
  try {
    return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "long", timeStyle: "short" }).format(new Date()) + " (America/Sao_Paulo)";
  } catch {
    return new Date().toISOString();
  }
}

async function searchDocs(query: string, env: Env): Promise<WebResult[]> {
  const raw = await jina(ddgHtmlUrl(query, null, "us-en"), VIBE_WEB_LIMITS.searchTimeoutMs, env);
  const data = raw && typeof raw === "object" ? (raw as Record<string, unknown>).data : null;
  const content = data && typeof data === "object" ? (data as Record<string, unknown>).content : null;
  return typeof content === "string" && content ? parseDdgMarkdown(content, VIBE_WEB_LIMITS.resultsPerQuery) : [];
}

type Gathered = VibeWebDocsResult & { useful: boolean };

async function gather(prompt: string, topics: string[], env: Env): Promise<Gathered> {
  const queries = buildDocQueries(topics);
  const perQuery = await Promise.all(queries.map(async (q, i) => ({ topic: topics[i], results: await searchDocs(q, env) })));
  const picks = pickDocPages(perQuery);
  const pages = (await Promise.all(picks.map(async ({ result }) => {
    const target = safeTarget(result.url, env);
    if (!target) return null;
    return parseJinaReader(await jina(target, VIBE_WEB_LIMITS.readTimeoutMs, env), target, VIBE_WEB_LIMITS.perPageChars);
  }))).filter((p): p is WebPage => !!p);
  const block = formatDocsBlock(pages, whenNow());
  return block ? { block, sources: pages.map((p) => ({ title: p.title, url: p.url })), useful: vibeWebUseful(pages) } : { ...EMPTY, useful: false };
}

// ---------------------------------------------------------------------------
// Cobrança (mesmo débito atômico do Vibe Code: RPC execute_atomic_credit_deduction)
// ---------------------------------------------------------------------------

function restBase(env: Env): { url: string; headers: Record<string, string> } | null {
  const url = (env.SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const key = (env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!url || !key) return null;
  return { url, headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" } };
}

/** Saldo atual (edits_limit − edits_used da assinatura ativa). Null em qualquer falha. */
async function creditBalance(env: Env, userId: string): Promise<number | null> {
  const rest = restBase(env);
  if (!rest) return null;
  try {
    const res = await fetch(`${rest.url}/rest/v1/subscriptions?select=edits_limit,edits_used&user_id=eq.${encodeURIComponent(userId)}&is_active=eq.true&limit=1`, { headers: rest.headers, signal: AbortSignal.timeout(3_000) });
    if (!res.ok) return null;
    const rows = await res.json();
    const r = Array.isArray(rows) ? rows[0] : null;
    if (!r) return null;
    const bal = Number(r.edits_limit) - Number(r.edits_used);
    return Number.isFinite(bal) ? bal : null;
  } catch {
    return null;
  }
}

/** Já existe débito deste pedido (janela atual ou anterior)? Null se não deu para saber. */
async function alreadyCharged(env: Env, userId: string, keys: string[]): Promise<boolean | null> {
  const rest = restBase(env);
  if (!rest) return null;
  try {
    const list = keys.map((k) => `"${k}"`).join(",");
    const res = await fetch(`${rest.url}/rest/v1/credit_transactions?select=id&user_id=eq.${encodeURIComponent(userId)}&idempotency_key=in.(${encodeURIComponent(list)})&limit=1`, { headers: rest.headers, signal: AbortSignal.timeout(3_000) });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows.length > 0;
  } catch {
    return null;
  }
}

type Debit = { ok: true; replayed: boolean; balanceAfter?: number } | { ok: false; reason: "insufficient" | "error" };

async function debit(env: Env, userId: string, cfg: VibeWebChargeConfig, key: string, metadata: Record<string, unknown>): Promise<Debit> {
  const rest = restBase(env);
  if (!rest) return { ok: false, reason: "error" };
  try {
    const res = await fetch(`${rest.url}/rest/v1/rpc/execute_atomic_credit_deduction`, {
      method: "POST",
      headers: rest.headers,
      body: JSON.stringify({
        _user_id: userId,
        _amount: cfg.credits,
        _reason: "vibe_code_agent:web_search",
        _category: "vibe_code_agent",
        _metadata: { feature: "vibe_web_search", ...metadata },
        _idempotency_key: key,
      }),
      signal: AbortSignal.timeout(5_000),
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, reason: /insufficient_credits/.test(text) ? "insufficient" : "error" };
    const data = JSON.parse(text) as { success?: boolean; replayed?: boolean; balance_after?: number };
    if (!data || data.success !== true) return { ok: false, reason: "error" };
    return { ok: true, replayed: data.replayed === true, balanceAfter: typeof data.balance_after === "number" ? data.balance_after : undefined };
  } catch {
    return { ok: false, reason: "error" };
  }
}

/**
 * Antes de gerar código: se a flag está ligada para o usuário e o pedido cita API/biblioteca/serviço,
 * pesquisa a documentação e devolve o bloco de DADOS para o prompt. Nunca lança.
 */
export async function vibeWebDocsForRequest(
  env: Env,
  input: { userId: string | null | undefined; prompt: string; send?: (step: Step) => void },
): Promise<VibeWebDocsResult> {
  try {
    if (!vibeWebAllowed(loadVibeWebConfig(env), input.userId)) return EMPTY;
    const topics = detectDocTopics(input.prompt);
    if (!topics.length) return EMPTY;
    const userId = String(input.userId);

    // Cobrança ligada: confere o saldo ANTES de buscar (saldo curto = pula a busca, sem bloquear o pedido).
    const charge = loadVibeWebChargeConfig(env);
    let keys: { current: string; previous: string } | null = null;
    let priorCharge = false;
    if (charge.enabled) {
      keys = await vibeWebChargeKeys(userId, input.prompt);
      priorCharge = (await alreadyCharged(env, userId, [keys.current, keys.previous])) === true;
      if (!priorCharge && !vibeWebHasBalance(await creditBalance(env, userId), charge)) {
        input.send?.({ kind: "thinking", status: "skipped", title: VIBE_WEB_STEP_TITLE, detail: vibeWebLowBalanceDetail(charge) });
        return EMPTY;
      }
    }

    input.send?.({ kind: "thinking", status: "running", title: VIBE_WEB_STEP_TITLE, detail: topics.join(", ") });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<Gathered>((resolve) => {
      timer = setTimeout(() => resolve({ ...EMPTY, useful: false }), VIBE_WEB_LIMITS.totalBudgetMs);
    });
    const result = await Promise.race([gather(input.prompt, topics, env).catch(() => ({ ...EMPTY, useful: false })), timeout]);
    if (timer) clearTimeout(timer);
    if (!result.block) {
      // Falha, timeout ou nada encontrado: nunca cobra.
      input.send?.({ kind: "thinking", status: "skipped", title: VIBE_WEB_STEP_TITLE, detail: "Seguindo sem documentação externa." });
      return EMPTY;
    }
    const out: VibeWebDocsResult = { block: result.block, sources: result.sources };
    const detail = formatDocSources(result.sources);

    if (!charge.enabled || !keys) {
      input.send?.({ kind: "thinking", status: "success", title: VIBE_WEB_DONE_TITLE, detail });
      return out;
    }
    if (!result.useful) {
      // Achou pouco texto: usa como referência, mas não cobra.
      input.send?.({ kind: "thinking", status: "success", title: VIBE_WEB_DONE_TITLE, detail: `${detail}\nSem cobrança (pouca documentação encontrada).` });
      return { ...out, creditsCharged: 0 };
    }
    // Retry do mesmo pedido (já cobrado nesta janela ou na anterior): não cobra de novo.
    // Na corrida entre dois retries simultâneos, o próprio RPC devolve replayed pela mesma chave.
    const paid: Debit = priorCharge ? { ok: true, replayed: true } : await debit(env, userId, charge, keys.current, { topics, pages: result.sources.length });
    if (!paid.ok) {
      const why = paid.reason === "insufficient" ? vibeWebLowBalanceDetail(charge) : "Seguindo sem documentação externa.";
      input.send?.({ kind: "thinking", status: "skipped", title: VIBE_WEB_STEP_TITLE, detail: why });
      return EMPTY;
    }
    input.send?.({ kind: "thinking", status: "success", title: vibeWebChargedTitle(charge.credits, paid.replayed), detail });
    if (!paid.replayed) {
      input.send?.({ kind: "credits", status: "success", title: `-${charge.credits} créditos`, creditsCharged: charge.credits, balanceAfter: paid.balanceAfter });
    }
    return { ...out, creditsCharged: paid.replayed ? 0 : charge.credits };
  } catch {
    return EMPTY;
  }
}
