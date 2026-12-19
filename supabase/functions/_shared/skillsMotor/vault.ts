// VERTAL_SKILLS_MOTOR — chave do motor lida do Supabase Vault (RPC só da service role), com cache por instância.
// O projeto já está no limite de segredos de Edge Function; o segredo de ambiente VERTAL_SKILLS_MOTOR_KEY, se existir, vence.
// deno-lint-ignore no-explicit-any
type Admin = any;
let memo: { at: number; key: string } | null = null;

export async function motorKey(env: Record<string, string | undefined>, admin: Admin, now: () => number = Date.now): Promise<string> {
  const fromEnv = String(env.VERTAL_SKILLS_MOTOR_KEY ?? "").trim();
  if (fromEnv) return fromEnv;
  if (["off", "false", "0"].includes(String(env.VERTAL_SKILLS_MOTOR ?? "").trim().toLowerCase())) return "";
  if (memo && now() - memo.at < 10 * 60_000) return memo.key;
  try {
    const { data } = await admin.rpc("get_vertal_skills_motor_key");
    memo = { at: now(), key: typeof data === "string" ? data : "" };
  } catch {
    memo = { at: now(), key: "" };
  }
  return memo.key;
}

export function resetMotorKeyCache(): void { memo = null; }
