// Vertal Provisionamento · camada do servidor (rota no kubo-secrets: provision_catalog | provision_prepare |
// provision_execute). Lê a credencial do Cofre do PRÓPRIO usuário (só segredos que ele é dono, nunca
// compartilhados), chama o serviço e grava o segredo novo no Cofre dele. O valor nunca sai desta função:
// a resposta leva só nome da variável + dica mascarada. Doc: docs/PROVISIONING-ACTIONS.md
//
// Sem import de Deno/npm: o cliente do banco, a cifra e o fetch entram por parâmetro (testável no Vitest).
import {
  type Env, PROVISION_ACTIONS, PROVISION_ERRORS, type ProvisionActionName, type ProvisionParams,
  allCredentialKeys, cofreReads, cofreWrite, describeProvision, parseProvisionParams, pickCredentialKeys,
  provisioningAllowed, provisioningConfig, signConfirmToken, verifyConfirmToken, CREDENTIAL_KEYS, DEFAULT_SAVE_AS,
} from "./core.ts";
import { type CheckResult, type Fetch, type ProviderInput, checkCredential, runProvider } from "./providers.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
export interface Cipher {
  encrypt: (plain: string) => Promise<{ ciphertext: string; iv: string; tag: string }>;
  decrypt: (row: { ciphertext: string; iv: string; tag: string }) => Promise<string>;
}
export interface ProvisionDeps {
  admin: Db;
  userId: string;
  env: Env;
  cipher: Cipher;
  fetch: Fetch;
  /** Segredo do HMAC do cartão (CONNECTOR_ENC_KEY). */
  signingSecret: string;
  providerEnv?: ProviderInput["env"];
  randomHex?: ProviderInput["randomHex"];
  now?: () => Date;
  mask: (v: string) => string;
}
export interface ProvisionResponse { status: number; body: Record<string, unknown> }

const res = (status: number, body: Record<string, unknown>): ProvisionResponse => ({ status, body });
const err = (status: number, code: string, extra: Record<string, unknown> = {}): ProvisionResponse =>
  res(status, { ok: false, code, message: PROVISION_ERRORS[code] ?? code, ...extra });

async function ownedKeys(admin: Db, userId: string, keys: string[]): Promise<Map<string, { id: string; ciphertext?: string; iv?: string; tag?: string }>> {
  if (!keys.length) return new Map();
  const { data, error } = await admin.from("kubo_secrets").select("id,env_key").eq("owner_id", userId).in("env_key", keys);
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as Array<{ id: string; env_key: string }>).map((r) => [r.env_key, { id: r.id }]));
}

async function audit(admin: Db, row: { secretId: string | null; userId: string; action: string; envKey: string | null; meta: Record<string, unknown> }) {
  const { error } = await admin.from("kubo_secret_audit").insert({
    secret_id: row.secretId, owner_id: row.userId, actor_id: row.userId, action: row.action, env_key: row.envKey, meta: row.meta,
  });
  if (error) console.error("[provisioning] audit failed:", error.message);
}

/** Catálogo para a tela/agente: o que está liberado e o que falta no Cofre (só nomes). */
export async function provisionCatalog(d: ProvisionDeps): Promise<ProvisionResponse> {
  const cfg = provisioningConfig(d.env);
  if (!provisioningAllowed(cfg, d.userId)) return err(404, "not_enabled");
  const all = [...new Set(PROVISION_ACTIONS.flatMap((a) => allCredentialKeys(a)))];
  const have = await ownedKeys(d.admin, d.userId, all);
  const actions = cfg.actions.map((a) => {
    const pick = pickCredentialKeys(a, have.keys());
    return { action: a, ready: pick.missing.length === 0, uses: pick.picked, missing: pick.missing.map((g) => g[0]), saves_as: DEFAULT_SAVE_AS[a] };
  });
  return res(200, { ok: true, actions });
}

async function plan(d: ProvisionDeps, raw: unknown): Promise<{ p: ProvisionParams; picked: string[]; reads: string[]; overwrites: boolean } | ProvisionResponse> {
  const parsed = parseProvisionParams(raw);
  if (!parsed.ok) return err(400, "bad_request", { message: parsed.error });
  const p = parsed.data;
  if (!provisioningAllowed(provisioningConfig(d.env), d.userId, p.action as ProvisionActionName)) return err(404, "not_enabled");
  const reads = cofreReads(p);
  const write = cofreWrite(p);
  const have = await ownedKeys(d.admin, d.userId, [...allCredentialKeys(p.action), ...reads, ...(write ? [write] : [])]);
  const pick = pickCredentialKeys(p.action, have.keys());
  const missingReads = reads.filter((k) => !have.has(k));
  if (pick.missing.length || missingReads.length) {
    const need = [...pick.missing.map((g) => g[0]), ...missingReads];
    return err(409, "missing_credentials", {
      missing: need,
      message: `Guarde no seu Cofre (Conectores → Cofre, campo mascarado): ${need.join(", ")}. Não cole no chat.`,
    });
  }
  return { p, picked: pick.picked, reads, overwrites: write ? have.has(write) : false };
}

/** Passo 1: valida, confere o Cofre e devolve o texto do cartão + token assinado (nada executa). */
export async function provisionPrepare(d: ProvisionDeps, raw: unknown): Promise<ProvisionResponse> {
  const pl = await plan(d, raw);
  if ("status" in pl) return pl;
  const nowS = Math.floor((d.now?.() ?? new Date()).getTime() / 1000);
  const signed = await signConfirmToken(d.signingSecret, d.userId, pl.p, nowS);
  return res(200, {
    ok: true,
    status: "confirmation_required",
    summary: describeProvision(pl.p, { credentialKeys: pl.picked, overwrites: pl.overwrites }),
    pending: { params: pl.p, token: signed.token, expires_at: signed.expiresAt },
  });
}

/** Passo 2: só com o token do cartão. Executa, grava no Cofre, devolve nome + dica mascarada. */
export async function provisionExecute(d: ProvisionDeps, raw: { params?: unknown; token?: unknown }): Promise<ProvisionResponse> {
  if (!raw?.token) return err(400, "confirmation_required");
  const pl = await plan(d, raw.params);
  if ("status" in pl) return pl;
  const { p } = pl;
  const nowS = Math.floor((d.now?.() ?? new Date()).getTime() / 1000);
  const v = await verifyConfirmToken(d.signingSecret, raw.token, d.userId, p, nowS);
  if (!v.ok) return err(403, v.error);
  const nonce = v.claims.n;

  // Uso único: marca o token e confere se alguém já marcou (duas abas ao mesmo tempo = as duas param).
  await audit(d.admin, { secretId: null, userId: d.userId, action: "inject", envKey: null, meta: { provision: p.action, provision_nonce: nonce, phase: "claim" } });
  const { count, error: cErr } = await d.admin.from("kubo_secret_audit").select("id", { count: "exact", head: true })
    .eq("actor_id", d.userId).contains("meta", { provision_nonce: nonce, phase: "claim" });
  if (cErr || (count ?? 0) !== 1) return err(409, "replayed");

  // Lê só segredos que o usuário é DONO (compartilhados não servem de credencial aqui).
  const need = [...pl.picked, ...pl.reads];
  const { data: rows, error } = await d.admin.from("kubo_secrets").select("id,env_key,ciphertext,iv,tag").eq("owner_id", d.userId).in("env_key", need);
  if (error) throw new Error(error.message);
  const creds: Record<string, string> = {};
  const cofre: Record<string, string> = {};
  for (const r of (rows ?? []) as Array<{ id: string; env_key: string; ciphertext: string; iv: string; tag: string }>) {
    const val = await d.cipher.decrypt(r);
    if (pl.picked.includes(r.env_key)) creds[r.env_key] = val;
    if (pl.reads.includes(r.env_key)) cofre[r.env_key] = val;
    await audit(d.admin, { secretId: r.id, userId: d.userId, action: "inject", envKey: r.env_key, meta: { provision: p.action, provision_nonce: nonce, target: p.action === "railway_variables" ? `railway:${p.service_id}` : p.action } });
  }
  if (rows?.length) await d.admin.from("kubo_secrets").update({ last_used_at: new Date().toISOString() }).in("id", (rows as Array<{ id: string }>).map((r) => r.id));

  const out = await runProvider({ params: p, creds, cofre, fetch: d.fetch, env: d.providerEnv, randomHex: d.randomHex, now: d.now });
  if (!out.ok) return err(out.code === "missing_credentials" ? 409 : 502, out.code, out.detail ? { detail: out.detail } : {});

  let saved: { env_key: string; masked_hint: string; replaced: boolean } | null = null;
  if (out.secret) {
    const s = out.secret;
    const enc = await d.cipher.encrypt(s.value);
    const row = { name: s.name.slice(0, 80), group_name: "provisionado", description: s.description.slice(0, 300), ciphertext: enc.ciphertext, iv: enc.iv, tag: enc.tag, masked_hint: d.mask(s.value), rotated_at: new Date().toISOString() };
    const { data: prev } = await d.admin.from("kubo_secrets").select("id").eq("owner_id", d.userId).eq("env_key", s.env_key).maybeSingle();
    const w = prev?.id
      ? await d.admin.from("kubo_secrets").update(row).eq("id", prev.id).eq("owner_id", d.userId).select("id").single()
      : await d.admin.from("kubo_secrets").insert({ owner_id: d.userId, env_key: s.env_key, ...row }).select("id").single();
    if (w.error || !w.data?.id) {
      console.error("[provisioning] cofre save failed:", w.error?.message ?? "no id");
      return err(500, "cofre_save_failed", { info: out.info });
    }
    await audit(d.admin, { secretId: w.data.id, userId: d.userId, action: prev?.id ? "rotate" : "create", envKey: s.env_key, meta: { provision: p.action, provision_nonce: nonce } });
    saved = { env_key: s.env_key, masked_hint: row.masked_hint, replaced: Boolean(prev?.id) };
  }
  return res(200, { ok: true, status: "done", action: p.action, saved, info: out.info });
}

/**
 * Testa as credenciais de provisionamento que o usuário tem no Cofre (só leitura, nada é criado).
 * Resposta: por variável, ok/status e dados não secretos. Auditoria registra o uso, sem valor.
 */
export async function provisionCheck(d: ProvisionDeps): Promise<ProvisionResponse> {
  const cfg = provisioningConfig(d.env);
  if (!provisioningAllowed(cfg, d.userId)) return err(404, "not_enabled");
  const keys = ["SUPABASE_ACCESS_TOKEN", "CLOUDFLARE_TOKEN_CREATOR", "GITMOON_ADMIN_TOKEN", "GITMOON_TOKEN", "CLOUDFLARE_ACCOUNT_ID"];
  const { data: rows, error } = await d.admin.from("kubo_secrets").select("id,env_key,ciphertext,iv,tag").eq("owner_id", d.userId).in("env_key", keys);
  if (error) throw new Error(error.message);
  const vals: Record<string, { id: string; value: string }> = {};
  for (const r of (rows ?? []) as Array<{ id: string; env_key: string; ciphertext: string; iv: string; tag: string }>) {
    vals[r.env_key] = { id: r.id, value: await d.cipher.decrypt(r) };
  }
  const checks: CheckResult[] = [];
  for (const k of keys) {
    if (k === "CLOUDFLARE_ACCOUNT_ID" || !vals[k]) continue;
    const c = await checkCredential(k, vals[k].value, d.fetch, d.providerEnv, vals.CLOUDFLARE_ACCOUNT_ID?.value);
    if (!c) continue;
    checks.push(c);
    await audit(d.admin, { secretId: vals[k].id, userId: d.userId, action: "inject", envKey: k, meta: { provision: "check", ok: c.ok, status: c.status } });
  }
  return res(200, { ok: true, checks, missing: keys.filter((k) => k !== "GITMOON_TOKEN" && !vals[k]) });
}

export { CREDENTIAL_KEYS };
