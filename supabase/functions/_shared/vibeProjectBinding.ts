// Vibe Code · projeto certo da conversa + ponto de partida do app salvo (2026-12-05).
//
// Caso real (SunkAI, 2026-12-05): a conversa 85788c56 pertence ao projeto 6c8b09cb (app de 25,5 mil caracteres
// em projects.generated_code), mas o navegador estava com outro "projeto ativo" guardado (36519244). O cliente
// mandou esse projectId e o servidor confiou nele:
//   B) os 15 arquivos novos foram gravados no cofre do projeto errado;
//   A) como o cofre daquele projeto estava vazio e o pedido não veio do Vertal Chat, o agente nem olhou o app
//      salvo (o ponto de partida só valia para origin "vertal_chat") e disse "Projeto vazio", recriando tudo.
//
// Com a flag ligada:
//   1. Conversa que já pertence a um projeto manda: o projeto do pedido é trocado pelo da conversa
//      (com aviso no passo do chat), se o usuário for dono dele. Conversa sem projeto usa o do pedido.
//   2. Cofre vazio + projeto com app salvo (projects.generated_code) → o app salvo é o ponto de partida,
//      venha o pedido de onde vier (Vibe Code, Vertal Chat ou outro).
//
// Flag desligada, usuário fora da lista ou erro aqui → exatamente o comportamento anterior.
// Módulo PURO (sem Deno, sem rede): o motor passa a consulta de posse do projeto.
//
// Flags (secret avulso ou chave dentro de VERTAL_GPU_CONFIG; o secret avulso vence):
//   VERTAL_VIBE_PROJECT_BIND_ENABLED    desligada por padrão
//   VERTAL_VIBE_PROJECT_BIND_USER_IDS   lista de uuids; sem lista = só a conta do Laércio; "*" = todos (decisão dele)
// Ver docs/VIBE-CODE-PROJETO-E-PREVIEW.md.

type Env = Record<string, string | undefined>;

export const VIBE_PROJECT_BIND_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FLAG_KEY = /^VERTAL_VIBE_PROJECT_BIND_[A-Z_]+$/;
const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

/** Puxa VERTAL_VIBE_PROJECT_BIND_* de dentro do VERTAL_GPU_CONFIG. O secret avulso vence. */
export function vibeProjectBindEnvFrom(env: Env): Env {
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

export interface VibeProjectBindState {
  enabled: boolean;
}

export function vibeProjectBindFor(envIn: Env, userId: string | null | undefined): VibeProjectBindState {
  try {
    const env = vibeProjectBindEnvFrom(envIn ?? {});
    // "all"/"todos" no ENABLED = ligado para todos (o projeto está no limite de 100 secrets, sem espaço para _USER_IDS).
    if (/^(all|todos|\*)$/i.test((env.VERTAL_VIBE_PROJECT_BIND_ENABLED ?? "").trim()) && userId) return { enabled: true };
    if (!truthy(env.VERTAL_VIBE_PROJECT_BIND_ENABLED) || !userId) return { enabled: false };
    const rawIds = (env.VERTAL_VIBE_PROJECT_BIND_USER_IDS ?? "").trim();
    const ids = (rawIds || VIBE_PROJECT_BIND_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (ids.includes("*")) return { enabled: true };
    return { enabled: ids.filter((s) => UUID_RE.test(s)).includes(String(userId).toLowerCase()) };
  } catch {
    return { enabled: false };
  }
}

/**
 * Qual projeto vale para este pedido. Conversa com projeto vence o projeto mandado pelo cliente
 * (que pode ser o "projeto ativo" velho guardado no navegador). Desligado → sempre o do pedido.
 */
export function bindConversationProject(
  state: VibeProjectBindState,
  input: { requestProjectId: string | null; conversationProjectId: string | null | undefined },
): { projectId: string | null; corrected: boolean } {
  const req = input.requestProjectId ?? null;
  const conv = typeof input.conversationProjectId === "string" && UUID_RE.test(input.conversationProjectId)
    ? input.conversationProjectId
    : null;
  if (!state?.enabled || !conv || conv === req) return { projectId: req, corrected: false };
  return { projectId: conv, corrected: true };
}

/**
 * O app salvo do projeto (projects.generated_code) entra como ponto de partida?
 * Antes: só pedido vindo do Vertal Chat. Ligado: qualquer origem, desde que o cofre esteja vazio.
 */
export function shouldSeedFromProjectApp(
  state: VibeProjectBindState,
  input: { origin: string | null | undefined; projectId: string | null; treeLength: number },
): boolean {
  if (!input.projectId || input.treeLength > 0) return false;
  if (input.origin === "vertal_chat") return true;
  return !!state?.enabled;
}

/** Texto curto do passo do chat quando o projeto foi corrigido. */
export function projectBindStepDetail(fromId: string | null, toId: string): string {
  const short = (id: string | null) => (id ? id.slice(0, 8) : "nenhum");
  return `O pedido veio com o projeto ${short(fromId)}, mas esta conversa é do projeto ${short(toId)}: usei o da conversa.`;
}

/**
 * Usado pelo motor ao abrir uma conversa existente: devolve o projeto que vale para o pedido.
 * Só troca quando a flag está ligada, a conversa é de outro projeto e o usuário é dono dele (RLS);
 * qualquer erro → mantém o projeto do pedido (comportamento anterior).
 */
export async function adoptConversationProject(
  state: VibeProjectBindState,
  ctx: {
    requestProjectId: string | null;
    conversationProjectId: string | null | undefined;
    ownsProject: (projectId: string) => Promise<boolean>;
    send?: (event: Record<string, unknown>) => void;
  },
): Promise<string | null> {
  const bound = bindConversationProject(state, ctx);
  if (!bound.corrected || !bound.projectId) return ctx.requestProjectId;
  try {
    if (!(await ctx.ownsProject(bound.projectId))) return ctx.requestProjectId;
  } catch {
    return ctx.requestProjectId;
  }
  try {
    ctx.send?.({ kind: "message", status: "success", title: "Projeto desta conversa", detail: projectBindStepDetail(ctx.requestProjectId, bound.projectId) });
  } catch {
    /* passo do chat é cosmético */
  }
  return bound.projectId;
}
