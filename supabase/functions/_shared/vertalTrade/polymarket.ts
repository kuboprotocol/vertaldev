// Vertal Trade AI · Polymarket (Polygon). Módulo puro, usado pelo cliente (navegador) e pelo servidor.
//
// DOIS flags separados, os dois DESLIGADOS e nunca ligados neste PR:
//   VERTAL_TRADE_POLYMARKET_DATA  só leitura de dados públicos (odds BTC/ETH sobe/desce) como sinal dos agentes.
//   VERTAL_TRADE_POLYMARKET       venue de ordens para usuários em países ONDE O POLYMARKET É PERMITIDO.
//
// Regras da venue (decisão do Laércio, 08/12/2026):
//   - não custodial: a ordem é montada pelos agentes, ASSINADA na carteira do próprio usuário (EIP-712) e ENVIADA
//     PELO NAVEGADOR DO USUÁRIO direto ao CLOB do Polymarket. Nunca pelos servidores da Vertal.
//   - verificação geográfica OBRIGATÓRIA no endpoint oficial https://polymarket.com/api/geoblock antes de mostrar
//     ou permitir qualquer ordem; falha/timeout = bloqueado. Além do "blocked" do endpoint, bloqueamos também toda
//     jurisdição da lista oficial (sancionada, close-only no front e na API, close-only só no front), inclusive BR e US.
//   - nenhuma dica de VPN/contorno em lugar nenhum. Mesmo pipeline de aprovação e mesma regra de taxa.
//   - ligar exige parecer jurídico (a Vertal é empresa brasileira; Res. CMN 5.298/2026). Sem teste ao vivo a partir do Brasil.
// Fonte da lista: https://docs.polymarket.com/developers/CLOB/geoblock (lida em 08/12/2026).

export const POLYMARKET_GEOBLOCK_URL = "https://polymarket.com/api/geoblock";
export const POLYMARKET_CLOB_URL = "https://clob.polymarket.com";
export const POLYMARKET_GAMMA_URL = "https://gamma-api.polymarket.com";
export const POLYGON_CHAIN_ID = 137;
/** CTF Exchange do Polymarket na Polygon (verifyingContract do EIP-712 das ordens). */
export const POLYMARKET_CTF_EXCHANGE = "0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E";

/** Sancionados (bloqueio total). */
export const PM_BLOCKED_COMPLETELY = ["IR", "SY", "CU", "KP", "UA-43", "UA-14", "UA-09"];
/** Close-only no front e na API. */
export const PM_CLOSE_ONLY_API = [
  "AR", "AU", "BY", "BE", "BI", "BR", "CA-BC", "CA-ON", "CA-AB", "CA-QC", "CF", "CD", "ET", "FR", "DE", "IQ", "IT", "LB", "LY",
  "MM", "NZ", "NI", "KP", "PL", "RU", "SG", "SO", "SK", "SI", "SS", "SD", "TW", "TH", "GB", "US", "UM", "VE", "YE", "ZW",
];
/** Close-only só no front do Polymarket — a Vertal também bloqueia (postura conservadora). */
export const PM_CLOSE_ONLY_FRONTEND = ["IE", "JP", "MT", "NL", "KR"];

export const PM_HARD_BLOCK = new Set([...PM_BLOCKED_COMPLETELY, ...PM_CLOSE_ONLY_API, ...PM_CLOSE_ONLY_FRONTEND]);

export interface GeoblockResponse { blocked: boolean; ip?: string; country?: string; region?: string }

export interface GeoDecision { allowed: boolean; reason: string; country: string | null; region: string | null }

/** Decide com base na resposta do endpoint oficial. Qualquer dúvida = bloqueado (falha fechada). */
export function decideGeo(resp: unknown): GeoDecision {
  if (!resp || typeof resp !== "object") return { allowed: false, reason: "geo_check_failed", country: null, region: null };
  const r = resp as GeoblockResponse;
  const country = typeof r.country === "string" ? r.country.trim().toUpperCase() : "";
  const regionRaw = typeof r.region === "string" ? r.region.trim().toUpperCase() : "";
  if (typeof r.blocked !== "boolean") return { allowed: false, reason: "geo_check_failed", country: country || null, region: regionRaw || null };
  if (r.blocked) return { allowed: false, reason: "polymarket_geoblocked", country: country || null, region: regionRaw || null };
  if (!/^[A-Z]{2}$/.test(country)) return { allowed: false, reason: "country_unknown", country: null, region: regionRaw || null };
  const region = regionRaw ? (regionRaw.includes("-") ? regionRaw : `${country}-${regionRaw}`) : "";
  if (PM_HARD_BLOCK.has(country) || (region && PM_HARD_BLOCK.has(region))) {
    return { allowed: false, reason: "restricted_jurisdiction", country, region: region || null };
  }
  return { allowed: true, reason: "ok", country, region: region || null };
}

/** Consulta o endpoint oficial A PARTIR DO NAVEGADOR do usuário (o IP que conta é o dele). Timeout = bloqueado. */
export async function checkPolymarketGeo(f: typeof fetch = fetch, timeoutMs = 6000): Promise<GeoDecision> {
  try {
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    const r = await f(POLYMARKET_GEOBLOCK_URL, { signal: ctl?.signal, cache: "no-store" } as RequestInit);
    if (t) clearTimeout(t);
    if (!r.ok) return { allowed: false, reason: "geo_check_failed", country: null, region: null };
    return decideGeo(await r.json());
  } catch {
    return { allowed: false, reason: "geo_check_failed", country: null, region: null };
  }
}

export function isPolymarketVenueFlagOn(v: string | undefined): boolean {
  return /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
}

// ───────────────────────────── ordem (EIP-712, assinada pelo usuário) ─────────────────────────────

export const PM_ORDER_TYPES = {
  Order: [
    { name: "salt", type: "uint256" },
    { name: "maker", type: "address" },
    { name: "signer", type: "address" },
    { name: "taker", type: "address" },
    { name: "tokenId", type: "uint256" },
    { name: "makerAmount", type: "uint256" },
    { name: "takerAmount", type: "uint256" },
    { name: "expiration", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "feeRateBps", type: "uint256" },
    { name: "side", type: "uint8" },
    { name: "signatureType", type: "uint8" },
  ],
} as const;

export interface PmOrderInput {
  maker: string; // carteira do usuário (EOA, signatureType 0)
  tokenId: string; // id do resultado (YES/NO) no CTF
  side: "BUY" | "SELL";
  price: number; // 0 < p < 1, múltiplo do tick
  size: number; // quantidade de cotas
  tickSize: number; // ex.: 0.01
  feeRateBps: number; // lido do CLOB (GET /fee-rate)
  expiration?: number; // 0 = GTC
  salt: string;
}

const ADDR = /^0x[0-9a-fA-F]{40}$/;
const USDC_DECIMALS = 6;

/** Monta o typed data EIP-712 da ordem (valores em unidades de 6 casas, como o CLOB exige). Não assina. */
export function buildPmOrderTypedData(o: PmOrderInput) {
  if (!ADDR.test(o.maker)) throw new Error("invalid_maker");
  if (!/^\d{1,80}$/.test(o.tokenId)) throw new Error("invalid_token_id");
  if (!(o.price > 0 && o.price < 1)) throw new Error("invalid_price");
  if (!(o.size > 0)) throw new Error("invalid_size");
  const ticks = Math.round(o.price / o.tickSize);
  if (Math.abs(ticks * o.tickSize - o.price) > 1e-9) throw new Error("price_not_on_tick");
  const scale = 10 ** USDC_DECIMALS;
  const shares = BigInt(Math.round(o.size * scale));
  const usdc = BigInt(Math.round(o.size * o.price * scale));
  const message = {
    salt: o.salt,
    maker: o.maker,
    signer: o.maker,
    taker: "0x0000000000000000000000000000000000000000",
    tokenId: o.tokenId,
    makerAmount: (o.side === "BUY" ? usdc : shares).toString(),
    takerAmount: (o.side === "BUY" ? shares : usdc).toString(),
    expiration: String(o.expiration ?? 0),
    nonce: "0",
    feeRateBps: String(Math.max(0, Math.floor(o.feeRateBps))),
    side: o.side === "BUY" ? 0 : 1,
    signatureType: 0,
  };
  return {
    domain: { name: "Polymarket CTF Exchange", version: "1", chainId: POLYGON_CHAIN_ID, verifyingContract: POLYMARKET_CTF_EXCHANGE },
    types: PM_ORDER_TYPES,
    primaryType: "Order" as const,
    message,
  };
}

// ───────────────────────────── dados públicos (só leitura) ─────────────────────────────

export interface PmOdds { question: string; slug: string; outcomes: string[]; prices: number[]; volumeUsd: number | null; endDate: string | null }

/** Lê mercados públicos (Gamma API) cujo título cita o ativo e "up or down". Só leitura, nunca ordem. */
export async function polymarketUpDownOdds(asset: "BTC" | "ETH" | "SOL", f: typeof fetch = fetch): Promise<PmOdds[]> {
  const names: Record<string, string> = { BTC: "bitcoin", ETH: "ethereum", SOL: "solana" };
  try {
    const r = await f(`${POLYMARKET_GAMMA_URL}/markets?active=true&closed=false&limit=200&order=volume24hr&ascending=false`);
    if (!r.ok) return [];
    const list = (await r.json()) as Array<Record<string, unknown>>;
    const want = names[asset];
    return (Array.isArray(list) ? list : [])
      .filter((m) => typeof m.question === "string" && new RegExp(`${want}|\\b${asset}\\b`, "i").test(m.question as string) && /up or down/i.test(m.question as string))
      .slice(0, 5)
      .map((m) => ({
        question: String(m.question),
        slug: String(m.slug ?? ""),
        outcomes: parseList(m.outcomes),
        prices: parseList(m.outcomePrices).map(Number),
        volumeUsd: Number.isFinite(Number(m.volume)) ? Number(m.volume) : null,
        endDate: typeof m.endDate === "string" ? m.endDate : null,
      }));
  } catch {
    return [];
  }
}

function parseList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") {
    try {
      const a = JSON.parse(v);
      return Array.isArray(a) ? a.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}
