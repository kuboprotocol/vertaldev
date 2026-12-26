// Vertal Trade AI · Fase 6 · ANALISTA COM IA E FONTES CITADAS (flag VERTAL_TRADE_AI_ANALYST_V2, desligado por padrão).
//
// Diferenças para a Fase 2 (analyst.ts):
//   - cada número vai com o id da fonte de onde veio ([1], [2], …) e a lista de fontes (nome + endereço público);
//   - a IA (Vertal AI Gateway) TEM de citar ao menos uma fonte válida e não pode citar fonte que não existe;
//   - duas tentativas na Gateway (a segunda com instrução mais rígida) antes de cair no texto automático;
//   - se a Gateway falhar, o texto automático vem ROTULADO ("fallback": true + aviso visível), nunca disfarçado de IA;
//   - mesmas proibições: sem promessa de retorno, sem mandar comprar/vender; termina com "não é recomendação".

import { type AnalystModel, analystFacts, sanitizeAnalyst } from "./analyst.ts";
import { analystText, type OrchestratorResult } from "./agents.ts";

export type Lang = "pt" | "en" | "es";
export interface Source { id: number; name: string; url: string; what: string }

const URLS: Record<string, string> = {
  coingecko: "https://www.coingecko.com", coinmarketcap: "https://coinmarketcap.com", defillama: "https://defillama.com", kraken: "https://www.kraken.com",
  coinbase: "https://exchange.coinbase.com", binance: "https://data-api.binance.vision", "alternative.me": "https://alternative.me/crypto/fear-and-greed-index/",
  reddit: "https://www.reddit.com", telegram: "https://t.me", polymarket: "https://polymarket.com", fear_greed: "https://alternative.me/crypto/fear-and-greed-index/",
};

export const FALLBACK_LABEL: Record<Lang, string> = {
  pt: "Texto automático: a IA não respondeu agora. Os números são os mesmos, sem a explicação da IA.",
  en: "Automatic text: the AI did not answer right now. The numbers are the same, without the AI's explanation.",
  es: "Texto automático: la IA no respondió ahora. Los números son los mismos, sin la explicación de la IA.",
};

/** Monta a lista numerada de fontes a partir do que os agentes realmente usaram. */
export function collectSources(r: OrchestratorResult, extra: Array<{ name: string; what: string }> = []): Source[] {
  const out: Source[] = [];
  const add = (name: string, what: string) => {
    const key = name.split(":")[0].toLowerCase();
    if (out.some((s) => s.name === name && s.what === what)) return;
    out.push({ id: out.length + 1, name, url: URLS[key] ?? URLS[name] ?? "", what });
  };
  for (const s of r.market.quote?.sources ?? []) add(s.source, "price");
  for (const s of r.sentiment.sources ?? []) add(s, "sentiment");
  if (r.sentiment.fearGreed) add("alternative.me", "fear_greed");
  if (r.onchain.dexVolume) add("defillama", "dex_volume");
  for (const m of r.onchain.metrics ?? []) add(m.source, m.name);
  for (const e of extra) add(e.name, e.what);
  return out;
}

export function citedFacts(r: OrchestratorResult, sources: Source[]): Record<string, unknown> {
  const ids = (what: string) => sources.filter((s) => s.what === what).map((s) => s.id);
  return { ...analystFacts(r), sourceIds: { price: ids("price"), sentiment: ids("sentiment"), fearGreed: ids("fear_greed"), dexVolume: ids("dex_volume"), candles: ids("candles"), backtest: ids("candles") }, sources: sources.map(({ id, name, what }) => ({ id, name, what })) };
}

export function v2Messages(r: OrchestratorResult, lang: Lang, sources: Source[], strict = false): Array<{ role: "system" | "user"; content: string }> {
  const language = lang === "en" ? "English" : lang === "es" ? "español" : "português do Brasil";
  const disc = lang === "en" ? "Not investment advice." : lang === "es" ? "No es recomendación de inversión." : "Não é recomendação de investimento.";
  return [
    {
      role: "system",
      content: [
        `Você é o Analista do Vertal Trade AI. Escreva em ${language}, em 4 a 6 frases curtas e simples.`,
        "Use SOMENTE os números do JSON. Depois de cada número, cite a fonte com o id entre colchetes, por exemplo [1]. Só use ids que existem em \"sources\".",
        "Se um dado for null ou 'unavailable', diga que está indisponível (sem citar fonte).",
        "Nunca prometa retorno, nunca diga 'garantido' ou 'sem risco', nunca mande comprar ou vender.",
        strict ? "IMPORTANTE: respostas sem ao menos uma citação [n] válida são descartadas." : "",
        `Termine com: "${disc}"`,
      ].filter(Boolean).join(" "),
    },
    { role: "user", content: JSON.stringify(citedFacts(r, sources)) },
  ];
}

/** Citações [n] do texto. Válido = ao menos uma e todas existentes. */
export function checkCitations(text: string, sources: Source[]): { ok: boolean; cited: number[]; invalid: number[] } {
  const cited = [...new Set([...text.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])))];
  const valid = new Set(sources.map((s) => s.id));
  const invalid = cited.filter((c) => !valid.has(c));
  return { ok: cited.length > 0 && invalid.length === 0, cited, invalid };
}

export interface V2Analysis { text: string; source: "ai" | "fallback"; fallback: boolean; fallbackLabel: string | null; model: string | null; attempts: number; sources: Source[]; cited: number[] }

export async function analystV2(r: OrchestratorResult, lang: Lang, callModel: AnalystModel | undefined, extraSources: Array<{ name: string; what: string }> = []): Promise<V2Analysis> {
  const sources = collectSources(r, extraSources);
  let attempts = 0;
  if (callModel && sources.length) {
    for (const strict of [false, true]) {
      attempts++;
      try {
        const reply = await callModel(v2Messages(r, lang, sources, strict), { json: false, maxTokens: 600 });
        const text = sanitizeAnalyst(reply.content, lang);
        if (!text) continue;
        const c = checkCitations(text, sources);
        if (!c.ok) continue;
        return { text, source: "ai", fallback: false, fallbackLabel: null, model: reply.label ?? null, attempts, sources, cited: c.cited };
      } catch { /* tenta de novo / cai no automático rotulado */ }
    }
  }
  return { text: analystText(r, lang), source: "fallback", fallback: true, fallbackLabel: FALLBACK_LABEL[lang], model: null, attempts, sources, cited: [] };
}
