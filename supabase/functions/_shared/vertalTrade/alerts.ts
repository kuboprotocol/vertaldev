// Vertal Trade AI · Fase 3 · ALERTAS (preço, regime, risco) mostrados no Vertal Chat.
// SÓ AVISO: um alerta nunca cria proposta, nunca aprova, nunca assina, nunca envia. O usuário decide o que fazer.
// Lógica pura (validação + avaliação); a coleta dos dados reais fica no phase3.ts.

import type { Regime } from "./quant.ts";

export const MAX_ALERTS_PER_USER = 20;
export const ALERT_COOLDOWN_MS = 60 * 60_000; // um mesmo alerta avisa no máximo 1×/hora
export const ALERT_ACTION = "notify_only" as const;

export type AlertRule =
  | { kind: "price"; direction: "above" | "below"; threshold: number }
  | { kind: "regime"; to: Regime }
  | { kind: "risk"; metric: "source_divergence_bps" | "spread_bps" | "fear_greed"; direction: "above" | "below"; threshold: number };

export interface AlertRow {
  id: string;
  user_id: string;
  asset: string;
  rule: AlertRule;
  active: boolean;
  last_triggered_at: string | null;
  last_value: number | string | null;
  created_at: string;
}

export interface AlertNotification {
  alert_id: string;
  user_id: string;
  asset: string;
  kind: AlertRule["kind"];
  message: string;
  value: number | string;
  action: typeof ALERT_ACTION;
  created_at: string;
}

const REGIMES: Regime[] = ["trend", "mean_reversion", "random"];

/** Valida e normaliza uma regra vinda do cliente. */
export function parseAlertRule(raw: unknown): AlertRule | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const dir = r.direction === "above" || r.direction === "below" ? r.direction : null;
  const th = Number(r.threshold);
  if (r.kind === "price") return dir && Number.isFinite(th) && th > 0 ? { kind: "price", direction: dir, threshold: th } : null;
  if (r.kind === "regime") return REGIMES.includes(r.to as Regime) ? { kind: "regime", to: r.to as Regime } : null;
  if (r.kind === "risk") {
    const m = r.metric;
    if (m !== "source_divergence_bps" && m !== "spread_bps" && m !== "fear_greed") return null;
    if (!dir || !Number.isFinite(th) || th < 0) return null;
    if (m === "fear_greed" && th > 100) return null;
    return { kind: "risk", metric: m, direction: dir, threshold: th };
  }
  return null;
}

export interface AlertReadings {
  priceUsd: number | null;
  regime: Regime | null;
  sourceDivergenceBps: number | null;
  spreadBps: number | null;
  fearGreed: number | null;
}

const cross = (v: number, dir: "above" | "below", th: number) => (dir === "above" ? v >= th : v <= th);

/** Mensagem curta, neutra (sem "compre"/"venda"), nos três idiomas. */
export function alertMessage(a: AlertRow, value: number | string, lang: "pt" | "en" | "es" = "pt"): string {
  const r = a.rule;
  const v = typeof value === "number" ? (r.kind === "price" ? `US$ ${fmt(value)}` : fmt(value)) : value;
  const T = {
    pt: { above: "acima de", below: "abaixo de", price: "Preço de", regime: "Regime de", now: "agora é", risk: "Risco em", div: "divergência entre fontes (bps)", spread: "spread do livro (bps)", fg: "índice Medo & Ganância", reg: { trend: "tendência", mean_reversion: "reversão à média", random: "aleatório" }, tail: "Só um aviso — nada foi executado." },
    en: { above: "above", below: "below", price: "Price of", regime: "Regime for", now: "is now", risk: "Risk on", div: "source divergence (bps)", spread: "order-book spread (bps)", fg: "Fear & Greed index", reg: { trend: "trend", mean_reversion: "mean reversion", random: "random" }, tail: "Just a heads-up — nothing was executed." },
    es: { above: "por encima de", below: "por debajo de", price: "Precio de", regime: "Régimen de", now: "ahora es", risk: "Riesgo en", div: "divergencia entre fuentes (bps)", spread: "spread del libro (bps)", fg: "índice Miedo y Codicia", reg: { trend: "tendencia", mean_reversion: "reversión a la media", random: "aleatorio" }, tail: "Solo un aviso — no se ejecutó nada." },
  }[lang];
  if (r.kind === "price") return `${T.price} ${a.asset}: ${v} (${T[r.direction]} US$ ${fmt(r.threshold)}). ${T.tail}`;
  if (r.kind === "regime") return `${T.regime} ${a.asset} ${T.now}: ${T.reg[r.to]}. ${T.tail}`;
  const name = r.metric === "fear_greed" ? T.fg : r.metric === "spread_bps" ? T.spread : T.div;
  return `${T.risk} ${a.asset}: ${name} = ${v} (${T[r.direction]} ${fmt(r.threshold)}). ${T.tail}`;
}

/**
 * Avalia os alertas ativos contra as leituras reais. Devolve só AVISOS (action "notify_only") e a lista de alertas a
 * marcar como disparados. Respeita o intervalo mínimo entre avisos do mesmo alerta. Não tem nenhum efeito colateral.
 */
export function evaluateAlerts(alerts: AlertRow[], readings: Record<string, AlertReadings>, now: number, lang: "pt" | "en" | "es" = "pt"):
  { notifications: AlertNotification[]; triggered: Array<{ id: string; value: number | string }>; observed: Array<{ id: string; value: string }> } {
  const notifications: AlertNotification[] = [];
  const triggered: Array<{ id: string; value: number | string }> = [];
  // Regime: guardamos a última leitura em toda checagem, para avisar só na MUDANÇA (e de novo se sair e voltar).
  const observed: Array<{ id: string; value: string }> = [];
  for (const a of alerts) {
    if (!a.active) continue;
    const rd = readings[a.asset];
    if (!rd) continue;
    if (a.rule.kind === "regime" && rd.regime && rd.regime !== a.last_value) observed.push({ id: a.id, value: rd.regime });
    if (a.last_triggered_at && now - Date.parse(a.last_triggered_at) < ALERT_COOLDOWN_MS) continue;
    let hit: number | string | null = null;
    const r = a.rule;
    if (r.kind === "price" && rd.priceUsd !== null && cross(rd.priceUsd, r.direction, r.threshold)) hit = rd.priceUsd;
    if (r.kind === "regime" && rd.regime && rd.regime === r.to && a.last_value !== r.to) hit = rd.regime;
    if (r.kind === "risk") {
      const v = r.metric === "fear_greed" ? rd.fearGreed : r.metric === "spread_bps" ? rd.spreadBps : rd.sourceDivergenceBps;
      if (v !== null && cross(v, r.direction, r.threshold)) hit = v;
    }
    if (hit === null) continue;
    triggered.push({ id: a.id, value: hit });
    notifications.push({ alert_id: a.id, user_id: a.user_id, asset: a.asset, kind: r.kind, message: alertMessage(a, hit, lang), value: hit, action: ALERT_ACTION, created_at: new Date(now).toISOString() });
  }
  return { notifications, triggered, observed };
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const a = Math.abs(n);
  return a >= 1000 ? n.toFixed(0) : a >= 1 ? n.toFixed(2).replace(/\.?0+$/, "") : n.toPrecision(4);
}
