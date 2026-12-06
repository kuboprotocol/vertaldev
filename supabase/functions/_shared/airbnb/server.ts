// Conector Airbnb · regra do servidor, com as dependências injetadas (rede, cache, limite, créditos).
// Sem Deno: o vitest roda isto com fakes. A ligação real fica em edge.ts.
//
// Uma busca = no máximo UMA página lida:
//   1. modo "link" (VERTAL_AIRBNB_MODE=link): só o link com os filtros, sem rede, grátis;
//   2. modo "read": robots.txt do Airbnb (cacheado 6 h) libera o caminho da busca? lê a página de resultados do
//      Airbnb pelo leitor público (Jina Reader); senão lê a página de resultados do buscador (DuckDuckGo) com
//      anúncios airbnb.com/rooms/… indexados. Falhou/vazio → só o link, com a frase certa, e o crédito volta.
// Nunca: login, reserva, contornar captcha/bloqueio, ler caminho proibido no robots.txt, inventar preço.
import { airbnbAllowed, type AirbnbConfig } from "./config.ts";
import {
  AIRBNB_TEXT,
  airbnbQueryLabel,
  airbnbWebIndexQuery,
  airbnbWebRegion,
  buildAirbnbSearchUrl,
  normalizeAirbnbQuery,
  parseAirbnbSearchMarkdown,
  parseAirbnbWebIndex,
  robotsAllows,
  type AirbnbLang,
  type AirbnbListing,
  type AirbnbSearchResult,
  type AirbnbSource,
} from "./search.ts";
import { ddgHtmlUrl } from "../chatWeb.ts";

export const AIRBNB_ROBOTS_TTL_MIN = 360;

export interface AirbnbServerDeps {
  cfg: AirbnbConfig;
  /** Hoje (YYYY-MM-DD) no fuso da pessoa. */
  today: string;
  /** GET direto (só o robots.txt). null em erro/timeout. */
  fetchText: (url: string) => Promise<{ status: number; text: string } | null>;
  /** Página pública em markdown pelo leitor (Jina Reader). null em erro/timeout/bloqueio. */
  readMarkdown: (url: string) => Promise<string | null>;
  cacheGet: (key: string) => Promise<string | null>;
  cacheSet: (key: string, value: string, minutes: number) => Promise<void>;
  /** true = dentro do limite. */
  rateLimit: (userId: string, max: number, windowSeconds: number) => Promise<boolean>;
  /** Débito idempotente. insufficient = sem saldo. charged=false = admin/replay (nada a estornar). */
  charge: (userId: string, credits: number, key: string, meta: Record<string, unknown>) => Promise<{ ok: boolean; charged: boolean; insufficient?: boolean; key?: string }>;
  refund: (userId: string, credits: number, key: string) => Promise<void>;
  hash: (s: string) => Promise<string>;
  now?: () => number;
  log?: (msg: string) => void;
}

export type AirbnbServerResponse = { status: number; body: Record<string, unknown> };

const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

interface CachedListings { source: AirbnbSource; listings: AirbnbListing[] }

async function robotsTxtFor(deps: AirbnbServerDeps, host: string): Promise<string | null> {
  const key = `airbnb:robots:v1:${host}`;
  const cached = await deps.cacheGet(key).catch(() => null);
  if (cached !== null) return cached || null;
  const r = await deps.fetchText(`https://${host}/robots.txt`).catch(() => null);
  // Sem robots.txt legível = tratamos como proibido (falha fechada) e guardamos por 30 min.
  const txt = r && r.status === 200 && r.text.length > 0 ? r.text.slice(0, 200_000) : "";
  await deps.cacheSet(key, txt, txt ? AIRBNB_ROBOTS_TTL_MIN : 30).catch(() => undefined);
  return txt || null;
}

/** Lê as hospedagens (uma página). Devolve a origem e a lista (pode vir vazia). */
async function readListings(deps: AirbnbServerDeps, searchUrl: string, q: Parameters<typeof parseAirbnbSearchMarkdown>[1]): Promise<CachedListings> {
  const u = new URL(searchUrl);
  const robots = await robotsTxtFor(deps, u.host);
  if (robots && robotsAllows(robots, `${u.pathname}${u.search}`)) {
    const md = await deps.readMarkdown(searchUrl);
    return md ? { source: "airbnb", listings: parseAirbnbSearchMarkdown(md, q) } : { source: "none", listings: [] };
  }
  const md = await deps.readMarkdown(ddgHtmlUrl(airbnbWebIndexQuery(q), null, airbnbWebRegion(q.lang)));
  return md ? { source: "web", listings: parseAirbnbWebIndex(md, q) } : { source: "none", listings: [] };
}

/**
 * Corpo: { action: AirbnbAction, text?: último pedido do usuário, lang?: idioma do app }.
 * 404 fora da flag/allowlist. Sempre 200 com o link quando a busca não pôde mostrar hospedagens.
 */
export async function runAirbnbSearch(deps: AirbnbServerDeps, userId: string, raw: unknown): Promise<AirbnbServerResponse> {
  if (!airbnbAllowed(deps.cfg, userId)) return { status: 404, body: { error: "not_found" } };
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const action = body.action && typeof body.action === "object" ? (body.action as Record<string, unknown>) : body;
  const norm = normalizeAirbnbQuery(action, { today: deps.today, text: str(body.text, 600), lang: str(body.lang, 5) });
  if (!norm.ok) {
    return { status: 200, body: { ok: false, error: "missing_place", lang: norm.lang, note: AIRBNB_TEXT[norm.lang].missingPlace } };
  }
  const q = norm.query;
  const t = AIRBNB_TEXT[q.lang];
  const url = buildAirbnbSearchUrl(q);
  const dateNote = norm.notes.includes("dates_dropped") ? t.datesDropped : !q.checkin ? t.datesMissing : "";
  const base = { ok: true, lang: q.lang as AirbnbLang, url, label: airbnbQueryLabel(q), mode: deps.cfg.mode };
  const linkOnly = (note: string, extra: Partial<AirbnbSearchResult> = {}): AirbnbServerResponse => ({
    status: 200,
    body: { ...base, source: "none", listings: [], note: [note, dateNote].filter(Boolean).join(" "), credits: 0, ...extra } satisfies AirbnbSearchResult,
  });

  if (deps.cfg.mode === "link") return linkOnly(t.linkOnly);

  if (!(await deps.rateLimit(userId, deps.cfg.rateMax, deps.cfg.rateWindowSeconds).catch(() => true))) return linkOnly(t.busy);

  const h = await deps.hash(url);
  const cacheKey = `airbnb:search:v1:${h}`;
  const fromCache = await deps.cacheGet(cacheKey).catch(() => null);
  if (fromCache) {
    try {
      const c = JSON.parse(fromCache) as CachedListings;
      if (Array.isArray(c.listings) && c.listings.length) {
        return {
          status: 200,
          body: { ...base, source: c.source, listings: c.listings, note: [c.source === "airbnb" ? t.fromAirbnb : t.fromWeb, dateNote].filter(Boolean).join(" "), credits: 0, cached: true } satisfies AirbnbSearchResult,
        };
      }
    } catch { /* cache ruim = lê de novo */ }
  }

  // Cobra antes (idempotente por busca + janela de 10 min) e devolve se nada aparecer.
  let paid: { key: string; credits: number } | null = null;
  if (deps.cfg.credits > 0) {
    const bucket = Math.floor((deps.now?.() ?? Date.now()) / 600_000);
    const c = await deps.charge(userId, deps.cfg.credits, `airbnb:${userId}:${h}:${bucket}`, { tool: "airbnb_search", source_url: url })
      .catch(() => ({ ok: false, charged: false } as { ok: boolean; charged: boolean; insufficient?: boolean; key?: string }));
    if (!c.ok) return linkOnly(c.insufficient ? t.noCredits : t.unreadable);
    if (c.charged && c.key) paid = { key: c.key, credits: deps.cfg.credits };
  }

  let got: CachedListings = { source: "none", listings: [] };
  try {
    got = await readListings(deps, url, q);
  } catch (e) {
    deps.log?.(`[airbnb] leitura falhou: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!got.listings.length) {
    if (paid) await deps.refund(userId, paid.credits, paid.key).catch(() => undefined);
    return linkOnly(got.source === "none" ? t.unreadable : t.noResults);
  }
  await deps.cacheSet(cacheKey, JSON.stringify(got), deps.cfg.cacheMinutes).catch(() => undefined);
  return {
    status: 200,
    body: {
      ...base,
      source: got.source,
      listings: got.listings,
      note: [got.source === "airbnb" ? t.fromAirbnb : t.fromWeb, dateNote].filter(Boolean).join(" "),
      credits: paid?.credits ?? 0,
    } satisfies AirbnbSearchResult,
  };
}

/** Rota de acesso (creative-router, tool "airbnb_access"): 200 só para quem está na flag; senão 404. */
export function airbnbAccessResponse(cfg: AirbnbConfig, userId: string | null | undefined): AirbnbServerResponse {
  return airbnbAllowed(cfg, userId)
    ? { status: 200, body: { enabled: true, mode: cfg.mode, credits: cfg.credits } }
    : { status: 404, body: { error: "not_found" } };
}
