// Vertal Provisionamento · ações seguras que o agente pode pedir para o DONO da conta
// (criar chave com escopo, token, variável, webhook). Módulo PURO: sem Deno, sem npm,
// roda igual na Edge Function e no Vitest. Doc: docs/PROVISIONING-ACTIONS.md
//
// Regras centrais (pedido do Laércio, 2026-12-18):
//  1. Sempre com a credencial do PRÓPRIO usuário, lida do Cofre dele (kubo_secrets) só no servidor.
//     Nunca a credencial da Vertal.
//  2. O segredo criado vai direto para o Cofre do usuário (ou para o painel de destino, ex.: Railway).
//     Nunca volta para o chat, para o modelo, para log ou para a auditoria. O chat só vê nome + dica mascarada.
//  3. Nada executa sem o "sim" do dono num cartão: prepare → cartão → execute com um token assinado
//     (HMAC, 5 min, uso único, amarrado ao usuário + ação + parâmetros exatos).
//
// Flag (segredo avulso vence o VERTAL_GPU_CONFIG):
//   VERTAL_PROVISIONING_ENABLED   "false" desliga para todos (interruptor, sem deploy). Ausente = ligado para a lista.
//   VERTAL_PROVISIONING_USER_IDS  vazio = só a conta do Laércio; "*" = todos (decisão DELE); lista de UUIDs.
//   VERTAL_PROVISIONING_ACTIONS   vazio = todas; lista = só essas (desligar uma ação sem desligar as outras).

export type Env = Record<string, string | undefined>;

export const PROVISION_ACTIONS = [
  "gitmoon_key",
  "gitmoon_webhook",
  "cloudflare_token",
  "railway_variables",
  "supabase_readonly_db",
] as const;
export type ProvisionActionName = (typeof PROVISION_ACTIONS)[number];

export const PROVISIONING_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const; // Laércio
export const CONFIRM_TTL_SECONDS = 300;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFF = /^(0|false|no|off|nao|não|desligado)$/i;
const ALL = /^(all|todos|\*|everyone)$/i;
export const ENV_NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const RAILWAY_VAR_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

// ─── Flag / allowlist ──────────────────────────────────────────────────────

function fromGpuConfig(env: Env, key: string): string {
  const own = String(env[key] ?? "").trim();
  if (own) return own;
  try {
    const cfg = JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>;
    const v = cfg?.[key];
    return Array.isArray(v) ? v.map(String).join(",") : v === undefined || v === null ? "" : String(v);
  } catch {
    return "";
  }
}

export interface ProvisioningConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  actions: ProvisionActionName[];
}

export function provisioningConfig(env: Env): ProvisioningConfig {
  const en = fromGpuConfig(env, "VERTAL_PROVISIONING_ENABLED");
  if (en && OFF.test(en)) return { enabled: false, allUsers: false, userIds: [], actions: [] };
  const raw = fromGpuConfig(env, "VERTAL_PROVISIONING_USER_IDS").replace(/[[\]"]/g, "");
  const ids = raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s === "*" || UUID_RE.test(s));
  const own = ids.filter((s) => s !== "*");
  const acts = fromGpuConfig(env, "VERTAL_PROVISIONING_ACTIONS").replace(/[[\]"]/g, "")
    .split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s): s is ProvisionActionName => (PROVISION_ACTIONS as readonly string[]).includes(s));
  return {
    enabled: true,
    allUsers: ALL.test(raw.trim()) || ids.includes("*"),
    userIds: own.length ? own : [...PROVISIONING_OWNER_IDS],
    actions: acts.length ? acts : [...PROVISION_ACTIONS],
  };
}

export function provisioningAllowed(cfg: ProvisioningConfig, userId: string | null | undefined, action?: ProvisionActionName): boolean {
  if (!cfg.enabled || !userId) return false;
  if (!(cfg.allUsers || cfg.userIds.includes(String(userId).trim().toLowerCase()))) return false;
  return action ? cfg.actions.includes(action) : true;
}

// ─── Credenciais do usuário (lidas do Cofre dele) ──────────────────────────

/**
 * Para cada ação, as variáveis do Cofre que servem de credencial, em ordem de preferência
 * (a primeira que existir é usada). Nenhuma delas pode ser o destino ("save_as") da mesma ação:
 * senão a ação apagaria a própria credencial.
 */
export const CREDENTIAL_KEYS: Record<ProvisionActionName, string[][]> = {
  // Chave GitMoon com escopo keys:write (cria outras chaves com escopo, repositórios e validade menores ou iguais).
  gitmoon_key: [["GITMOON_ADMIN_TOKEN", "GITMOON_TOKEN"]],
  // Chave GitMoon com escopo webhooks.
  gitmoon_webhook: [["GITMOON_ADMIN_TOKEN", "GITMOON_TOKEN", "GITMOON_API_KEY"]],
  // Token Cloudflare com permissão de criar tokens (Account API Tokens Write / API Tokens Write) + id da conta.
  cloudflare_token: [["CLOUDFLARE_TOKEN_CREATOR"], ["CLOUDFLARE_ACCOUNT_ID"]],
  // Token da conta/time Railway (Bearer) ou token do projeto (Project-Access-Token).
  railway_variables: [["RAILWAY_API_TOKEN", "RAILWAY_TOKEN", "RAILWAY_PROJECT_TOKEN"]],
  // Personal access token da Supabase (Management API).
  supabase_readonly_db: [["SUPABASE_ACCESS_TOKEN"]],
};

export const DEFAULT_SAVE_AS: Record<ProvisionActionName, string | null> = {
  gitmoon_key: "GITMOON_API_KEY",
  gitmoon_webhook: "GITMOON_WEBHOOK_SECRET",
  cloudflare_token: "CLOUDFLARE_API_TOKEN",
  railway_variables: null, // não cria segredo: o valor vai do Cofre para o Railway
  supabase_readonly_db: "SUPABASE_DB_URL_RO",
};

export function allCredentialKeys(action: ProvisionActionName): string[] {
  return CREDENTIAL_KEYS[action].flat();
}

/** Escolhe, entre as variáveis visíveis no Cofre, a credencial de cada grupo. null = falta. */
export function pickCredentialKeys(action: ProvisionActionName, available: Iterable<string>): { picked: string[]; missing: string[][] } {
  const have = new Set([...available].map((k) => String(k).toUpperCase()));
  const picked: string[] = [];
  const missing: string[][] = [];
  for (const group of CREDENTIAL_KEYS[action]) {
    const hit = group.find((k) => have.has(k));
    if (hit) picked.push(hit);
    else missing.push(group);
  }
  return { picked, missing };
}

// ─── Parâmetros de cada ação ───────────────────────────────────────────────

export const GITMOON_KEY_SCOPES = ["repo:read", "repo:write", "issues", "pulls", "forum", "ai", "webhooks", "mirrors", "notifications", "statuses"] as const;
/** 0 = sem validade (padrão, pedido do Laércio 2026-12-19: "Tem que ser validade eterna"). O GitMoon só aceita 0
 *  quando a chave do Cofre também não vence; senão responde *_escalation e nada é criado. */
export const GITMOON_EXPIRY_DAYS = [0, 7, 30, 90, 365] as const;
export const DEFAULT_EXPIRY_DAYS = 0;
const NEVER_RE = /^(0|never|nunca|none|no|sem( validade)?|eterna?|eterno|permanente|infinit[ao])$/i;

/** expires_days → número: ausente/null/"never"/"nunca"/"sem validade" = 0 (sem validade). NaN se inválido. */
export function parseExpiryDays(raw: unknown): number {
  if (raw === undefined || raw === null || raw === "" || raw === false) return DEFAULT_EXPIRY_DAYS;
  if (typeof raw === "string" && NEVER_RE.test(raw.trim())) return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

/** Texto da validade para cartão e Cofre. */
export function expiryLabel(days: number): string {
  return days === 0 ? "sem validade" : `${days} dias`;
}
export const GITMOON_WEBHOOK_EVENTS = ["*", "push", "create", "delete", "issues", "issue_comment", "pull_request", "pull_request_review", "release", "status", "repository", "ping"] as const;

export type ProvisionParams =
  | { action: "gitmoon_key"; repo: string; scopes: string[]; expires_days: number; name: string; save_as: string }
  | { action: "gitmoon_webhook"; repo: string; url: string; events: string[]; save_as: string }
  | { action: "cloudflare_token"; name: string; permissions: string[]; expires_days: number; save_as: string; account_id?: string }
  | { action: "railway_variables"; project_id: string; environment_id: string; service_id: string; variables: RailwayVar[]; skip_deploys: boolean }
  | { action: "supabase_readonly_db"; project_ref: string; role: string; schemas: string[]; conn_limit: number; statement_timeout_s: number; save_as: string; rotate: boolean };

export type RailwayVar = { name: string; from_cofre: string } | { name: string; value: string };

export type Parsed<T> = { ok: true; data: T } | { ok: false; error: string };

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x, 120)).filter(Boolean) : typeof v === "string" && v.trim() ? v.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean) : []);

const GITMOON_REPO_RE = /^(?:(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,63}\/)?[A-Za-z0-9][A-Za-z0-9._-]{0,99}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const RAILWAY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUPABASE_REF_RE = /^[a-z0-9]{20}$/;
const PG_ROLE_RE = /^[a-z][a-z0-9_]{2,40}$/;
const PG_SCHEMA_RE = /^[a-z_][a-z0-9_]{0,62}$/;
const CF_ACCOUNT_RE = /^[0-9a-f]{32}$/i;
const RESERVED_ROLES = /^(postgres|authenticator|anon|authenticated|service_role|dashboard_user|pgbouncer|supabase_\w*|pg_\w*|cli_login_\w*|realtime\w*|storage\w*|graphql\w*)$/;
const BLOCKED_SCHEMAS = new Set(["auth", "vault", "storage", "pgsodium", "pgsodium_masks", "supabase_functions", "supabase_migrations", "realtime", "extensions", "graphql", "graphql_public", "net", "cron"]);
/** Permissões Cloudflare que deixariam o token criar outros tokens (escalada): sempre recusadas. */
const CF_BLOCKED_PERMISSION = /api\s*tokens?|user\s*details\s*write|memberships?\s*write|billing\s*write|account\s*settings\s*write/i;

function saveAs(raw: unknown, action: ProvisionActionName): Parsed<string> {
  const def = DEFAULT_SAVE_AS[action] ?? "";
  const key = (str(raw, 64) || def).toUpperCase();
  if (!ENV_NAME_RE.test(key)) return { ok: false, error: "Nome da variável do Cofre inválido (use LETRAS_MAIUSCULAS e _)." };
  if (allCredentialKeys(action).includes(key)) return { ok: false, error: `${key} é a credencial que esta ação usa; escolha outro nome para o novo segredo.` };
  return { ok: true, data: key };
}

/** URL pública https (webhook). Recusa localhost, IP privado e credenciais na URL. */
export function isPublicHttpsUrl(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h.includes(".") || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return false;
  }
  if (h.includes(":")) return false; // IPv6 literal: fora
  return true;
}

/** Valor literal que tem cara de segredo (não pode ir pelo chat: tem que vir do Cofre). */
export function looksLikeSecret(name: string, value: string): boolean {
  if (/(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASS|PRIVATE|CREDENTIAL|DSN|DATABASE_URL|DB_URL|AUTH)/i.test(name)) return true;
  if (/^(sk|rk|pk)_(live|test)_|^gh[pousr]_|^github_pat_|^gitmoon_|^gitmoom_|^vtl_|^xox[abpr]-|^eyJ[A-Za-z0-9_-]{10,}|^AKIA[0-9A-Z]{16}|^sbp_|^AIza/.test(value)) return true;
  if (/:\/\/[^/\s:@]+:[^@\s]+@/.test(value)) return true; // URL com senha
  // Longo e sem espaços, com mistura de letras e números = provável token.
  return value.length >= 32 && !/\s/.test(value) && /[a-z]/i.test(value) && /\d/.test(value);
}

export function parseProvisionParams(raw: unknown): Parsed<ProvisionParams> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Pedido vazio." };
  const a = raw as Record<string, unknown>;
  const action = str(a.action, 40) as ProvisionActionName;
  if (!(PROVISION_ACTIONS as readonly string[]).includes(action)) return { ok: false, error: "Ação desconhecida." };

  switch (action) {
    case "gitmoon_key": {
      const repo = str(a.repo, 170);
      if (!GITMOON_REPO_RE.test(repo)) return { ok: false, error: "Informe um repositório do GitMoon (nome ou id)." };
      const scopes = [...new Set(["repo:read", ...list(a.scopes).map((s) => s.toLowerCase())])];
      const bad = scopes.find((s) => !(GITMOON_KEY_SCOPES as readonly string[]).includes(s));
      if (bad) return { ok: false, error: bad === "admin" ? "Chave com escopo admin não é criada pelo agente." : `Escopo desconhecido: ${bad}.` };
      const days = parseExpiryDays(a.expires_days);
      if (!(GITMOON_EXPIRY_DAYS as readonly number[]).includes(days)) return { ok: false, error: "Validade: sem validade (0), 7, 30, 90 ou 365 dias." };
      const sv = saveAs(a.save_as, action);
      if (!sv.ok) return sv;
      const name = str(a.name, 80) || `Vertal · ${repo}`;
      return { ok: true, data: { action, repo, scopes: scopes.sort(), expires_days: days, name, save_as: sv.data } };
    }
    case "gitmoon_webhook": {
      const repo = str(a.repo, 170);
      if (!GITMOON_REPO_RE.test(repo)) return { ok: false, error: "Informe um repositório do GitMoon (nome ou id)." };
      const url = str(a.url, 500);
      if (!isPublicHttpsUrl(url)) return { ok: false, error: "O webhook precisa de um endereço https público." };
      const events = [...new Set(list(a.events).map((e) => e.toLowerCase()))];
      const ev = events.length ? events : ["push"];
      const bad = ev.find((e) => !(GITMOON_WEBHOOK_EVENTS as readonly string[]).includes(e));
      if (bad) return { ok: false, error: `Evento desconhecido: ${bad}.` };
      const sv = saveAs(a.save_as, action);
      if (!sv.ok) return sv;
      return { ok: true, data: { action, repo, url, events: ev.sort(), save_as: sv.data } };
    }
    case "cloudflare_token": {
      const permissions = [...new Set(list(Array.isArray(a.permissions) ? a.permissions : typeof a.permissions === "string" ? (a.permissions as string).split(/[,;]+/) : []).map((p) => p.replace(/\s+/g, " ").trim()))].filter(Boolean);
      if (!permissions.length) return { ok: false, error: "Diga quais permissões o token precisa (ex.: Workers Scripts Write)." };
      if (permissions.length > 10) return { ok: false, error: "No máximo 10 permissões por token." };
      const blocked = permissions.find((p) => CF_BLOCKED_PERMISSION.test(p));
      if (blocked) return { ok: false, error: `A permissão "${blocked}" não é criada pelo agente (daria poder de criar tokens ou mexer na conta).` };
      const days = parseExpiryDays(a.expires_days);
      if (!Number.isInteger(days) || days < 0 || days > 365) return { ok: false, error: "Validade do token: sem validade (0) ou de 1 a 365 dias." };
      const accountId = str(a.account_id, 40);
      if (accountId && !CF_ACCOUNT_RE.test(accountId)) return { ok: false, error: "Id da conta Cloudflare inválido." };
      const sv = saveAs(a.save_as, action);
      if (!sv.ok) return sv;
      const name = str(a.name, 80) || `Vertal · ${permissions[0]}`;
      return { ok: true, data: { action, name, permissions: permissions.sort(), expires_days: days, save_as: sv.data, ...(accountId ? { account_id: accountId.toLowerCase() } : {}) } };
    }
    case "railway_variables": {
      const project_id = str(a.project_id, 40), environment_id = str(a.environment_id, 40), service_id = str(a.service_id, 40);
      if (![project_id, environment_id, service_id].every((x) => RAILWAY_ID_RE.test(x))) return { ok: false, error: "Informe project_id, environment_id e service_id do Railway (UUIDs)." };
      const rawVars = Array.isArray(a.variables) ? a.variables : [];
      if (!rawVars.length) return { ok: false, error: "Nenhuma variável para gravar." };
      if (rawVars.length > 20) return { ok: false, error: "No máximo 20 variáveis por vez." };
      const vars: RailwayVar[] = [];
      const seen = new Set<string>();
      for (const v of rawVars) {
        const o = (v ?? {}) as Record<string, unknown>;
        const name = str(o.name, 128);
        if (!RAILWAY_VAR_RE.test(name)) return { ok: false, error: `Nome de variável inválido: ${name || "(vazio)"}.` };
        if (seen.has(name)) return { ok: false, error: `Variável repetida: ${name}.` };
        seen.add(name);
        const from = str(o.from_cofre, 64).toUpperCase();
        if (from) {
          if (!ENV_NAME_RE.test(from)) return { ok: false, error: `Variável do Cofre inválida: ${from}.` };
          vars.push({ name, from_cofre: from });
          continue;
        }
        if (typeof o.value !== "string") return { ok: false, error: `${name}: use from_cofre (segredo do Cofre) ou um valor comum.` };
        const value = o.value;
        if (value.length > 2000) return { ok: false, error: `${name}: valor longo demais.` };
        if (looksLikeSecret(name, value)) return { ok: false, error: `${name} parece um segredo: guarde no Cofre e use from_cofre (o valor nunca passa pelo chat).` };
        vars.push({ name, value });
      }
      vars.sort((x, y) => x.name.localeCompare(y.name));
      return { ok: true, data: { action, project_id: project_id.toLowerCase(), environment_id: environment_id.toLowerCase(), service_id: service_id.toLowerCase(), variables: vars, skip_deploys: a.skip_deploys === true } };
    }
    case "supabase_readonly_db": {
      const project_ref = str(a.project_ref, 40).toLowerCase();
      if (!SUPABASE_REF_RE.test(project_ref)) return { ok: false, error: "Informe o ref do projeto Supabase (20 letras/números)." };
      const role = (str(a.role, 41) || "vertal_readonly").toLowerCase();
      if (!PG_ROLE_RE.test(role) || RESERVED_ROLES.test(role)) return { ok: false, error: "Nome de papel inválido ou reservado (use letras minúsculas, números e _; ex.: app_readonly)." };
      const schemas = [...new Set(list(a.schemas).map((s) => s.toLowerCase()))];
      const sc = schemas.length ? schemas : ["public"];
      if (sc.length > 5) return { ok: false, error: "No máximo 5 schemas." };
      const badSchema = sc.find((s) => !PG_SCHEMA_RE.test(s) || BLOCKED_SCHEMAS.has(s) || s.startsWith("pg_"));
      if (badSchema) return { ok: false, error: `Schema não permitido: ${badSchema}.` };
      const conn = Number(a.conn_limit ?? 5);
      if (!Number.isInteger(conn) || conn < 1 || conn > 20) return { ok: false, error: "Limite de conexões: de 1 a 20." };
      const tmo = Number(a.statement_timeout_s ?? 60);
      if (!Number.isInteger(tmo) || tmo < 1 || tmo > 600) return { ok: false, error: "Tempo máximo por consulta: de 1 a 600 s." };
      const sv = saveAs(a.save_as, action);
      if (!sv.ok) return sv;
      return { ok: true, data: { action, project_ref, role, schemas: sc.sort(), conn_limit: conn, statement_timeout_s: tmo, save_as: sv.data, rotate: a.rotate === true } };
    }
  }
}

/** Variáveis do Cofre que a ação LÊ além da credencial (ex.: Railway from_cofre). */
export function cofreReads(p: ProvisionParams): string[] {
  if (p.action === "railway_variables") return [...new Set(p.variables.flatMap((v) => ("from_cofre" in v ? [v.from_cofre] : [])))];
  return [];
}

/** Variável do Cofre que a ação ESCREVE (null = nenhuma). */
export function cofreWrite(p: ProvisionParams): string | null {
  return "save_as" in p ? p.save_as : null;
}

// ─── Cartão de confirmação ─────────────────────────────────────────────────

export function describeProvision(p: ProvisionParams, ctx: { credentialKeys: string[]; overwrites: boolean }): string {
  const cred = ctx.credentialKeys.length ? ` Usa ${ctx.credentialKeys.join(" + ")} do seu Cofre.` : "";
  const save = (k: string) => ctx.overwrites ? ` O valor novo SUBSTITUI o atual de ${k} no seu Cofre.` : ` O valor vai direto para o seu Cofre como ${k} e não aparece no chat.`;
  switch (p.action) {
    case "gitmoon_key":
      return `Criar uma chave do GitMoon "${p.name}" só para ${p.repo}, escopos ${p.scopes.join(", ")}, validade: ${expiryLabel(p.expires_days)}.${save(p.save_as)}${cred}`;
    case "gitmoon_webhook":
      return `Criar um webhook no GitMoon em ${p.repo} → ${p.url} (eventos: ${p.events.join(", ")}), com segredo de assinatura novo (HMAC).${save(p.save_as)}${cred}`;
    case "cloudflare_token":
      return `Criar um token da Cloudflare "${p.name}" com: ${p.permissions.join(", ")}; validade: ${expiryLabel(p.expires_days)}${p.account_id ? `, conta ${p.account_id.slice(0, 8)}…` : ""}.${save(p.save_as)}${cred}`;
    case "railway_variables": {
      const lines = p.variables.map((v) => ("from_cofre" in v ? `${v.name} = (do Cofre: ${v.from_cofre})` : `${v.name} = ${v.value.length > 60 ? `${v.value.slice(0, 60)}…` : v.value}`));
      return `Gravar ${p.variables.length} variável(is) no Railway (serviço ${p.service_id.slice(0, 8)}…, ambiente ${p.environment_id.slice(0, 8)}…): ${lines.join("; ")}.${p.skip_deploys ? " Sem redeploy agora." : " O Railway faz um redeploy do serviço."} Valores do Cofre vão direto, sem passar pelo chat.${cred}`;
    }
    case "supabase_readonly_db":
      return `${p.rotate ? "Trocar a senha do" : "Criar o"} papel SOMENTE LEITURA "${p.role}" no projeto Supabase ${p.project_ref} (SELECT em ${p.schemas.join(", ")}; RLS continua valendo; até ${p.conn_limit} conexões; ${p.statement_timeout_s}s por consulta) e montar a URL do session pooler (porta 5432).${save(p.save_as)}${cred}`;
  }
}

// ─── Token de confirmação (HMAC, uso único) ────────────────────────────────

/** JSON com chaves em ordem: os mesmos parâmetros dão sempre o mesmo texto. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as Record<string, unknown>).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

const enc = new TextEncoder();
function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", enc.encode(`vertal-provisioning-v1|${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}
async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
}

export interface ConfirmClaims { u: string; a: ProvisionActionName; h: string; n: string; e: number }

export async function signConfirmToken(secret: string, userId: string, p: ProvisionParams, nowS = Math.floor(Date.now() / 1000), nonce?: string): Promise<{ token: string; nonce: string; expiresAt: number }> {
  if (!secret) throw new Error("provisioning secret missing");
  const n = nonce ?? b64url(crypto.getRandomValues(new Uint8Array(16)));
  const claims: ConfirmClaims = { u: userId.toLowerCase(), a: p.action, h: await sha256Hex(canonicalJson(p)), n, e: nowS + CONFIRM_TTL_SECONDS };
  const body = b64url(enc.encode(JSON.stringify(claims)));
  const sig = b64url(await hmac(secret, body));
  return { token: `${body}.${sig}`, nonce: n, expiresAt: claims.e };
}

export type VerifyResult = { ok: true; claims: ConfirmClaims } | { ok: false; error: "bad_token" | "expired" | "mismatch" };

/** Confere assinatura, validade e se o token é deste usuário E destes parâmetros exatos. */
export async function verifyConfirmToken(secret: string, token: unknown, userId: string, p: ProvisionParams, nowS = Math.floor(Date.now() / 1000)): Promise<VerifyResult> {
  if (!secret || typeof token !== "string" || token.length > 2000) return { ok: false, error: "bad_token" };
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return { ok: false, error: "bad_token" };
  let claims: ConfirmClaims;
  try {
    if (!safeEqual(fromB64url(sig), await hmac(secret, body))) return { ok: false, error: "bad_token" };
    claims = JSON.parse(new TextDecoder().decode(fromB64url(body))) as ConfirmClaims;
  } catch {
    return { ok: false, error: "bad_token" };
  }
  if (typeof claims?.e !== "number" || claims.e < nowS) return { ok: false, error: "expired" };
  if (claims.u !== userId.toLowerCase() || claims.a !== p.action || claims.h !== (await sha256Hex(canonicalJson(p)))) return { ok: false, error: "mismatch" };
  return { ok: true, claims };
}

// ─── Mensagens ─────────────────────────────────────────────────────────────

export const PROVISION_ERRORS: Record<string, string> = {
  not_enabled: "Ações de provisionamento ainda não estão liberadas para esta conta.",
  bad_request: "Pedido inválido.",
  missing_credentials: "Falta a credencial no seu Cofre.",
  confirmation_required: "Esta ação precisa do seu sim no cartão.",
  bad_token: "A confirmação não vale (assinatura inválida). Nada foi feito.",
  expired: "A confirmação venceu (5 minutos). Nada foi feito; peça de novo.",
  mismatch: "A confirmação não bate com o pedido. Nada foi feito.",
  replayed: "Essa confirmação já foi usada. Nada foi feito de novo.",
  provider_unauthorized: "O serviço recusou a sua credencial do Cofre (inválida ou sem permissão).",
  provider_forbidden: "A sua credencial do Cofre não tem permissão para isso.",
  provider_not_found: "Não encontrei esse projeto/repositório/serviço com a sua credencial.",
  provider_unsupported: "Esse serviço ainda não oferece essa operação pela API.",
  provider_conflict: "Já existe (ou bateu num limite do plano) no serviço.",
  provider_plan_limit: "O plano da sua conta no serviço já está no limite de chaves ativas. Revogue uma chave ou mude de plano; nada foi criado.",
  provider_missing_scope: "A chave do Cofre não pode criar chaves: no GitMoon ela precisa do escopo keys:write (crie uma assim em gitmoon.dev → Settings → API keys).",
  provider_escalation: "A chave nova pediria mais acesso (escopo, repositório ou validade) do que a chave do Cofre tem. Nada foi criado.",
  provider_error: "O serviço não respondeu como esperado. Nada foi salvo.",
  role_exists: "Esse papel já existe no banco. Peça para trocar a senha (rotate) ou use outro nome.",
  role_not_ours: "Esse papel existe e não foi criado pelo Vertal; não mexo nele.",
  unknown_permission: "Permissão da Cloudflare não encontrada.",
  cofre_missing_value: "Uma variável pedida não está no seu Cofre.",
  cofre_save_failed: "O segredo foi criado, mas não consegui salvar no Cofre. Revogue-o no serviço e tente de novo.",
};

export function providerErrorCode(status: number): string {
  if (status === 401) return "provider_unauthorized";
  if (status === 403) return "provider_forbidden";
  if (status === 404) return "provider_not_found";
  if (status === 405 || status === 501) return "provider_unsupported";
  if (status === 409 || status === 422 || status === 429) return "provider_conflict";
  return "provider_error";
}

// ─── Chat (ferramenta "provision") ─────────────────────────────────────────

export interface ProvisionAgentAction { tool: "provision"; params: Record<string, unknown> }

/** Ação do modelo → só a forma; a validação real é no servidor (prepare). Token do modelo é descartado. */
export function parseProvisionAgentAction(raw: unknown): ProvisionAgentAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const src = (a.params && typeof a.params === "object" ? a.params : a) as Record<string, unknown>;
  const action = str(src.action, 40);
  if (!(PROVISION_ACTIONS as readonly string[]).includes(action)) return null;
  const params: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === "tool" || k === "params" || /token|confirm|secret_value|password|value_plain/i.test(k)) continue;
    params[k] = v;
  }
  return { tool: "provision", params };
}

const PROVISION_HINTS = /\b(chave( de api| com escopo)?|api ?key|token|webhook|vari[aá]ve(l|is)( de ambiente)?|env(ironment)? var|secret|segredo|railway|cloudflare|supabase|pooler|gitmoon|gitmoom|somente leitura|read[- ]?only|provision\w*)\b/i;
export function wantsProvisioning(userTexts: string[]): boolean {
  return userTexts.slice(-6).some((t) => PROVISION_HINTS.test(String(t)) || String(t).includes('"tool":"provision"'));
}

export const PROVISION_TOOL_PROMPT =
  `- {"tool":"provision","params":{"action":"gitmoon_key|gitmoon_webhook|cloudflare_token|railway_variables|supabase_readonly_db", ...}} → cria credenciais e configura serviços DO PRÓPRIO usuário com a credencial que ELE guardou no Cofre. O usuário confirma num cartão antes; o segredo criado vai direto para o Cofre dele e você NUNCA vê o valor (só o nome da variável). Campos por ação:\n` +
  `  · gitmoon_key: repo ("dono/nome"), scopes (repo:read, repo:write, issues, pulls, webhooks, statuses…; nunca admin), expires_days (0 = sem validade, o padrão | 7|30|90|365), save_as (padrão GITMOON_API_KEY). Cofre precisa de GITMOON_ADMIN_TOKEN (chave GitMoon com escopo keys:write).\n` +
  `  · gitmoon_webhook: repo, url (https público), events (padrão ["push"]), save_as (padrão GITMOON_WEBHOOK_SECRET). Cofre: GITMOON_ADMIN_TOKEN ou GITMOON_TOKEN.\n` +
  `  · cloudflare_token: permissions (nomes da Cloudflare, ex.: ["Workers Scripts Write","Account Settings Read"]), expires_days (0 = sem validade, o padrão | 1–365), save_as (padrão CLOUDFLARE_API_TOKEN). Cofre: CLOUDFLARE_TOKEN_CREATOR + CLOUDFLARE_ACCOUNT_ID.\n` +
  `  · railway_variables: project_id, environment_id, service_id (UUIDs), variables [{"name":"X","from_cofre":"COFRE_KEY"} ou {"name":"X","value":"valor comum, nunca segredo"}], skip_deploys. Cofre: RAILWAY_API_TOKEN (ou RAILWAY_PROJECT_TOKEN).\n` +
  `  · supabase_readonly_db: project_ref, role (padrão vertal_readonly), schemas (padrão ["public"]), save_as (padrão SUPABASE_DB_URL_RO). Cofre: SUPABASE_ACCESS_TOKEN.`;

export const PROVISION_CHAT_RULES =
  `PROVISIONAMENTO: para criar chave/token/webhook/variável/acesso de banco do usuário use a ferramenta provision. Nunca peça para colar senha, token ou chave no chat: se faltar a credencial no Cofre, diga qual variável guardar em Cofre (o resultado da ferramenta diz) e pare. Nunca escreva o valor de um segredo; fale só do nome da variável. Só diga "criado/pronto" depois do resultado ok da ferramenta.`;
