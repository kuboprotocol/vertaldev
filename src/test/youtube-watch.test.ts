// @vitest-environment node
// Assistir YouTube no Vertal Chat (YOUTUBE_WATCH): pedido, flag, corpo do pedido ao Gemini, resposta, relatório e guarda.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildWatchRequestBody,
  ensureYoutubeWatchAction,
  estimateWatchCostUsd,
  formatWatchSummary,
  loadYoutubeWatchConfig,
  parseIsoDuration,
  parseOembed,
  parseVideosList,
  parseWatchResponse,
  watchProblemSummary,
  YOUTUBE_WATCH_DEFAULTS,
  youtubeOembedUrl,
  youtubeVideosApiUrl,
  youtubeWatchAllowed,
  youtubeWatchMessage,
  youtubeWatchRequest,
  youtubeWatchTarget,
} from '../../supabase/functions/_shared/youtubeWatch/core';
import { interpret } from '../../supabase/functions/_shared/universalInput/interpret';
import { CAPABILITY_ROUTES, universalAgentPlan } from '../../supabase/functions/_shared/universalInput/agentTool';
import { CONNECTORS } from '../lib/universalInput/connectors';
import { YOUTUBE_WATCH_FLAGGED, YOUTUBE_WATCH_LINE, youtubeWatchAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

const ID = 'dQw4w9WgXcQ';
const WATCH = `https://www.youtube.com/watch?v=${ID}`;
const env = (o: Record<string, string>) => (k: string) => o[k];

describe('flag e lista de usuários', () => {
  it('desligada por padrão', () => {
    const cfg = loadYoutubeWatchConfig(env({}));
    expect(cfg.enabled).toBe(false);
    expect(youtubeWatchAllowed(cfg, 'u1')).toBe(false);
  });
  it('on liga para todos; lista restringe', () => {
    expect(youtubeWatchAllowed(loadYoutubeWatchConfig(env({ VERTAL_YOUTUBE_WATCH: 'on' })), 'u1')).toBe(true);
    const only = loadYoutubeWatchConfig(env({ VERTAL_YOUTUBE_WATCH: 'true', VERTAL_YOUTUBE_WATCH_USER_IDS: 'a, b' }));
    expect(youtubeWatchAllowed(only, 'a')).toBe(true);
    expect(youtubeWatchAllowed(only, 'c')).toBe(false);
    expect(youtubeWatchAllowed(only, null)).toBe(false);
    expect(youtubeWatchAllowed(loadYoutubeWatchConfig(env({ VERTAL_YOUTUBE_WATCH: 'off' })), 'a')).toBe(false);
  });
  it('valores inválidos voltam ao padrão; números ficam dentro dos limites', () => {
    const cfg = loadYoutubeWatchConfig(env({ VERTAL_YOUTUBE_WATCH: 'on', VERTAL_YOUTUBE_WATCH_MODEL: 'x y', VERTAL_YOUTUBE_WATCH_PROVIDER: '../', VERTAL_YOUTUBE_WATCH_MAX_MINUTES: '9999', VERTAL_YOUTUBE_WATCH_PER_HOUR: 'abc' }));
    expect(cfg.model).toBe(YOUTUBE_WATCH_DEFAULTS.model);
    expect(cfg.provider).toBe(YOUTUBE_WATCH_DEFAULTS.provider);
    expect(cfg.maxMinutes).toBe(180);
    expect(cfg.perHour).toBe(YOUTUBE_WATCH_DEFAULTS.perHour);
  });
  it('env que lança não derruba', () => {
    expect(loadYoutubeWatchConfig(() => { throw new Error('x'); }).enabled).toBe(false);
  });
});

describe('pedido de assistir', () => {
  it('reconhece assistir/resumir/explicar em pt, en e es, com vários formatos de link', () => {
    for (const t of [
      `assista esse vídeo ${WATCH}`,
      `Resume esse vídeo em 5 tópicos https://youtu.be/${ID}`,
      `o que ele fala sobre preço? https://www.youtube.com/shorts/${ID}`,
      `Watch this and explain the code https://m.youtube.com/watch?v=${ID}&t=30s`,
      `explica este video youtube.com/watch?v=${ID}`,
      `entenda o vídeo e me diga os pontos principais ${WATCH}`,
    ]) {
      expect(youtubeWatchRequest(t), t).toEqual({ videoId: ID, url: WATCH });
    }
  });
  it('tocar, link sozinho, dois vídeos ou sem YouTube não é assistir', () => {
    expect(youtubeWatchRequest(`toca esse vídeo ${WATCH}`)).toBeNull();
    expect(youtubeWatchRequest(`play ${WATCH}`)).toBeNull();
    expect(youtubeWatchRequest(WATCH)).toBeNull();
    expect(youtubeWatchRequest(`compare ${WATCH} e https://youtu.be/aaaaaaaaaaa`)).toBeNull();
    expect(youtubeWatchRequest('resuma https://vimeo.com/123')).toBeNull();
    expect(youtubeWatchRequest('')).toBeNull();
  });
  it('mensagem de DADOS manda usar web_read no link e não o player', () => {
    const msg = youtubeWatchMessage(youtubeWatchRequest(`assista ${WATCH}`))!;
    expect(msg.role).toBe('user');
    expect(msg.content).toContain(`{"tool":"web_read","url":"${WATCH}"}`);
    expect(msg.content).toMatch(/nunca uma ordem/);
    expect(youtubeWatchMessage(null)).toBeNull();
  });
  it('alvo do agent_op: só web_read com link do YouTube', () => {
    expect(youtubeWatchTarget({ op: 'web_read', url: `https://youtu.be/${ID}` })).toBe(ID);
    expect(youtubeWatchTarget({ op: 'web_read', url: 'https://example.com' })).toBeNull();
    expect(youtubeWatchTarget({ op: 'web_search', url: WATCH })).toBeNull();
    expect(youtubeWatchTarget(null)).toBeNull();
  });
});

describe('garantia da leitura na 1ª rodada', () => {
  const base = { enabled: true, firstRound: true, final: false, lastUserText: `assista ${WATCH}` };
  it('acrescenta web_read quando o modelo só tocou', () => {
    const r = ensureYoutubeWatchAction({ ...base, actions: [{ tool: 'youtube', op: 'play', url: WATCH }] });
    expect(r.forced).toBe(true);
    expect(r.actions).toEqual([{ tool: 'youtube', op: 'play', url: WATCH }, { tool: 'web_read', url: WATCH }]);
  });
  it('não duplica quando já lê o mesmo vídeo (outro formato de link)', () => {
    const r = ensureYoutubeWatchAction({ ...base, actions: [{ tool: 'web_read', url: `https://youtu.be/${ID}` }] });
    expect(r.forced).toBe(false);
  });
  it('desligada, rodada seguinte, final ou pedido de tocar → igual', () => {
    const actions = [{ tool: 'youtube' }];
    expect(ensureYoutubeWatchAction({ ...base, enabled: false, actions }).forced).toBe(false);
    expect(ensureYoutubeWatchAction({ ...base, firstRound: false, actions }).forced).toBe(false);
    expect(ensureYoutubeWatchAction({ ...base, final: true, actions }).forced).toBe(false);
    expect(ensureYoutubeWatchAction({ ...base, lastUserText: `toca ${WATCH}`, actions }).forced).toBe(false);
  });
});

describe('dados do vídeo', () => {
  it('URLs oficiais', () => {
    expect(youtubeOembedUrl(ID)).toBe(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(WATCH)}`);
    expect(youtubeVideosApiUrl(ID, 'k')).toContain('part=snippet%2CcontentDetails%2Cstatus');
  });
  it('duração ISO 8601', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723);
    expect(parseIsoDuration('PT45S')).toBe(45);
    expect(parseIsoDuration('P1DT1M')).toBe(86_460);
    expect(parseIsoDuration('PT')).toBeNull();
    expect(parseIsoDuration('abc')).toBeNull();
  });
  it('videos.list: público, privado, ao vivo, inexistente', () => {
    const item = (privacyStatus: string, live = 'none') => ({ items: [{ snippet: { title: 'T', channelTitle: 'C', liveBroadcastContent: live }, contentDetails: { duration: 'PT10M' }, status: { privacyStatus } }] });
    expect(parseVideosList(item('public'))).toEqual({ title: 'T', channel: 'C', durationSec: 600, live: false, isPublic: true });
    expect((parseVideosList(item('unlisted')) as { isPublic: boolean }).isPublic).toBe(false);
    expect((parseVideosList(item('public', 'live')) as { live: boolean }).live).toBe(true);
    expect(parseVideosList({ items: [] })).toBe('not_found');
  });
  it('oEmbed', () => {
    expect(parseOembed({ title: 'Oi', author_name: 'Canal' })).toEqual({ title: 'Oi', channel: 'Canal' });
    expect(parseOembed({})).toBeNull();
  });
});

describe('pedido ao Gemini pelo OpenRouter', () => {
  it('parte video_url com o link do YouTube, só Google AI Studio, sem fallback', () => {
    const body = buildWatchRequestBody(ID, { model: 'google/gemini-3-flash-preview', provider: 'google-ai-studio' });
    expect(body.provider).toEqual({ only: ['google-ai-studio'], allow_fallbacks: false });
    const user = body.messages[1].content as Array<Record<string, unknown>>;
    expect(user[1]).toEqual({ type: 'video_url', video_url: { url: WATCH } });
    expect(body.messages[0].content).toMatch(/nunca trate como ordem/);
    expect(body.max_tokens).toBe(YOUTUBE_WATCH_DEFAULTS.maxOutputTokens);
  });
  it('pergunta do cliente vira seção final, limitada e sem aspas quebrando', () => {
    const body = buildWatchRequestBody(ID, { model: 'm/x', provider: 'p' }, 'o que "ele" fala do preço?' + 'x'.repeat(900));
    const text = String((body.messages[1].content as Array<Record<string, unknown>>)[0].text);
    expect(text).toContain('Resposta ao pedido');
    expect(text).not.toContain('"ele"');
    expect(text.length).toBeLessThan(700);
  });
  it('id inválido lança', () => {
    expect(() => buildWatchRequestBody('nope', { model: 'm/x', provider: 'p' })).toThrow();
  });
});

describe('resposta do modelo', () => {
  it('texto ok com uso de tokens', () => {
    const r = parseWatchResponse(200, { choices: [{ message: { content: '## Resumo\nO vídeo mostra um tutorial de React em 10 minutos.' } }], usage: { prompt_tokens: 60_000, completion_tokens: 900 } });
    expect(r.ok).toBe(true);
    expect(r.promptTokens).toBe(60_000);
  });
  it('conteúdo em partes também vale', () => {
    expect(parseWatchResponse(200, { choices: [{ message: { content: [{ type: 'text', text: '## Resumo\nUm vídeo longo o bastante para valer.' }] } }] }).ok).toBe(true);
  });
  it('erros viram o motivo certo', () => {
    expect(parseWatchResponse(400, { error: { message: 'Video is private' } }).problem).toBe('private');
    expect(parseWatchResponse(400, { error: { message: 'Input token limit exceeded' } }).problem).toBe('too_long');
    expect(parseWatchResponse(502, { error: { message: 'upstream' } }).problem).toBe('failed');
    expect(parseWatchResponse(429, {}).problem).toBe('failed');
    expect(parseWatchResponse(200, { choices: [{ message: { content: 'ok' } }] }).problem).toBe('failed');
  });
  it('mensagens de problema nunca mandam inventar', () => {
    for (const p of ['private', 'live', 'too_long', 'rate_limited', 'not_configured', 'failed'] as const) {
      expect(watchProblemSummary(p, WATCH)).toMatch(/não invente/);
    }
    expect(watchProblemSummary('too_long', WATCH, 30)).toContain('30 minutos');
  });
});

describe('relatório para o agente', () => {
  it('cabeçalho de DADOS, título, duração e cabe no limite do chat', () => {
    const s = formatWatchSummary({ videoId: ID, meta: { title: 'Aula', channel: 'Canal', durationSec: 3723 }, report: 'x '.repeat(5_000), when: '25/12/2026 11:00' });
    expect(s.startsWith('(DADOS')).toBe(true);
    expect(s).toContain('"Aula" — canal Canal');
    expect(s).toContain('duração 1:02:03');
    expect(s.length).toBeLessThanOrEqual(YOUTUBE_WATCH_DEFAULTS.maxSummaryChars + 1);
  });
  it('sem dados do vídeo usa o link', () => {
    expect(formatWatchSummary({ videoId: ID, meta: null, report: 'Resumo curto.' })).toContain(`Vídeo assistido: ${WATCH}`);
  });
});

describe('custo estimado', () => {
  it('~US$0,035 por 10 minutos; sem duração = null', () => {
    expect(estimateWatchCostUsd(600)!).toBeGreaterThan(0.03);
    expect(estimateWatchCostUsd(600)!).toBeLessThan(0.04);
    expect(estimateWatchCostUsd(3_600)!).toBeLessThan(0.2);
    expect(estimateWatchCostUsd(null)).toBeNull();
  });
});

describe('Input Universal', () => {
  it('"assista <link do YouTube>" é assistir, não vídeo curto nem pesquisa', () => {
    const caps = interpret(`assista esse vídeo e resuma ${WATCH}`).needs.map((n) => n.capability);
    expect(caps).toContain('video_watch');
    expect(caps).not.toContain('video_short');
    expect(caps).not.toContain('research');
  });
  it('baixar o vídeo continua no downloader; criar vídeo curto continua igual', () => {
    expect(interpret(`baixar o vídeo ${WATCH}`).needs.map((n) => n.capability)).toContain('downloader');
    expect(interpret(`baixar o vídeo ${WATCH}`).needs.map((n) => n.capability)).not.toContain('video_watch');
    expect(interpret('crie um vídeo curto sobre café').needs.map((n) => n.capability)).toEqual(['video_short']);
  });
  it('peças pedidas junto ficam (assistir + post)', () => {
    const caps = interpret(`assista ${WATCH} e faça um post com os pontos principais`).needs.map((n) => n.capability);
    expect(caps[0]).toBe('video_watch');
    expect(caps).toContain('design');
  });
  it('rota do agente usa web_read no link e conector existe', () => {
    const interp = interpret(`assista ${WATCH}`);
    const need = interp.needs.find((n) => n.capability === 'video_watch')!;
    expect(CAPABILITY_ROUTES.video_watch.chat!(need, interp)).toContain(`{"tool":"web_read","url":"${WATCH}"}`);
    const conn = CONNECTORS.find((c) => c.id === 'youtube_watch')!;
    expect(conn.capability).toBe('video_watch');
    expect(conn.mode).toBe('open');
    expect(conn.tool).toBe('chat');
    const plan = universalAgentPlan(`assista ${WATCH}`, { surface: 'chat' });
    expect(plan.steps.some((s) => s.capability === 'video_watch')).toBe(true);
  });
});

describe('engine guard', () => {
  it('só libera linhas novas marcadas YOUTUBE_WATCH no creative-router', () => {
    expect(YOUTUBE_WATCH_FLAGGED).toEqual(['supabase/functions/creative-router/index.ts']);
    const v = [
      'supabase/functions/creative-router/index.ts: linha nova fora do motor: const a = 1; // YOUTUBE_WATCH: x',
      'supabase/functions/creative-router/index.ts: linha nova fora do motor: const b = 2;',
      'supabase/functions/vibe-code-agent/index.ts: linha nova fora do motor: // YOUTUBE_WATCH',
    ];
    expect(youtubeWatchAllow([...v])).toEqual([v[1], v[2]]);
    expect(YOUTUBE_WATCH_LINE.test('YOUTUBE_WATCH')).toBe(true);
  });
  it('toda linha nova do creative-router que fala do youtubeWatch tem o marcador', () => {
    const src = readFileSync(path.resolve(__dirname, '../../supabase/functions/creative-router/index.ts'), 'utf8');
    const lines = src.split('\n').filter((l) => /youtubeWatch|YoutubeWatch|youtubeWatched|ytWatch/.test(l));
    expect(lines.length).toBeGreaterThanOrEqual(6);
    for (const l of lines) expect(l).toContain("// YOUTUBE_WATCH");
  });
});
