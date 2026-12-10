// Vertal Chat · Arquivos — ligação com o Deno (creative-router). A lógica fica em handler.ts (testada no Vitest).
import { enforceRateLimit, supaAdmin } from "../creative.ts";
import { expandVcaEnv } from "../vertalCodeAi/router.ts";
import { multimodalChat, sensesConfig } from "../vertalCodeAi/senses.ts";
import { chatFilesAllowed, loadChatFilesConfig } from "./config.ts";
import { handleChatFilesOp, transcribeUploadName, type ChatFilesReply } from "./handler.ts";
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
      // Reserva rápida primeiro (~2–5 s); a GPU própria fria passava de 45 s e só então caía na reserva.
      const attempts: string[] = [];
      const r = await multimodalChat(visionCfg, { fetch: (u, i) => fetch(u, i), timeoutMs: cfg.visionTimeoutMs }, messages, {
        maxTokens: 1_200,
        order: cfg.visionOrder === "own" ? "own_first" : "fallback_first",
        ownTimeoutMs: cfg.visionTimeoutMs,
        fallbackTimeoutMs: cfg.visionTimeoutMs,
        onAttempt: (a) => attempts.push(`${a.step}:${a.ok ? "ok" : `fail${a.status}`}:${a.ms}ms`),
      });
      console.warn(`[chat-files] visão tentativas ${attempts.join(" ") || "nenhuma"}`);
      return r ? { text: r.text, costUsd: r.costUsd, source: r.source, ms: r.ms } : null;
    },
    transcribe: async (bytes, name, mime) => groqTranscribe(bytes, name, mime),
    rateLimit: async (bucket, max, windowSeconds) => (await enforceRateLimit(user.id, bucket, { max, windowSeconds, userEmail: user.email ?? null })).ok,
    log: (m) => console.warn(m),
    vibeAllowed: (userId) => vibeFilesAllowed(loadVibeFilesConfig(env), userId),
  });
}

/** Conta liberada? (para o prompt do agente: fora da lista nada muda). */
export function chatFilesAllowedFor(userId: string): boolean {
  return chatFilesAllowed(loadChatFilesConfig(Deno.env.toObject()), userId);
}

/** Whisper large-v3-turbo na Groq (US$0,04/hora de áudio; mínimo cobrado 10 s). Grátis para o usuário. */
async function groqTranscribe(bytes: Uint8Array, name: string, mime: string): Promise<{ text: string; costUsd: number; source: string; lang?: string; seconds?: number } | null> {
  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) return null;
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mime || "application/octet-stream" }), transcribeUploadName(name));
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "verbose_json");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 110_000);
  try {
    const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: ctrl.signal });
    if (!r.ok) {
      console.warn(`[chat-files] transcrição falhou status=${r.status}`);
      return null;
    }
    const d = (await r.json()) as { text?: string; language?: string; duration?: number };
    const seconds = Number(d.duration) || 0;
    return { text: String(d.text ?? ""), costUsd: (Math.max(10, seconds) / 3600) * 0.04, source: "groq-whisper-turbo", lang: d.language || undefined, seconds: seconds || undefined };
  } catch (e) {
    console.warn(`[chat-files] transcrição erro ${e instanceof Error ? e.name : "?"}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
