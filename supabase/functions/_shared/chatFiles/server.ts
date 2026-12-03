// Vertal Chat · Arquivos — ligação com o Deno (creative-router). A lógica fica em handler.ts (testada no Vitest).
import { enforceRateLimit, supaAdmin } from "../creative.ts";
import { expandVcaEnv } from "../vertalCodeAi/router.ts";
import { multimodalChat, sensesConfig } from "../vertalCodeAi/senses.ts";
import { chatFilesAllowed, loadChatFilesConfig } from "./config.ts";
import { handleChatFilesOp, type ChatFilesReply } from "./handler.ts";
import { supabaseChatFilesStore } from "./store.ts";
import { loadVibeFilesConfig, vibeFilesAllowed } from "../vibeFiles/config.ts";

/** Pedido { tool: "chat_files", files: {...} } do creative-router. Grátis, com limite por usuário. */
export async function handleChatFilesRequest(user: { id: string; email?: string | null }, raw: unknown): Promise<ChatFilesReply> {
  const env = Deno.env.toObject();
  const cfg = loadChatFilesConfig(env);
  // Visão: a mesma da Vertal Visão (modelo próprio se configurado; senão o multimodal barato da reserva).
  const senses = sensesConfig(expandVcaEnv(env));
  const visionCfg = { ...senses, allowPaid: !!senses.openrouterKey, visionFallbackModel: cfg.visionModel || senses.visionFallbackModel };
  return await handleChatFilesOp(user, raw, {
    cfg,
    store: supabaseChatFilesStore(supaAdmin()),
    vision: async (image, prompt) => {
      const messages = [{ role: "user", content: [{ type: "image_url", image_url: { url: image } }, { type: "text", text: prompt }] }];
      const r = await multimodalChat(visionCfg, { fetch: (u, i) => fetch(u, i), timeoutMs: 45_000 }, messages, { maxTokens: 1_200 });
      return r ? { text: r.text, costUsd: r.costUsd, source: r.source } : null;
    },
    rateLimit: async (bucket, max, windowSeconds) => (await enforceRateLimit(user.id, bucket, { max, windowSeconds, userEmail: user.email ?? null })).ok,
    log: (m) => console.warn(m),
    vibeAllowed: (userId) => vibeFilesAllowed(loadVibeFilesConfig(env), userId),
  });
}

/** Conta liberada? (para o prompt do agente: fora da lista nada muda). */
export function chatFilesAllowedFor(userId: string): boolean {
  return chatFilesAllowed(loadChatFilesConfig(Deno.env.toObject()), userId);
}
