/**
 * Câmbio da compra de domínio (PURO; rede só pelo `fetch` injetado). Cotação de verdade, buscada no SERVIDOR, com cache
 * de 1 hora por instância:
 *   1º open.er-api.com/v6/latest/USD   (ExchangeRate-API, acesso aberto, ~160 moedas, atualiza 1x/dia)
 *   2º api.frankfurter.dev/v1/latest   (BCE, ~30 moedas) — se a 1ª falhar
 *   3º VERTAL_DOMAIN_BUY_USD_<MOEDA>   (override manual, ex.: VERTAL_DOMAIN_BUY_USD_BRL=5.60, VERTAL_DOMAIN_BUY_USD_EUR=0.93)
 * Sem nenhuma das três para a moeda → a cobrança sai em US$ (o cartão do pedido avisa).
 * O valor convertido vai para o selo do pedido: o que o cliente vê é o que é cobrado, mesmo se o câmbio mudar depois.
 */

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export interface UsdRates {
  /** Unidades da moeda por US$ 1. */
  rates: Record<string, number>;
  source: string;
  fetchedAt: number;
}

export const FX_TTL_MS = 60 * 60_000;
export const FX_SOURCES = ["https://open.er-api.com/v6/latest/USD", "https://api.frankfurter.dev/v1/latest?base=USD"] as const;

let cache: UsdRates | null = null;
let inflight: Promise<UsdRates | null> | null = null;

/** Só para testes. */
export function resetFxCache(): void {
  cache = null;
  inflight = null;
}

function cleanRates(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== "object") return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (/^[A-Z]{3}$/.test(k) && Number.isFinite(n) && n > 0) out[k] = n;
  }
  out.USD = 1;
  return Object.keys(out).length > 1 ? out : null;
}

async function fetchRates(fetchFn: FetchFn, url: string, timeoutMs: number): Promise<Record<string, number> | null> {
  try {
    const res = await fetchFn(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return null; }
    const j = await res.json() as { result?: unknown; base_code?: unknown; base?: unknown; rates?: unknown };
    if (j.result !== undefined && j.result !== "success") return null;
    const base = String(j.base_code ?? j.base ?? "USD").toUpperCase();
    return base === "USD" ? cleanRates(j.rates) : null;
  } catch {
    return null;
  }
}

/** Tabela US$ → todas as moedas (cache 1 h; uma busca por vez). null = as duas fontes falharam. */
export async function usdRates(fetchFn: FetchFn, nowMs: number, opts: { timeoutMs?: number } = {}): Promise<UsdRates | null> {
  if (cache && nowMs - cache.fetchedAt < FX_TTL_MS) return cache;
  if (inflight) return inflight;
  inflight = (async () => {
    for (const url of FX_SOURCES) {
      const rates = await fetchRates(fetchFn, url, opts.timeoutMs ?? 4000);
      if (rates) {
        cache = { rates, source: new URL(url).host, fetchedAt: nowMs };
        return cache;
      }
    }
    // Fonte fora do ar: uma tabela velha (até 24 h) ainda vale mais que nada.
    return cache && nowMs - cache.fetchedAt < 24 * FX_TTL_MS ? cache : null;
  })().finally(() => { inflight = null; });
  return inflight;
}

/** Overrides VERTAL_DOMAIN_BUY_USD_<MOEDA> (unidades por US$ 1). */
export function fxOverridesFrom(env: Record<string, string | undefined>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(env ?? {})) {
    const m = /^VERTAL_DOMAIN_BUY_USD_([A-Z]{3})$/.exec(k);
    if (!m) continue;
    const n = Number(String(v ?? "").trim().replace(",", "."));
    if (Number.isFinite(n) && n > 0 && n < 1e7) out[m[1]] = n;
  }
  return out;
}

export interface FxQuote {
  rate: number;
  source: string;
}

/** Cotação da moeda: ao vivo primeiro; override como reserva. US$ = 1. */
export function rateFor(currency: string, live: UsdRates | null, overrides: Record<string, number>): FxQuote | null {
  const c = currency.toUpperCase();
  if (c === "USD") return { rate: 1, source: "usd" };
  const r = live?.rates[c];
  if (r && r > 0) return { rate: r, source: live!.source };
  const o = overrides[c];
  return o && o > 0 ? { rate: o, source: "override" } : null;
}
