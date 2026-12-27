// BG_TASKS · tarefas que continuam no servidor quando a pessoa sai da tela (pedido do Laércio, 26/12/2026:
// "quando a gente voltar, o chat ou o Vibe Code esteja continuando fazendo aquilo que a gente pediu").
// Ver docs/TAREFAS-EM-SEGUNDO-PLANO.md.
//
// Antes: o laço do Vertal Chat (pergunta ao modelo → ações → nova rodada) rodava dentro do navegador. Saiu da tela,
// trocou de conversa ou o celular pôs o app em segundo plano → o laço parava e era preciso escrever "continue".
// No Vibe Code, a queda da conexão (sair da tela) era tratada como "Parar": o servidor saía sem terminar.
//
// Agora, com a flag ligada para a conta:
// - Vertal Chat: ao sair (tela escondida, outra conversa, outra página), o navegador entrega o estado do pedido ao
//   servidor, que segue as rodadas sozinho. Ferramentas que só leem (busca, leitura de página, memória, clima de uma
//   cidade, e-book por páginas) rodam no servidor. As que precisam do aparelho (painéis, aprovações, navegador,
//   pagamentos…) esperam a pessoa voltar: o servidor avisa por push "preciso de você".
// - Vibe Code: sair da tela não é mais "Parar". O pedido termina no servidor e grava; "Parar" vira um pedido explícito.
// - Push (WEB_PUSH, tipo "Tarefas do Vertal Chat"): terminou, falhou ou precisa de você.
//
// Flags (tabela public.vertal_flags ou chave do Supabase; a chave vence):
//   VERTAL_BG_TASKS            "on" liga; qualquer outra coisa (ou vazio) = desligado para todos
//   VERTAL_BG_TASKS_USER_IDS   lista de uuids separados por vírgula; "*" = todos; vazio = ninguém
// Puro (sem Deno/DOM/rede): roda na edge function, no navegador e no Vitest.
import type { AgentAction, ToolResult } from "../chatAgent.ts";
import { budgetToolResults } from "../chatOrchestrator.ts";
import { newLoopState, recordStep, loopNudgeSummary, loopStopSummary, type LoopState, type LongRunLang } from "../agentLongRun.ts";

export type Env = (k: string) => string | undefined;

export const BG_TASKS_TABLE = "agent_runs";

export const BG_LIMITS = {
  /** Ações executadas por tarefa no servidor (o teto do LONG_RUN no navegador é 2000; aqui fica menor). */
  maxSteps: 300,
  /** Chamadas ao modelo por tarefa no servidor. */
  maxCalls: 340,
  /** Uma tarefa no servidor vive no máximo 3 h (depois: para e avisa). */
  maxAgeMs: 3 * 60 * 60 * 1000,
  /** Lease de um passo (segundos): passo travado libera sozinho depois disso. */
  leaseSeconds: 420,
  /** Espera entre consultas de um trabalho longo (e-book). */
  jobPollMs: 20_000,
  /** E-book por páginas: o servidor espera até 50 min. */
  jobMaxWaitMs: 50 * 60 * 1000,
  /** Limite por minuto do chat: espera e tenta de novo até 5 vezes seguidas. */
  maxRateWaits: 5,
  rateWaitMs: 30_000,
  maxHistoryMessages: 60,
  maxHistoryChars: 120_000,
  maxMessageChars: 20_000,
  maxToolResults: 12,
  maxResultChars: 6_000,
  maxReplies: 40,
  maxReplyChars: 12_000,
  maxPending: 8,
  maxProgress: 12,
  maxRequestChars: 4_000,
  /** Vibe Code "Executar todas": tarefas seguidas no servidor quando a pessoa saiu. */
  vibeChainMax: 20,
} as const;

const FALSY = /^(|0|false|no|off|nao|não)$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function bgTasksFlagOn(env: Env): boolean {
  return !FALSY.test((env("VERTAL_BG_TASKS") ?? "").trim());
}

export function bgTasksAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId || !bgTasksFlagOn(env)) return false;
  const raw = (env("VERTAL_BG_TASKS_USER_IDS") ?? "").trim();
  if (!raw) return false;
  if (raw === "*") return true;
  return raw.split(/[\s,]+/).some((id) => UUID_RE.test(id) && id.toLowerCase() === userId.toLowerCase());
}

// ─── Ações: servidor ou aparelho ─────────────────────────────────────────────

export type ActionPlace = "server" | "device";

/**
 * Onde a ação roda numa tarefa do servidor. Só ferramentas que leem e não mostram nada na tela rodam no servidor;
 * o resto (painéis, aprovações, navegador, envios, pagamentos, apps) espera o aparelho.
 */
export function actionPlace(action: AgentAction): ActionPlace {
  const a = action as Record<string, unknown>;
  switch (a.tool) {
    case "web_search":
    case "web_read":
      return "server";
    case "memory":
      return a.op === "forget" ? "device" : "server"; // esquecer muda dados: fica com a pessoa olhando
    case "weather":
      return typeof a.place === "string" && a.place.trim() ? "server" : "device"; // sem cidade = GPS do aparelho
    case "ebook":
      return typeof a.pages === "number" && a.pages > 0 ? "server" : "device"; // só o e-book por páginas (servidor)
    default:
      return "device";
  }
}

/** Entrada do agent_op do creative-router para as ações de leitura. */
export function agentOpInput(action: AgentAction, timezone: string): Record<string, unknown> | null {
  const a = action as Record<string, unknown>;
  if (a.tool === "web_search") return { op: "web_search", query: String(a.query ?? "").trim(), max: a.max, timezone };
  if (a.tool === "web_read") return { op: "web_read", url: String(a.url ?? ""), timezone };
  if (a.tool === "memory" && a.op !== "forget") return { op: "memory_list" };
  return null;
}

/** Rótulo curto do passo (tela e aviso). */
export function bgActionLabel(action: AgentAction, lang: LongRunLang = "pt"): string {
  const a = action as Record<string, unknown>;
  const t = {
    pt: { web_search: "Buscando na web", web_read: "Lendo uma página", memory: "Consultando a memória", weather: "Consultando o clima", ebook: "Escrevendo o e-book", other: "Trabalhando" },
    en: { web_search: "Searching the web", web_read: "Reading a page", memory: "Checking memory", weather: "Checking the weather", ebook: "Writing the e-book", other: "Working" },
    es: { web_search: "Buscando en la web", web_read: "Leyendo una página", memory: "Consultando la memoria", weather: "Consultando el clima", ebook: "Escribiendo el e-book", other: "Trabajando" },
  }[lang];
  const key = String(a.tool) as keyof typeof t;
  return t[key] ?? t.other;
}

/** O que o aparelho precisa fazer (para o aviso e o cartão "preciso de você"). */
export function deviceNeedLabel(action: AgentAction, lang: LongRunLang = "pt"): string {
  const a = action as Record<string, unknown>;
  const tool = String(a.tool ?? "");
  const pt: Record<string, string> = {
    api_request: "aprovar uma chamada de API", browser_form: "revisar um formulário", navigator: "usar o navegador",
    gmail_send: "aprovar um e-mail", gmail_forward: "aprovar um e-mail", slack_send: "aprovar uma mensagem",
    channel_send: "aprovar uma mensagem", social: "aprovar um post", app: "ver o app sendo criado", vibe_code: "abrir o Vibe Code",
    open_panel: "abrir um painel", image: "ver a imagem", design: "ver o design", document: "ver o documento",
    spreadsheet: "ver a planilha", slides: "ver a apresentação", weather: "liberar a localização", memory: "confirmar o que esquecer",
    domain_buy: "aprovar a compra", agent_pay: "aprovar o pagamento", provision: "confirmar no Cofre",
  };
  const en: Record<string, string> = { api_request: "approve an API call", browser_form: "review a form", navigator: "use the browser", open_panel: "open a panel", domain_buy: "approve the purchase", agent_pay: "approve the payment" };
  const es: Record<string, string> = { api_request: "aprobar una llamada de API", browser_form: "revisar un formulario", navigator: "usar el navegador", open_panel: "abrir un panel", domain_buy: "aprobar la compra", agent_pay: "aprobar el pago" };
  const dict = lang === "en" ? en : lang === "es" ? es : pt;
  return dict[tool] ?? (lang === "en" ? "continue on this device" : lang === "es" ? "continuar en este aparato" : "continuar no aparelho");
}

// ─── Estado da tarefa do chat ────────────────────────────────────────────────

export interface ChatMsg { role: "user" | "assistant"; content: string }

export interface EbookJob { jobId: string; topic: string; pages: number; startedAt: number; label: string }

export interface ChatRunState {
  v: 1;
  request: string;
  lang: LongRunLang;
  timezone: string;
  history: ChatMsg[];
  replies: string[];
  toolResults: ToolResult[];
  /** Rodadas já feitas (0 = ainda não perguntou ao modelo nesta tarefa). */
  round: number;
  calls: number;
  rateWaits: number;
  forceFinal: boolean;
  loop: LoopState;
  maxSteps: number;
  /** Conexões do aparelho (só nomes/ids, nunca chaves) que o chat manda ao modelo. */
  connections: unknown;
  /** Artefatos que o servidor criou (e-book) e vão na mensagem final. */
  artifacts: Array<Record<string, unknown>>;
  job: EbookJob | null;
  startedAt: number;
}

const clip = (s: unknown, n: number): string => {
  const t = typeof s === "string" ? s : "";
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function cleanHistory(raw: unknown): ChatMsg[] {
  if (!Array.isArray(raw)) return [];
  const out: ChatMsg[] = [];
  for (const m of raw.slice(-BG_LIMITS.maxHistoryMessages)) {
    const r = m as Record<string, unknown>;
    if ((r?.role !== "user" && r?.role !== "assistant") || typeof r.content !== "string") continue;
    out.push({ role: r.role, content: clip(r.content, BG_LIMITS.maxMessageChars) });
  }
  // Corta do começo até caber.
  let total = out.reduce((n, m) => n + m.content.length, 0);
  while (out.length > 1 && total > BG_LIMITS.maxHistoryChars) total -= out.shift()!.content.length;
  return out;
}

function cleanResults(raw: unknown): ToolResult[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-BG_LIMITS.maxToolResults).flatMap((r) => {
    const x = r as Record<string, unknown>;
    if (typeof x?.tool !== "string") return [];
    return [{ tool: clip(x.tool, 60), ok: x.ok !== false, summary: clip(x.summary, BG_LIMITS.maxResultChars) } as ToolResult];
  });
}

function cleanReplies(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((r): r is string => typeof r === "string" && r.trim().length > 0).slice(-BG_LIMITS.maxReplies).map((r) => clip(r, BG_LIMITS.maxReplyChars));
}

export const LANGS: readonly LongRunLang[] = ["pt", "en", "es"];

export type HandoffResult = { ok: true; conversationId: string; title: string; state: ChatRunState } | { ok: false; error: string };

/**
 * Valida o que o navegador entregou ao sair da tela. Só texto do pedido, histórico, respostas e resultados das
 * ferramentas (já resumidos). Nada de chave, token ou arquivo.
 */
export function parseChatHandoff(raw: unknown, now: number): HandoffResult {
  const b = (raw ?? {}) as Record<string, unknown>;
  const conversationId = typeof b.conversationId === "string" ? b.conversationId.trim() : "";
  if (!UUID_RE.test(conversationId)) return { ok: false, error: "invalid_conversation" };
  const request = clip(b.request, BG_LIMITS.maxRequestChars).trim();
  if (!request) return { ok: false, error: "invalid_request" };
  const history = cleanHistory(b.history);
  if (!history.length) return { ok: false, error: "invalid_history" };
  const lang = LANGS.includes(b.lang as LongRunLang) ? (b.lang as LongRunLang) : "pt";
  const timezone = typeof b.timezone === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(b.timezone) ? b.timezone : "America/Sao_Paulo";
  const steps = Math.max(0, Math.min(Number(b.steps) || 0, 2000));
  const round = Math.max(0, Math.min(Number(b.round) || 0, 2000));
  const replies = cleanReplies(b.replies);
  const toolResults = cleanResults(b.toolResults);
  const inFlight = Array.isArray(b.inFlight) ? (b.inFlight as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 6).map((x) => clip(x, 120)) : [];
  if (inFlight.length) {
    // Ações que estavam rodando no aparelho quando a pessoa saiu: podem ter terminado. O modelo confere antes de repetir.
    toolResults.push({
      tool: "vertal_handoff",
      ok: false,
      summary: `A pessoa saiu da tela enquanto estas ações rodavam no aparelho e o resultado não chegou: ${inFlight.join("; ")}. Elas podem ter terminado. Não repita algo que cobra ou cria de novo sem necessidade; se for preciso, diga o que ficou pendente.`,
    });
  }
  const loop = { ...newLoopState(), steps };
  const state: ChatRunState = {
    v: 1, request, lang, timezone, history, replies, toolResults: toolResults.slice(-BG_LIMITS.maxToolResults),
    round: round > 0 || replies.length > 0 || toolResults.length > 0 ? Math.max(1, round) : 0,
    calls: 0, rateWaits: 0, forceFinal: false, loop,
    maxSteps: Math.max(20, Math.min(Number(b.maxSteps) || BG_LIMITS.maxSteps, BG_LIMITS.maxSteps)),
    connections: sanitizeConnections(b.connections),
    artifacts: [], job: null, startedAt: now,
  };
  return { ok: true, conversationId, title: clip(request.replace(/\s+/g, " "), 80), state };
}

/** Conexões do aparelho: só o que o modelo já recebe hoje (nomes/estado). Corta chaves suspeitas por segurança. */
export function sanitizeConnections(raw: unknown): unknown {
  if (!Array.isArray(raw)) return undefined;
  try {
    const text = JSON.stringify(raw, (k, v) => (/(key|token|secret|password|senha)/i.test(k) ? undefined : v));
    if (!text || text.length > 8_000) return undefined;
    const list = (JSON.parse(text) as unknown[]).filter((x) => x && typeof x === "object" && !Array.isArray(x)).slice(0, 20);
    return list.length ? list : undefined;
  } catch {
    return undefined;
  }
}

/** Mensagens da próxima rodada (igual ao navegador: depois da 1ª, as respostas entram como fala do assistente). */
export function roundMessages(state: ChatRunState): ChatMsg[] {
  if (state.round === 0) return state.history;
  const replies = state.replies.slice(-8);
  return [...state.history, { role: "assistant", content: replies.join("\n\n") || "(executando ferramentas)" }];
}

/** Corpo da chamada ao cérebro do chat (creative-router agent_chat), como o navegador manda. */
export function brainBody(state: ChatRunState, conversationId: string, final: boolean): Record<string, unknown> {
  const results = state.round === 0 ? [] : budgetToolResults(state.toolResults, { max: BG_LIMITS.maxToolResults, perResultMax: BG_LIMITS.maxResultChars });
  return {
    tool: "agent_chat",
    messages: roundMessages(state),
    agent: {
      ...(results.length ? { tool_results: results } : {}),
      ...(final ? { final: true } : {}),
      auto_continue: true,
      long_run: true,
      context: {
        timezone: state.timezone,
        ...(state.connections ? { connections: state.connections } : {}),
        conversation_id: conversationId,
      },
    },
  };
}

/** A próxima rodada é a última (só responde, sem ações)? */
export function isFinalRound(state: ChatRunState): boolean {
  return state.forceFinal || state.loop.steps >= state.maxSteps || state.calls >= BG_LIMITS.maxCalls - 1;
}

export interface BrainTurn { reply: string; actions: AgentAction[] }

export function parseBrainTurn(raw: unknown): BrainTurn | null {
  const d = (raw ?? {}) as Record<string, unknown>;
  if (typeof d.reply !== "string" || !Array.isArray(d.actions)) return null;
  const actions = (d.actions as unknown[]).filter((a): a is AgentAction => !!a && typeof (a as { tool?: unknown }).tool === "string");
  return { reply: d.reply, actions };
}

export type TurnPlan =
  | { kind: "finish" }
  | { kind: "execute"; server: AgentAction[]; device: AgentAction[] };

/** Depois da resposta do modelo: termina ou executa (servidor primeiro; o que é do aparelho espera). */
export function planAfterTurn(state: ChatRunState, turn: BrainTurn, wasFinal: boolean): TurnPlan {
  const actions = turn.actions.filter((a) => (a as { tool: string }).tool !== "plan");
  if (!actions.length || wasFinal) return { kind: "finish" };
  const server: AgentAction[] = [];
  const device: AgentAction[] = [];
  for (const a of actions) (actionPlace(a) === "server" ? server : device).push(a);
  return { kind: "execute", server, device: device.slice(0, BG_LIMITS.maxPending) };
}

/** Grava os resultados de uma rodada no estado, com o detector de laço do LONG_RUN. */
export function applyResults(state: ChatRunState, actions: AgentAction[], results: ToolResult[]): ChatRunState {
  let loop = state.loop;
  let forceFinal = state.forceFinal;
  let toolResults = [...state.toolResults, ...results];
  for (let i = 0; i < results.length; i++) {
    const ok = results[i].ok !== false;
    const rec = recordStep(loop, (actions[i] ?? { tool: results[i].tool }) as unknown as Record<string, unknown>, ok);
    loop = rec.state;
    if (rec.verdict === "nudge") toolResults.push({ tool: "vertal_loop_guard", ok: false, summary: loopNudgeSummary(String(results[i].tool), rec.repeats, state.lang) });
    if (rec.verdict === "stop" && !forceFinal) {
      forceFinal = true;
      toolResults.push({ tool: "vertal_loop_guard", ok: false, summary: loopStopSummary(rec.state.stopReason, rec.state.steps, state.lang) });
    }
  }
  if (loop.steps >= state.maxSteps && !forceFinal) {
    forceFinal = true;
    toolResults.push({ tool: "vertal_loop_guard", ok: false, summary: loopStopSummary("budget", loop.steps, state.lang) });
  }
  toolResults = toolResults.slice(-BG_LIMITS.maxToolResults);
  return { ...state, loop, forceFinal, toolResults };
}

/** Texto final da tarefa (o que o modelo respondeu nas rodadas). */
export function finalText(state: ChatRunState): string {
  const text = state.replies.join("\n\n").trim();
  if (text) return text;
  if (state.artifacts.length) return state.lang === "en" ? "Done." : state.lang === "es" ? "Listo." : "Pronto.";
  return state.lang === "en" ? "I couldn't finish this one." : state.lang === "es" ? "No pude terminarlo." : "Não consegui concluir.";
}

export function tooOld(state: ChatRunState, now: number): boolean {
  return now - state.startedAt > BG_LIMITS.maxAgeMs;
}

export function pushProgress(progress: unknown, line: string): string[] {
  const list = Array.isArray(progress) ? progress.filter((x): x is string => typeof x === "string") : [];
  const l = clip(line.split("\n")[0], 140);
  return l ? [...list, l].slice(-BG_LIMITS.maxProgress) : list.slice(-BG_LIMITS.maxProgress);
}

// ─── Mensagem gravada (mesmo formato de src/lib/chatAgent/artifacts.ts encodeMessage) ─────────────────

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function encodeChatMessage(text: string, artifacts: Array<Record<string, unknown>>, errors: string[] = []): string {
  if (!artifacts.length && !errors.length) return text;
  const payload = JSON.stringify({ v: 1, artifacts, panels: [], errors });
  return `${text}\n\n<!--vertal-chat:${toBase64(payload)}-->`;
}

// ─── Aviso por push ──────────────────────────────────────────────────────────

export type RunEvent = "done" | "needs_you" | "failed" | "stopped_limit";

export interface RunPush { kind: "chat_tasks"; title: string; body: string; url: string; tag: string }

/** Endereço que o aviso abre: a conversa certa. */
export function runUrl(surface: "chat" | "vibe", conversationId: string): string {
  const id = encodeURIComponent(conversationId);
  return surface === "vibe" ? `/vibe-code?conversation=${id}` : `/creative/chat?conversa=${id}`;
}

export function runPush(surface: "chat" | "vibe", event: RunEvent, input: { conversationId: string; title: string; need?: string; lang?: LongRunLang }): RunPush {
  const lang = input.lang ?? "pt";
  const where = surface === "vibe" ? "Vibe Code" : "Vertal Chat";
  const title = clip(input.title.replace(/\s+/g, " ").trim(), 80) || where;
  const T = {
    pt: { done: `${where}: pronto`, needs_you: `${where}: preciso de você`, failed: `${where}: não consegui terminar`, stopped_limit: `${where}: parei no limite` },
    en: { done: `${where}: done`, needs_you: `${where}: I need you`, failed: `${where}: couldn't finish`, stopped_limit: `${where}: stopped at the limit` },
    es: { done: `${where}: listo`, needs_you: `${where}: te necesito`, failed: `${where}: no pude terminar`, stopped_limit: `${where}: paré en el límite` },
  }[lang];
  const need = input.need ? (lang === "en" ? ` Open to ${input.need}.` : lang === "es" ? ` Abre para ${input.need}.` : ` Abra para ${input.need}.`) : "";
  const body = event === "needs_you" ? `${title}.${need}` : title;
  return { kind: "chat_tasks", title: T[event], body: clip(body, 200), url: runUrl(surface, input.conversationId), tag: `vertal-run-${input.conversationId.slice(0, 36)}` };
}

// ─── Vibe Code: "Executar todas" no servidor ─────────────────────────────────

/**
 * Depois de uma tarefa do plano: segue para a próxima no servidor? Só quando a pessoa saiu (a tela não está mais
 * recebendo), o pedido veio de "Executar todas", a tarefa deu certo e o plano diz para continuar.
 */
export function vibeChainNext(input: { clientGone: boolean; runAll: boolean; ok: boolean; continueNext: boolean; chain: number; stopRequested: boolean }): boolean {
  return input.clientGone && input.runAll && input.ok && input.continueNext && !input.stopRequested && input.chain < BG_LIMITS.vibeChainMax;
}
