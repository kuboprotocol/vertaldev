// Vertal Cantar (VERTAL_SING) no Vertal Chat: executa a ação "sing" ("crie um desenho cantando").
// Foto enviada pelo "+" (últimos 30 min, só nesta aba) vira o rosto; sem foto, o servidor desenha o personagem.
// Servidor: creative-video {mode:"sing"} (cobra o teto, devolve a diferença; falhou = tudo devolvido).
import { supabase } from '@/integrations/supabase/client';
import { functionErrorCode } from '@/lib/functionError';
import { chatImageAsFile, takeRecentSentImages } from '@/lib/chatFiles/sentMedia';
import { navUiLang } from '@/lib/navigator/navLang';
import type { VertalSingAction } from '../../../supabase/functions/_shared/singing/singChat';

export type VertalSingLang = 'pt' | 'en' | 'es';

export interface VertalSingOutcome {
  artifact?: { id: string; kind: 'video'; title: string; videoUrl: string; posterUrl?: string; prompt: string };
  error?: string;
  result: { tool: 'sing'; ok: boolean; summary: string };
}

/** Prazo do turno: o chat nunca fica preso (o vídeo continua no histórico do Avatar IA se passar disso). */
export const VERTAL_SING_CHAT_DEADLINE_MS = 9 * 60_000;

export function vertalSingUiLang(): VertalSingLang {
  const l = String(navUiLang() ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt')).toLowerCase();
  return l.startsWith('en') ? 'en' : l.startsWith('es') ? 'es' : 'pt';
}

const MSG: Record<VertalSingLang, Record<string, string>> = {
  pt: {
    insufficient_credits: 'Créditos insuficientes para o desenho cantando.',
    sing_rate_limited: 'Muitos vídeos cantando nesta hora. Tente daqui a pouco.',
    sing_not_enabled: 'O desenho cantando ainda não está liberado para esta conta.',
    character_failed: 'Não consegui desenhar o personagem. Nada foi cobrado.',
    no_face: 'Não achei um rosto na foto. Mande uma foto de frente, com o rosto visível. Nada foi cobrado.',
    timeout: 'O vídeo demorou demais e foi cancelado. Os créditos voltaram.',
    generic: 'Não consegui fazer o desenho cantar agora. Os créditos voltaram.',
    late: 'O vídeo ainda está sendo feito; ele aparece no histórico do Avatar IA quando ficar pronto.',
    done: 'Vídeo cantando pronto',
  },
  en: {
    insufficient_credits: 'Not enough credits for the singing cartoon.',
    sing_rate_limited: 'Too many singing videos this hour. Try again shortly.',
    sing_not_enabled: 'Singing cartoons are not enabled for this account yet.',
    character_failed: 'I could not draw the character. Nothing was charged.',
    no_face: 'I could not find a face in the photo. Send a front-facing photo with the face visible. Nothing was charged.',
    timeout: 'The video took too long and was cancelled. Your credits were returned.',
    generic: 'I could not make the cartoon sing right now. Your credits were returned.',
    late: 'The video is still being made; it shows up in the Avatar AI history when ready.',
    done: 'Singing video ready',
  },
  es: {
    insufficient_credits: 'Créditos insuficientes para el dibujo cantando.',
    sing_rate_limited: 'Demasiados videos cantando en esta hora. Intenta en un rato.',
    sing_not_enabled: 'El dibujo cantando aún no está habilitado para esta cuenta.',
    character_failed: 'No pude dibujar el personaje. No se cobró nada.',
    no_face: 'No encontré una cara en la foto. Envía una foto de frente con la cara visible. No se cobró nada.',
    timeout: 'El video tardó demasiado y se canceló. Se devolvieron los créditos.',
    generic: 'No pude hacer cantar el dibujo ahora. Se devolvieron los créditos.',
    late: 'El video aún se está haciendo; aparece en el historial de Avatar IA cuando esté listo.',
    done: 'Video cantando listo',
  },
};

export function vertalSingMessage(code: string | null | undefined, lang: VertalSingLang): string {
  const t = MSG[lang];
  return (code && t[code]) || t.generic;
}

async function photoUrl(userId: string): Promise<string | null> {
  const refs = takeRecentSentImages();
  if (!refs.length) return null;
  const file = await chatImageAsFile(refs[0]);
  if (!file) return null;
  const ext = file.type.includes('png') ? 'png' : file.type.includes('webp') ? 'webp' : 'jpg';
  const path = `${userId}/sing/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('uploads').upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
  if (error) return null;
  const { data } = await supabase.storage.from('uploads').createSignedUrl(path, 60 * 60 * 24 * 7);
  return data?.signedUrl ?? null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runVertalSingAction(
  action: VertalSingAction,
  ctx: { userId: string; newId: () => string; onProgress?: (label: string) => void },
): Promise<VertalSingOutcome> {
  const lang = vertalSingUiLang();
  const fail = (code: string | null): VertalSingOutcome => {
    const m = vertalSingMessage(code, lang);
    return { error: m, result: { tool: 'sing', ok: false, summary: m } };
  };
  const image_url = await photoUrl(ctx.userId).catch(() => null);
  const { data, error } = await supabase.functions.invoke('creative-video', {
    body: {
      mode: 'sing', character: action.character, lyrics: action.lyrics, style: action.style, language: action.language,
      seconds: action.seconds, lang, ...(image_url ? { image_url } : {}),
    },
    headers: { 'X-Idempotency-Key': crypto.randomUUID() },
  });
  if (error || !data?.asset_id) return fail((await functionErrorCode(error)) ?? (data?.error as string) ?? null);
  const assetId = data.asset_id as string;
  const started = Date.now();
  if (data.message) ctx.onProgress?.(String(data.message));
  while (Date.now() - started < VERTAL_SING_CHAT_DEADLINE_MS) {
    await wait(6000);
    const { data: st } = await supabase.functions.invoke('creative-video', { body: { mode: 'sing', action: 'status', asset_id: assetId } });
    if (st?.status === 'completed' && st.video_url) {
      const title = (action.character || action.lyrics.split('\n').find((l) => l && !l.startsWith('[')) || MSG[lang].done).slice(0, 60);
      return {
        artifact: { id: ctx.newId(), kind: 'video', title, videoUrl: st.video_url, posterUrl: st.image_url ?? undefined, prompt: action.character || action.lyrics },
        result: { tool: 'sing', ok: true, summary: `${MSG[lang].done} (${st.seconds ?? action.seconds}s, ${st.credits ?? 0} créditos). O vídeo com a música e a boca sincronizada está no chat.` },
      };
    }
    if (st?.status === 'failed') return fail(st.error ?? null);
    if (st?.message) ctx.onProgress?.(String(st.message));
  }
  return { result: { tool: 'sing', ok: true, summary: MSG[lang].late } };
}
