// VERTAL_FLAGS · leitura da tabela vertal_flags com cache curto (30 s). Erro → mantém o que já tinha (começo: vazio,
// ou seja, desligado). Uso: `await primeDbFlags()` no começo da requisição e depois `flagEnv` onde antes era
// `(k) => Deno.env.get(k)`.
import { channelAdminClient } from "../virtualChat/adminClient.ts";
import { type Env, FLAGS_TABLE, mergeFlagEnv, sanitizeDbFlags } from "./core.ts";

const TTL_MS = 30_000;
let cache: { at: number; values: Record<string, string> } = { at: 0, values: {} };

export async function primeDbFlags(): Promise<void> {
  if (Date.now() - cache.at < TTL_MS) return;
  try {
    const { data, error } = await channelAdminClient().from(FLAGS_TABLE).select("name,value");
    if (error) throw new Error(error.code ?? "error");
    cache = { at: Date.now(), values: sanitizeDbFlags(data) };
  } catch (e) {
    console.warn("[vertal_flags] leitura falhou:", e instanceof Error ? e.message : "unknown");
    cache = { at: Date.now() - TTL_MS + 5_000, values: cache.values }; // tenta de novo em 5 s
  }
}

/** Chaves do Supabase primeiro; sem elas, a tabela vertal_flags (do último primeDbFlags). */
export const flagEnv: Env = (k) => mergeFlagEnv((x) => Deno.env.get(x), cache.values)(k);

/** primeDbFlags + flagEnv numa chamada. */
export async function flagEnvReady(): Promise<Env> {
  await primeDbFlags();
  return flagEnv;
}
