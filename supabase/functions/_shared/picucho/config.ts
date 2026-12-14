// Picucho · configuração (lógica pura: sem Deno, sem rede). Aditivo e DESLIGADO por padrão.
//
// O projeto Supabase está no limite de segredos, então tudo vem de chaves VERTAL_PICUCHO_* dentro do JSON que
// já existe (VERTAL_GPU_CONFIG). Um segredo avulso com o mesmo nome vence.
//
//   VERTAL_PICUCHO_ENABLED      "true" liga o Picucho no servidor (padrão: desligado → 404)
//   VERTAL_PICUCHO_USER_IDS     ids separados por vírgula. Vazio/ausente = NINGUÉM. "*" = todos (decisão do Laércio)
//   VERTAL_PICUCHO_CHAT_PLUS    "true" liga as melhorias do Vertal Chat (cartões de escolha, /btw, 3 ideias 10x,
//                               /swarm) para a MESMA lista. Ausente = desligado.
//   VERTAL_PICUCHO_SWARM_MAX    máximo de agentes por enxame (padrão 6, teto 8)
//   VERTAL_PICUCHO_OPEN         "all" abre o Picucho (app picucho.vertal.dev) para TODAS as contas (decisão do Laércio,
//                               2026-12-14 16:54). Contas fora de VERTAL_PICUCHO_USER_IDS usam só modelos grátis/sem custo
//                               por chamada (nunca os pagos) e NÃO ganham o Chat Plus do Vertal Chat (esse segue a lista).
//
// Nada aqui cobra créditos: o Picucho não tem preço próprio nesta fase.

export type PicuchoEnv = Record<string, string | undefined>;

const PICUCHO_KEY = /^VERTAL_PICUCHO_[A-Z0-9_]+$/;
export const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

/** Expande só as chaves VERTAL_PICUCHO_* de dentro do VERTAL_GPU_CONFIG (o resto do ambiente fica igual). */
export function expandPicuchoEnv(env: PicuchoEnv): PicuchoEnv {
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return env;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return env;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return env;
  const out: PicuchoEnv = { ...env };
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!PICUCHO_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

const idList = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Picucho liberado para este usuário? Exige VERTAL_PICUCHO_ENABLED + id na lista (ou "*"). Falha fechada. */
export function isPicuchoListed(env: PicuchoEnv, userId: string | null | undefined): boolean {
  if (!truthy(env.VERTAL_PICUCHO_ENABLED) || !userId) return false;
  const ids = idList(env.VERTAL_PICUCHO_USER_IDS);
  return ids.includes("*") || ids.includes(userId.trim().toLowerCase());
}
/** Picucho aberto a todas as contas (VERTAL_PICUCHO_OPEN = "all"/"*"), além da lista. */
export const isPicuchoOpenAll = (env: PicuchoEnv) => truthy(env.VERTAL_PICUCHO_ENABLED) && /^(all|\*)$/i.test((env.VERTAL_PICUCHO_OPEN ?? "").trim());
export function isPicuchoEnabled(env: PicuchoEnv, userId: string | null | undefined): boolean {
  return isPicuchoListed(env, userId) || (!!userId && isPicuchoOpenAll(env));
}

/** Melhorias do Vertal Chat (só a LISTA do Picucho + VERTAL_PICUCHO_CHAT_PLUS; a abertura geral não liga isto). */
export function isChatPlusEnabled(env: PicuchoEnv, userId: string | null | undefined): boolean {
  return isPicuchoListed(env, userId) && truthy(env.VERTAL_PICUCHO_CHAT_PLUS);
}

export function swarmMax(env: PicuchoEnv): number {
  const n = Math.floor(Number(env.VERTAL_PICUCHO_SWARM_MAX));
  return Number.isFinite(n) && n >= 2 ? Math.min(8, n) : 6;
}
