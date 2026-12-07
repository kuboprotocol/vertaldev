// Imagem dos painéis criativos (Creative Panel · Imagem, Editor de imagem do hub /agents, capa dos Shorts).
//
// Módulo puro (sem APIs do Deno nem do DOM): as edge functions usam este código e o Vitest testa exatamente
// o que roda em produção.
//
// Ordem (2026-12-07, a mesma do Vertal Imagem e do ebook): 1) GPU própria (FLUX.1-schnell no Modal),
// 2) Nano Banana via OpenRouter, 3) Lovable só se LOVABLE_API_KEY existir — via generateEbookImage, sem
// mexer no roteamento do Vertal Imagem/chat/código. Antes: o Editor de imagem e a capa dos Shorts só
// usavam o gateway da Lovable (sem chave em produção → nunca funcionaram) e o painel Imagem ia direto
// ao OpenRouter.
import { decodeImageDataUrl } from "./chatImage.ts";
import { generateEbookImage, type EbookImageResult } from "./ebookImageGen.ts";
import type { VcaEnv } from "./vertalCodeAi/router.ts";

/** Teto da GPU própria nos painéis criativos: o mesmo do Vertal Imagem (VERTAL_OWN_IMAGE_TIMEOUT_MS padrão). */
export const CREATIVE_OWN_MAX_MS = 70_000;

export type CreativeImageShape = "square" | "portrait" | "landscape";

/** Tamanho pedido à GPU própria (múltiplos de 16, máx. 1024). */
export function creativeOwnSize(shape: CreativeImageShape): { width: number; height: number } {
  if (shape === "portrait") return { width: 576, height: 1024 };
  if (shape === "landscape") return { width: 1024, height: 576 };
  return { width: 1024, height: 1024 };
}

/** "1024x1792" etc. (tamanhos do Editor de imagem) → formato. */
export function shapeFromSize(size: string | undefined | null): CreativeImageShape {
  const m = String(size ?? "").match(/^(\d+)x(\d+)$/);
  if (!m) return "square";
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (h > w) return "portrait";
  if (w > h) return "landscape";
  return "square";
}

export type CreativeImageOutcome = { image: EbookImageResult | null; fails: string[] };

/** Gera a imagem (FLUX próprio → OpenRouter → Lovable se houver chave). Nunca lança. */
export function generateCreativeImage(
  prompt: string,
  rawEnv: VcaEnv,
  opts: { shape?: CreativeImageShape; fetchImpl?: typeof fetch; startedAt?: number; maxOwnMs?: number } = {},
): Promise<CreativeImageOutcome> {
  return generateEbookImage(prompt, "illustration", rawEnv, opts.fetchImpl ?? fetch, {
    ownSize: creativeOwnSize(opts.shape ?? "square"),
    // Sempre com prazo (limite de 150 s da edge function): o fallback faz 1 tentativa quando não cabem 2.
    startedAt: typeof opts.startedAt === "number" ? opts.startedAt : Date.now(),
    // Mesmo teto de partida a frio do Vertal Imagem (70 s) por padrão.
    maxOwnMs: opts.maxOwnMs ?? CREATIVE_OWN_MAX_MS,
  });
}

type StorageBucket = {
  upload: (path: string, body: Uint8Array, o: { contentType: string; upsert: boolean }) => PromiseLike<{ error: { message?: string } | null }>;
  getPublicUrl: (path: string) => { data: { publicUrl: string } };
};

/**
 * Guarda a imagem gerada (data: URL ou https:) no bucket público `public-assets` em `<user>/<folder>/<uuid>.<ext>`
 * e devolve a URL pública. Assim a resposta, o job e o histórico guardam um link curto em vez de um data URL de
 * megabytes. null quando não deu (quem chama decide se segue com a URL original).
 */
export async function hostCreativeImage(
  bucket: StorageBucket,
  url: string,
  p: { userId: string; folder: string; id?: string; fetchImpl?: typeof fetch },
): Promise<string | null> {
  try {
    let file = decodeImageDataUrl(url);
    if (!file) {
      if (!/^https:\/\//i.test(url)) return null;
      const r = await (p.fetchImpl ?? fetch)(url);
      const type = r.headers.get("content-type") ?? "";
      if (!r.ok || !type.startsWith("image/")) return null;
      const ext = type.includes("jpeg") ? "jpg" : type.includes("webp") ? "webp" : "png";
      file = { type, ext, bytes: new Uint8Array(await r.arrayBuffer()) };
    }
    const folder = p.folder.replace(/[^a-z0-9_-]/gi, "").slice(0, 40) || "creative";
    const path = `${p.userId}/${folder}/${p.id ?? crypto.randomUUID()}.${file.ext}`;
    const { error } = await bucket.upload(path, file.bytes, { contentType: file.type, upsert: false });
    if (error) return null;
    return bucket.getPublicUrl(path).data.publicUrl || null;
  } catch {
    return null;
  }
}
