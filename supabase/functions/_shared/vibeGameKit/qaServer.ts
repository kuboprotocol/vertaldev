// Vertal Game Kit 3D · v3.6 Auto-QA · ligação Deno do tool "game_qa" do creative-router (lógica em qa.ts).
//
// v3.6.1: visão própria (Vertal Omni, GPU própria) primeiro e sozinha. A reserva paga (OpenRouter) fica DESLIGADA, a não
// ser que o admin ligue VERTAL_VGK_QA_PAID_FALLBACK=1 (segredo avulso ou chave no VERTAL_GPU_CONFIG); ligada, cada quadro
// que ela lê conta na cota diária própria "qa_vision_paid" (padrão 24 quadros/dia). Nada pago acontece em silêncio: a
// resposta diz quem respondeu (models.own / models.fallback) e o log registra cada tentativa.
// v3.6.2: cada quadro leva os fatos da cena vindos do motor (shot.context: jogador visto de costas, quem fala e a que
// distância, quem está no quadro, onde está o feixe de luz do objetivo); qa.ts monta o prompt por quadro e descarta o que
// os fatos explicam (contado em `filtered`). Genérico para qualquer jogo do kit.
import { supaAdmin } from "../creative.ts";
import { expandVcaEnv } from "../vertalCodeAi/router.ts";
import { multimodalChat, sensesConfig } from "../vertalCodeAi/senses.ts";
import { loadChatFilesConfig } from "../chatFiles/config.ts";
import { gameKitAllowed, gameKitConfig } from "./core.ts";
import { handleGameQa } from "./qa.ts";
import { vgkKilled, vgkQuotaTake } from "./quota.ts";

const truthy = (v: unknown) => /^(1|true|yes|on|sim)$/i.test(String(v ?? "").trim());
function gpuConfigKey(env: Record<string, string | undefined>, key: string): string {
  const own = String(env[key] ?? "").trim(); if (own) return own;
  try { const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[key]; return v === undefined || v === null ? "" : String(v); } catch { return ""; }
}

/** { tool: "game_qa", game: { shots: [{ chapter, label, image }] } } → { ok, checked, models, problems[] }. Kit users only. */
export async function gameQaRequest(user: { id: string }, raw: unknown): Promise<[number, Record<string, unknown>]> {
  const env = Deno.env.toObject();
  if (!gameKitAllowed(gameKitConfig(env), user.id)) return [404, { error: "not_found" }];
  const cfg = loadChatFilesConfig(env);
  const senses = sensesConfig(expandVcaEnv(env));
  const paidOptIn = truthy(gpuConfigKey(env, "VERTAL_VGK_QA_PAID_FALLBACK")) && !!senses.openrouterKey;
  const ownCfg = { ...senses, allowPaid: false };
  const paidCfg = { ...senses, omni: null, allowPaid: true, visionFallbackModel: cfg.visionModel || senses.visionFallbackModel };
  const admin = supaAdmin();
  if (!senses.omni && !paidOptIn) return [503, { error: "vision_unavailable", detail: "own vision model not configured; paid reserve is off" }];
  return await handleGameQa(raw, {
    killed: vgkKilled(env, "qa"),
    take: async () => { const q = await vgkQuotaTake(admin, env, user.id, "qa_vision", 1); return { ok: q.ok, limit: q.limit }; },
    vision: async (image, prompt, opts) => {
      const messages = [{ role: "user", content: [{ type: "image_url", image_url: { url: image } }, { type: "text", text: prompt }] }];
      const attempts: string[] = [];
      const onAttempt = (a: { step: string; ok: boolean; status: number; ms: number }) => attempts.push(`${a.step}:${a.ok ? "ok" : `fail${a.status}`}:${a.ms}ms`);
      // the first frame may wake the scale-to-zero GPU (cold start), the rest find it warm
      const ownMs = opts?.warm ? 70_000 : 25_000;
      let r = senses.omni ? await multimodalChat(ownCfg, { fetch: (u, i) => fetch(u, i), timeoutMs: ownMs }, messages, { maxTokens: 400, order: "own_first", ownTimeoutMs: ownMs, onAttempt }) : null;
      if (!r && paidOptIn) {
        const g = await vgkQuotaTake(admin, env, user.id, "qa_vision_paid", 1);
        if (g.ok) r = await multimodalChat(paidCfg, { fetch: (u, i) => fetch(u, i), timeoutMs: cfg.visionTimeoutMs }, messages, { maxTokens: 400, order: "fallback_first", fallbackTimeoutMs: cfg.visionTimeoutMs, onAttempt });
        else attempts.push("fallback:quota");
      }
      console.warn(`[game_qa] visão tentativas ${attempts.join(" ") || "nenhuma"}`);
      if (!r) return null;
      const fallback = r.source === "fallback";
      return { text: r.text, source: fallback ? "fallback" : "own", model: fallback ? paidCfg.visionFallbackModel : "vertal-omni" };
    },
  });
}
