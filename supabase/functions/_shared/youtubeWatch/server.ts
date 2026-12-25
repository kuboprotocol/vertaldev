/**
 * Assistir YouTube no Vertal Chat — lado do servidor (YOUTUBE_WATCH; ver docs/VERTAL-ASSISTIR-YOUTUBE.md).
 *
 * Usado pelo creative-router:
 * - youtubeWatchOp: na operação agent_op "web_read" com link do YouTube, assiste o vídeo (Gemini pelo OpenRouter) e
 *   devolve o relatório. null = não é com ela (flag desligada, usuário fora da lista, não é YouTube): o web_read de
 *   sempre segue como antes.
 * - youtubeWatchAgentMessage / youtubeWatchEnsureOn: a mensagem de DADOS e a garantia do web_read na 1ª rodada.
 *
 * Nunca lança para fora: erro vira resultado ok:false com o motivo, ou null (comportamento antigo).
 */
import { enforceRateLimit, sanitizeError } from '../creative.ts';
import { flagEnvReady } from '../vertalFlags/db.ts';
import {
  buildWatchRequestBody,
  formatWatchSummary,
  loadYoutubeWatchConfig,
  parseOembed,
  parseVideosList,
  parseWatchResponse,
  type VideoMeta,
  watchProblemSummary,
  YOUTUBE_WATCH_DEFAULTS,
  youtubeOembedUrl,
  youtubeVideosApiUrl,
  youtubeWatchAllowed,
  youtubeWatchMessage,
  youtubeWatchRequest,
  youtubeWatchTarget,
} from './core.ts';
import { youtubeWatchUrl } from '../youtubeCore.ts';

type OpResult = [number, Record<string, unknown>];
type User = { id: string; email?: string | null };

/** Cache por instância: o mesmo vídeo perguntado de novo na conversa não paga outra vez (2 h). */
const CACHE_MS = 2 * 60 * 60 * 1_000;
const cache = new Map<string, { at: number; summary: string; title?: string }>();

function whenText(timezone: unknown): string {
  const tz = typeof timezone === 'string' && timezone.length <= 64 ? timezone : 'America/Sao_Paulo';
  try {
    return new Intl.DateTimeFormat('pt-BR', { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
}

/** Liga para este usuário? (flag do Supabase ou da tabela vertal_flags) */
export async function youtubeWatchOnFor(userId: string | null | undefined): Promise<boolean> {
  try {
    return youtubeWatchAllowed(loadYoutubeWatchConfig(await flagEnvReady()), userId);
  } catch {
    return false;
  }
}

/** Mensagem de DADOS para o agente quando o cliente pede para assistir um vídeo do YouTube (ou null). */
export async function youtubeWatchAgentMessage(userId: string | null | undefined, lastUserText: string): Promise<{ role: 'user'; content: string } | null> {
  try {
    const req = youtubeWatchRequest(lastUserText);
    if (!req || !(await youtubeWatchOnFor(userId))) return null;
    return youtubeWatchMessage(req);
  } catch {
    return null;
  }
}

async function fetchJson(url: string, init: RequestInit, timeoutMs: number): Promise<{ status: number; json: unknown }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

/** Título, canal e (com YOUTUBE_API_KEY) duração e privacidade. 'private' = não dá para assistir. */
async function videoMeta(videoId: string): Promise<VideoMeta | 'private' | null> {
  const key = Deno.env.get('YOUTUBE_API_KEY');
  if (key) {
    try {
      const { status, json } = await fetchJson(youtubeVideosApiUrl(videoId, key), {}, 10_000);
      if (status === 200) {
        const meta = parseVideosList(json);
        if (meta === 'not_found') return 'private';
        return meta.isPublic ? meta : 'private';
      }
    } catch (e) {
      console.warn('[youtube-watch] videos.list falhou:', sanitizeError(e));
    }
  }
  try {
    const { status, json } = await fetchJson(youtubeOembedUrl(videoId), {}, 8_000);
    if (status === 401 || status === 403 || status === 404) return 'private';
    const o = status === 200 ? parseOembed(json) : null;
    return o ? { ...o, durationSec: null, live: false, isPublic: true } : null;
  } catch (e) {
    console.warn('[youtube-watch] oEmbed falhou:', sanitizeError(e));
    return null;
  }
}

/**
 * agent_op "web_read" com link do YouTube → assiste o vídeo. null = siga o web_read de sempre.
 * `question` (opcional, op_input.question) vira uma seção de resposta no fim do relatório.
 */
export async function youtubeWatchOp(user: User, input: unknown): Promise<OpResult | null> {
  const videoId = youtubeWatchTarget(input);
  if (!videoId) return null;
  let cfg;
  try {
    cfg = loadYoutubeWatchConfig(await flagEnvReady());
  } catch {
    return null;
  }
  if (!youtubeWatchAllowed(cfg, user.id)) return null;
  const url = youtubeWatchUrl(videoId);
  const o = input as Record<string, unknown>;
  const question = typeof o.question === 'string' ? o.question : '';
  const fail = (problem: Parameters<typeof watchProblemSummary>[0]): OpResult =>
    [200, { ok: false, error: `youtube_watch_${problem}`, url, summary: watchProblemSummary(problem, url, cfg.maxMinutes) }];

  try {
    const cached = cache.get(videoId);
    if (cached && Date.now() - cached.at < CACHE_MS && !question) {
      return [200, { ok: true, url, ...(cached.title ? { title: cached.title } : {}), summary: cached.summary, cached: true }];
    }

    const apiKey = Deno.env.get('OPENROUTER_API_KEY');
    if (!apiKey) return fail('not_configured');

    for (const [bucket, max, windowSeconds] of [['chat_youtube_watch', cfg.perHour, 3_600], ['chat_youtube_watch_day', cfg.perDay, 86_400]] as const) {
      const limit = await enforceRateLimit(user.id, bucket, { max, windowSeconds, userEmail: user.email ?? null });
      if (!limit.ok) return fail('rate_limited');
    }

    const meta = await videoMeta(videoId);
    if (meta === 'private') return fail('private');
    if (meta?.live) return fail('live');
    if (meta?.durationSec && meta.durationSec > cfg.maxMinutes * 60) return fail('too_long');

    const started = Date.now();
    const { status, json } = await fetchJson('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://vertal.dev',
        'X-Title': 'Vertal Chat',
      },
      body: JSON.stringify(buildWatchRequestBody(videoId, cfg, question)),
    }, YOUTUBE_WATCH_DEFAULTS.timeoutMs);
    const result = parseWatchResponse(status, json);
    console.log(`[youtube-watch] ${videoId} status=${status} ok=${result.ok} in=${result.promptTokens ?? '?'} out=${result.completionTokens ?? '?'} ms=${Date.now() - started}`);
    if (!result.ok) return fail(result.problem ?? 'failed');

    const summary = formatWatchSummary({ videoId, meta: meta ?? null, report: result.text, when: whenText(o.timezone) });
    if (!question) cache.set(videoId, { at: Date.now(), summary, ...(meta?.title ? { title: meta.title } : {}) });
    if (cache.size > 200) cache.delete(cache.keys().next().value as string);
    return [200, { ok: true, url, ...(meta?.title ? { title: meta.title } : {}), summary, provider: 'youtube_watch' }];
  } catch (e) {
    console.error('[youtube-watch] falhou:', sanitizeError(e));
    return fail('failed');
  }
}
