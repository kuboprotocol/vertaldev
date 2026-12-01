import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_ENTRI_APPLICATION_ID,
  resolveEntriCredentials,
} from "../../supabase/functions/entri-token/credentials";

const env = (vars: Record<string, string | undefined>) => (name: string) => vars[name];

describe("entri-token credentials", () => {
  it("defaults the application id to vertal_dev and reads the secret from Vault", async () => {
    const vault = vi.fn().mockResolvedValue("  from-vault  ");
    const creds = await resolveEntriCredentials(env({}), vault);
    expect(DEFAULT_ENTRI_APPLICATION_ID).toBe("vertal_dev");
    expect(creds).toEqual({ applicationId: "vertal_dev", secret: "from-vault", source: "vault" });
    expect(vault).toHaveBeenCalledTimes(1);
  });

  it("lets env vars override both values and skips Vault when the env secret is set", async () => {
    const vault = vi.fn().mockResolvedValue("from-vault");
    const creds = await resolveEntriCredentials(
      env({ ENTRI_APPLICATION_ID: "vertal_dev_staging", ENTRI_CLIENT_SECRET: "from-env" }),
      vault,
    );
    expect(creds).toEqual({ applicationId: "vertal_dev_staging", secret: "from-env", source: "env" });
    expect(vault).not.toHaveBeenCalled();
  });

  it("treats a blank env secret as unset", async () => {
    const creds = await resolveEntriCredentials(env({ ENTRI_CLIENT_SECRET: "   " }), async () => "v");
    expect(creds?.source).toBe("vault");
  });

  it("returns null (503 entri_not_configured) when Vault has nothing or fails", async () => {
    await expect(resolveEntriCredentials(env({}), async () => null)).resolves.toBeNull();
    await expect(resolveEntriCredentials(env({}), async () => "  ")).resolves.toBeNull();
    await expect(
      resolveEntriCredentials(env({}), async () => {
        throw new Error("boom");
      }),
    ).resolves.toBeNull();
  });

  it("edge function keeps the auth check and returns only { token }", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../../supabase/functions/entri-token/index.ts"),
      "utf8",
    );
    expect(src).toContain('return json({ error: "unauthorized" }, 401)');
    expect(src).toContain("auth.getUser()");
    expect(src).toContain('rpc("get_entri_client_secret")');
    expect(src).toContain("return json({ token });");
    expect(src).not.toMatch(/json\(\{[^}]*secret/);
  });

  it("migration exposes the Vault read to service_role only and holds no secret", () => {
    const dir = path.resolve(__dirname, "../../supabase/migrations");
    const file = readdirSync(dir).find((f) => f.endsWith("_entri_vault_secret.sql"));
    expect(file).toBeTruthy();
    const sql = readFileSync(path.join(dir, file as string), "utf8");
    expect(sql).toMatch(/SECURITY DEFINER/);
    expect(sql).toMatch(/vault\.decrypted_secrets/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.get_entri_client_secret\(\) FROM PUBLIC/);
    expect(sql).toMatch(/FROM anon/);
    expect(sql).toMatch(/FROM authenticated/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_entri_client_secret\(\) TO service_role/);
    expect(sql).not.toMatch(/create_secret|update_secret/);
  });
});
