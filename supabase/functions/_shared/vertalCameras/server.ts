// Vertal Câmeras · pedidos do navegador para o servidor (creative-router {tool:"cameras"}). Lógica pura com deps
// injetadas (testável no vitest). O servidor NUNCA recebe vídeo contínuo: só a foto de um "descrever", o trecho de
// áudio de um "transcrever" e o texto de um e-mail. Nada disso é guardado (sem storage, sem banco de mídia).
import { type CamerasConfig, camerasAllowed, MICRO } from "./config.ts";
import { gate, NO_FACE_ID_NOTE, parseConsent, type Capability } from "./consent.ts";
import { callCredits, callKey, cleanUsage, debitKey, decideAfterTick, planTick } from "./metering.ts";
import { EMAIL_RE } from "../vertalMailbox/core.ts";
import {
  audioPart, DATA_URL_AUDIO, DATA_URL_IMAGE, isSensesFeatureOn, MAX_AUDIO_DATA_URL, multimodalChat,
  type SensesConfig, type SensesDeps,
} from "../vertalCodeAi/senses.ts";

export interface DebitResult {
  ok: boolean;
  balance: number | null;
  insufficient: boolean;
  replayed?: boolean;
}

export interface CamerasServerDeps {
  cfg: CamerasConfig;
  senses: SensesConfig;
  sensesDeps: SensesDeps;
  debit: (userId: string, amount: number, key: string, meta: Record<string, unknown>) => Promise<DebitResult>;
  balance: (userId: string) => Promise<number | null>;
  sendEmail: (m: { from: string; to: string[]; subject: string; text: string; html: string; key: string }) => Promise<{ ok: boolean; id?: string; error?: string }>;
  rateLimit: (userId: string, bucket: string, max: number, windowSeconds: number) => Promise<boolean>;
  audit: (userId: string, entries: AuditEntry[]) => Promise<boolean>;
}

export interface AuditEntry {
  at: string;
  action: "view" | "record_start" | "record_stop" | "snapshot" | "describe" | "transcribe" | "email" | "pair" | "remove" | "delete_all" | "consent" | "rule_add" | "rule_remove";
  cameraId?: string;
  detail?: string;
}

const AUDIT_ACTIONS = new Set<AuditEntry["action"]>(["view", "record_start", "record_stop", "snapshot", "describe", "transcribe", "email", "pair", "remove", "delete_all", "consent", "rule_add", "rule_remove"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Out = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): Out => ({ status: 200, body: { ok: true, ...body } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): Out => ({ status, body: { ok: false, error, ...extra } });

export const DESCRIBE_PROMPT =
  "Você vê um quadro de uma câmera de segurança/operação de um estabelecimento ou casa. Descreva em português do Brasil, em até 5 frases curtas, o que está acontecendo: quantas pessoas aparecem (contagem aproximada), o que fazem, movimento, objetos e qualquer situação que mereça atenção (fila, mesa suja, porta aberta, fumaça, alguém caído). " +
  "REGRAS: não identifique ninguém, não diga nome, não descreva rosto, etnia, idade exata ou traços que identifiquem uma pessoa; não faça reconhecimento facial. Se a pergunta pedir isso, diga que não faz. Responda só o texto.";

export const TRANSCRIBE_PROMPT =
  "Transcreva fielmente o áudio em português do Brasil e depois faça um resumo de 1 a 3 frases. Não identifique quem fala (use \"Pessoa 1\", \"Pessoa 2\"). Responda SÓ com JSON válido: {\"transcricao\":\"...\",\"resumo\":\"...\"}.";

async function charge(deps: CamerasServerDeps, userId: string, credits: number, key: string, meta: Record<string, unknown>) {
  if (!deps.cfg.charge || credits <= 0) return { charged: 0, balance: null as number | null, insufficient: false };
  const r = await deps.debit(userId, credits, key, meta);
  return { charged: r.ok ? credits : 0, balance: r.balance, insufficient: r.insufficient };
}

/** Antes de gastar com o modelo: com a cobrança ligada, precisa ter saldo para o pedido. */
async function hasBalanceFor(deps: CamerasServerDeps, userId: string, credits: number): Promise<boolean> {
  if (!deps.cfg.charge || credits <= 0) return true;
  const b = await deps.balance(userId);
  return b === null || b >= credits;
}

function needGate(raw: Record<string, unknown>, cap: Capability): Out | null {
  const c = parseConsent(raw.consent);
  if (!c) return err(412, "consent_missing");
  const g = gate(c, c.template, cap);
  return g.ok ? null : err(412, g.code, g.missing ? { missing: g.missing } : {});
}

export async function runCamerasRequest(deps: CamerasServerDeps, userId: string, raw: unknown): Promise<Out> {
  if (!camerasAllowed(deps.cfg, userId)) return err(404, "cameras_off");
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const op = String(b.op ?? "");
  const { cfg } = deps;

  if (op === "status") {
    return ok({
      charge: cfg.charge,
      prices: cfg.prices,
      stopBelow: cfg.stopBelow,
      vision: isSensesFeatureOn(deps.senses, "vision") || !!(deps.senses.allowPaid && deps.senses.openrouterKey),
      hear: isSensesFeatureOn(deps.senses, "hear") || !!(deps.senses.allowPaid && deps.senses.openrouterKey),
      email: true,
      cloudClips: false,
      noFaceId: NO_FACE_ID_NOTE,
    });
  }

  if (op === "meter") {
    const sessionId = String(b.sessionId ?? "");
    if (!UUID.test(sessionId)) return err(400, "invalid_session");
    if (!(await deps.rateLimit(userId, "vcam_meter", 30, 60))) return err(429, "rate_limited");
    const usage = cleanUsage(b.usage);
    const plan = planTick(cfg.prices, usage, Number(b.charged ?? 0));
    if (!cfg.charge) {
      return ok({ charging: false, owedCredits: plan.owedMicro / MICRO, wouldDebit: plan.debitIndexes.length, chargedWhole: plan.owedWhole, decision: { action: "continue", lowBalance: false } });
    }
    let balance: number | null = null;
    let charged = Math.max(0, Math.floor(Number(b.charged ?? 0)));
    let insufficient = false;
    for (const idx of plan.debitIndexes) {
      const r = await deps.debit(userId, 1, debitKey(sessionId, idx), { session: sessionId, index: idx, usage });
      if (!r.ok) { insufficient = r.insufficient; break; }
      balance = r.balance;
      charged = idx;
    }
    if (balance === null && !insufficient) balance = await deps.balance(userId);
    const decision = decideAfterTick(balance, cfg.stopBelow, insufficient);
    return ok({ charging: true, owedCredits: plan.owedMicro / MICRO, chargedWhole: charged, balance, decision });
  }

  if (op === "describe") {
    const gateOut = needGate(b, "describe");
    if (gateOut) return gateOut;
    const requestId = String(b.requestId ?? "");
    const image = String(b.image ?? "");
    if (!UUID.test(requestId)) return err(400, "invalid_request");
    if (!DATA_URL_IMAGE.test(image) || image.length > 2_500_000) return err(400, "invalid_image");
    if (!(await deps.rateLimit(userId, "vcam_describe", 20, 60))) return err(429, "rate_limited");
    const credits = callCredits(cfg.prices, "describe");
    if (!(await hasBalanceFor(deps, userId, credits))) return err(402, "insufficient_credits");
    const question = String(b.question ?? "").replace(/[\u0000-\u001f]/g, " ").slice(0, 400);
    const messages = [
      { role: "system", content: DESCRIBE_PROMPT },
      { role: "user", content: [{ type: "text", text: question ? `Pergunta do dono: ${question}` : "Descreva a cena." }, { type: "image_url", image_url: { url: image } }] },
    ];
    const r = await multimodalChat(deps.senses, deps.sensesDeps, messages, { maxTokens: 400, order: "fallback_first", fallbackTimeoutMs: 25_000, ownTimeoutMs: 45_000 });
    if (!r) return err(503, "vision_unavailable");
    const c = await charge(deps, userId, credits, callKey(requestId), { op: "describe" });
    return ok({ text: r.text.trim().slice(0, 2000), source: r.source, credits: c.charged, estimateCredits: credits, balance: c.balance });
  }

  if (op === "transcribe") {
    const gateOut = needGate(b, "transcribe");
    if (gateOut) return gateOut;
    const requestId = String(b.requestId ?? "");
    const audio = String(b.audio ?? "");
    if (!UUID.test(requestId)) return err(400, "invalid_request");
    if (!DATA_URL_AUDIO.test(audio) || audio.length > MAX_AUDIO_DATA_URL) return err(400, "invalid_audio");
    if (!(await deps.rateLimit(userId, "vcam_transcribe", 20, 60))) return err(429, "rate_limited");
    const seconds = Math.min(Math.max(Number(b.seconds ?? 30), 1), 600);
    const credits = callCredits(cfg.prices, "transcribe", seconds / 60);
    if (!(await hasBalanceFor(deps, userId, credits))) return err(402, "insufficient_credits");
    const part = audioPart(audio);
    if (!part) return err(400, "invalid_audio");
    const r = await multimodalChat(deps.senses, deps.sensesDeps, [
      { role: "system", content: TRANSCRIBE_PROMPT },
      { role: "user", content: [{ type: "text", text: "Transcreva." }, part] },
    ], { maxTokens: 1500, json: true, order: "fallback_first", fallbackTimeoutMs: 40_000, ownTimeoutMs: 60_000 });
    if (!r) return err(503, "hear_unavailable");
    let transcript = "", summary = "";
    try {
      const t = r.text.replace(/```(?:json)?/gi, "");
      const j = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) as Record<string, unknown>;
      transcript = String(j.transcricao ?? "").slice(0, 8000);
      summary = String(j.resumo ?? "").slice(0, 800);
    } catch {
      transcript = r.text.trim().slice(0, 8000);
    }
    const c = await charge(deps, userId, credits, callKey(requestId), { op: "transcribe", seconds });
    return ok({ transcript, summary, credits: c.charged, estimateCredits: credits, balance: c.balance });
  }

  if (op === "email") {
    const kind = b.kind === "transcript" ? "transcript" : "summary";
    const gateOut = needGate(b, kind === "transcript" ? "email_transcript" : "email_summary");
    if (gateOut) return gateOut;
    const requestId = String(b.requestId ?? "");
    if (!UUID.test(requestId)) return err(400, "invalid_request");
    const to = [...new Set((Array.isArray(b.to) ? b.to : []).map((x) => String(x ?? "").trim().toLowerCase()))].filter(Boolean);
    if (!to.length || to.length > 3 || to.some((x) => !EMAIL_RE.test(x))) return err(400, "invalid_recipients");
    const subject = String(b.subject ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 150) || "Vertal Câmeras";
    const text = String(b.text ?? "").slice(0, 20_000);
    if (!text.trim()) return err(400, "empty_email");
    if (!(await deps.rateLimit(userId, "vcam_email_day", cfg.emailDailyCap, 86_400))) return err(429, "email_daily_cap");
    const credits = callCredits(cfg.prices, "email");
    if (!(await hasBalanceFor(deps, userId, credits))) return err(402, "insufficient_credits");
    const footer = "\n\n—\nEnviado pelo Vertal Câmeras a pedido do dono das câmeras. Sem reconhecimento facial. Para parar, desligue a regra no painel de câmeras.";
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.55;color:#1d1d1f;max-width:560px">${esc(text).replace(/\n/g, "<br>")}<p style="color:#86868b;font-size:12px;margin-top:24px">${esc(footer.trim()).replace(/\n/g, "<br>")}</p></div>`;
    const sent = await deps.sendEmail({ from: cfg.emailFrom, to, subject, text: text + footer, html, key: callKey(requestId) });
    if (!sent.ok) return err(502, "email_failed", { detail: (sent.error ?? "").slice(0, 200) });
    const c = await charge(deps, userId, credits, callKey(requestId), { op: "email", kind });
    return ok({ id: sent.id ?? null, credits: c.charged, estimateCredits: credits });
  }

  if (op === "audit") {
    const entries = (Array.isArray(b.entries) ? b.entries : []).slice(0, 50)
      .map((e) => (e ?? {}) as Record<string, unknown>)
      .filter((e) => AUDIT_ACTIONS.has(e.action as AuditEntry["action"]))
      .map((e) => ({
        at: typeof e.at === "string" && !Number.isNaN(Date.parse(e.at)) ? e.at : new Date().toISOString(),
        action: e.action as AuditEntry["action"],
        ...(typeof e.cameraId === "string" && UUID.test(e.cameraId) ? { cameraId: e.cameraId } : {}),
        ...(typeof e.detail === "string" ? { detail: e.detail.slice(0, 300) } : {}),
      }));
    if (!entries.length) return ok({ stored: 0 });
    const stored = await deps.audit(userId, entries);
    // Sem a tabela proposta (não aplicada), o registro fica só no aparelho do dono.
    return ok({ stored: stored ? entries.length : 0, serverAudit: stored });
  }

  return err(400, "unknown_op");
}
