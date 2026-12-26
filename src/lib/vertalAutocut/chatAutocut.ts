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

// ───────────── VERTAL_EDITOR: editor novo (variantes, gancho, números, B-roll, formatos, receitas, referência) ─────────────
const EDIT_MSG: Record<string, string> = {
  engine_paused: 'O motor de edição está fora do ar no momento (pausado). Nada foi cobrado. Tente mais tarde.',
  recipe_not_found: 'Não achei uma receita com esse nome. Diga o nome certo ou peça para salvar um estilo.',
  invalid_recipe_name: 'Dê um nome curto para a receita (até 40 letras).',
};

interface EditVariant { label?: string; video_url?: string | null; duration?: number; captions?: string; hook?: { template?: string; text?: string } | null; numbers?: unknown[]; broll?: unknown[] }

export async function runVertalEditorAction(
  action: VertalAutocutAction,
  ctx: { userId: string; newId: () => string; onProgress?: (label: string) => void },
  opts: { pollMs?: number; deadlineMs?: number } = {},
): Promise<VertalAutocutOutcome> {
  const e = action.editor ?? {};
  const fail = (code: string | null): VertalAutocutOutcome => {
    const m = (code && EDIT_MSG[code]) || vertalAutocutMessage(code);
    return { error: m, result: { tool: 'video_autocut', ok: false, summary: m } };
  };
  const isRef = !!e.reference_file_id;
  const body = isRef
    ? { mode: 'agent_edit', action: 'reference', reference_file_id: e.reference_file_id, save_as: e.save_as || 'Meu estilo' }
    : {
      mode: 'agent_edit', file_id: action.file_id || undefined, title: action.title || undefined, subtitle: action.subtitle || undefined,
      highlight: action.highlight, context: action.context, variants: e.variants, format: e.format, caption_style: e.caption_style,
      hook: e.hook, hook_template: e.hook_template, numbers: e.numbers, broll: e.broll, pace: e.pace, recipe_name: e.recipe_name,
      save_as: e.save_as, fillers: action.fillers, captions: action.captions ? undefined : false,
    };
  const { data, error } = await supabase.functions.invoke('creative-video', { body, headers: { 'Accept-Language': 'pt-BR' } });
  const job = data as { id?: string; error?: string } | null;
  if (error || !job?.id) return fail(job?.error ?? await danceErrorCode(error, data));
  const label = isRef ? 'Copiando o estilo do vídeo de referência' : `Editando o vídeo (${e.variants ?? 1} versão${(e.variants ?? 1) > 1 ? 'ões' : ''} · cerca de 2 a 5 min)`;
  ctx.onProgress?.(label);
  const started = Date.now();
  const deadline = opts.deadlineMs ?? VERTAL_AUTOCUT_DEADLINE_MS;
  while (Date.now() - started < deadline) {
    await wait(opts.pollMs ?? 6_000);
    const { data: st } = await supabase.functions.invoke('creative-video', { body: { mode: 'agent_edit', action: 'status', id: job.id } });
    const s = st as { status?: string; error?: string; stage?: string; variants?: EditVariant[]; name?: string; recipe?: Record<string, unknown>; title?: string; source_s?: number } | null;
    if (s?.status === 'completed' && isRef) {
      const r = s.recipe ?? {};
      return { result: { tool: 'video_autocut', ok: true, summary: `Estilo copiado e salvo como receita "${s.name}": ${JSON.stringify(r)}. Para usar: peça "edita com a receita ${s.name}".` } };
    }
    if (s?.status === 'completed' && s.variants?.length) {
      const ready = s.variants.filter((v) => v.video_url);
      const first = ready[0];
      const lines = ready.map((v) => `${v.label}: ${Math.round(v.duration ?? 0)} s · legenda ${v.captions}${v.hook?.text ? ` · gancho "${v.hook.text}"` : ''} · ${v.video_url}`);
      const title = s.title ? `Vídeo editado · ${s.title}` : 'Vídeo editado';
      return {
        artifact: { id: ctx.newId(), kind: 'video', title: ready.length > 1 ? `${title} (versão A)` : title, videoUrl: first.video_url as string, prompt: 'Vertal AI Editor' },
        result: { tool: 'video_autocut', ok: true, summary: `${title} pronto${typeof s.source_s === 'number' ? ` (gravação de ${Math.round(s.source_s)} s)` : ''}. ${ready.length > 1 ? 'Versões para teste A/B/C (links de 7 dias):\n' : ''}${lines.join('\n')}` },
      };
    }
    if (s?.status === 'failed' || s?.status === 'expired') return fail(s.error ?? null);
    if (s?.stage) ctx.onProgress?.(`${label} · ${s.stage}`);
  }
  return { result: { tool: 'video_autocut', ok: true, summary: MSG.late } };
}

export async function runVertalAutocutAction(
  action: VertalAutocutAction,
  ctx: { userId: string; newId: () => string; onProgress?: (label: string) => void },
  opts: { pollMs?: number; deadlineMs?: number } = {},
): Promise<VertalAutocutOutcome> {
  if (action.editor && Object.keys(action.editor).length) return runVertalEditorAction(action, ctx, opts); // VERTAL_EDITOR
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
