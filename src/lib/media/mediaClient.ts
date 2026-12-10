// MEDIA_V2 · módulo de mídia compartilhado pelos chats (Vertal Chat, LOUCA, Vibe Code; Picucho usa o mesmo servidor).
// Uma porta só para criar imagem (com proporção, foto de referência e melhoria do pedido no idioma do usuário),
// uma espera que nunca fica girando para sempre (prazo + mensagem clara) e a ponte "fazer vídeo desta imagem".
// Quem decide se a conta tem o MEDIA_V2 é o servidor (VERTAL_MEDIA_V2_* no VERTAL_GPU_CONFIG): sem a flag ele responde
// como antes e `mediaV2` vem false. Preço: o mesmo de sempre (a imagem custa o que já custava; falha devolve o crédito).
import { supabase } from '@/integrations/supabase/client';
import {
  MEDIA_ASPECT_CHOICES, MEDIA_WAIT_LIMITS, type MediaAspect, type MediaLang, detectMediaLang, mediaErrorText, normalizeAspect,
} from '../../../supabase/functions/_shared/media/mediaV2';

export { MEDIA_ASPECT_CHOICES, MEDIA_WAIT_LIMITS, mediaErrorText, normalizeAspect, detectMediaLang };
export type { MediaAspect, MediaLang };

/** Build com o MEDIA_V2 (o servidor ainda decide por conta). */
export const mediaV2BuildOn = (env: Record<string, unknown> = import.meta.env as unknown as Record<string, unknown>): boolean =>
  /^(1|true|on|yes)$/i.test(String(env.VITE_VERTAL_MEDIA_V2 ?? '').trim());

export interface CreateImageInput {
  prompt: string;
  aspect?: MediaAspect | null;
  /** Foto a editar/variar: https (link assinado do arquivo do chat) ou data:image. */
  referenceImage?: string | null;
  /** Melhorar o pedido automaticamente (padrão: sim). */
  enhance?: boolean;
  /** De onde veio (vertal_chat, louca, vibe_code…). Só para o histórico. */
  source: string;
  lang?: string | null;
}

export interface CreatedImage {
  url: string;
  mediaV2: boolean;
  assetId: string | null;
  aspect: MediaAspect;
  promptUsed: string;
  enhanced: boolean;
  edited: boolean;
}

export type MediaResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

type Invoke = (fn: string, opts: { body: Record<string, unknown>; headers?: Record<string, string> }) => Promise<{ data: ImageResponse | null; error: unknown }>;
interface ImageResponse { image_url?: string; media_v2?: boolean; asset_id?: string; aspect?: string; prompt_used?: string; enhanced?: boolean; edited?: boolean }
const defaultInvoke: Invoke = (fn, opts) => supabase.functions.invoke(fn, opts) as never;

/** Código de erro de uma chamada supabase.functions.invoke (corpo JSON {error} do servidor). */
export async function invokeErrorCode(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response } | null)?.context;
  try {
    if (ctx && typeof ctx.clone === 'function') {
      const body = await ctx.clone().json();
      if (typeof body?.error === 'string') return body.error;
    }
    if (ctx && typeof (ctx as Response).status === 'number') return `http_${(ctx as Response).status}`;
  } catch { /* corpo não-JSON */ }
  const msg = (error as { message?: string } | null)?.message ?? '';
  return /timeout|abort/i.test(msg) ? 'timeout' : 'generic';
}

/** Corre contra o relógio: passou do prazo = { timeout }. */
export function withDeadline<T>(p: Promise<T>, ms: number): Promise<T | { __timeout: true }> {
  return Promise.race([p, new Promise<{ __timeout: true }>((r) => setTimeout(() => r({ __timeout: true }), ms))]);
}

/** Cria uma imagem pelo creative-router (mesma rota e preço do Vertal Chat). Nunca lança. */
export async function createImage(input: CreateImageInput, invoke: Invoke = defaultInvoke): Promise<MediaResult<CreatedImage>> {
  const lang = detectMediaLang(input.prompt, input.lang ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt'));
  const prompt = input.prompt.trim();
  if (prompt.length < 3) return { ok: false, code: 'empty_prompt', message: lang === 'en' ? 'Describe the image first.' : lang === 'es' ? 'Describe la imagen primero.' : 'Descreva a imagem primeiro.' };
  const call = invoke('creative-router', {
    body: {
      tool: 'image',
      prompt,
      metadata: {
        source: input.source.slice(0, 40),
        ...(input.aspect ? { aspect: input.aspect } : {}),
        ...(input.referenceImage ? { reference_image: input.referenceImage } : {}),
        ...(input.enhance === false ? { enhance: false } : {}),
        lang: input.lang ?? undefined,
      },
    },
    headers: { 'X-Idempotency-Key': crypto.randomUUID() },
  });
  const r = await withDeadline(call, MEDIA_WAIT_LIMITS.imageMs);
  if ('__timeout' in (r as object)) return { ok: false, code: 'timeout', message: mediaErrorText('timeout', lang) };
  const { data, error } = r as { data: ImageResponse | null; error: unknown };
  if (error || !data?.image_url) {
    const code = error ? await invokeErrorCode(error) : 'image_generation_failed';
    return { ok: false, code, message: mediaErrorText(code, lang) };
  }
  return {
    ok: true,
    data: {
      url: String(data.image_url),
      mediaV2: data.media_v2 === true,
      assetId: typeof data.asset_id === 'string' ? data.asset_id : null,
      aspect: normalizeAspect(data.aspect) ?? input.aspect ?? '1:1',
      promptUsed: typeof data.prompt_used === 'string' ? data.prompt_used : prompt,
      enhanced: data.enhanced === true,
      edited: data.edited === true,
    },
  };
}

export interface PollOptions<T> {
  /** Uma pergunta ao servidor. `done` encerra; `wait` continua (com texto de andamento opcional). */
  check: () => Promise<{ state: 'done'; value: T } | { state: 'failed'; code: string } | { state: 'wait'; message?: string } | { state: 'error' }>;
  maxMs: number;
  everyMs?: number;
  maxConsecutiveErrors?: number;
  onTick?: (info: { elapsedMs: number; message?: string }) => void;
  isCancelled?: () => boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/**
 * Espera um trabalho (vídeo, avatar) sem nunca ficar presa: tem prazo, aguenta erros de rede passageiros e sempre
 * termina com done / failed / timeout / cancelled.
 */
export async function pollUntil<T>(o: PollOptions<T>): Promise<{ status: 'done'; value: T } | { status: 'failed' | 'timeout' | 'cancelled'; code: string }> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  const t0 = now();
  const every = o.everyMs ?? MEDIA_WAIT_LIMITS.pollEveryMs;
  const maxErr = o.maxConsecutiveErrors ?? MEDIA_WAIT_LIMITS.maxConsecutiveErrors;
  let errors = 0;
  for (;;) {
    if (o.isCancelled?.()) return { status: 'cancelled', code: 'cancelled' };
    if (now() - t0 >= o.maxMs) return { status: 'timeout', code: 'timeout' };
    let r: Awaited<ReturnType<PollOptions<T>['check']>>;
    try {
      r = await o.check();
    } catch {
      r = { state: 'error' };
    }
    if (r.state === 'done') return { status: 'done', value: r.value };
    if (r.state === 'failed') return { status: 'failed', code: r.code };
    if (r.state === 'error') {
      if (++errors >= maxErr) return { status: 'failed', code: 'generic' };
    } else {
      errors = 0;
      o.onTick?.({ elapsedMs: now() - t0, message: r.message });
    }
    await sleep(every);
  }
}

// ─── "Fazer vídeo desta imagem" ──────────────────────────────────────────
// O cartão guarda a imagem aqui e abre o Video Studio, que a pega como primeira cena (uma vez só, 30 min).
const PENDING_MAX_AGE_MS = 30 * 60_000;
let pendingVideoImages: { urls: string[]; at: number } | null = null;

export function queueImagesForVideo(urls: string[], now = Date.now()): void {
  const ok = urls.filter((u) => typeof u === 'string' && /^(https:|data:image\/|blob:)/.test(u)).slice(0, 8);
  if (ok.length) pendingVideoImages = { urls: ok, at: now };
}

export function takeImagesForVideo(now = Date.now()): string[] {
  const v = pendingVideoImages && now - pendingVideoImages.at <= PENDING_MAX_AGE_MS ? pendingVideoImages.urls : [];
  pendingVideoImages = null;
  return v;
}

/** Baixa uma imagem (https/data/blob) como File para os painéis que pedem arquivo. Falha = null. */
export async function urlAsFile(url: string, name = 'imagem.png', fetcher: typeof fetch = fetch): Promise<File | null> {
  try {
    const res = await fetcher(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const type = /^image\//i.test(blob.type) ? blob.type : 'image/png';
    const ext = type.includes('jpeg') ? 'jpg' : type.includes('webp') ? 'webp' : 'png';
    return new File([blob], name.replace(/\.\w+$/, '') + `.${ext}`, { type });
  } catch {
    return null;
  }
}

/** Evento para o Vertal Chat abrir o Video Studio a partir de um cartão (sem passar callbacks por toda a árvore). */
export const MEDIA_MAKE_VIDEO_EVENT = 'vertal-media:make-video';

export function requestVideoFromImage(url: string): void {
  queueImagesForVideo([url]);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(MEDIA_MAKE_VIDEO_EVENT, { detail: { url } }));
}

/** Baixa a imagem com um nome amigável. */
export async function downloadMedia(url: string, title: string): Promise<void> {
  const safe = (title || 'vertal').replace(/[^\p{L}\p{N}\- ]+/gu, '').trim().slice(0, 60) || 'vertal';
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const ext = blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : blob.type.includes('mp4') ? 'mp4' : 'png';
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = `${safe}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
  } catch {
    window.open(url, '_blank', 'noopener');
  }
}
