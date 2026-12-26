// Agentes Vertal: tarefa longa até 2000 passos (pedido do Laércio 2026-12-20 01:52: "coloque o agente consiga fazer até
// 2000 passos e todos os nossos agentes também, Picucho, LOUCA e MABUX").
//
// Antes: Vertal Chat parava em 14 chamadas ao modelo por pedido (6 rodadas de ferramentas, até 5 ciclos extras só na
// allowlist do auto-continue), com 1 rodada de autocorreção. Agora, com a flag ligada, o laço segue até o agente
// terminar ou até o teto de passos, com:
// - detecção de laço: a mesma ação (ferramenta + argumentos) falhando 3 vezes → aviso "mude de abordagem";
//   5 vezes, ou 8 falhas seguidas de qualquer ação → para e diz claramente o que foi feito e o que falta;
// - créditos: cada rodada continua cobrando como hoje (mesma tabela, sem preço novo); saldo acabou → para e avisa;
// - Parar continua valendo a qualquer momento;
// - checkpoint: o progresso fica salvo no aparelho e o pedido pode ser retomado depois de um corte.
//
// Flags (segredo avulso ou chave dentro de VERTAL_GPU_CONFIG; o avulso vence):
//   VERTAL_AGENT_LONG_RUN_ENABLED   vazio = LIGADO; "false"/"off" = desligado para todos (kill switch → limites antigos)
//   VERTAL_AGENT_LONG_RUN_USER_IDS  vazio ou "*" = todos (pedido explícito dele: "todos os nossos agentes"); lista de uuids = só eles
//   VERTAL_AGENT_MAX_STEPS          passos (ações executadas) por pedido: padrão 2000, teto 2000, mínimo 20
// Puro (sem Deno/DOM/rede): roda na edge function, no navegador e no Vitest. Os apps Picucho, LOUCA e MABUX têm a
// mesma regra copiada no código deles (mesmos números e nomes de flag).

type Env = Record<string, string | undefined>;

export const LONG_RUN_LIMITS = {
  defaultSteps: 2000,
  maxSteps: 2000,
  minSteps: 20,
  /** Mesma ação falhando N vezes → aviso para mudar de abordagem. */
  sameFailNudge: 3,
  /** Mesma ação falhando N vezes → para. */
  sameFailStop: 5,
  /** Falhas seguidas (qualquer ação) → para. */
  failStreakStop: 8,
  /** Chamadas ao modelo além dos passos (plano, síntese, respostas sem ação). */
  extraCalls: 40,
  /** Respostas intermediárias que voltam ao modelo (as mais recentes): o contexto não cresce sem fim. */
  repliesKept: 8,
} as const;

const FALSY = /^(0|false|no|off|nao|não)$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FLAG_KEY = /^VERTAL_AGENT_(LONG_RUN_[A-Z_]+|MAX_STEPS)$/;

/** Puxa VERTAL_AGENT_* de dentro de VERTAL_GPU_CONFIG. O segredo avulso vence. */
export function longRunEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  try {
    const cfg = JSON.parse(raw);
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
    for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
      if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
      else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
    }
  } catch {
    // config inválida: fica o padrão
  }
  return out;
}

export interface LongRunConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  maxSteps: number;
}

export function clampSteps(n: unknown): number {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v) || v <= 0) return LONG_RUN_LIMITS.defaultSteps;
  return Math.max(LONG_RUN_LIMITS.minSteps, Math.min(v, LONG_RUN_LIMITS.maxSteps));
}

export function loadLongRunConfig(envIn: Env): LongRunConfig {
  const env = longRunEnvFrom(envIn ?? {});
  const flag = (env.VERTAL_AGENT_LONG_RUN_ENABLED ?? "").trim();
  const rawIds = (env.VERTAL_AGENT_LONG_RUN_USER_IDS ?? "").trim();
  const ids = rawIds.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    enabled: !FALSY.test(flag),
    allUsers: !rawIds || ids.includes("*"),
    userIds: ids.filter((s) => UUID_RE.test(s)),
    maxSteps: (env.VERTAL_AGENT_MAX_STEPS ?? "").trim() ? clampSteps(env.VERTAL_AGENT_MAX_STEPS) : LONG_RUN_LIMITS.defaultSteps,
  };
}

export function longRunAllowed(cfg: LongRunConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).toLowerCase());
}

/** O que o servidor devolve ao cliente que pediu tarefa longa (`long_run: true`). */
export interface AgentBudget {
  max_steps: number;
  max_calls: number;
}

export function agentBudgetFor(cfg: LongRunConfig): AgentBudget {
  return { max_steps: cfg.maxSteps, max_calls: cfg.maxSteps + LONG_RUN_LIMITS.extraCalls };
}

/** Lê o orçamento que veio do servidor (valores fora da faixa viram a faixa). null = sem tarefa longa. */
export function parseAgentBudget(raw: unknown): AgentBudget | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const steps = clampSteps(b.max_steps);
  const calls = Math.floor(Number(b.max_calls));
  return { max_steps: steps, max_calls: Number.isFinite(calls) && calls > 0 ? Math.min(calls, steps + LONG_RUN_LIMITS.extraCalls) : steps + LONG_RUN_LIMITS.extraCalls };
}

// ---------------------------------------------------------------------------
// Detecção de laço
// ---------------------------------------------------------------------------

/** Assinatura estável de uma ação (ferramenta + argumentos, chaves ordenadas; textos longos cortados). */
export function actionSignature(action: Record<string, unknown>): string {
  const norm = (v: unknown, depth: number): unknown => {
    if (depth > 4) return "…";
    if (Array.isArray(v)) return v.slice(0, 20).map((x) => norm(x, depth + 1));
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, norm((v as Record<string, unknown>)[k], depth + 1)]));
    }
    if (typeof v === "string") return v.trim().toLowerCase().slice(0, 300);
    return v;
  };
  return JSON.stringify(norm(action, 0));
}

export type LoopVerdict = "ok" | "nudge" | "stop";

export interface LoopState {
  fails: Record<string, number>;
  streak: number;
  steps: number;
  stopReason: string | null;
}

export function newLoopState(): LoopState {
  return { fails: {}, streak: 0, steps: 0, stopReason: null };
}

/** Registra uma ação executada. Devolve o veredito e o estado novo (não muta o anterior). */
export function recordStep(state: LoopState, action: Record<string, unknown>, ok: boolean): { state: LoopState; verdict: LoopVerdict; repeats: number } {
  const sig = actionSignature(action);
  const fails = { ...state.fails };
  let streak = state.streak;
  let repeats = 0;
  if (ok) {
    streak = 0;
    delete fails[sig];
  } else {
    fails[sig] = (fails[sig] ?? 0) + 1;
    repeats = fails[sig];
    streak += 1;
  }
  const next: LoopState = { fails, streak, steps: state.steps + 1, stopReason: state.stopReason };
  let verdict: LoopVerdict = "ok";
  if (!ok && (repeats >= LONG_RUN_LIMITS.sameFailStop || streak >= LONG_RUN_LIMITS.failStreakStop)) {
    verdict = "stop";
    next.stopReason = repeats >= LONG_RUN_LIMITS.sameFailStop ? "same_action_failing" : "too_many_failures";
  } else if (!ok && repeats === LONG_RUN_LIMITS.sameFailNudge) {
    verdict = "nudge";
  }
  return { state: next, verdict, repeats };
}

export type LongRunLang = "pt" | "en" | "es";

/** Resultado sintético que vai ao modelo quando a mesma ação falha de novo. */
export function loopNudgeSummary(tool: string, repeats: number, lang: LongRunLang = "pt"): string {
  if (lang === "en") return `[Vertal loop guard] The same "${tool}" action failed ${repeats} times. Do NOT repeat it. Change approach (another tool, other arguments) or, if nothing works, stop and tell the user clearly what is missing.`;
  if (lang === "es") return `[Vertal, detector de bucle] La misma acción "${tool}" falló ${repeats} veces. NO la repitas. Cambia de enfoque (otra herramienta, otros argumentos) o, si nada funciona, detente y di claramente qué falta.`;
  return `[Vertal, detector de laço] A mesma ação "${tool}" falhou ${repeats} vezes. NÃO repita. Mude de abordagem (outra ferramenta, outros argumentos) ou, se nada resolver, pare e diga claramente ao usuário o que falta.`;
}

/** Instrução da rodada final quando o laço para sozinho (o modelo explica o que fez e o que falta). */
export function loopStopSummary(reason: string | null, steps: number, lang: LongRunLang = "pt"): string {
  const why = reason === "same_action_failing"
    ? { pt: "a mesma ação falhou várias vezes", en: "the same action kept failing", es: "la misma acción falló varias veces" }
    : reason === "budget"
      ? { pt: `chegou ao limite de ${steps} passos deste pedido`, en: `it reached the ${steps}-step limit for this request`, es: `llegó al límite de ${steps} pasos de este pedido` }
      : { pt: "muitas ações falharam seguidas", en: "too many actions failed in a row", es: "fallaron muchas acciones seguidas" };
  if (lang === "en") return `[Vertal] Stopped after ${steps} steps because ${why.en}. No new actions now. In 3 short parts tell the user: what was done (with links), what failed and why, and exactly what is missing or what they need to do.`;
  if (lang === "es") return `[Vertal] Detenido tras ${steps} pasos porque ${why.es}. Sin acciones nuevas. En 3 partes cortas di al usuario: qué se hizo (con enlaces), qué falló y por qué, y exactamente qué falta o qué debe hacer.`;
  return `[Vertal] Parei depois de ${steps} passos porque ${why.pt}. Nenhuma ação nova agora. Em 3 partes curtas diga ao usuário: o que foi feito (com links), o que falhou e por quê, e exatamente o que falta ou o que ele precisa fazer.`;
}

/** Linha que o usuário vê quando o saldo acaba no meio da tarefa. */
export function creditsStopLine(steps: number, lang: LongRunLang = "pt"): string {
  if (lang === "en") return `_Stopped at step ${steps}: your credits ran out. Top up and say "continue" to pick up from here._`;
  if (lang === "es") return `_Me detuve en el paso ${steps}: se acabaron tus créditos. Recarga y di "continúa" para seguir desde aquí._`;
  return `_Parei no passo ${steps}: seus créditos acabaram. Recarregue e diga "continue" que eu sigo daqui._`;
}

// ---------------------------------------------------------------------------
// Checkpoint (no aparelho): retomar depois de um corte
// ---------------------------------------------------------------------------

export interface LongRunCheckpoint {
  v: 1;
  conversationId: string;
  request: string;
  steps: number;
  maxSteps: number;
  progress: string[];
  updatedAt: number;
}

export const CHECKPOINT_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function parseCheckpoint(raw: string | null | undefined, now: number): LongRunCheckpoint | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as LongRunCheckpoint;
    if (c?.v !== 1 || typeof c.conversationId !== "string" || typeof c.request !== "string") return null;
    if (!Number.isFinite(c.updatedAt) || now - c.updatedAt > CHECKPOINT_MAX_AGE_MS) return null;
    return { ...c, progress: Array.isArray(c.progress) ? c.progress.slice(-12).map(String) : [] };
  } catch {
    return null;
  }
}

/** Mensagem que retoma a tarefa cortada (vai como pedido do usuário, com o progresso que já tinha saído). */
export function resumeMessage(c: LongRunCheckpoint, lang: LongRunLang = "pt"): string {
  const done = c.progress.length ? c.progress.map((p) => `- ${p}`).join("\n") : "";
  if (lang === "en") return `Continue the previous task from where it stopped (step ${c.steps} of ${c.maxSteps}). Request: ${c.request}${done ? `\nAlready done:\n${done}` : ""}`;
  if (lang === "es") return `Continúa la tarea anterior desde donde se detuvo (paso ${c.steps} de ${c.maxSteps}). Pedido: ${c.request}${done ? `\nYa hecho:\n${done}` : ""}`;
  return `Continue a tarefa anterior de onde parou (passo ${c.steps} de ${c.maxSteps}). Pedido: ${c.request}${done ? `\nJá feito:\n${done}` : ""}`;
}
