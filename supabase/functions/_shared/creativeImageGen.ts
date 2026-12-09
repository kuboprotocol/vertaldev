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

// IMAGE_ASPECT (2026-12-09, teste do pacote Steam do jogo "The Old Man with the Big Sack"): os painéis só geravam
// quadrado/16:9 da GPU própria e o fallback sempre 1024×1024. Com a flag, o tamanho pedido ("3840x1240", "600x900")
// vira a proporção suportada mais próxima: a GPU própria recebe largura/altura nessa proporção (máx. 1024, múltiplos
// de 16) e o Nano Banana recebe image_config.aspect_ratio. Flag VERTAL_IMAGE_ASPECT_ENABLED / _USER_IDS
// (env ou VERTAL_GPU_CONFIG): vazio = só a conta do Laércio; "false" = ninguém; "all" = todos. Desligada = igual a antes.
export const IMAGE_ASPECT_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"];
export const IMAGE_ASPECTS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"] as const;

export function imageAspectAllowed(env: Record<string, string | undefined>, userId: string | null | undefined): boolean {
  if (!userId) return false;
  const read = (k: string): string => {
    const own = String(env[k] ?? "").trim();
    if (own) return own;
    try {
      const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[k];
      return Array.isArray(v) ? v.map(String).join(",") : v == null ? "" : String(v);
    } catch {
      return "";
    }
  };
  const en = read("VERTAL_IMAGE_ASPECT_ENABLED");
  if (/^(0|false|no|off|nao|não)$/i.test(en)) return false;
  const ids = read("VERTAL_IMAGE_ASPECT_USER_IDS").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (/^(all|\*)$/i.test(en) || ids.includes("*")) return true;
  return (ids.length ? ids : IMAGE_ASPECT_OWNER_IDS).includes(String(userId).toLowerCase());
}

/** "3840x1240" → { aspect: "21:9", own: { width: 1024, height: 432 } }; inválido → null. */
export function aspectFromSize(size: string | undefined | null): { aspect: string; own: { width: number; height: number } } | null {
  const m = String(size ?? "").match(/^(\d{2,5})x(\d{2,5})$/);
  if (!m) return null;
  const r = Number(m[1]) / Number(m[2]);
  if (!(r > 0) || !Number.isFinite(r)) return null;
  let best: string = "1:1";
  for (const a of IMAGE_ASPECTS) {
    const [w, h] = a.split(":").map(Number);
    const [bw, bh] = best.split(":").map(Number);
    if (Math.abs(Math.log(w / h) - Math.log(r)) < Math.abs(Math.log(bw / bh) - Math.log(r))) best = a;
  }
  const [w, h] = best.split(":").map(Number);
  const scale = 1024 / Math.max(w, h);
  const r16 = (x: number) => Math.max(256, Math.round((x * scale) / 16) * 16);
  return { aspect: best, own: { width: r16(w), height: r16(h) } };
}

export type CreativeImageOutcome = { image: EbookImageResult | null; fails: string[] };

/** Gera a imagem (FLUX próprio → OpenRouter → Lovable se houver chave). Nunca lança. */
export function generateCreativeImage(
  prompt: string,
  rawEnv: VcaEnv,
  opts: { shape?: CreativeImageShape; fetchImpl?: typeof fetch; startedAt?: number; maxOwnMs?: number; aspect?: ReturnType<typeof aspectFromSize> } = {},
): Promise<CreativeImageOutcome> {
  return generateEbookImage(prompt, "illustration", rawEnv, opts.fetchImpl ?? fetch, {
    ownSize: opts.aspect?.own ?? creativeOwnSize(opts.shape ?? "square"), // IMAGE_ASPECT: só quando a flag libera
    ...(opts.aspect ? { aspectRatio: opts.aspect.aspect } : {}), // IMAGE_ASPECT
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
