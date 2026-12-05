/**
 * DNS dos clientes pelo Vertal Chat e pelo Vertal Code (Vibe Code / VERTAL Code AI).
 *
 * Pedido do Laércio (05/12/2026, "Sim" e "E o Vertal Code"): o cliente pede no chat "aponta meu domínio para
 * meu site", "adiciona o MX do Google", "lista meu DNS"… e a IA faz pelos nameservers da Vertal
 * (ns1/ns2.vertal.app), usando as ferramentas de DNS do balcão de domínios do Vertal.app
 * (kuboprotocol/vertal PR #55: POST https://vertal.app/api/public/v1/domains/dns/tools/<nome>).
 *
 * Identidade (pedido do Laércio, 05/12/2026: "Ligue essa chave o cliente não precisa saber dessas coisas"):
 * a vertal.dev fala com a vertal.app servidor-a-servidor, com um segredo compartilhado (VERTAL_APP_SERVICE_SECRET)
 * e assinatura HMAC por chamada (timestamp + nonce + corpo), levando o id do usuário logado e o e-mail
 * CONFIRMADO dele. A vertal.app liga (ou cria) a conta dela por esse e-mail. O cliente não cria nem cola chave.
 *
 * Este módulo é PURO (sem Deno, DOM, banco; rede só pelo `fetch` injetado), para rodar igual nas edge
 * functions e nos testes (vitest).
 *
 * Segurança (resumo; detalhes em docs/VERTAL-CHAT-DNS.md):
 *  - O segredo de serviço (VERTAL_APP_SERVICE_SECRET) só existe no servidor. Nunca vai ao navegador, ao
 *    modelo, ao log nem à mensagem de erro. Sem e-mail confirmado, nada é chamado.
 *  - Mudança arriscada: o Vertal.app NÃO executa na 1ª chamada; devolve resumo + token (10 min, preso ao
 *    usuário/ferramenta/argumentos). O token nunca vai ao modelo: fica selado (AES-GCM) no servidor da
 *    Vertal e só é usado depois de um "sim" explícito do cliente (clique no cartão do chat ou "sim"
 *    digitado no Vertal Code). O modelo não consegue confirmar: `confirmationToken` que ele mandar é descartado.
 *
 * Flags (secret próprio OU chave dentro de VERTAL_GPU_CONFIG; o secret próprio vence) — desligado por padrão:
 *   VERTAL_CHAT_DNS_TOOLS_ENABLED / VERTAL_CHAT_DNS_TOOLS_USER_IDS   Vertal Chat
 *   VERTAL_CODE_DNS_TOOLS_ENABLED / VERTAL_CODE_DNS_TOOLS_USER_IDS   Vibe Code e VERTAL Code AI
 *   *_USER_IDS vazio = só a conta do Laércio; "*" = todos (decisão dele, nunca o padrão).
 *   VERTAL_DNS_TOOLS_BASE_URL   padrão https://vertal.app (só https).
 *   VERTAL_DNS_TOOLS_SEAL_SECRET   opcional; sem ele a chave do selo é derivada de SUPABASE_SERVICE_ROLE_KEY.
 *   VERTAL_APP_SERVICE_SECRET   segredo compartilhado com a vertal.app (= VERTAL_DEV_SERVICE_SECRET lá), 32+ caracteres.
 *                               Só secret próprio (nunca dentro de VERTAL_GPU_CONFIG). Sem ele: "DNS indisponível".
 */

type Env = Record<string, string | undefined>;

// ---------------------------------------------------------------------------
// Ferramentas (espelho de kuboprotocol/vertal src/lib/domains/dns/agent-tools.ts, sem confirmationToken)
// ---------------------------------------------------------------------------

export const DNS_TOOL_NAMES = [
  "dns_list_records",
  "dns_check_delegation",
  "dns_create_zone",
  "dns_upsert_record",
  "dns_delete_record",
  "dns_delete_zone",
  "dns_apply_preset",
] as const;
export type DnsToolName = (typeof DNS_TOOL_NAMES)[number];

/** always = o Vertal.app sempre pede confirmação; sensitive = só quando a mudança é sensível (MX, NS, raiz, sobrescrever). */
export const DNS_CONFIRM_POLICY: Record<DnsToolName, "always" | "sensitive" | "never"> = {
  dns_list_records: "never",
  dns_check_delegation: "never",
  dns_create_zone: "never",
  dns_upsert_record: "sensitive",
  dns_delete_record: "always",
  dns_delete_zone: "always",
  dns_apply_preset: "always",
};

export const DNS_READ_ONLY: ReadonlySet<DnsToolName> = new Set(["dns_list_records", "dns_check_delegation"]);
export const DNS_RECORD_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "NS", "CAA", "SRV"] as const;
export const DNS_PRESETS = ["vertal_site", "dona_maria", "google_workspace", "microsoft_365", "zoho_mail"] as const;
export type DnsPreset = (typeof DNS_PRESETS)[number];

/** Nome do secret (env da edge function) com o segredo compartilhado com a vertal.app. Não é do cliente. */
export const DNS_SERVICE_SECRET_ENV = "VERTAL_APP_SERVICE_SECRET";

const domainProp = { type: "string", description: "Domínio do cliente, ex.: 'lojadamaria.com.br'" };
const valueItem = {
  type: "object",
  required: ["value"],
  properties: {
    value: { type: "string", description: "IPv4 (A), IPv6 (AAAA), nome de host (CNAME/MX/NS/SRV), texto (TXT) ou domínio da CA (CAA)" },
    priority: { type: "integer", minimum: 0, maximum: 65535, description: "MX e SRV (menor = preferido)" },
    weight: { type: "integer", minimum: 0, maximum: 65535, description: "SRV" },
    port: { type: "integer", minimum: 1, maximum: 65535, description: "SRV" },
    flags: { type: "integer", enum: [0, 128], description: "CAA" },
    tag: { type: "string", enum: ["issue", "issuewild", "iodef"], description: "CAA" },
  },
};
const CONFIRM_NOTE = " Mudança arriscada volta como confirmation_required: NADA mudou; mostre o resumo ao cliente e espere o \"sim\" dele (a Vertal confirma sozinha depois do sim; você nunca confirma).";

export interface DnsToolDef {
  type: "function";
  function: { name: DnsToolName; description: string; parameters: Record<string, unknown> };
}

/** Definições no formato OpenAI (function calling) — servem à API Vertal AI (PR #412) e viram linhas do prompt JSON. */
export const DNS_TOOLS: DnsToolDef[] = [
  {
    type: "function",
    function: {
      name: "dns_list_records",
      description: "Lista os registros DNS do domínio do cliente nos servidores da Vertal (ns1/ns2.vertal.app). Só leitura.",
      parameters: { type: "object", required: ["domain"], properties: { domain: domainProp } },
    },
  },
  {
    type: "function",
    function: {
      name: "dns_check_delegation",
      description: "Confere (DNS público) se o domínio já usa ns1.vertal.app e ns2.vertal.app e traz o passo a passo para trocar no registrador. Só leitura.",
      parameters: { type: "object", required: ["domain"], properties: { domain: domainProp } },
    },
  },
  {
    type: "function",
    function: {
      name: "dns_create_zone",
      description: "Ativa o DNS do domínio nos servidores da Vertal (uma vez, antes de criar registros). Não mexe no registrador: o cliente ainda aponta o domínio para ns1/ns2.vertal.app.",
      parameters: { type: "object", required: ["domain"], properties: { domain: domainProp } },
    },
  },
  {
    type: "function",
    function: {
      name: "dns_upsert_record",
      description: "Cria ou troca um registro (todos os valores de nome+tipo). name relativo: '' ou '@' = raiz, 'www', '_dmarc'. Tipos: A, AAAA, CNAME, MX, TXT, NS (só subdomínio), CAA, SRV. Sem CNAME na raiz." + CONFIRM_NOTE,
      parameters: {
        type: "object",
        required: ["domain", "name", "type", "values"],
        properties: {
          domain: domainProp,
          name: { type: "string" },
          type: { type: "string", enum: [...DNS_RECORD_TYPES] },
          ttl: { type: "integer", minimum: 60, maximum: 86400, default: 3600 },
          values: { type: "array", minItems: 1, maxItems: 20, items: valueItem },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "dns_delete_record",
      description: "Apaga um registro (nome+tipo). Sempre pede a confirmação do cliente." + CONFIRM_NOTE,
      parameters: {
        type: "object",
        required: ["domain", "name", "type"],
        properties: { domain: domainProp, name: { type: "string" }, type: { type: "string", enum: [...DNS_RECORD_TYPES] } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "dns_delete_zone",
      description: "Desativa o DNS do domínio na Vertal (apaga a zona inteira; site e e-mail param se o domínio ainda apontar para a Vertal). Sempre pede confirmação." + CONFIRM_NOTE,
      parameters: { type: "object", required: ["domain"], properties: { domain: domainProp } },
    },
  },
  {
    type: "function",
    function: {
      name: "dns_apply_preset",
      description: "Aplica um atalho pronto: 'vertal_site' (aponta para o site Vertal do cliente, precisa de slug), 'dona_maria' (loja, precisa de slug), 'google_workspace', 'microsoft_365', 'zoho_mail' (trocam o MX). Sempre pede confirmação." + CONFIRM_NOTE,
      parameters: {
        type: "object",
        required: ["domain", "preset"],
        properties: { domain: domainProp, preset: { type: "string", enum: [...DNS_PRESETS] }, slug: { type: "string" } },
      },
    },
  },
];

export function isDnsToolName(v: unknown): v is DnsToolName {
  return typeof v === "string" && (DNS_TOOL_NAMES as readonly string[]).includes(v);
}

// ---------------------------------------------------------------------------
// Flags
// ---------------------------------------------------------------------------

export const DNS_TOOLS_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio (mesmo dono da persona v2)
export const DEFAULT_DNS_TOOLS_BASE_URL = "https://vertal.app";
export type DnsSurface = "chat" | "code";

const TRUTHY = /^(1|true|yes|on|sim)$/i;
const DNS_FLAG_KEY = /^VERTAL_(?:CHAT_DNS_TOOLS|CODE_DNS_TOOLS|DNS_TOOLS)_[A-Z_]+$/;

/** Puxa as chaves de DNS de VERTAL_GPU_CONFIG (o secret próprio vence). Não lê nem muda outras chaves. */
export function dnsEnvFrom(env: Env): Env {
  const out: Env = { ...(env ?? {}) };
  const raw = String(env?.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!DNS_FLAG_KEY.test(k) || String(out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface DnsToolsConfig {
  surface: DnsSurface;
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  baseUrl: string;
  timeoutMs: number;
}

export function loadDnsToolsConfig(envIn: Env, surface: DnsSurface): DnsToolsConfig {
  const env = dnsEnvFrom(envIn ?? {});
  const prefix = surface === "chat" ? "VERTAL_CHAT_DNS_TOOLS" : "VERTAL_CODE_DNS_TOOLS";
  const enabled = TRUTHY.test(String(env[`${prefix}_ENABLED`] ?? "").trim());
  const raw = String(env[`${prefix}_USER_IDS`] ?? "").trim();
  const allUsers = raw === "*";
  const userIds = (raw && !allUsers ? raw : DNS_TOOLS_OWNER_IDS.join(","))
    .split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  let baseUrl = DEFAULT_DNS_TOOLS_BASE_URL;
  const rawBase = String(env.VERTAL_DNS_TOOLS_BASE_URL ?? "").trim();
  if (rawBase) {
    try {
      const u = new URL(rawBase);
      if (u.protocol === "https:" && !u.username && !u.password) baseUrl = u.origin;
    } catch { /* inválida: padrão */ }
  }
  return { surface, enabled, allUsers, userIds, baseUrl, timeoutMs: 15_000 };
}

export function dnsToolsAllowed(cfg: DnsToolsConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled) return false;
  if (cfg.allUsers) return true;
  return !!userId && cfg.userIds.includes(String(userId).trim().toLowerCase());
}

// ---------------------------------------------------------------------------
// Intenção (quando as ferramentas entram no prompt) e escolha esperada
// ---------------------------------------------------------------------------

const DNS_WORDS_RE = /\b(dns|nameservers?|name servers?|ns1|ns2|registros? (?:a|aaaa|cname|mx|txt|ns|caa|srv)\b|(?:o |um |os )?(?:mx|cname|txt|aaaa|caa|srv)\b|spf|dkim|dmarc|zona dns|zona do dom[ií]nio|delega[çc][ãa]o)/i;
const POINT_RE = /\b(apont[ae]r?|aponte|aponta(?:r|ndo)?|lig[ae]r?|ligue|liga|conect[ae]r?|conecte|conecta|configur[ae]r?|configure|configura|usar|vincul[ae]r?|vincula|point|connect|set ?up|apunta[r]?|conecta[r]?)\b[^.?!\n]{0,60}\bdom[ií]nios?\b|\bdom[ií]nios?\b[^.?!\n]{0,60}\b(apont|lig|conect|configur|vincul|point|connect)\w*/i;
const MAIL_ON_DOMAIN_RE = /\b(google workspace|gmail|microsoft 365|office 365|outlook|zoho)\b[^.?!\n]{0,60}\b(dom[ií]nio|mx|e-?mail)\b|\b(e-?mail|mx)\b[^.?!\n]{0,40}\b(google workspace|google|microsoft 365|office 365|outlook|zoho)\b/i;
const LIST_DNS_RE = /\b(lista|listar|mostra|mostre|mostrar|ver|veja|quais s[ãa]o|show|list)\b[^.?!\n]{0,30}\b(dns|registros?)\b/i;

/** A conversa fala de DNS/apontar domínio? (só as últimas mensagens do usuário). */
export function wantsDns(texts: Array<string | { content?: unknown } | null | undefined>): boolean {
  return texts.slice(-6).some((m) => {
    const t = typeof m === "string" ? m : String((m as { content?: unknown } | null)?.content ?? "");
    return DNS_WORDS_RE.test(t) || POINT_RE.test(t) || MAIL_ON_DOMAIN_RE.test(t) || LIST_DNS_RE.test(t);
  });
}

export interface DnsIntent {
  tool: DnsToolName;
  preset?: DnsPreset;
}

/**
 * Primeira ferramenta esperada para pedidos típicos em pt-BR (dica no prompt e base dos testes).
 * O modelo continua decidindo; isto não executa nada.
 */
export function classifyDnsRequest(text: string): DnsIntent | null {
  const t = String(text ?? "").toLowerCase();
  if (!wantsDns([t])) return null;
  if (/\b(apag|remov|exclu|delet|tir)\w*\b[^.?!\n]{0,40}\b(zona|todo o dns|dns inteiro|dns do dom[ií]nio)\b|\bdesativ\w* (o )?dns\b/.test(t)) return { tool: "dns_delete_zone" };
  if (/\b(apag|remov|exclu|delet|tir)\w*\b[^.?!\n]{0,40}\b(registro|mx|cname|txt|aaaa|caa|srv|\ba\b)/.test(t)) return { tool: "dns_delete_record" };
  if (/google workspace|gmail|\bgoogle\b/.test(t) && /\bmx\b|e-?mail|workspace|gmail/.test(t)) return { tool: "dns_apply_preset", preset: "google_workspace" };
  if (/microsoft 365|office 365|outlook/.test(t)) return { tool: "dns_apply_preset", preset: "microsoft_365" };
  if (/\bzoho\b/.test(t)) return { tool: "dns_apply_preset", preset: "zoho_mail" };
  if (/dona maria|minha loja/.test(t)) return { tool: "dns_apply_preset", preset: "dona_maria" };
  if (/\b(adicion|cri|coloc|bot|troc|mud|alter|add)\w*\b[^.?!\n]{0,40}\b(registro|mx|cname|txt|aaaa|caa|srv|spf|dkim|dmarc)\b/.test(t)) return { tool: "dns_upsert_record" };
  if (/\b(j[áa] )?(aponta|est[áa] apontando|propagou|funcionando)\b[^?]*\?|\bnameservers?\b|\bdelega[çc][ãa]o\b|\bconfer\w*|\bverific\w*/.test(t)) return { tool: "dns_check_delegation" };
  if (LIST_DNS_RE.test(t)) return { tool: "dns_list_records" };
  if (/\b(ativ\w*|cri\w*) (o )?dns\b|\bzona\b/.test(t)) return { tool: "dns_create_zone" };
  if (/\b(app|site|aplicativo|p[áa]gina|vertal)\b/.test(t) && POINT_RE.test(t)) return { tool: "dns_check_delegation" };
  if (POINT_RE.test(t)) return { tool: "dns_check_delegation" };
  return { tool: "dns_list_records" };
}

// ---------------------------------------------------------------------------
// Chamada vinda do modelo
// ---------------------------------------------------------------------------

export interface DnsCall {
  name: DnsToolName;
  args: Record<string, unknown>;
}

const DOMAIN_RE = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeDomain(v: unknown): string | null {
  let d = String(v ?? "").trim().toLowerCase();
  if (!d) return null;
  d = d.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "").replace(/^www\./, "");
  return DOMAIN_RE.test(d) ? d : null;
}

function cleanValue(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    if (typeof v === "string" && v.trim()) return { value: v.trim().slice(0, 4000) };
    return null;
  }
  const r = v as Record<string, unknown>;
  if (typeof r.value !== "string" || !r.value.trim()) return null;
  const out: Record<string, unknown> = { value: r.value.trim().slice(0, 4000) };
  for (const k of ["priority", "weight", "port", "flags"]) {
    if (r[k] === undefined || r[k] === null || r[k] === "") continue;
    const n = Number(r[k]);
    if (Number.isInteger(n)) out[k] = n;
  }
  if (typeof r.tag === "string") out.tag = r.tag;
  return out;
}

/**
 * Lê a chamada do modelo ({"name": "...", "args": {...}} ou {"tool_name"...}). Só campos conhecidos passam;
 * `confirmationToken` (ou qualquer outro) é DESCARTADO — o modelo nunca confirma nada.
 */
export function parseDnsCall(raw: unknown): DnsCall | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = r.name ?? r.tool_name ?? r.function;
  if (!isDnsToolName(name)) return null;
  const src = (r.args && typeof r.args === "object" && !Array.isArray(r.args) ? r.args : r.arguments && typeof r.arguments === "object" ? r.arguments : r) as Record<string, unknown>;
  let argsSrc = src;
  if (typeof r.arguments === "string") {
    try {
      argsSrc = JSON.parse(r.arguments);
    } catch {
      return null;
    }
  }
  const domain = normalizeDomain(argsSrc.domain);
  if (!domain) return null;
  const args: Record<string, unknown> = { domain };
  if (name === "dns_upsert_record" || name === "dns_delete_record") {
    const type = String(argsSrc.type ?? "").trim().toUpperCase();
    if (!(DNS_RECORD_TYPES as readonly string[]).includes(type)) return null;
    args.name = String(argsSrc.name ?? "").trim().slice(0, 253);
    args.type = type;
  }
  if (name === "dns_upsert_record") {
    const list = Array.isArray(argsSrc.values) ? argsSrc.values : argsSrc.value !== undefined ? [argsSrc.value] : [];
    const values = list.map(cleanValue).filter((v): v is Record<string, unknown> => !!v).slice(0, 20);
    if (!values.length) return null;
    args.values = values;
    if (argsSrc.ttl !== undefined && argsSrc.ttl !== null && argsSrc.ttl !== "") {
      const ttl = Number(argsSrc.ttl);
      if (Number.isInteger(ttl)) args.ttl = ttl;
    }
  }
  if (name === "dns_apply_preset") {
    const preset = String(argsSrc.preset ?? "").trim();
    if (!(DNS_PRESETS as readonly string[]).includes(preset)) return null;
    args.preset = preset;
    if (typeof argsSrc.slug === "string" && argsSrc.slug.trim()) args.slug = argsSrc.slug.trim().slice(0, 120);
  }
  return { name, args };
}

// ---------------------------------------------------------------------------
// Chamada ao Vertal.app (servidor)
// ---------------------------------------------------------------------------

export type DnsCallResult =
  | { status: "ok"; data: unknown }
  | { status: "confirmation_required"; summary: string; token: string; expiresAt: string | null }
  | { status: "error"; code: DnsErrorCode; message: string; httpStatus: number };

export type DnsErrorCode =
  | "service_auth" | "email_not_verified" | "account_link" | "not_found" | "conflict" | "invalid_input"
  | "rate_limited" | "dns_unavailable" | "network" | "bad_response";

export const DNS_ERROR_MESSAGES: Record<DnsErrorCode, string> = {
  service_auth: "A ligação com o DNS da Vertal falhou agora. Tente de novo em instantes.",
  email_not_verified: "Para mexer no DNS, confirme primeiro o seu e-mail na Vertal (o link chegou quando você criou a conta).",
  account_link: "Não consegui ligar sua conta ao DNS da Vertal automaticamente. Fale com o suporte da Vertal que a gente resolve.",
  not_found: "Não achei esse domínio na sua conta do Vertal.app, ou o DNS da Vertal ainda não está ligado para você.",
  conflict: "Esse domínio já tem DNS na Vertal em outra conta ou criado por fora; não dá para assumir.",
  invalid_input: "O DNS recusou esse registro.",
  rate_limited: "Muitas mudanças de DNS em pouco tempo. Espere um pouco.",
  dns_unavailable: "O DNS da Vertal está indisponível agora.",
  network: "Não consegui falar com o DNS da Vertal agora.",
  bad_response: "O DNS da Vertal respondeu num formato inesperado.",
};

/** Usuário logado na vertal.dev, com e-mail CONFIRMADO (lido no servidor, nunca do navegador). */
export interface DnsServiceIdentity {
  userId: string;
  email: string;
}

export interface DnsFetchDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  baseUrl: string;
  /** Segredo compartilhado com a vertal.app (VERTAL_APP_SERVICE_SECRET). */
  serviceSecret: string;
  identity: DnsServiceIdentity;
  timeoutMs?: number;
  now?: () => number;
  nonce?: () => string;
}

// ---------------------------------------------------------------------------
// Assinatura servidor-a-servidor (espelho de kuboprotocol/vertal src/lib/domains/dns/vertal-dev-link.ts)
// HMAC-SHA256 hex sobre: v1 | MÉTODO | caminho | timestamp (s) | nonce | id do usuário | e-mail | "true" | sha256(corpo)
// ---------------------------------------------------------------------------

const MIN_SERVICE_SECRET = 32;
const textEnc = new TextEncoder();

/** Segredo de serviço: só o secret próprio, com 32+ caracteres. Não lê VERTAL_GPU_CONFIG. */
export function dnsServiceSecretFrom(env: Env): string | null {
  const v = String(env?.[DNS_SERVICE_SECRET_ENV] ?? "").trim();
  return v.length >= MIN_SERVICE_SECRET ? v : null;
}

function hexOf(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signDnsServiceRequest(
  secret: string,
  p: { method: string; path: string; timestamp: number; nonce: string; userId: string; email: string; body: string },
): Promise<string> {
  const bodySha = hexOf(await crypto.subtle.digest("SHA-256", textEnc.encode(p.body)));
  const canonical = ["v1", p.method.toUpperCase(), p.path, String(p.timestamp), p.nonce, p.userId, p.email.trim().toLowerCase(), "true", bodySha].join("\n");
  const key = await crypto.subtle.importKey("raw", textEnc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `v1=${hexOf(await crypto.subtle.sign("HMAC", key, textEnc.encode(canonical)))}`;
}

/** Cabeçalhos da chamada assinada. O segredo não sai daqui; vai só a assinatura. */
export async function dnsServiceHeaders(
  secret: string,
  identity: DnsServiceIdentity,
  o: { method: string; path: string; body: string; nowMs: number; nonce: string },
): Promise<Record<string, string>> {
  const timestamp = Math.floor(o.nowMs / 1000);
  const email = identity.email.trim().toLowerCase();
  return {
    "x-vertal-dev-timestamp": String(timestamp),
    "x-vertal-dev-nonce": o.nonce,
    "x-vertal-dev-user-id": identity.userId,
    "x-vertal-dev-user-email": email,
    "x-vertal-dev-email-verified": "true",
    "x-vertal-dev-signature": await signDnsServiceRequest(secret, { method: o.method, path: o.path, timestamp, nonce: o.nonce, userId: identity.userId, email, body: o.body }),
  };
}

const PRINTABLE_EMAIL = /^[\x21-\x7e]{3,320}$/;

function errorFor(httpStatus: number, serverMsg: string): DnsCallResult {
  const code: DnsErrorCode = httpStatus === 401 ? "service_auth"
    : httpStatus === 403 ? (/email/i.test(serverMsg) ? "email_not_verified" : "service_auth")
    : httpStatus === 404 ? "not_found"
    : httpStatus === 409 ? (/account|linked|not confirmed/i.test(serverMsg) ? "account_link" : "conflict")
    : httpStatus === 400 || httpStatus === 422 ? "invalid_input"
    : httpStatus === 429 ? "rate_limited"
    : "dns_unavailable";
  // Mensagem do servidor só para erro de validação (é do domínio do cliente, em pt-BR) e sem nada que pareça chave.
  const detail = code === "invalid_input" && serverMsg && !/vt_|key|token|secret/i.test(serverMsg) ? ` ${serverMsg.slice(0, 300)}` : "";
  return { status: "error", code, message: DNS_ERROR_MESSAGES[code] + detail, httpStatus };
}

/** Chama POST {base}/api/public/v1/domains/dns/tools/<nome>. O token só vai quando a Vertal já tem o "sim" do cliente. */
export async function callDnsEndpoint(deps: DnsFetchDeps, call: DnsCall, confirmationToken?: string): Promise<DnsCallResult> {
  if (!deps.serviceSecret || deps.serviceSecret.length < MIN_SERVICE_SECRET || !deps.identity?.userId) {
    return { status: "error", code: "dns_unavailable", message: DNS_ERROR_MESSAGES.dns_unavailable, httpStatus: 503 };
  }
  if (!PRINTABLE_EMAIL.test(deps.identity.email ?? "") || !deps.identity.email.includes("@")) {
    return { status: "error", code: "email_not_verified", message: DNS_ERROR_MESSAGES.email_not_verified, httpStatus: 403 };
  }
  const path = `/api/public/v1/domains/dns/tools/${call.name}`;
  const url = `${deps.baseUrl.replace(/\/+$/, "")}${path}`;
  const bodyText = JSON.stringify(confirmationToken ? { ...call.args, confirmationToken } : call.args);
  let res: Response;
  try {
    const signed = await dnsServiceHeaders(deps.serviceSecret, deps.identity, {
      method: "POST",
      path,
      body: bodyText,
      nowMs: (deps.now ?? Date.now)(),
      nonce: (deps.nonce ?? (() => crypto.randomUUID().replace(/-/g, "")))(),
    });
    res = await deps.fetch(url, {
      method: "POST",
      headers: { ...signed, "content-type": "application/json", accept: "application/json" },
      body: bodyText,
      redirect: "manual",
      signal: AbortSignal.timeout(deps.timeoutMs ?? 15_000),
    });
  } catch {
    return { status: "error", code: "network", message: DNS_ERROR_MESSAGES.network, httpStatus: 502 };
  }
  let payload: { success?: unknown; data?: unknown; error?: unknown } | null = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok || !payload || payload.success !== true) {
    if (res.ok) return { status: "error", code: "bad_response", message: DNS_ERROR_MESSAGES.bad_response, httpStatus: 502 };
    return errorFor(res.status, typeof payload?.error === "string" ? payload.error : "");
  }
  const data = payload.data as Record<string, unknown> | null;
  if (data && data.status === "confirmation_required") {
    const summary = typeof data.summary === "string" ? data.summary.slice(0, 1500) : "";
    const token = typeof data.confirmationToken === "string" ? data.confirmationToken : "";
    if (!summary || !token) return { status: "error", code: "bad_response", message: DNS_ERROR_MESSAGES.bad_response, httpStatus: 502 };
    return { status: "confirmation_required", summary, token, expiresAt: typeof data.expiresAt === "string" ? data.expiresAt : null };
  }
  if (data && data.status === "ok") return { status: "ok", data: data.result ?? null };
  return { status: "ok", data };
}

// ---------------------------------------------------------------------------
// Selo da confirmação pendente (AES-GCM; o token do Vertal.app nunca fica legível fora do servidor)
// ---------------------------------------------------------------------------

export interface DnsPending {
  v: 1;
  userId: string;
  surface: DnsSurface;
  call: DnsCall;
  token: string;
  summary: string;
  /** ms epoch — no máximo o prazo do token (10 min). */
  exp: number;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const PENDING_TTL_MS = 10 * 60_000;

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function sealKey(secret: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`vertal-dns-pending:v1:${secret}`));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

/** Segredo do selo: VERTAL_DNS_TOOLS_SEAL_SECRET ou derivado da service role (já existe em toda edge function). */
export function dnsSealSecretFrom(env: Env): string | null {
  const own = String(env?.VERTAL_DNS_TOOLS_SEAL_SECRET ?? "").trim();
  if (own.length >= 32) return own;
  const sr = String(env?.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return sr.length >= 20 ? `sr:${sr}` : null;
}

export async function sealPending(secret: string, p: Omit<DnsPending, "v" | "exp">, nowMs: number, expiresAt?: string | null): Promise<string> {
  const tokenExp = expiresAt ? Date.parse(expiresAt) : NaN;
  const exp = Math.min(nowMs + PENDING_TTL_MS, Number.isFinite(tokenExp) ? tokenExp : nowMs + PENDING_TTL_MS);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body: DnsPending = { v: 1, ...p, exp };
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sealKey(secret), enc.encode(JSON.stringify(body))));
  return `vdp1.${b64url(iv)}.${b64url(ct)}`;
}

/** Abre o selo; null se adulterado, de outro usuário/superfície ou vencido. */
export async function openPending(secret: string, sealed: unknown, userId: string, surface: DnsSurface, nowMs: number): Promise<DnsPending | null> {
  if (typeof sealed !== "string" || sealed.length > 8000) return null;
  const m = /^vdp1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{20,})$/.exec(sealed);
  if (!m) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(m[1]) }, await sealKey(secret), unb64url(m[2]));
    const p = JSON.parse(dec.decode(pt)) as DnsPending;
    if (p?.v !== 1 || p.userId !== userId || p.surface !== surface || !(p.exp > nowMs)) return null;
    if (!isDnsToolName(p.call?.name) || typeof p.token !== "string") return null;
    return p;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// "Sim" explícito do cliente (Vertal Code: digitado; Vertal Chat: clique no cartão)
// ---------------------------------------------------------------------------

const YES_RE = /^(sim|s|pode|pode sim|pode fazer|pode seguir|pode aplicar|confirmo|confirma|confirmado|confirmar|isso|isso mesmo|manda ver|faz|faça|fa[çc]a sim|sim,? pode|sim,? confirmo|sim,? pode fazer|ok,? pode|yes|yes,? go ahead|go ahead|confirm|confirmed|s[ií],? confirmo|s[ií],? adelante|adelante|dale)$/;
const NO_RE = /\b(n[ãa]o|nao|no|nunca|espera|aguarda|cancel\w*|depois|mas|por[ée]m|troca|muda)\b/;

/** Mensagem curta que é só um "sim" (sem condição). "ok" sozinho, "talvez", "sim, mas…" não contam. */
export function isExplicitYes(text: unknown): boolean {
  const t = String(text ?? "")
    .toLowerCase()
    .normalize("NFC")
    .replace(/[!.\s]+$/g, "")
    .replace(/^[\s"'“”]+|[\s"'“”]+$/g, "")
    .replace(/\s+/g, " ")
    .replace(/[👍✅]/gu, "")
    .trim();
  if (!t || t.length > 40) return false;
  if (NO_RE.test(t) && !/^(sim|s[ií])\b/.test(t)) return false;
  if (/\b(mas|por[ée]m|n[ãa]o|espera|cancel)/.test(t)) return false;
  return YES_RE.test(t);
}

// ---------------------------------------------------------------------------
// Texto para o modelo (nunca leva token nem chave)
// ---------------------------------------------------------------------------

const MAX_DATA_CHARS = 3_000;

export function formatDnsResultForModel(call: DnsCall, res: DnsCallResult | { status: "declined" } | { status: "applied"; data: unknown }): string {
  const head = `DNS ${call.name} (${String(call.args.domain)})`;
  switch (res.status) {
    case "ok":
    case "applied": {
      let data = "";
      try {
        data = JSON.stringify(res.data ?? null);
      } catch {
        data = "";
      }
      if (data.length > MAX_DATA_CHARS) data = `${data.slice(0, MAX_DATA_CHARS)}…(cortado)`;
      return `${head}: ${res.status === "applied" ? "aplicado depois do sim do cliente" : "ok"}.\n(DADOS) ${data}`;
    }
    case "confirmation_required":
      return `${head}: NADA foi alterado ainda. Resumo para o cliente: "${res.summary}". Mostre esse resumo em palavras simples e peça um "sim" explícito; a confirmação é feita pela Vertal depois do sim (você não confirma e não repete esta chamada).`;
    case "declined":
      return `${head}: o cliente não confirmou. Nada foi alterado.`;
    case "error":
      return `${head}: falhou. ${res.message}`;
  }
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

const TOOL_LIST = DNS_TOOLS.map((t) => {
  const p = t.function.parameters as { required?: string[]; properties?: Record<string, unknown> };
  return `${t.function.name}(${Object.keys(p.properties ?? {}).join(", ")})`;
}).join("; ");

/** Linha da ferramenta no prompt do Vertal Chat (formato JSON de ações). */
export const DNS_CHAT_TOOL_LINE =
  `- {"tool":"dns","name":"dns_list_records|dns_check_delegation|dns_create_zone|dns_upsert_record|dns_delete_record|dns_delete_zone|dns_apply_preset","args":{"domain":"loja.com.br", ...}} → DNS do domínio do cliente nos servidores da Vertal (grátis). Funções: ${TOOL_LIST}. values = [{"value":"...","priority":10}]. Presets: ${DNS_PRESETS.join(", ")}.`;

const DNS_RULES_COMMON = [
  "DNS do cliente (ferramenta dns):",
  "- \"aponta meu domínio para meu site/app\": primeiro dns_check_delegation; se ainda não usa ns1/ns2.vertal.app, dns_create_zone e explique o passo a passo de trocar os nameservers no registrador; depois o atalho vertal_site (ou dona_maria para a loja) ou o registro pedido.",
  "- \"adiciona o MX do Google\" = dns_apply_preset google_workspace (Microsoft 365 = microsoft_365, Zoho = zoho_mail). \"lista meu DNS\" = dns_list_records.",
  "- Mudança arriscada (MX, NS, raiz, sobrescrever, apagar, atalho) volta como confirmation_required: NADA mudou. Mostre o resumo em palavras simples e peça um \"sim\" explícito. Nunca diga que mudou antes do resultado ok; nunca confirme pelo cliente e nunca mande confirmationToken.",
  "- Nunca invente IP, valor de registro ou nome de domínio: pergunte (sugerindo o provável) ou use o que a ferramenta trouxe.",
"- Nunca peça chave, token ou senha ao cliente nem fale de Cofre para o DNS: a ligação com o DNS da Vertal é automática.",
  "- Marca branca: diga \"DNS da Vertal\" ou \"servidores da Vertal\"; nunca cite o software dos servidores nem endereços internos.",
].join("\n");

export const DNS_CHAT_RULES = `${DNS_RULES_COMMON}\n- No chat, a confirmação aparece como um cartão com o resumo: o cliente toca em aprovar (o \"sim\").`;

/** Ação no protocolo do Vibe Code (array "actions"). */
export const DNS_CODE_ACTION_LINE =
  '{"type":"dns","name":"dns_check_delegation|dns_create_zone|dns_list_records|dns_upsert_record|dns_apply_preset|dns_delete_record|dns_delete_zone","args":{"domain":"loja.com.br"}}';

export const DNS_CODE_RULE = `${DNS_RULES_COMMON}\n- No Vertal Code use a ação dns com "final": false (você recebe o resultado e continua). Pedido típico depois de publicar um app: "conecta meu domínio a este app" → dns_check_delegation, dns_create_zone, e o atalho vertal_site com o slug do app (ou o registro pedido). Com confirmation_required, termine a volta com "final": true, mostre o resumo em "summary" e peça para o cliente responder **sim**; a Vertal aplica quando ele responder.`;

/** Ação do Vertal Chat ({"tool":"dns","name":…,"args":…}) validada; null se não der para executar com segurança. */
export function parseDnsAgentAction(a: unknown): { tool: "dns"; name: DnsToolName; args: Record<string, unknown> } | null {
  const call = parseDnsCall(a);
  return call ? { tool: "dns", name: call.name, args: call.args } : null;
}
