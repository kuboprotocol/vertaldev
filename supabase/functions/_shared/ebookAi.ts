// Chamadas de IA do Vertal Ebook Engine (texto + imagens), usadas pela criação
// (creative-ebook) e pelo editor (creative-ebook-edit).
import { supaAdmin } from "./creative.ts";
import { PUBLIC_ASSETS_BUCKET, publicImageType } from "./publicAssets.ts";
import { EBOOK_OPENROUTER_MODELS } from "./ebookPricing.ts";
import { ebookWarmOwnImage, generateEbookImage } from "./ebookImageGen.ts";

export type EbookMsg = { role: "system" | "user"; content: string };

/** Texto: OpenRouter (EBOOK_MODEL → Kimi K2.6 → DeepSeek V3.2 → Gemini 3 Flash) → DeepSeek oficial → Lovable. */
export async function ebookChat(messages: EbookMsg[], max_tokens: number, json = false): Promise<{ content: string; model: string }> {
  const r = await ebookChatEx(messages, max_tokens, { json });
  return { content: r.content, model: r.model };
}

/**
 * Igual a ebookChat, e ainda diz se o texto saiu cortado pelo limite de tokens (finish_reason "length") e respeita um
 * prazo (EBOOK_PAGES: cada etapa do e-book por páginas tem tempo contado). Sem prazo = como antes.
 */
export async function ebookChatEx(
  messages: EbookMsg[],
  max_tokens: number,
  opts: { json?: boolean; deadline?: number; perTryMs?: number } = {},
): Promise<{ content: string; model: string; truncated: boolean }> {
  const OR = Deno.env.get("OPENROUTER_API_KEY");
  const DS = Deno.env.get("DEEPSEEK_API_KEY");
  const LK = Deno.env.get("LOVABLE_API_KEY");
  const override = Deno.env.get("EBOOK_MODEL");
  const tries: Array<{ url: string; key: string; model: string }> = [];
  if (OR) {
    for (const m of [...(override ? [override] : []), ...EBOOK_OPENROUTER_MODELS]) {
      tries.push({ url: "https://openrouter.ai/api/v1/chat/completions", key: OR, model: m });
    }
  }
  if (DS) tries.push({ url: "https://api.deepseek.com/chat/completions", key: DS, model: "deepseek-chat" });
  if (LK) tries.push({ url: "https://ai.gateway.lovable.dev/v1/chat/completions", key: LK, model: "google/gemini-3-flash-preview" });

  let cut: { content: string; model: string } | null = null;
  for (const t of tries) {
    const left = opts.deadline ? opts.deadline - Date.now() : Infinity;
    if (left < 8_000) break; // sem tempo para mais uma tentativa nesta etapa
    const ms = Math.min(left, opts.perTryMs ?? Infinity);
    const abort = Number.isFinite(ms) ? new AbortController() : null;
    const timer = abort ? setTimeout(() => abort.abort(), ms) : undefined;
    try {
      const payload: Record<string, unknown> = { model: t.model, messages, max_tokens, temperature: 0.8 };
      if (opts.json) payload.response_format = { type: "json_object" };
      const r = await fetch(t.url, {
        method: "POST",
        signal: abort?.signal,
        headers: { Authorization: `Bearer ${t.key}`, "Content-Type": "application/json", "X-Title": "Vertal Ebook Engine" },
        body: JSON.stringify(payload),
      });
      if (!r.ok) { console.warn(`[ebookAi] ${t.model} failed ${r.status}`); continue; }
      const d = await r.json();
      const content = d?.choices?.[0]?.message?.content ?? "";
      const truncated = d?.choices?.[0]?.finish_reason === "length";
      if (content && !truncated) return { content, model: t.model, truncated: false };
      if (content && truncated) {
        console.warn(`[ebookAi] ${t.model} cut by max_tokens (${max_tokens})`);
        if (!cut) cut = { content, model: t.model };
      }
    } catch (e) {
      console.warn(`[ebookAi] ${t.model} threw`, e instanceof Error ? e.name : e);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  if (cut) return { ...cut, truncated: true };
  throw new Error("all_providers_failed");
}

/** Roda `fn` sobre os itens com no máximo `limit` chamadas simultâneas, preservando a ordem. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  for (let i = 0; i < items.length; i += limit) {
    const batch = await Promise.all(items.slice(i, i + limit).map((it, k) => fn(it, i + k)));
    batch.forEach((r, k) => { out[i + k] = r; });
  }
  return out;
}

/**
 * Gera uma imagem (GPU própria FLUX → Nano Banana via OpenRouter → Lovable, ver ebookImageGen.ts) e a hospeda
 * no bucket público `public-assets` (sob <userId>/), para não guardar data URLs gigantes no texto do livro.
 * Retorna null em falha.
 */
export async function ebookImage(
  prompt: string,
  userId: string,
  kind: "cover" | "illustration",
  startedAt?: number,
): Promise<string | null> {
  try {
    const { image, fails } = await generateEbookImage(prompt, kind, Deno.env.toObject(), fetch, { startedAt });
    if (!image) {
      console.warn(`[ebookAi] image ${kind} failed: ${fails.join(", ")}`);
      return null;
    }
    console.log(`[ebookAi] image ${kind} ok provider=${image.provider} model=${image.model} ms=${image.ms}${fails.length ? ` fell_back=${fails.join(",")}` : ""}`);
    return (await rehost(image.url, userId, kind)) ?? image.url;
  } catch (e) {
    console.warn(`[ebookAi] image ${kind} threw`, e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Acorda a GPU própria (FLUX) sem esperar, para a capa/ilustração não pegar a partida a frio (~96 s).
 * Fica no EdgeRuntime.waitUntil para não ser cortado se a resposta sair antes. Nunca lança.
 */
export function ebookWarmImage(): void {
  try {
    const p = ebookWarmOwnImage(Deno.env.toObject()).then((s) => console.log(`[ebookAi] warm own image: ${s}`));
    (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
  } catch { /* best-effort */ }
}

async function rehost(url: string, userId: string, kind: string): Promise<string | null> {
  try {
    let bytes: Uint8Array;
    let type = "image/png";
    const m = url.match(/^data:([^;]+);base64,(.+)$/);
    if (m) {
      type = m[1];
      bytes = Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0));
    } else {
      const r = await fetch(url);
      if (!r.ok) return null;
      type = r.headers.get("content-type") ?? type;
      bytes = new Uint8Array(await r.arrayBuffer());
    }
    const img = publicImageType(type);
    const path = `${userId}/ebook/${kind}-${crypto.randomUUID()}.${img.ext}`;
    // Covers are shown in the ebook and in published pages: public-assets (image-only, public) bucket.
    const storage = supaAdmin().storage.from(PUBLIC_ASSETS_BUCKET);
    const { error } = await storage.upload(path, bytes, { contentType: img.type, upsert: false });
    if (error) return null;
    return storage.getPublicUrl(path).data.publicUrl;
  } catch {
    return null;
  }
}

export function coverPrompt(title: string, topic: string, style?: string): string {
  return `Premium bestseller ebook cover, portrait 2:3, for the book "${title}" about: ${topic}. ${style ? `Style: ${style}. ` : ""}Modern, cinematic, elegant typography with the exact title text only.`;
}
