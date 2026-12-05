/**
 * Parceiro que registra o domínio (PURO; rede só pelo `fetch` injetado).
 *
 *  - "sandbox" (padrão): disponibilidade REAL pelo RDAP público (rdap.org → registro de cada TLD; .br pelo Registro.br),
 *    preço de tabela (atacado aproximado + a mesma margem do balcão) e registro SIMULADO. Nada é comprado.
 *  - "vertal_app": balcão de domínios do vertal.app (kuboprotocol/vertal PR #43: Porkbun para o resto, ResellerClub para
 *    .br, saldo pré-pago, teto DOMAINS_DESK_SPEND_CAP_USD). Chamadas servidor-a-servidor assinadas com o mesmo segredo
 *    da ligação do DNS (VERTAL_APP_SERVICE_SECRET, HMAC + e-mail confirmado). Rotas propostas no PR companheiro do vertal:
 *      POST /api/public/v1/domains/vertal-dev/search    { domains }                 → { results: [...] }
 *      POST /api/public/v1/domains/vertal-dev/register  { domain, years, registrant, idempotencyKey, payment } → { order }
 *      POST /api/public/v1/domains/vertal-dev/order     { orderId }                 → { order }
 *    O balcão registra na hora e, se não conseguir (sem saldo, teto, preço mudou), NÃO deixa o pedido em espera:
 *    devolve "failed" e a Vertal estorna o cartão do cliente (holdPolicy "fail").
 */
import { dnsServiceHeaders, type DnsServiceIdentity } from "../vertalDns/core.ts";
import { normalizeBuyDomain, sandboxSellPrice, tldOf, type DomainBuyConfig, type DomainQuote } from "./core.ts";

export interface Registrant {
  name: string;
  email: string;
  phone?: string | null;
  phoneCountryCode?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
  taxId?: string | null;
}

export type RegisterOutcome =
  | { status: "registered"; orderId: string; expiresAt: string | null }
  | { status: "pending"; orderId: string }
  | { status: "failed"; orderId: string | null; reason: string };

export interface RegistrarPartner {
  readonly id: "sandbox" | "vertal_app";
  readonly sandbox: boolean;
  /** Campos do titular que este parceiro exige (o sandbox só nome + e-mail). */
  requiredRegistrantFields(domain: string): Array<keyof Registrant>;
  quote(domains: string[]): Promise<DomainQuote[]>;
  register(input: { domain: string; years: number; registrant: Registrant; idempotencyKey: string; payment: { reference: string; amountMinor: number; currency: string } }): Promise<RegisterOutcome>;
  orderStatus(orderId: string): Promise<RegisterOutcome>;
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

// ---------------------------------------------------------------------------
// Sandbox
// ---------------------------------------------------------------------------

/** Atacado aproximado (centavos de US$, 1º ano) só para o modo teste. Fora da tabela = sem preço (não oferece). */
export const SANDBOX_WHOLESALE_USD_CENTS: Record<string, number> = {
  com: 1108, net: 1252, org: 1067, app: 1498, dev: 1298, io: 3998, co: 2600, store: 5000, online: 3500, site: 2800,
  "com.br": 760, "net.br": 760, "app.br": 760, "dev.br": 760,
};

const RDAP_BR = new Set(["com.br", "net.br", "org.br", "app.br", "dev.br", "br"]);

export function rdapUrl(domain: string): string {
  return RDAP_BR.has(tldOf(domain)) || domain.endsWith(".br")
    ? `https://rdap.registro.br/domain/${domain}`
    : `https://rdap.org/domain/${domain}`;
}

/** Resposta 200 do RDAP é mesmo o registro deste domínio? (algumas bordas devolvem 200 com página de erro/HTML). */
function isRdapDomainRecord(body: unknown, domain: string): boolean {
  const b = body as { objectClassName?: unknown; ldhName?: unknown; handle?: unknown } | null;
  if (!b || typeof b !== "object") return false;
  const name = String(b.ldhName ?? b.handle ?? "").toLowerCase().replace(/\.$/, "");
  return b.objectClassName === "domain" && (!name || name === domain);
}

async function rdapOnce(fetchFn: FetchFn, url: string, domain: string, timeoutMs: number): Promise<boolean | null> {
  try {
    const res = await fetchFn(url, { headers: { accept: "application/rdap+json, application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 404) {
      await res.body?.cancel().catch(() => {});
      return true;
    }
    if (res.status === 200) {
      // Página HTML (bloqueio/erro da borda) não é resposta do registro; JSON de outro objeto/domínio também não.
      if (/html/i.test(res.headers.get("content-type") ?? "")) {
        await res.body?.cancel().catch(() => {});
        return null;
      }
      const body = await res.json().catch(() => null) as { objectClassName?: unknown } | null;
      return body && typeof body === "object" && body.objectClassName !== undefined && !isRdapDomainRecord(body, domain) ? null : false;
    }
    await res.body?.cancel().catch(() => {});
    return null;
  } catch {
    return null;
  }
}

/** Consulta pública de disponibilidade do Registro.br (a mesma da busca do site). status 0 = livre; 2/3 = ocupado/indisponível. */
export const REGISTRO_BR_AVAIL_URL = "https://registro.br/v2/ajax/avail/raw/";
export async function registroBrAvailable(fetchFn: FetchFn, domain: string, timeoutMs = 4000): Promise<boolean | null> {
  try {
    const res = await fetchFn(`${REGISTRO_BR_AVAIL_URL}${encodeURIComponent(domain)}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const body = await res.json().catch(() => null) as { status?: unknown; fqdn?: unknown } | null;
    if (!body || typeof body !== "object" || typeof body.status !== "number") return null;
    if (typeof body.fqdn === "string" && body.fqdn.toLowerCase() !== domain) return null;
    if (body.status === 0) return true;
    if (body.status === 2 || body.status === 3) return false;
    return null; // 1/5/6/7…: em disputa, liberação ou consulta inválida — não dá para prometer
  } catch {
    return null;
  }
}

/**
 * 404 = livre; 200 (registro do domínio) = ocupado; resto (429, 5xx, rede, corpo estranho) = não deu para conferir.
 * .br: o RDAP do Registro.br às vezes não responde para IPs de nuvem (limite por IP); aí tenta a consulta pública
 * de disponibilidade do próprio Registro.br antes de desistir (smoke 05/12/2026: .com.br ficava "sem confirmação").
 */
export async function rdapAvailable(fetchFn: FetchFn, domain: string, timeoutMs = 4000): Promise<boolean | null> {
  const first = await rdapOnce(fetchFn, rdapUrl(domain), domain, timeoutMs);
  if (first !== null || !isBrDomain(domain)) return first;
  return await registroBrAvailable(fetchFn, domain, timeoutMs);
}

export function isBrDomain(domain: string): boolean {
  return RDAP_BR.has(tldOf(domain)) || domain.endsWith(".br");
}

export class SandboxRegistrar implements RegistrarPartner {
  readonly id = "sandbox" as const;
  readonly sandbox = true;
  private readonly fetchFn: FetchFn;
  private readonly cfg: Pick<DomainBuyConfig, "marginPercent" | "marginMinUsd" | "usdBrl" | "fxBufferPercent">;
  constructor(fetchFn: FetchFn, cfg: Pick<DomainBuyConfig, "marginPercent" | "marginMinUsd" | "usdBrl" | "fxBufferPercent">) {
    this.fetchFn = fetchFn;
    this.cfg = cfg;
  }
  requiredRegistrantFields(): Array<keyof Registrant> {
    return ["name", "email"];
  }
  async quote(domains: string[]): Promise<DomainQuote[]> {
    const list = domains.map(normalizeBuyDomain).filter((d): d is string => !!d).slice(0, 6);
    const avail = await Promise.all(list.map((d) => rdapAvailable(this.fetchFn, d)));
    return list.map((domain, i) => {
      const w = SANDBOX_WHOLESALE_USD_CENTS[tldOf(domain)];
      const price = w ? sandboxSellPrice(w, this.cfg) : null;
      return { domain, available: price ? avail[i] : avail[i] === false ? false : null, premium: false, price, renewal: price, sandbox: true };
    });
  }
  async register(input: { domain: string; idempotencyKey: string }): Promise<RegisterOutcome> {
    return { status: "registered", orderId: `sandbox-${input.idempotencyKey.slice(0, 16)}`, expiresAt: null };
  }
  async orderStatus(orderId: string): Promise<RegisterOutcome> {
    return { status: "registered", orderId, expiresAt: null };
  }
}

// ---------------------------------------------------------------------------
// Balcão do vertal.app
// ---------------------------------------------------------------------------

export class PartnerError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "PartnerError";
    this.status = status;
  }
}

const BR_FIELDS: Array<keyof Registrant> = ["name", "email", "phone", "address1", "city", "state", "postalCode", "country", "taxId"];
const INTL_FIELDS: Array<keyof Registrant> = ["name", "email", "phone", "address1", "city", "state", "postalCode", "country"];

export class VertalAppRegistrar implements RegistrarPartner {
  readonly id = "vertal_app" as const;
  readonly sandbox = false;
  private readonly d: { fetch: FetchFn; baseUrl: string; serviceSecret: string; identity: DnsServiceIdentity; now?: () => number; nonce?: () => string; timeoutMs?: number };
  constructor(d: { fetch: FetchFn; baseUrl: string; serviceSecret: string; identity: DnsServiceIdentity; now?: () => number; nonce?: () => string; timeoutMs?: number }) {
    this.d = d;
  }
  requiredRegistrantFields(domain: string): Array<keyof Registrant> {
    return domain.endsWith(".br") ? BR_FIELDS : INTL_FIELDS;
  }
  private async call(op: "search" | "register" | "order", body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const path = `/api/public/v1/domains/vertal-dev/${op}`;
    const text = JSON.stringify(body);
    const headers = await dnsServiceHeaders(this.d.serviceSecret, this.d.identity, {
      method: "POST", path, body: text, nowMs: (this.d.now ?? Date.now)(),
      nonce: (this.d.nonce ?? (() => crypto.randomUUID().replace(/-/g, "")))(),
    });
    let res: Response;
    try {
      res = await this.d.fetch(`${this.d.baseUrl.replace(/\/+$/, "")}${path}`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json", accept: "application/json" },
        body: text,
        redirect: "manual",
        signal: AbortSignal.timeout(this.d.timeoutMs ?? (op === "register" ? 45_000 : 12_000)),
      });
    } catch {
      throw new PartnerError(502, "network");
    }
    const payload = await res.json().catch(() => null) as { success?: unknown; data?: unknown; error?: unknown } | null;
    if (!res.ok || !payload || payload.success !== true || !payload.data || typeof payload.data !== "object") {
      throw new PartnerError(res.ok ? 502 : res.status, typeof payload?.error === "string" ? payload.error.slice(0, 200) : "bad_response");
    }
    return payload.data as Record<string, unknown>;
  }
  async quote(domains: string[]): Promise<DomainQuote[]> {
    const list = domains.map(normalizeBuyDomain).filter((d): d is string => !!d).slice(0, 6);
    const data = await this.call("search", { domains: list });
    const results = Array.isArray(data.results) ? data.results as Array<Record<string, unknown>> : [];
    const money = (p: unknown) => {
      const r = p as { brlCents?: unknown; usdCents?: unknown } | null;
      return r && Number.isInteger(r.brlCents) && Number.isInteger(r.usdCents) && Number(r.brlCents) > 0 ? { brlCents: Number(r.brlCents), usdCents: Number(r.usdCents) } : null;
    };
    return list.map((domain) => {
      const r = results.find((x) => x?.domain === domain) ?? null;
      const price = money(r?.price);
      return {
        domain,
        available: r ? (r.available === true ? true : r.available === false ? false : null) : null,
        premium: r?.premium === true,
        price,
        renewal: money(r?.renewal) ?? price,
        sandbox: r?.simulated === true,
      };
    });
  }
  private outcome(data: Record<string, unknown>): RegisterOutcome {
    const o = (data.order ?? {}) as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : null;
    if (o.status === "registered" && id) return { status: "registered", orderId: id, expiresAt: typeof o.expiresAt === "string" ? o.expiresAt : null };
    if ((o.status === "paid" || o.status === "purchasing") && id) return { status: "pending", orderId: id };
    return { status: "failed", orderId: id, reason: typeof o.reason === "string" ? o.reason.slice(0, 200) : String(o.status ?? "failed") };
  }
  async register(input: { domain: string; years: number; registrant: Registrant; idempotencyKey: string; payment: { reference: string; amountMinor: number; currency: string } }): Promise<RegisterOutcome> {
    const data = await this.call("register", { ...input, holdPolicy: "fail", acceptTerms: true });
    return this.outcome(data);
  }
  async orderStatus(orderId: string): Promise<RegisterOutcome> {
    return this.outcome(await this.call("order", { orderId }));
  }
}
