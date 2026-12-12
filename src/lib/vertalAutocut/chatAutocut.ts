// VERTAL_AUTOCUT no Vertal Chat: executa a ação "video_autocut" (vídeo falado do celular → corte profissional).
// Servidor: creative-video {mode:"agent_autocut"} → motor Modal "vertal-autocut" (só CPU; sem cobrança nesta fase).
// O vídeo vem do "+" do chat (file_id da ação ou o último vídeo enviado); o servidor acha o arquivo e assina o link.
import { supabase } from '@/integrations/supabase/client';
import { vertalAutocutActionLabel, type VertalAutocutAction } from '../../../supabase/functions/_shared/vertalAutocut/autocutChat';
import { danceErrorCode } from '@/lib/vertalDance/chatDance';

export interface VertalAutocutOutcome {
  artifact?: { id: string; kind: 'video'; title: string; videoUrl: string; prompt: string };
  error?: string;
  result: { tool: 'video_autocut'; ok: boolean; summary: string };
}

export const VERTAL_AUTOCUT_DEADLINE_MS = 12 * 60_000;

const MSG: Record<string, string> = {
  no_video: 'Para editar, me mande o vídeo pelo + (gravação de celular com a pessoa falando) e peça de novo.',
  autocut_not_enabled: 'A edição automática de vídeo ainda não está liberada para esta conta.',
  engine_temporarily_unavailable: 'O motor de edição está temporariamente indisponível. Nada foi cobrado. Tente novamente mais tarde.',
  video_too_large: 'O vídeo passou de 400 MB. Mande uma versão menor.',
  video_too_long: 'O vídeo passou de 15 minutos. Mande um trecho menor.',
  video_download_failed: 'Não consegui abrir o vídeo enviado. Mande de novo pelo +.',
  no_speech: 'Não encontrei fala no vídeo. A edição automática é para vídeos com alguém falando.',
  nothing_to_keep: 'Não sobrou nada depois dos cortes. Confira se o vídeo tem fala.',
  upload_failed: 'O vídeo ficou pronto, mas não consegui guardar. Peça de novo.',
  late: 'O vídeo ainda está sendo editado. Peça "como está o vídeo?" daqui a pouco.',
  generic: 'Não consegui editar o vídeo agora. Nada foi cobrado.',
};

export function vertalAutocutMessage(code: string | null | undefined): string {
  return (code && MSG[code]) || MSG.generic;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runVertalAutocutAction(
  action: VertalAutocutAction,
  ctx: { userId: string; newId: () => string; onProgress?: (label: string) => void },
  opts: { pollMs?: number; deadlineMs?: number } = {},
): Promise<VertalAutocutOutcome> {
  const fail = (code: string | null): VertalAutocutOutcome => {
    const m = vertalAutocutMessage(code);
    return { error: m, result: { tool: 'video_autocut', ok: false, summary: m } };
  };
  const body = {
    mode: 'agent_autocut', file_id: action.file_id || undefined, title: action.title, subtitle: action.subtitle,
    highlight: action.highlight, context: action.context, fillers: action.fillers, captions: action.captions,
  };
  const { data, error } = await supabase.functions.invoke('creative-video', { body, headers: { 'Accept-Language': 'pt-BR' } });
  const job = data as { id?: string; out_path?: string } | null;
  if (error || !job?.id || !job.out_path) return fail(await danceErrorCode(error, data));
  ctx.onProgress?.(vertalAutocutActionLabel());
  const started = Date.now();
  const deadline = opts.deadlineMs ?? VERTAL_AUTOCUT_DEADLINE_MS;
  while (Date.now() - started < deadline) {
    await wait(opts.pollMs ?? 6_000);
    const { data: st } = await supabase.functions.invoke('creative-video', { body: { mode: 'agent_autocut', action: 'status', id: job.id, out_path: job.out_path } });
    const s = st as { status?: string; video_url?: string; error?: string; stage?: string; duration?: number; source?: number; cuts?: number; removed_s?: number; title?: string } | null;
    if (s?.status === 'completed' && s.video_url) {
      const title = s.title ? `Vídeo editado · ${s.title}` : 'Vídeo editado';
      const extra = typeof s.source === 'number' && typeof s.duration === 'number'
        ? ` De ${Math.round(s.source)} s para ${Math.round(s.duration)} s (${s.cuts ?? 0} cortes).` : '';
      return {
        artifact: { id: ctx.newId(), kind: 'video', title, videoUrl: s.video_url, prompt: 'edição automática Vertal AI' },
        result: { tool: 'video_autocut', ok: true, summary: `${title} pronto: silêncios e vícios cortados, legenda, áudio limpo e cartão final.${extra} Está no chat (link válido por 7 dias).` },
      };
    }
    if (s?.status === 'failed') return fail(s.error ?? null);
    if (s?.stage) ctx.onProgress?.(`${vertalAutocutActionLabel()} · ${s.stage}`);
  }
  return { result: { tool: 'video_autocut', ok: true, summary: MSG.late } };
}
