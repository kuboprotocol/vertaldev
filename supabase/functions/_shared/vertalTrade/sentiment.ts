// Vertal Trade AI · Fase 4 · SENTIMENTO REAL de fontes públicas e grátis (flag VERTAL_TRADE_SENTIMENT, desligado).
//
//   - Reddit: JSON público dos subreddits (https://www.reddit.com/r/<sub>/new.json). O Reddit costuma recusar IP de
//     datacenter (403); nesse caso a fonte aparece "indisponível" — nunca preenchida com outra coisa.
//   - Telegram: prévias PÚBLICAS de canais públicos (https://t.me/s/<canal>), lidas como página, sem login nem bot.
//   - X (Twitter): indisponível — exige API paga.
//   - CryptoPanic: indisponível — o plano grátis exige chave (auth_token).
// Pontuação: léxico simples pt/en/es (palavras positivas × negativas), só nas mensagens que citam o ativo. É uma
// medida grosseira e rotulada como tal; cada fonte traz quantidade, horário da coleta e exemplos com link.

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const timeout = (ms: number): AbortSignal | undefined =>
  typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

export const REDDIT_SUBS: Record<string, string[]> = {
  BTC: ["Bitcoin", "CryptoCurrency"], ETH: ["ethereum", "CryptoCurrency"], SOL: ["solana", "CryptoCurrency"],
  JUP: ["solana", "CryptoCurrency"], BONK: ["solana", "CryptoCurrency"], LINK: ["Chainlink", "CryptoCurrency"], DOGE: ["dogecoin", "CryptoCurrency"],
};
export const TELEGRAM_CHANNELS = ["cointelegraph", "WatcherGuru", "CoinDeskGlobal", "the_block_crypto"];

export const ASSET_TERMS: Record<string, RegExp> = {
  BTC: /\b(btc|bitcoin)\b/i, ETH: /\b(eth|ether|ethereum)\b/i, SOL: /\b(sol|solana)\b/i, JUP: /\b(jup|jupiter)\b/i,
  BONK: /\bbonk\b/i, LINK: /\b(link|chainlink)\b/i, DOGE: /\b(doge|dogecoin)\b/i,
};

const POS = ["surge", "surges", "rally", "rallies", "soar", "soars", "gain", "gains", "bull", "bullish", "record", "approval", "approved", "adoption", "inflow", "inflows", "breakout", "upgrade", "partnership", "launch", "rise", "rises", "jump", "jumps",
  "alta", "sobe", "dispara", "recorde", "aprovado", "aprovação", "adoção", "entrada", "parceria", "lançamento", "valoriza",
  "sube", "récord", "aprobado", "adopción", "entrada", "asociación", "lanzamiento", "gana"];
const NEG = ["crash", "crashes", "dump", "dumps", "plunge", "plunges", "drop", "drops", "fall", "falls", "bear", "bearish", "hack", "hacked", "exploit", "lawsuit", "ban", "outflow", "outflows", "liquidation", "liquidations", "fraud", "scam", "selloff", "sell-off", "fear",
  "queda", "cai", "despenca", "hackeado", "ataque", "processo", "proibição", "saída", "liquidação", "fraude", "golpe", "medo",
  "caída", "cae", "desploma", "hackeo", "demanda", "prohibición", "salida", "liquidación", "estafa", "miedo"];
const POS_SET = new Set(POS), NEG_SET = new Set(NEG);

/** −1 (só negativo) … +1 (só positivo); null quando nenhuma palavra do léxico aparece. */
export function lexScore(text: string): number | null {
  const words = String(text ?? "").toLowerCase().normalize("NFC").split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
  let p = 0, n = 0;
  for (const w of words) { if (POS_SET.has(w)) p++; if (NEG_SET.has(w)) n++; }
  return p + n ? (p - n) / (p + n) : null;
}

export interface SentimentItem { text: string; url: string; ts: number; score: number | null }
export interface SourceSentiment {
  source: "reddit" | "telegram" | "x" | "cryptopanic";
  status: "ok" | "unavailable";
  reason?: string;
  channels: string[];
  mentions: number;
  scored: number;
  score: number | null;
  positive: number;
  negative: number;
  samples: SentimentItem[];
  fetchedAt: number;
}
export interface SentimentReport { asset: string; method: "lexicon_pt_en_es"; overall: number | null; mentions: number; sources: SourceSentiment[]; fetchedAt: number }

function summarize(source: SourceSentiment["source"], channels: string[], items: SentimentItem[], now: number): SourceSentiment {
  const scored = items.filter((i) => i.score !== null);
  const score = scored.length ? scored.reduce((a, i) => a + (i.score as number), 0) / scored.length : null;
  return {
    source, status: "ok", channels, mentions: items.length, scored: scored.length, score,
    positive: scored.filter((i) => (i.score as number) > 0).length, negative: scored.filter((i) => (i.score as number) < 0).length,
    samples: [...items].sort((a, b) => b.ts - a.ts).slice(0, 5).map((i) => ({ ...i, text: i.text.slice(0, 220) })), fetchedAt: now,
  };
}
const unavailable = (source: SourceSentiment["source"], reason: string, channels: string[], now: number): SourceSentiment =>
  ({ source, status: "unavailable", reason, channels, mentions: 0, scored: 0, score: null, positive: 0, negative: 0, samples: [], fetchedAt: now });

export function parseRedditListing(raw: unknown, term: RegExp): SentimentItem[] {
  const kids = (raw as { data?: { children?: Array<{ data?: { title?: string; selftext?: string; permalink?: string; created_utc?: number } }> } })?.data?.children;
  if (!Array.isArray(kids)) return [];
  return kids.map((k) => k.data ?? {}).filter((d) => term.test(`${d.title ?? ""} ${d.selftext ?? ""}`)).map((d) => ({
    text: String(d.title ?? ""), url: `https://www.reddit.com${d.permalink ?? ""}`, ts: Number(d.created_utc ?? 0) * 1000, score: lexScore(`${d.title ?? ""} ${String(d.selftext ?? "").slice(0, 400)}`),
  }));
}

const unescape = (s: string) => s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();

/** Prévia pública t.me/s/<canal>: data-post, texto e <time datetime>. */
export function parseTelegramPreview(page: string, term: RegExp): SentimentItem[] {
  const out: SentimentItem[] = [];
  const parts = String(page ?? "").split('<div class="tgme_widget_message_wrap').slice(1);
  for (const p of parts) {
    const post = /data-post="([^"]+)"/.exec(p)?.[1];
    const text = /tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/.exec(p)?.[1];
    const dt = /<time[^>]*datetime="([^"]+)"/.exec(p)?.[1];
    if (!post || !text) continue;
    const plain = unescape(text);
    if (!term.test(plain)) continue;
    const ts = dt ? Date.parse(dt) : NaN;
    out.push({ text: plain, url: `https://t.me/${post}`, ts: Number.isFinite(ts) ? ts : 0, score: lexScore(plain) });
  }
  return out;
}

export async function sentimentFor(asset: string, f: FetchLike, now = Date.now()): Promise<SentimentReport> {
  const a = asset.toUpperCase();
  const term = ASSET_TERMS[a] ?? new RegExp(`\\b${a.toLowerCase()}\\b`, "i");
  const subs = REDDIT_SUBS[a] ?? ["CryptoCurrency"];
  const reddit = (async (): Promise<SourceSentiment> => {
    const items: SentimentItem[] = [];
    let okAny = false, lastStatus = 0;
    for (const s of subs) {
      try {
        const r = await f(`https://www.reddit.com/r/${s}/new.json?limit=50&raw_json=1`, { headers: { "user-agent": "web:vertal-trade-ai:1.0 (read-only)" }, signal: timeout(7000) });
        lastStatus = r.status;
        if (!r.ok) continue;
        okAny = true;
        items.push(...parseRedditListing(await r.json(), term));
      } catch { /* fonte fora do ar */ }
    }
    return okAny ? summarize("reddit", subs.map((s) => `r/${s}`), items, now) : unavailable("reddit", lastStatus ? `http_${lastStatus}` : "unreachable", subs.map((s) => `r/${s}`), now);
  })();
  const telegram = (async (): Promise<SourceSentiment> => {
    const items: SentimentItem[] = [];
    let okAny = false;
    await Promise.all(TELEGRAM_CHANNELS.map(async (c) => {
      try {
        const r = await f(`https://t.me/s/${c}`, { signal: timeout(7000) });
        if (!r.ok) return;
        const html = await r.text();
        if (!html.includes("tgme_widget_message")) return;
        okAny = true;
        items.push(...parseTelegramPreview(html, term));
      } catch { /* canal fora do ar */ }
    }));
    return okAny ? summarize("telegram", TELEGRAM_CHANNELS.map((c) => `t.me/${c}`), items, now) : unavailable("telegram", "unreachable", TELEGRAM_CHANNELS, now);
  })();
  const sources = [await reddit, await telegram, unavailable("x", "requires_paid_api", [], now), unavailable("cryptopanic", "requires_api_key", [], now)];
  const scored = sources.filter((s) => s.status === "ok" && s.score !== null);
  const weight = scored.reduce((a, s) => a + s.scored, 0);
  const overall = weight ? scored.reduce((a, s) => a + (s.score as number) * s.scored, 0) / weight : null;
  return { asset: a, method: "lexicon_pt_en_es", overall, mentions: sources.reduce((x, s) => x + s.mentions, 0), sources, fetchedAt: now };
}
