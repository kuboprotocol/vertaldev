// Vertal Dev · Fase 7 · ligação Deno do tool "app_qa" do creative-router (lógica em appQa.ts).
// Mesma infraestrutura do game_qa (vibeGameKit/qaServer.ts): Vertal Omni próprio primeiro e sozinho; a reserva paga só
// com VERTAL_VGK_QA_PAID_FALLBACK=1 (e então cada tela conta em qa_vision_paid). Aberto a todas as contas
// (VERTAL_VIBE_APP_QA_ENABLED=false desliga), cota diária app_qa_vision, interruptor VERTAL_VGK_KILL "app_qa".
import { supaAdmin } from "../creative.ts";
import { expandVcaEnv } from "../vertalCodeAi/router.ts";
import { multimodalChat, sensesConfig } from "../vertalCodeAi/senses.ts";
import { loadChatFilesConfig } from "../chatFiles/config.ts";
import { vgkKilled, vgkQuotaTake } from "../vibeGameKit/quota.ts";
import { appQaEnabled, handleAppQa } from "./appQa.ts";

const truthy = (v: unknown) => /^(1|true|yes|on|sim)$/i.test(String(v ?? "").trim());
function gpuConfigKey(env: Record<string, string | undefined>, key: string): string {
  const own = String(env[key] ?? "").trim(); if (own) return own;
  try { const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[key]; return v === undefined || v === null ? "" : String(v); } catch { return ""; }
}

/** { tool: "app_qa", app: { shots: [{ label, image, context }] } } → { ok, checked, models, problems[] }. */
export async function appQaRequest(user: { id: string }, raw: unknown): Promise<[number, Record<string, unknown>]> {
  const env = Deno.env.toObject();
  if (!appQaEnabled(env)) return [404, { error: "not_found" }];
  const cfg = loadChatFilesConfig(env);
  const senses = sensesConfig(expandVcaEnv(env));
  const paidOptIn = truthy(gpuConfigKey(env, "VERTAL_VGK_QA_PAID_FALLBACK")) && !!senses.openrouterKey;
  const ownCfg = { ...senses, allowPaid: false };
  const paidCfg = { ...senses, omni: null, allowPaid: true, visionFallbackModel: cfg.visionModel || senses.visionFallbackModel };
  const admin = supaAdmin();
  if (!senses.omni && !paidOptIn) return [503, { error: "vision_unavailable", detail: "own vision model not configured; paid reserve is off" }];
  return await handleAppQa(raw, {
    killed: vgkKilled(env, "app_qa"),
    take: async () => { const q = await vgkQuotaTake(admin, env, user.id, "app_qa_vision", 1); return { ok: q.ok, limit: q.limit }; },
    vision: async (image, prompt, opts) => {
      const messages = [{ role: "user", content: [{ type: "image_url", image_url: { url: image } }, { type: "text", text: prompt }] }];
      const attempts: string[] = [];
      const onAttempt = (a: { step: string; ok: boolean; status: number; ms: number }) => attempts.push(`${a.step}:${a.ok ? "ok" : `fail${a.status}`}:${a.ms}ms`);
      const ownMs = opts?.warm ? 70_000 : 30_000;
      let r = senses.omni ? await multimodalChat(ownCfg, { fetch: (u, i) => fetch(u, i), timeoutMs: ownMs }, messages, { maxTokens: 500, order: "own_first", ownTimeoutMs: ownMs, onAttempt }) : null;
      if (!r && paidOptIn) {
        const g = await vgkQuotaTake(admin, env, user.id, "qa_vision_paid", 1);
        if (g.ok) r = await multimodalChat(paidCfg, { fetch: (u, i) => fetch(u, i), timeoutMs: cfg.visionTimeoutMs }, messages, { maxTokens: 500, order: "fallback_first", fallbackTimeoutMs: cfg.visionTimeoutMs, onAttempt });
        else attempts.push("fallback:quota");
      }
      console.warn(`[app_qa] visão tentativas ${attempts.join(" ") || "nenhuma"}`);
      if (!r) return null;
      const fallback = r.source === "fallback";
      return { text: r.text, source: fallback ? "fallback" : "own", model: fallback ? paidCfg.visionFallbackModel : "vertal-omni" };
    },
  });
}
