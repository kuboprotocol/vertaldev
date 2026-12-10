// Vertal Game Kit 3D · v3.6 Auto-QA · ligação Deno do tool "game_qa" do creative-router (lógica em qa.ts).
import { supaAdmin } from "../creative.ts";
import { expandVcaEnv } from "../vertalCodeAi/router.ts";
import { multimodalChat, sensesConfig } from "../vertalCodeAi/senses.ts";
import { loadChatFilesConfig } from "../chatFiles/config.ts";
import { gameKitAllowed, gameKitConfig } from "./core.ts";
import { handleGameQa } from "./qa.ts";
import { vgkKilled, vgkQuotaTake } from "./quota.ts";

/** { tool: "game_qa", game: { shots: [{ chapter, label, image }] } } → { ok, checked, problems[] }. Kit users only. */
export async function gameQaRequest(user: { id: string }, raw: unknown): Promise<[number, Record<string, unknown>]> {
  const env = Deno.env.toObject();
  if (!gameKitAllowed(gameKitConfig(env), user.id)) return [404, { error: "not_found" }];
  const cfg = loadChatFilesConfig(env);
  const senses = sensesConfig(expandVcaEnv(env));
  const visionCfg = { ...senses, allowPaid: !!senses.openrouterKey, visionFallbackModel: cfg.visionModel || senses.visionFallbackModel };
  const admin = supaAdmin();
  return await handleGameQa(raw, {
    killed: vgkKilled(env, "qa"),
    take: async () => { const q = await vgkQuotaTake(admin, env, user.id, "qa_vision", 1); return { ok: q.ok, limit: q.limit }; },
    vision: async (image, prompt) => {
      const messages = [{ role: "user", content: [{ type: "image_url", image_url: { url: image } }, { type: "text", text: prompt }] }];
      const r = await multimodalChat(visionCfg, { fetch: (u, i) => fetch(u, i), timeoutMs: cfg.visionTimeoutMs }, messages, {
        maxTokens: 400, order: "fallback_first", ownTimeoutMs: cfg.visionTimeoutMs, fallbackTimeoutMs: cfg.visionTimeoutMs,
      });
      return r ? { text: r.text } : null;
    },
  });
}
