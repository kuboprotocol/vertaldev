// VERTAL_DANCE_CHAT no Vertal Chat: executa as ações "dance" (foto → vídeo dançando) e "cinema" (vídeo com roteiro).
// Servidor: creative-video {mode:"agent_dance"|"agent_cinema"} → mesmos modos da API Vertal AI (sem cobrança nesta fase).
// A foto vem do "+" (últimos 30 min, só nesta aba). Consentimento: o servidor só deixa a ação chegar aqui depois que o
// usuário escreveu que autoriza; aqui ainda mandamos consent:true apenas se a ação trouxe consent.
import { supabase } from '@/integrations/supabase/client';
import { chatImageAsFile, takeRecentSentImages } from '@/lib/chatFiles/sentMedia';
import type { VertalCinemaAction, VertalDanceAction } from '../../../supabase/functions/_shared/vertalDance/danceChat';

export interface VertalDanceOutcome {
  artifact?: { id: string; kind: 'video'; title: string; videoUrl: string; posterUrl?: string; prompt: string };
  error?: string;
  result: { tool: 'dance' | 'cinema'; ok: boolean; summary: string };
}

export const VERTAL_DANCE_CHAT_DEADLINE_MS = 14 * 60_000;

const MSG: Record<string, string> = {
  no_photo: 'Para o vídeo dançando, me mande uma foto pelo + (a pessoa bem visível, de corpo inteiro fica melhor) e peça de novo.',
  consent_required: 'Preciso da sua confirmação de que todas as pessoas da foto autorizaram. Responda "autorizo" para seguir.',
  dance_not_enabled: 'O vídeo de dança ainda não está liberado para esta conta.',
  dance_disabled: 'O vídeo de dança ainda não está liberado para esta conta.',
  cinema_disabled: 'O vídeo cinema ainda não está liberado para esta conta.',
  blocked: 'A foto foi bloqueada pela revisão de segurança (menores, figuras públicas ou nudez não são permitidos). Nada foi cobrado.',
  no_person: 'Não achei uma pessoa na foto. Mande outra foto com a pessoa bem visível. Nada foi cobrado.',
  too_many_people: 'A foto tem mais de 5 pessoas. Mande uma foto com até 5. Nada foi cobrado.',
  engine_temporarily_unavailable: 'O motor de vídeo está temporariamente indisponível. Nada foi cobrado. Tente novamente mais tarde.',
  insufficient_quota: 'Créditos insuficientes para este vídeo.',
  timeout: 'O vídeo demorou demais e foi cancelado. Nada foi cobrado.',
  late: 'O vídeo ainda está sendo feito. Peça "como está o vídeo?" daqui a pouco.',
  generic: 'Não consegui fazer o vídeo agora. Nada foi cobrado.',
};

export function vertalDanceMessage(code: string | null | undefined): string {
  return (code && MSG[code]) || MSG.generic;
}

export function vertalDanceActionLabel(tool: 'dance' | 'cinema'): string {
  return tool === 'dance' ? 'Criando o vídeo dançando (cerca de 5 a 10 min)' : 'Filmando o vídeo cinema (cerca de 5 a 15 min)';
}

async function uploadPhoto(userId: string): Promise<string | null> {
  const refs = takeRecentSentImages();
  if (!refs.length) return null;
  const file = await chatImageAsFile(refs[0]);
  if (!file) return null;
  const ext = file.type.includes('png') ? 'png' : file.type.includes('webp') ? 'webp' : 'jpg';
  const path = `${userId}/dance/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('uploads').upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
  if (error) return null;
  const { data } = await supabase.storage.from('uploads').createSignedUrl(path, 60 * 60 * 6);
  return data?.signedUrl ?? null;
}

/** Código do erro: corpo {error:"x"} ou {error:{code:"x"}} (respostas não-2xx vêm em error.context). */
export async function danceErrorCode(error: unknown, data: unknown): Promise<string | null> {
  const fromData = errCode(data);
  if (fromData) return fromData;
  const ctx = (error as { context?: unknown } | null)?.context;
  if (ctx && typeof (ctx as Response).json === 'function') {
    try { return errCode(await (ctx as Response).clone().json()); } catch { return null; }
  }
  return null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function errCode(data: unknown): string | null {
  const e = (data as { error?: unknown } | null)?.error;
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && typeof (e as { code?: unknown }).code === 'string') return (e as { code: string }).code;
  return null;
}

export async function runVertalDanceAction(
  action: VertalDanceAction | VertalCinemaAction,
  ctx: { userId: string; newId: () => string; onProgress?: (label: string) => void },
): Promise<VertalDanceOutcome> {
  const tool = action.tool;
  const fail = (code: string | null): VertalDanceOutcome => {
    const m = vertalDanceMessage(code);
    return { error: m, result: { tool, ok: false, summary: m } };
  };
  let body: Record<string, unknown>;
  if (action.tool === 'dance') {
    if (!action.consent) return fail('consent_required');
    const image_url = await uploadPhoto(ctx.userId).catch(() => null);
    if (!image_url) return fail('no_photo');
    body = {
      mode: 'agent_dance', image_url, consent: true, choreo: action.choreo, aspect: action.aspect, duration_seconds: action.seconds,
      ...(action.music ? { music: { prompt: action.music } } : {}),
    };
  } else {
    body = { mode: 'agent_cinema', prompt: action.prompt, style: action.style, aspect: action.aspect, duration_seconds: action.seconds, language: 'pt' };
  }
  const { data, error } = await supabase.functions.invoke('creative-video', { body, headers: { 'Accept-Language': 'pt-BR' } });
  const id = (data as { id?: string } | null)?.id;
  if (error || !id) return fail(await danceErrorCode(error, data));
  const started = Date.now();
  ctx.onProgress?.(vertalDanceActionLabel(tool));
  while (Date.now() - started < VERTAL_DANCE_CHAT_DEADLINE_MS) {
    await wait(10_000);
    const { data: st } = await supabase.functions.invoke('creative-video', { body: { mode: body.mode, action: 'status', id } });
    const s = st as { status?: string; video_url?: string; poster_url?: string; error?: string; stage?: string } | null;
    if (s?.status === 'completed' && s.video_url) {
      const title = action.tool === 'dance' ? 'Vídeo dançando' : action.prompt.slice(0, 60);
      return {
        artifact: { id: ctx.newId(), kind: 'video', title, videoUrl: s.video_url, posterUrl: s.poster_url ?? undefined, prompt: action.tool === 'dance' ? `dança ${action.choreo}` : action.prompt },
        result: { tool, ok: true, summary: `${title} pronto (${action.seconds}s, com a logo Vertal Company e o selo "Gerado por IA"). Está no chat.` },
      };
    }
    if (s?.status === 'failed') return fail(s.error ?? null);
    if (s?.stage) ctx.onProgress?.(`${vertalDanceActionLabel(tool)} · ${s.stage}`);
  }
  return { result: { tool, ok: true, summary: MSG.late } };
}
