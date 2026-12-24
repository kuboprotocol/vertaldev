// VERTAL_FLAGS · botões de liga e desliga guardados no banco (tabela vertal_flags), para não gastar vaga nas
// chaves das Edge Functions (o Supabase aceita no máximo 100 por projeto). Lógica pura, sem Deno.
//
// Regra: a chave do Supabase (Deno.env) vale primeiro; sem ela, vale a linha da tabela. Só nomes VERTAL_*
// que não parecem segredo (KEY, TOKEN, SECRET, PASSWORD) são lidos do banco: segredo de verdade fica nas chaves.
export type Env = (k: string) => string | undefined;

export const FLAGS_TABLE = "vertal_flags";
export const FLAG_NAME_RE = /^VERTAL_[A-Z0-9_]{1,80}$/;
const SECRETISH_RE = /(KEY|TOKEN|SECRET|PASSWORD|PASS)(_|$)/;
export const FLAG_VALUE_MAX = 2_000;

/** O nome pode vir do banco? (VERTAL_*, sem cara de segredo) */
export function isDbFlagName(name: string): boolean {
  return FLAG_NAME_RE.test(name) && !SECRETISH_RE.test(name);
}

/** Linhas da tabela → mapa nome→valor, só com nomes permitidos e valores de tamanho normal. */
export function sanitizeDbFlags(rows: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(rows)) return out;
  for (const r of rows) {
    const name = (r as { name?: unknown })?.name;
    const value = (r as { value?: unknown })?.value;
    if (typeof name !== "string" || typeof value !== "string") continue;
    if (!isDbFlagName(name) || value.length > FLAG_VALUE_MAX) continue;
    out[name] = value;
  }
  return out;
}

/** Junta as chaves do Supabase com as do banco: a chave do Supabase, quando existe e não está vazia, ganha. */
export function mergeFlagEnv(envGet: Env, db: Record<string, string>): Env {
  return (k: string) => {
    const v = envGet(k);
    if (v !== undefined && v !== "") return v;
    return isDbFlagName(k) && Object.prototype.hasOwnProperty.call(db, k) ? db[k] : undefined;
  };
}
