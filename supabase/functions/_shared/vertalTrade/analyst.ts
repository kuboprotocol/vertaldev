// Vertal Trade AI · Analista com IA (Fase 2, flag VERTAL_TRADE_AI_ANALYST, desligado por padrão).
// A IA só REDIGE em linguagem simples os números que os agentes já mediram (regime, backtest fora da amostra, estimativa,
// sentimento/on-chain reais). Ela não decide, não assina, não sugere comprar/vender e nunca promete retorno.
// Chamada pela Vertal AI Gateway (a mesma cadeia grátis-primeiro do vertal-code-ai, injetada pelo index.ts).
// Qualquer falha, texto vazio, palavra de garantia ou recomendação direta → null, e o handler usa o texto determinístico.

import { PROMISE, type OrchestratorResult } from "./agents.ts";

export type AnalystModel = (
  messages: Array<{ role: "system" | "user"; content: string }>,
  opts: { json: boolean; maxTokens: number },
) => Promise<{ content: string; label?: string }>;

const DISC = { pt: "Não é recomendação de investimento.", en: "Not investment advice.", es: "No es recomendación de inversión." } as const;
/** Recomendação direta de operar — proibida no texto do analista. */
const ADVICE = /\b(compre|venda agora|deve comprar|deve vender|recomendo (comprar|vender)|you should (buy|sell)|buy now|sell now|compre ya|vende ya|debes (comprar|vender))\b/i;

export function analystFacts(r: OrchestratorResult): Record<string, unknown> {
  return {
    asset: r.asset,
    priceUsd: r.market.quote?.priceUsd ?? null,
    priceSources: r.market.quote?.sources.map((s) => s.source) ?? [],
    sourceDivergenceBps: r.market.quote?.divergenceBps ?? null,
    regime: { name: r.regime.regime, hurst: r.regime.hurst, pTrend: r.regime.pTrend },
    ladderTop3: r.ladder.slice(0, 3).map((l) => ({ strategy: l.strategy, oosReturnPct: +(l.oosReturn * 100).toFixed(2), edgeVsBuyHoldPctPoints: +(l.edgeVsBuyHold * 100).toFixed(2), oosSharpe: +l.oosSharpe.toFixed(2) })),
    signalsThatPassedBacktest: r.signals.length,
    estimate: { direction: r.estimate.direction, measuredHitRatePct: r.estimate.backtestedHitRate === null ? null : +(r.estimate.backtestedHitRate * 100).toFixed(1), samples: r.estimate.samples },
    sentiment: { status: r.sentiment.status, sources: r.sentiment.sources, fearGreed: r.sentiment.fearGreed ?? null },
    onchain: { status: r.onchain.status, dexVolume: r.onchain.dexVolume ?? null, metrics: r.onchain.metrics ?? [] },
    liquidationHeatmap: "unavailable",
  };
}

export function analystMessages(r: OrchestratorResult, lang: "pt" | "en" | "es"): Array<{ role: "system" | "user"; content: string }> {
  const language = lang === "en" ? "English" : lang === "es" ? "español" : "português do Brasil";
  return [
    {
      role: "system",
      content: [
        `Você é o Analista do Vertal Trade AI. Escreva em ${language}, em 4 a 6 frases curtas e simples.`,
        "Use SOMENTE os números do JSON. Se um dado for null ou 'unavailable', diga que está indisponível.",
        "Nunca prometa retorno, nunca diga 'garantido' ou 'sem risco', nunca mande comprar ou vender.",
        "Explique o regime, o melhor resultado do backtest fora da amostra comparado ao buy-and-hold, a estimativa com a taxa de acerto medida e o sentimento/on-chain se houver.",
        `Termine com: "${DISC[lang]}"`,
      ].join(" "),
    },
    { role: "user", content: JSON.stringify(analystFacts(r)) },
  ];
}

export function sanitizeAnalyst(text: string, lang: "pt" | "en" | "es"): string | null {
  const t = String(text ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (t.length < 40 || t.length > 1600) return null;
  if (PROMISE.test(t) || ADVICE.test(t)) return null;
  return t.includes(DISC[lang]) ? t : `${t}\n${DISC[lang]}`;
}

export async function analystWithAi(r: OrchestratorResult, lang: "pt" | "en" | "es", callModel: AnalystModel): Promise<{ text: string; model: string | null } | null> {
  try {
    const reply = await callModel(analystMessages(r, lang), { json: false, maxTokens: 500 });
    const text = sanitizeAnalyst(reply.content, lang);
    return text ? { text, model: reply.label ?? null } : null;
  } catch {
    return null;
  }
}
