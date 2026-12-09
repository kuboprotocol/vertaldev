// Trade na extensão: lê o contexto de uma página de DEX/corretora (só leitura) e monta o pedido em texto para o
// MESMO pipeline do Vertal Trade AI (chat_intent → propose: cotação, análise, risco, simulação). A aprovação e a
// assinatura acontecem no vertal.dev, na carteira do próprio usuário. A extensão e a IA nunca seguram chave nem assinam.
import { hostOf } from "../../../supabase/functions/_shared/vertalChatExtension/safety";

export type Network = "solana" | "base" | "stellar" | "boba" | "nervos" | "shibarium" | "ethereum" | "bsc" | "other";

export interface DexContext {
  venue: string | null;
  network: Network | null;
  mainnet: boolean;
  pair: { base: string; quote: string } | null;
}

const VENUES: Array<{ host: string; venue: string; network: Network | null }> = [
  { host: "jup.ag", venue: "Jupiter", network: "solana" },
  { host: "raydium.io", venue: "Raydium", network: "solana" },
  { host: "orca.so", venue: "Orca", network: "solana" },
  { host: "app.uniswap.org", venue: "Uniswap", network: null },
  { host: "aerodrome.finance", venue: "Aerodrome", network: "base" },
  { host: "pancakeswap.finance", venue: "PancakeSwap", network: "bsc" },
  { host: "shibaswap.com", venue: "ShibaSwap", network: "shibarium" },
  { host: "stellarx.com", venue: "StellarX", network: "stellar" },
  { host: "lobstr.co", venue: "LOBSTR", network: "stellar" },
  { host: "binance.com", venue: "Binance", network: null },
  { host: "coinbase.com", venue: "Coinbase", network: null },
  { host: "kraken.com", venue: "Kraken", network: null },
  { host: "okx.com", venue: "OKX", network: null },
  { host: "mercadobitcoin.com.br", venue: "Mercado Bitcoin", network: null },
];

const TESTNET_WORDS = /\b(devnet|testnet|sepolia|puppynet|test ?net|faucet)\b/i;
const NETWORK_WORDS: Array<[Network, RegExp]> = [
  ["solana", /\b(solana|sol)\b/i],
  ["base", /\bbase\b/i],
  ["stellar", /\b(stellar|xlm)\b/i],
  ["boba", /\bboba\b/i],
  ["nervos", /\b(nervos|ckb)\b/i],
  ["shibarium", /\b(shibarium|bone)\b/i],
  ["ethereum", /\b(ethereum|mainnet)\b/i],
];
const TICKER = "(SOL|USDC|USDT|JUP|BONK|ETH|WETH|XLM|BOBA|CKB|SHIB|BONE|BTC|WBTC|BNB)";

/** Lê só URL, título e texto visível (já tratados como dado). Nada aqui decide operar. */
export function detectDexContext(url: string, title: string, text: string): DexContext {
  const host = hostOf(url);
  const v = VENUES.find((x) => host === x.host || host.endsWith(`.${x.host}`)) ?? null;
  const blob = `${url}\n${title}\n${text.slice(0, 4000)}`;
  let network: Network | null = v?.network ?? null;
  if (!network) {
    for (const [n, re] of NETWORK_WORDS) if (re.test(blob)) { network = n; break; }
  }
  const pairRe = new RegExp(`\\b${TICKER}\\s*[/\\-–→>]\\s*${TICKER}\\b`, "i");
  const m = blob.match(pairRe);
  const pair = m ? { base: m[1].toUpperCase(), quote: m[2].toUpperCase() } : null;
  const mainnet = !!v && !TESTNET_WORDS.test(blob) ? true : !TESTNET_WORDS.test(blob) && !!pair;
  return { venue: v?.venue ?? null, network, mainnet, pair };
}

/** Rede de TESTE equivalente (a única onde o Trade AI opera agora). */
export const TESTNET_OF: Partial<Record<Network, { label: string; payWith: string; assets: string[] }>> = {
  solana: { label: "devnet", payWith: "SOL", assets: ["USDC", "JUP", "BONK"] },
  base: { label: "Base Sepolia", payWith: "ETH", assets: ["USDC"] },
  stellar: { label: "Stellar testnet", payWith: "XLM", assets: ["USDC"] },
  boba: { label: "Boba Sepolia", payWith: "ETH", assets: ["BOBA"] },
  nervos: { label: "Nervos testnet", payWith: "CKB", assets: ["CKB"] },
  shibarium: { label: "Puppynet", payWith: "BONE", assets: ["SHIB"] },
};

/** Texto de sugestão para o Trade Chat (o usuário ainda revisa e escolhe o valor). Nunca inventa valor. */
export function suggestionFromContext(ctx: DexContext, lang: "pt" | "en" | "es"): string | null {
  if (!ctx.network) return null;
  const t = TESTNET_OF[ctx.network];
  if (!t) return null;
  const asset = ctx.pair && t.assets.includes(ctx.pair.quote) ? ctx.pair.quote : ctx.pair && t.assets.includes(ctx.pair.base) ? ctx.pair.base : t.assets[0];
  if (lang === "en") return `buy ${asset} with … ${t.payWith} on ${t.label}`;
  if (lang === "es") return `comprar ${asset} con … ${t.payWith} en ${t.label}`;
  return `comprar ${asset} com … ${t.payWith} na ${t.label}`;
}

/** Pedido de mainnet/dinheiro real não vai para o pipeline (o servidor também recusa). */
export const MAINNET_REQUEST = /\b(mainnet|main net|rede principal|dinheiro (de verdade|real)|real money|dinero real|red principal)\b/i;

export function newIdempotencyKey(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return `ext_${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;
}

export interface ProposalView {
  id: string;
  state: string;
  chain: string;
  side: string;
  asset: string;
  amount: string;
  expiresAt: string | null;
  totalCostUsd: number | null;
  tradeValueUsd: number | null;
  receive: string | null;
  riskAllowed: boolean | null;
  riskScore: number | null;
  vetoes: string[];
  warnings: string[];
  /** Resultado da simulação antes de assinar (false = recusada na simulação). null = não informado. */
  simulationOk: boolean | null;
  simulationError: string | null;
  /** Taxa Vertal: bps (10 = 0,10%), valor em USD, se entra NESTA transação, para qual carteira e, se não, o motivo. */
  feeBps: number | null;
  feeUsd: number | null;
  feeCharged: boolean;
  feeRecipient: string | null;
  feeOffReason: string | null;
}

/** Normaliza a proposta do trade_ai (publicProposal) para o cartão da extensão. Campo ausente = null, nada inventado. */
export function proposalView(p: Record<string, unknown> | null | undefined): ProposalView | null {
  if (!p || typeof p !== "object" || !p.id) return null;
  const costs = (p.costs ?? {}) as Record<string, unknown>;
  const risk = (p.risk ?? {}) as Record<string, unknown>;
  const sim = (p.simulation ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const strs = (v: unknown) => (Array.isArray(v) ? v.map(String).slice(0, 6) : []);
  return {
    id: String(p.id),
    state: String(p.state ?? ""),
    chain: String(p.chain ?? ""),
    side: String(p.side ?? ""),
    asset: String(p.asset ?? ""),
    amount: String(p.amount_in ?? p.amount ?? ""),
    expiresAt: p.expires_at ? String(p.expires_at) : null,
    totalCostUsd: num(costs.totalCostUsd),
    tradeValueUsd: num(costs.tradeValueUsd),
    receive: costs.estimatedReceived !== undefined ? String(costs.estimatedReceived) : null,
    riskAllowed: typeof risk.allowed === "boolean" ? risk.allowed : null,
    riskScore: num(risk.score),
    vetoes: strs(risk.vetoes),
    warnings: strs(risk.warnings),
    simulationOk: typeof sim.ok === "boolean" ? sim.ok : null,
    simulationError: sim.error !== undefined && sim.error !== null ? String(sim.error).slice(0, 400) : null,
    feeBps: num(costs.vertalFeeBps),
    feeUsd: num(costs.vertalFeeUsd),
    feeCharged: costs.vertalFeeCollected === true && !!feeLegRecipient(costs.feeLeg),
    feeRecipient: feeLegRecipient(costs.feeLeg),
    feeOffReason: typeof costs.feeOffReason === "string" && costs.feeOffReason ? costs.feeOffReason.slice(0, 80) : null,
  };
}

function feeLegRecipient(leg: unknown): string | null {
  if (!leg || typeof leg !== "object") return null;
  const r = (leg as Record<string, unknown>).recipient;
  return typeof r === "string" && /^[A-Za-z0-9:_\-]{20,120}$/.test(r) ? r : null;
}

/** Endereço curto para a tela (o completo fica no title). */
export function shortAddress(a: string): string {
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-5)}` : a;
}

/** "0,10%" / "0.10%" a partir dos bps (10 = 0,10%). */
export function feePercent(bps: number | null, lang: "pt" | "en" | "es"): string {
  const v = ((bps ?? 10) / 100).toFixed(2);
  return `${lang === "en" ? v : v.replace(".", ",")}%`;
}
