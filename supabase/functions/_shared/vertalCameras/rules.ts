// Vertal Câmeras · regras ("toda conversa → e-mail para X", "avisar quando alguém entrar depois das 22h").
// Módulo puro. As regras rodam no Hub aberto (navegador) na fase 1; o servidor só manda o e-mail.
import { EMAIL_RE } from "../vertalMailbox/core.ts";
import { forbiddenRequest, gate, type Capability, type SiteConsent } from "./consent.ts";
import type { TemplateId } from "./templates.ts";

export type RuleEvent = "person_enter" | "people_over" | "motion" | "conversation_end" | "hourly_summary";
export type RuleAction = "alert" | "email" | "record_clip";
export const RULE_EVENTS: RuleEvent[] = ["person_enter", "people_over", "motion", "conversation_end", "hourly_summary"];
export const RULE_ACTIONS: RuleAction[] = ["alert", "email", "record_clip"];
export const MAX_RULES = 30;
export const MAX_RECIPIENTS = 3;

export interface CameraRule {
  id: string;
  name: string;
  enabled: boolean;
  /** ["*"] = todas as câmeras. */
  cameraIds: string[];
  when: {
    event: RuleEvent;
    /** people_over: mais de N pessoas. */
    threshold?: number;
    /** Janela no fuso do local; pode virar a meia-noite (22:00 → 05:00). */
    window?: { from: string; to: string };
    /** 0 = domingo … 6 = sábado. Vazio = todos os dias. */
    days?: number[];
  };
  then: { action: RuleAction; to?: string[] };
  /** Intervalo mínimo entre dois disparos (min). */
  cooldownMin: number;
}

export interface CameraEvent {
  type: RuleEvent;
  cameraId: string;
  at: number;
  count?: number;
  durationSec?: number;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Hora local (minutos desde 00:00) e dia da semana no fuso do local. */
export function localClock(atMs: number, timeZone = "America/Sao_Paulo"): { minutes: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
    .formatToParts(new Date(atMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")), weekday: wd < 0 ? 0 : wd };
}

export function inWindow(minutes: number, w?: { from: string; to: string }): boolean {
  if (!w) return true;
  const a = toMin(w.from), b = toMin(w.to);
  if (a === b) return true;
  return a < b ? minutes >= a && minutes < b : minutes >= a || minutes < b;
}

/** O que a regra precisa liberado no checklist de LGPD. */
export function ruleCapability(r: CameraRule): Capability {
  if (r.then.action === "record_clip") return "record_video";
  if (r.then.action === "email") return r.when.event === "conversation_end" ? "email_transcript" : "email_summary";
  return r.when.event === "conversation_end" ? "transcribe" : "map";
}

export type RuleCheck = { ok: true; rule: CameraRule } | { ok: false; error: string };

/** Valida uma regra vinda do chat ou da tela. */
export function validateRule(raw: unknown, consent: SiteConsent | null, template: TemplateId): RuleCheck {
  if (!raw || typeof raw !== "object") return { ok: false, error: "invalid_rule" };
  const o = raw as Record<string, unknown>;
  const when = (o.when ?? {}) as Record<string, unknown>;
  const then = (o.then ?? {}) as Record<string, unknown>;
  const event = when.event as RuleEvent;
  const action = then.action as RuleAction;
  if (!RULE_EVENTS.includes(event)) return { ok: false, error: "invalid_event" };
  if (!RULE_ACTIONS.includes(action)) return { ok: false, error: "invalid_action" };
  const name = String(o.name ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120);
  if (forbiddenRequest(name)) return { ok: false, error: "face_id_not_supported" };
  let window: { from: string; to: string } | undefined;
  const w = when.window as Record<string, unknown> | undefined;
  if (w) {
    if (!HHMM.test(String(w.from)) || !HHMM.test(String(w.to))) return { ok: false, error: "invalid_window" };
    window = { from: String(w.from), to: String(w.to) };
  }
  const days = Array.isArray(when.days) ? [...new Set(when.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
  const threshold = event === "people_over" ? Math.floor(Number(when.threshold)) : undefined;
  if (event === "people_over" && !(Number.isFinite(threshold) && (threshold as number) >= 1 && (threshold as number) <= 500)) {
    return { ok: false, error: "invalid_threshold" };
  }
  let to: string[] | undefined;
  if (action === "email") {
    to = [...new Set((Array.isArray(then.to) ? then.to : [then.to]).map((x) => String(x ?? "").trim().toLowerCase()).filter(Boolean))];
    if (!to.length) return { ok: false, error: "email_missing" };
    if (to.length > MAX_RECIPIENTS) return { ok: false, error: "too_many_recipients" };
    if (to.some((x) => !EMAIL_RE.test(x))) return { ok: false, error: "invalid_email" };
  }
  const cams = Array.isArray(o.cameraIds) ? o.cameraIds.map(String).filter((x) => x === "*" || /^[0-9a-f-]{36}$/.test(x)).slice(0, 64) : [];
  const cooldown = Math.floor(Number(o.cooldownMin ?? (event === "hourly_summary" ? 60 : event === "conversation_end" ? 0 : 10)));
  const rule: CameraRule = {
    id: typeof o.id === "string" && /^[0-9a-f-]{36}$/.test(o.id) ? o.id : "",
    name: name || defaultRuleName(event, action),
    enabled: o.enabled !== false,
    cameraIds: cams.length ? cams : ["*"],
    when: { event, ...(threshold !== undefined ? { threshold } : {}), ...(window ? { window } : {}), ...(days.length ? { days } : {}) },
    then: { action, ...(to ? { to } : {}) },
    cooldownMin: Number.isFinite(cooldown) ? Math.min(Math.max(cooldown, 0), 24 * 60) : 10,
  };
  const g = gate(consent, template, ruleCapability(rule));
  if (!g.ok) return { ok: false, error: g.code };
  return { ok: true, rule };
}

function defaultRuleName(e: RuleEvent, a: RuleAction): string {
  const ev: Record<RuleEvent, string> = {
    person_enter: "Pessoa entrou",
    people_over: "Muita gente",
    motion: "Movimento",
    conversation_end: "Cada conversa",
    hourly_summary: "Resumo de hora em hora",
  };
  const ac: Record<RuleAction, string> = { alert: "aviso", email: "e-mail", record_clip: "gravar trecho" };
  return `${ev[e]} → ${ac[a]}`;
}

/** Quais regras disparam com este evento agora. `lastFired` = id → último disparo (ms). */
export function evaluateRules(
  rules: CameraRule[],
  ev: CameraEvent,
  lastFired: Record<string, number>,
  timeZone = "America/Sao_Paulo",
): CameraRule[] {
  const { minutes, weekday } = localClock(ev.at, timeZone);
  return rules.filter((r) => {
    if (!r.enabled || r.when.event !== ev.type) return false;
    if (!r.cameraIds.includes("*") && !r.cameraIds.includes(ev.cameraId)) return false;
    if (r.when.days?.length && !r.when.days.includes(weekday)) return false;
    if (!inWindow(minutes, r.when.window)) return false;
    if (r.when.event === "people_over" && !((ev.count ?? 0) > (r.when.threshold ?? Infinity))) return false;
    const last = lastFired[r.id];
    if (last && r.cooldownMin > 0 && ev.at - last < r.cooldownMin * 60_000) return false;
    return true;
  });
}

// ─── texto livre → regra (tela do Hub e reserva do chat) ─────────────────────

const hourOf = (h: string, m?: string, pm?: string) => {
  let n = Number(h) % 24;
  if (pm && /pm/i.test(pm) && n < 12) n += 12;
  if (pm && /am/i.test(pm) && n === 12) n = 0;
  return `${String(n).padStart(2, "0")}:${String(Number(m ?? 0)).padStart(2, "0")}`;
};
const T = String.raw`(\d{1,2})(?:[:h](\d{2}))?\s*(h|horas?|am|pm)?`;

/** "avisar quando alguém entrar depois das 22h" → regra (sem id). Retorna null quando não entende. */
export function parseRuleText(text: string): Record<string, unknown> | null {
  const s = ` ${String(text ?? "").toLowerCase()} `;
  if (forbiddenRequest(s)) return { error: "face_id_not_supported" };
  const emails = [...new Set(s.match(/[^\s@<>"',;:()]+@[^\s@<>"',;:()]+\.[a-z]{2,}/gi) ?? [])];
  let event: RuleEvent | null = null;
  let threshold: number | undefined;
  if (/\b(toda|cada|todas as|every|each)\s+(conversa|conversas|conversation)/.test(s)) event = "conversation_end";
  else if (/(resumo|summary|relat[óo]rio).{0,30}(hora|hour)|de hora em hora|hourly/.test(s)) event = "hourly_summary";
  else {
    const over = /(mais de|more than|acima de|over)\s+(\d{1,3})\s+(pessoas|people|clientes)/.exec(s);
    if (over) { event = "people_over"; threshold = Number(over[2]); }
    else if (/(algu[ée]m|pessoa|gente|someone|person|anyone)\s.{0,20}(entrar|entra|chegar|aparecer|enters?|arrives?|shows? up)/.test(s)) event = "person_enter";
    else if (/(movimento|motion|mexer)/.test(s)) event = "motion";
  }
  if (!event) return null;
  let action: RuleAction = "alert";
  if (emails.length || /(e-?mail|mande|manda|envie|envia|send)/.test(s)) action = "email";
  else if (/\b(grav(e|ar|a)|record)\b/.test(s)) action = "record_clip";
  let window: { from: string; to: string } | undefined;
  const between = new RegExp(String.raw`(entre|between|das|from)\s+${T}\s+(e|and|às|as|to|até|ate)\s+${T}`).exec(s);
  const after = new RegExp(String.raw`(depois d[ae]s?|ap[óo]s\s+[ao]s?|after|a partir d[ae]s?)\s+${T}`).exec(s);
  if (between) window = { from: hourOf(between[2], between[3], between[4]), to: hourOf(between[6], between[7], between[8]) };
  else if (after) window = { from: hourOf(after[2], after[3], after[4]), to: "06:00" };
  return {
    name: String(text ?? "").trim().slice(0, 120),
    when: { event, ...(threshold ? { threshold } : {}), ...(window ? { window } : {}) },
    then: { action, ...(action === "email" ? { to: emails } : {}) },
  };
}
