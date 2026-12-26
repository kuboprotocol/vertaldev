// Vertal Provisionamento · chamadas aos serviços (GitMoon, Cloudflare, Railway, Supabase).
// Puro: o fetch entra por parâmetro (os testes passam um falso). Nunca loga valor de segredo.
// O segredo criado volta SÓ em `secret.value`, que a camada do servidor grava no Cofre e descarta;
// `info` tem apenas dados não secretos (ids, nomes, datas) e é o que pode ir para o chat.
import { type ProvisionParams, expiryLabel, providerErrorCode } from "./core.ts";

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface ProviderInput {
  params: ProvisionParams;
  /** Credenciais do PRÓPRIO usuário, lidas do Cofre dele (nome da variável → valor). */
  creds: Record<string, string>;
  /** Valores do Cofre pedidos por from_cofre (Railway). */
  cofre: Record<string, string>;
  fetch: Fetch;
  env?: { gitmoonApiUrl?: string; cloudflareApiUrl?: string; railwayGraphqlUrl?: string; supabaseApiUrl?: string };
  /** Bytes aleatórios em hex (testes fixam). */
  randomHex?: (bytes: number) => string;
  now?: () => Date;
}

export interface CreatedSecret { env_key: string; name: string; description: string; value: string }
export type ProviderResult =
  | { ok: true; secret?: CreatedSecret; info: Record<string, unknown> }
  | { ok: false; code: string; detail?: string };

export const DEFAULT_URLS = {
  gitmoonApiUrl: "https://gitmoon.dev/api/v1",
  cloudflareApiUrl: "https://api.cloudflare.com/client/v4",
  railwayGraphqlUrl: "https://backboard.railway.com/graphql/v2",
  supabaseApiUrl: "https://api.supabase.com/v1",
};

export function defaultRandomHex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const fail = (code: string, detail?: unknown): ProviderResult => ({ ok: false, code, ...(detail ? { detail: String(detail).replace(/\s+/g, " ").slice(0, 200) } : {}) });

async function readJson(res: Response): Promise<any> {
  const t = await res.text().catch(() => "");
  try { return t ? JSON.parse(t) : {}; } catch { return { raw: t.slice(0, 200) }; }
}

function first<T extends string>(creds: Record<string, string>, keys: T[]): { key: T; value: string } | null {
  for (const k of keys) if (creds[k]) return { key: k, value: creds[k] };
  return null;
}

/** Mensagem de erro do serviço sem nenhum valor do pedido (o corpo de erro nunca contém o segredo novo). */
function errDetail(body: any): string {
  return String(body?.error?.message ?? body?.errors?.[0]?.message ?? body?.message ?? body?.error ?? "").slice(0, 200);
}

export async function runProvider(input: ProviderInput): Promise<ProviderResult> {
  const p = input.params;
  const urls = { ...DEFAULT_URLS, ...(input.env ?? {}) };
  const rnd = input.randomHex ?? defaultRandomHex;
  const now = input.now ?? (() => new Date());
  const f = input.fetch;
  const today = now().toISOString().slice(0, 10);

  switch (p.action) {
    // ── GitMoon: chave com escopo para 1 repositório ──────────────────────
    case "gitmoon_key": {
      const cred = first(input.creds, ["GITMOON_ADMIN_TOKEN", "GITMOON_TOKEN"]);
      if (!cred) return fail("missing_credentials");
      // GitMoon (gitmoom PR #89): POST /api/v1/user/keys = ferramenta create_api_key. A chave do Cofre precisa do
      // escopo keys:write; o GitMoon recusa escopo/repositório/validade acima dos dela e aplica o limite do plano.
      // Nome de repo vale só para repositórios do próprio dono: "dono/nome" vira "nome" (id UUID vai como está).
      const repoRef = p.repo.includes("/") ? p.repo.slice(p.repo.lastIndexOf("/") + 1) : p.repo;
      const res = await f(`${urls.gitmoonApiUrl}/user/keys`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cred.value}`, "Content-Type": "application/json", "User-Agent": "VertalDev-Provisioning" },
        body: JSON.stringify({ name: p.name, scopes: p.scopes, repositories: [repoRef], expiresInDays: p.expires_days }),
      });
      const body = await readJson(res);
      const gmCode = String(body?.error?.code ?? "");
      if (res.status === 404 && /unknown_tool|unknown route|not_found/i.test(`${gmCode} ${body?.error?.message ?? ""}`) && gmCode !== "repository_not_found") return fail("provider_unsupported", "GitMoon: create_api_key");
      if (!res.ok) {
        if (gmCode === "plan_limit") return fail("provider_plan_limit", errDetail(body));
        if (gmCode === "insufficient_scope" || gmCode === "oauth_not_allowed") return fail("provider_missing_scope", errDetail(body));
        if (/_escalation$/.test(gmCode)) return fail("provider_escalation", errDetail(body));
        return fail(providerErrorCode(res.status), errDetail(body));
      }
      const value = String(body?.key ?? body?.token ?? "");
      if (!/^gitmo[o]?[nm]_[A-Za-z0-9]{16,}$/.test(value)) return fail("provider_error", "GitMoon não devolveu a chave");
      const k = body?.apiKey ?? body?.api_key ?? {};
      return {
        ok: true,
        secret: { env_key: p.save_as, name: `GitMoon · ${p.name}`, description: `Chave GitMoon (${p.scopes.join(", ")}) só para ${p.repo}; criada pelo agente em ${today}, ${p.expires_days === 0 ? "sem validade" : `vence em ${p.expires_days} dias`}.`, value },
        info: { key_id: k.id ?? null, repo: p.repo, scopes: p.scopes, expires_at: k.expiresAt ?? k.expires_at ?? null },
      };
    }

    // ── GitMoon: webhook com segredo HMAC novo ────────────────────────────
    case "gitmoon_webhook": {
      const cred = first(input.creds, ["GITMOON_ADMIN_TOKEN", "GITMOON_TOKEN", "GITMOON_API_KEY"]);
      if (!cred) return fail("missing_credentials");
      const secret = rnd(32);
      const res = await f(`${urls.gitmoonApiUrl}/repos/${encodeURIComponent(p.repo)}/hooks`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cred.value}`, "Content-Type": "application/json", "User-Agent": "VertalDev-Provisioning" },
        body: JSON.stringify({ url: p.url, events: p.events, secret, active: true, contentType: "json" }),
      });
      const body = await readJson(res);
      if (!res.ok) return fail(providerErrorCode(res.status), errDetail(body));
      const hook = body?.webhook ?? body;
      return {
        ok: true,
        secret: { env_key: p.save_as, name: `GitMoon webhook · ${p.repo}`, description: `Segredo HMAC (X-Hub-Signature-256) do webhook ${hook?.id ?? ""} em ${p.repo} → ${p.url}; criado pelo agente em ${today}.`, value: secret },
        info: { webhook_id: hook?.id ?? null, repo: p.repo, url: p.url, events: p.events, active: hook?.active ?? true },
      };
    }

    // ── Cloudflare: token com permissões escolhidas ───────────────────────
    case "cloudflare_token": {
      const creator = input.creds.CLOUDFLARE_TOKEN_CREATOR;
      const acct = (p.account_id ?? input.creds.CLOUDFLARE_ACCOUNT_ID ?? "").trim().toLowerCase();
      if (!creator || !/^[0-9a-f]{32}$/.test(acct)) return fail("missing_credentials");
      const h = { Authorization: `Bearer ${creator}`, "Content-Type": "application/json" };
      // Token da conta (account-owned) primeiro; se o criador for um token de usuário, cai para /user/tokens.
      let base = `${urls.cloudflareApiUrl}/accounts/${acct}/tokens`;
      let pg = await f(`${base}/permission_groups`, { headers: h });
      if (pg.status === 403 || pg.status === 404) {
        base = `${urls.cloudflareApiUrl}/user/tokens`;
        pg = await f(`${base}/permission_groups`, { headers: h });
      }
      const pgBody = await readJson(pg);
      if (!pg.ok || pgBody?.success === false) return fail(providerErrorCode(pg.ok ? 400 : pg.status), errDetail(pgBody));
      const groups: Array<{ id: string; name: string; scopes?: string[] }> = Array.isArray(pgBody?.result) ? pgBody.result : [];
      const byName = new Map(groups.map((g) => [String(g.name).toLowerCase().replace(/\s+/g, " ").trim(), g]));
      const chosen: Array<{ id: string; name: string; scopes?: string[] }> = [];
      for (const name of p.permissions) {
        const g = byName.get(name.toLowerCase());
        if (!g) return fail("unknown_permission", name);
        chosen.push(g);
      }
      const accountRes = `com.cloudflare.api.account.${acct}`;
      const isZone = (g: { scopes?: string[] }) => (g.scopes ?? []).some((s) => s.includes("zone"));
      const zoneGroups = chosen.filter(isZone), acctGroups = chosen.filter((g) => !isZone(g));
      const policies = [
        ...(acctGroups.length ? [{ effect: "allow", resources: { [accountRes]: "*" }, permission_groups: acctGroups.map((g) => ({ id: g.id })) }] : []),
        ...(zoneGroups.length ? [{ effect: "allow", resources: { [accountRes]: { "com.cloudflare.api.account.zone.*": "*" } }, permission_groups: zoneGroups.map((g) => ({ id: g.id })) }] : []),
      ];
      // 0 = sem validade: não manda expires_on (a Cloudflare cria o token sem vencimento).
      const expires = p.expires_days === 0 ? null : new Date(now().getTime() + p.expires_days * 86400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
      const res = await f(base, { method: "POST", headers: h, body: JSON.stringify({ name: p.name, policies, ...(expires ? { expires_on: expires } : {}) }) });
      const body = await readJson(res);
      if (!res.ok || body?.success === false) return fail(providerErrorCode(res.ok ? 400 : res.status), errDetail(body));
      const value = String(body?.result?.value ?? "");
      if (value.length < 20) return fail("provider_error", "Cloudflare não devolveu o token");
      return {
        ok: true,
        secret: { env_key: p.save_as, name: `Cloudflare · ${p.name}`, description: `Token Cloudflare (${p.permissions.join(", ")}), conta ${acct.slice(0, 8)}…, ${expires ? `vence ${expires.slice(0, 10)}` : expiryLabel(0)}; criado pelo agente em ${today}.`, value },
        info: { token_id: body?.result?.id ?? null, owner: base.includes("/user/") ? "user" : "account", permissions: p.permissions, expires_on: expires },
      };
    }

    // ── Railway: grava variáveis do serviço (valores do Cofre vão direto) ─
    case "railway_variables": {
      const cred = first(input.creds, ["RAILWAY_API_TOKEN", "RAILWAY_TOKEN", "RAILWAY_PROJECT_TOKEN"]);
      if (!cred) return fail("missing_credentials");
      const variables: Record<string, string> = {};
      for (const v of p.variables) {
        if ("from_cofre" in v) {
          const val = input.cofre[v.from_cofre];
          if (typeof val !== "string") return fail("cofre_missing_value", v.from_cofre);
          variables[v.name] = val;
        } else {
          variables[v.name] = v.value;
        }
      }
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (cred.key === "RAILWAY_PROJECT_TOKEN") headers["Project-Access-Token"] = cred.value;
      else headers.Authorization = `Bearer ${cred.value}`;
      const res = await f(urls.railwayGraphqlUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          query: "mutation VertalProvision($input: VariableCollectionUpsertInput!) { variableCollectionUpsert(input: $input) }",
          variables: { input: { projectId: p.project_id, environmentId: p.environment_id, serviceId: p.service_id, variables, replace: false, skipDeploys: p.skip_deploys } },
        }),
      });
      const body = await readJson(res);
      if (!res.ok) return fail(providerErrorCode(res.status), errDetail(body));
      if (Array.isArray(body?.errors) && body.errors.length) {
        const msg = errDetail(body);
        return fail(/not authorized|unauthor/i.test(msg) ? "provider_unauthorized" : /not found/i.test(msg) ? "provider_not_found" : "provider_error", msg);
      }
      if (body?.data?.variableCollectionUpsert !== true) return fail("provider_error", "Railway não confirmou");
      return { ok: true, info: { service_id: p.service_id, environment_id: p.environment_id, names: p.variables.map((v) => v.name), redeploy: !p.skip_deploys } };
    }

    // ── Supabase: papel somente leitura + URL do session pooler ───────────
    case "supabase_readonly_db": {
      const tok = input.creds.SUPABASE_ACCESS_TOKEN;
      if (!tok) return fail("missing_credentials");
      const h = { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" };
      const api = `${urls.supabaseApiUrl}/projects/${p.project_ref}`;
      const pool = await f(`${api}/config/database/pooler`, { headers: h });
      const poolBody = await readJson(pool);
      if (!pool.ok) return fail(providerErrorCode(pool.status), errDetail(poolBody));
      const cfgs: any[] = Array.isArray(poolBody) ? poolBody : [poolBody];
      const prim = cfgs.find((c) => String(c?.database_type ?? "PRIMARY").toUpperCase() === "PRIMARY") ?? cfgs[0];
      const host = String(prim?.db_host ?? "");
      if (!/^[a-z0-9.-]+\.supabase\.(com|co)$/i.test(host)) return fail("provider_error", "pooler sem host");
      const query = async (sql: string) => {
        const r = await f(`${api}/database/query`, { method: "POST", headers: h, body: JSON.stringify({ query: sql }) });
        return { res: r, body: await readJson(r) };
      };
      // Papel existe? Só mexemos em papel que o próprio Vertal criou (comentário "vertal-provisioned").
      const probe = await query(`select r.rolname, r.rolsuper, coalesce(shobj_description(r.oid, 'pg_authid'), '') as note from pg_roles r where r.rolname = '${p.role}'`);
      if (!probe.res.ok) return fail(providerErrorCode(probe.res.status), errDetail(probe.body));
      const row = Array.isArray(probe.body) ? probe.body[0] : undefined;
      if (row) {
        if (!p.rotate) return fail("role_exists");
        if (row.rolsuper || !String(row.note ?? "").startsWith("vertal-provisioned")) return fail("role_not_ours");
      }
      const pw = rnd(24); // 48 hex: seguro dentro de aspas no SQL
      const r = `"${p.role}"`;
      const sql = [
        row
          ? `alter role ${r} with login password '${pw}' nosuperuser nocreatedb nocreaterole noinherit nobypassrls;`
          : `create role ${r} with login password '${pw}' nosuperuser nocreatedb nocreaterole noinherit nobypassrls;`,
        `alter role ${r} connection limit ${p.conn_limit};`,
        `alter role ${r} set default_transaction_read_only = on;`,
        `alter role ${r} set statement_timeout = '${p.statement_timeout_s}s';`,
        `comment on role ${r} is 'vertal-provisioned read-only (${today})';`,
        ...p.schemas.flatMap((s) => [`grant usage on schema "${s}" to ${r};`, `grant select on all tables in schema "${s}" to ${r};`]),
      ].join("\n");
      const run = await query(sql);
      if (!run.res.ok) return fail(providerErrorCode(run.res.status), errDetail(run.body).replace(pw, "•••"));
      const url = `postgresql://${p.role}.${p.project_ref}:${pw}@${host}:5432/postgres?sslmode=require`;
      return {
        ok: true,
        secret: { env_key: p.save_as, name: `Supabase ${p.project_ref} · ${p.role} (somente leitura)`, description: `URL do session pooler (5432) com o papel somente leitura ${p.role} (SELECT em ${p.schemas.join(", ")}; RLS vale); criado pelo agente em ${today}.`, value: url },
        info: { role: p.role, host, port: 5432, schemas: p.schemas, rotated: Boolean(row) },
      };
    }
  }
}

// ─── Teste de credencial (só leitura; nada é criado) ─────────────────────
export type CheckResult = { env_key: string; ok: boolean; status: number; detail?: Record<string, unknown> };

/**
 * Confere se a credencial do Cofre funciona com uma chamada SÓ DE LEITURA. Nunca devolve o valor:
 * só status e dados não secretos (quantos projetos, situação e validade do token).
 */
export async function checkCredential(envKey: string, value: string, f: Fetch, env: ProviderInput["env"] = {}, acct?: string): Promise<CheckResult | null> {
  const urls = { ...DEFAULT_URLS, ...(env ?? {}) };
  const auth = { Authorization: `Bearer ${value}`, "User-Agent": "VertalDev-Provisioning" };
  switch (envKey) {
    case "SUPABASE_ACCESS_TOKEN": {
      const r = await f(`${urls.supabaseApiUrl}/projects`, { headers: auth });
      const b = await readJson(r);
      if (r.ok && Array.isArray(b)) return { env_key: envKey, ok: true, status: r.status, detail: { projects: b.length } };
      // Token com escopo (sem projects_read): a Supabase responde 403 "Missing required permission(s)" só para token
      // VÁLIDO (inválido = 401). Serve para o provisionamento, que usa pooler + database/query.
      const msg = errDetail(b);
      if (r.status === 403 && /missing required permission/i.test(msg)) return { env_key: envKey, ok: true, status: r.status, detail: { scoped: true, note: msg } };
      return { env_key: envKey, ok: false, status: r.status, detail: { error: msg } };
    }
    case "CLOUDFLARE_TOKEN_CREATOR": {
      // Token de usuário: /user/tokens/verify. Token da conta: /accounts/{id}/tokens/verify.
      let r = await f(`${urls.cloudflareApiUrl}/user/tokens/verify`, { headers: auth });
      let b = await readJson(r);
      let owner = "user";
      if ((!r.ok || b?.success === false) && acct && /^[0-9a-f]{32}$/i.test(acct)) {
        r = await f(`${urls.cloudflareApiUrl}/accounts/${acct.toLowerCase()}/tokens/verify`, { headers: auth });
        b = await readJson(r);
        owner = "account";
      }
      const good = r.ok && b?.success !== false && b?.result?.status === "active";
      return { env_key: envKey, ok: good, status: r.status, detail: good ? { owner, token_status: b.result.status, expires_on: b.result.expires_on ?? null } : { error: errDetail(b) } };
    }
    case "GITMOON_ADMIN_TOKEN":
    case "GITMOON_TOKEN": {
      const r = await f(`${urls.gitmoonApiUrl}/user/keys`, { headers: auth });
      const b = await readJson(r);
      return { env_key: envKey, ok: r.ok, status: r.status, detail: r.ok ? {} : { error: errDetail(b) } };
    }
    default:
      return null;
  }
}
