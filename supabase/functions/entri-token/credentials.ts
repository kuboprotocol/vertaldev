// Resolves the Entri Sell credentials for entri-token.
//
// Kept free of Deno/npm imports so it can be unit-tested with Vitest.
//
// - applicationId: env ENTRI_APPLICATION_ID, else the public production id "vertal_dev".
// - secret: env ENTRI_CLIENT_SECRET when set; otherwise read from Supabase Vault through
//   the service-role-only RPC public.get_entri_client_secret() (the project is at its
//   edge-function secret limit, so the secret lives in Vault).
//
// The secret value is never logged or returned to the caller of the edge function.

export const DEFAULT_ENTRI_APPLICATION_ID = "vertal_dev";

export type EnvGetter = (name: string) => string | undefined;
export type VaultSecretReader = () => Promise<string | null | undefined>;

export interface EntriCredentials {
  applicationId: string;
  secret: string;
  source: "env" | "vault";
}

export async function resolveEntriCredentials(
  getEnv: EnvGetter,
  readVaultSecret: VaultSecretReader,
): Promise<EntriCredentials | null> {
  const applicationId = (getEnv("ENTRI_APPLICATION_ID") ?? "").trim() || DEFAULT_ENTRI_APPLICATION_ID;

  const envSecret = (getEnv("ENTRI_CLIENT_SECRET") ?? "").trim();
  if (envSecret) return { applicationId, secret: envSecret, source: "env" };

  let vaultSecret = "";
  try {
    const value = await readVaultSecret();
    vaultSecret = typeof value === "string" ? value.trim() : "";
  } catch {
    vaultSecret = "";
  }
  if (!vaultSecret) return null;
  return { applicationId, secret: vaultSecret, source: "vault" };
}
