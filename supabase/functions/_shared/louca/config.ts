// LOUCA (Crazy Woman Chat) · configuração. Lógica pura (sem Deno, sem rede). Aditiva e DESLIGADA por padrão.
//
// O projeto Supabase está no limite de segredos: tudo vem de chaves VERTAL_LOUCA_* dentro do JSON que já existe
// (VERTAL_GPU_CONFIG). Um segredo avulso com o mesmo nome vence.
//
//   VERTAL_LOUCA_ENABLED     "true" liga a ação "louca" no servidor (padrão: desligado → 404)
//   VERTAL_LOUCA_USER_IDS    ids separados por vírgula. Vazio/ausente = SÓ a conta do Laércio. "*" = todos (decisão dele)
//   VERTAL_LOUCA_LOW_PCTS    limiares do Modo Créditos Baixos em % da recarga de referência (padrão "20,5")
//
// Nada aqui cobra créditos: a LOUCA só LÊ o saldo que já existe (subscriptions) para o Modo Créditos Baixos.

export type LoucaEnv = Record<string, string | undefined>;

/** Conta do Laércio no Vertal Dev (a mesma dos outros recursos "só a conta dele"). */
export const LOUCA_DEFAULT_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const;

const LOUCA_KEY = /^VERTAL_LOUCA_[A-Z0-9_]+$/;
export const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

/** Expande só as chaves VERTAL_LOUCA_* de dentro do VERTAL_GPU_CONFIG (o resto do ambiente fica igual). */
export function expandLoucaEnv(env: LoucaEnv): LoucaEnv {
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return env;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return env;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return env;
  const out: LoucaEnv = { ...env };
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!LOUCA_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

const idList = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Quem pode usar: lista do segredo; vazia = só a conta do Laércio. */
export function loucaUserIds(env: LoucaEnv): string[] {
  const ids = idList(env.VERTAL_LOUCA_USER_IDS);
  return ids.length ? ids : [...LOUCA_DEFAULT_USER_IDS];
}

/** LOUCA liberada para este usuário? Exige VERTAL_LOUCA_ENABLED + id na lista (ou "*"). Falha fechada. */
export function isLoucaEnabled(env: LoucaEnv, userId: string | null | undefined): boolean {
  if (!truthy(env.VERTAL_LOUCA_ENABLED) || !userId) return false;
  const ids = loucaUserIds(env);
  return ids.includes("*") || ids.includes(userId.trim().toLowerCase());
}

/** Limiares do Modo Créditos Baixos (fração da recarga de referência), do maior para o menor. Padrão 20% e 5%. */
export function lowCreditRatios(env: LoucaEnv): [number, number] {
  const nums = (env.VERTAL_LOUCA_LOW_PCTS ?? "").split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0 && n < 100);
  if (nums.length >= 2) {
    const [a, b] = nums.sort((x, y) => y - x);
    return [a / 100, b / 100];
  }
  return [0.2, 0.05];
}
