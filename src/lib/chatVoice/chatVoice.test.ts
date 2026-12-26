// Vertal Chat · Voz — regras do servidor (flag, preço, trechos), texto falável e o tocador
// (início frio, reserva com a voz do navegador, devolução do crédito).
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/voiceClone/client', () => ({ callVoice: vi.fn(async () => ({ enabled: false })) }));

import {
  CHAT_VOICE_PRESETS, chatChunkError, chatReplyCost, chatVoiceAllowed, chatVoiceUserIds, chunkFitsPaid, defaultPresetFor,
  parseChatVoiceChoice, presetReferenceUrl,
} from '../../../supabase/functions/_shared/chatVoice';
import { VOICE_CLONE_DEFAULT_USER_IDS, voiceEnvFrom } from '../../../supabase/functions/_shared/voiceClone';
import { planSpeech, speakableText } from './text';
import { COLD_AFTER_MS, ChatVoicePlayer, FIRST_CHUNK_DEADLINE_MS, type PlayerDeps } from './player';
import { effectiveVoice } from './client';

const LAERCIO = VOICE_CLONE_DEFAULT_USER_IDS[0];
const OTHER = '11111111-2222-3333-4444-555555555555';
const ROOT = resolve(__dirname, '../../..');

describe('flag da voz no chat', () => {
  it('desligada por padrão', () => {
    expect(chatVoiceAllowed({}, LAERCIO)).toBe(false);
  });
  it('ligada com lista vazia = só o Laércio', () => {
    const env = { VERTAL_CHAT_VOICE_ENABLED: 'true' };
    expect(chatVoiceAllowed(env, LAERCIO)).toBe(true);
    expect(chatVoiceAllowed(env, OTHER)).toBe(false);
  });
  it('"*" abre para todos os logados (decisão dele 2026-12-07), mas exige login e a flag', () => {
    const env = { VERTAL_CHAT_VOICE_ENABLED: 'true', VERTAL_CHAT_VOICE_USER_IDS: '*' };
    expect(chatVoiceAllowed(env, OTHER)).toBe(true);
    expect(chatVoiceAllowed(env, LAERCIO)).toBe(true);
    expect(chatVoiceAllowed(env, null)).toBe(false);
    expect(chatVoiceAllowed({ VERTAL_CHAT_VOICE_USER_IDS: '*' }, OTHER)).toBe(false);
    // lista "*" não vira uuid: a lista de uuids continua caindo no padrão
    expect(chatVoiceUserIds(env)).toEqual([...VOICE_CLONE_DEFAULT_USER_IDS]);
  });
  it('"*" pelo VERTAL_GPU_CONFIG também abre', () => {
    const env = voiceEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAT_VOICE_ENABLED: 'true', VERTAL_CHAT_VOICE_USER_IDS: '*' }) });
    expect(chatVoiceAllowed(env, OTHER)).toBe(true);
  });
  it('lê as chaves VERTAL_CHAT_VOICE_* do VERTAL_GPU_CONFIG', () => {
    const env = voiceEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAT_VOICE_ENABLED: true, VERTAL_CHAT_VOICE_USER_IDS: '' }) });
    expect(env.VERTAL_CHAT_VOICE_ENABLED).toBe('true');
    expect(chatVoiceAllowed(env, LAERCIO)).toBe(true);
  });
});

describe('preço: 1 crédito a cada 1.500 caracteres, uma vez por resposta', () => {
  it('arredonda para cima, mínimo 1', () => {
    expect(chatReplyCost(10, 1)).toBe(1);
    expect(chatReplyCost(1500, 1)).toBe(1);
    expect(chatReplyCost(1501, 1)).toBe(2);
    expect(chatReplyCost(4500, 1)).toBe(3);
  });
  it('preço zero = grátis', () => {
    expect(chatReplyCost(3000, 0)).toBe(0);
  });
  it('trechos seguintes não passam do que foi pago', () => {
    expect(chunkFitsPaid(1000, 500, 1500)).toBe(true);
    expect(chunkFitsPaid(1500, 300, 1500)).toBe(false);
  });
  it('valida o trecho', () => {
    expect(chatChunkError({ replyKey: 'abc', chunkIndex: 0, totalChars: 10, text: 'oi tudo' })).toBe('invalid_reply_key');
    expect(chatChunkError({ replyKey: 'rabcdefgh1', chunkIndex: 0, totalChars: 10, text: 'oi tudo' })).toBeNull();
    expect(chatChunkError({ replyKey: 'rabcdefgh1', chunkIndex: 0, totalChars: 10, text: 'x'.repeat(2000) })).toBe('chunk_too_long');
  });
});

describe('vozes prontas', () => {
  it('6 arquivos existem e têm licença + atribuição CC BY', () => {
    for (const p of CHAT_VOICE_PRESETS) expect(existsSync(resolve(ROOT, 'public/voices/presets', p.file))).toBe(true);
    const lic = readFileSync(resolve(ROOT, 'public/voices/presets/LICENSE.md'), 'utf8');
    expect(lic).toMatch(/Apache-2\.0/);
    expect(lic).toMatch(/Koniwa/);
    expect(lic).toMatch(/SIWIS/);
    const notices = readFileSync(resolve(ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    expect(notices).toMatch(/Kokoro-82M/);
    expect(notices).toMatch(/CC BY 3\.0/);
    expect(notices).toMatch(/CC BY 4\.0/);
  });
  it('referência em https://vertal.dev/voices/presets por padrão', () => {
    expect(presetReferenceUrl({}, CHAT_VOICE_PRESETS[0])).toBe('https://vertal.dev/voices/presets/pt-br-feminina.mp3');
    expect(presetReferenceUrl({ VERTAL_CHAT_VOICE_PRESET_BASE: 'http://x' }, CHAT_VOICE_PRESETS[0])).toMatch(/^https:\/\/vertal\.dev/);
  });
  it('voz padrão segue o idioma da conversa', () => {
    expect(defaultPresetFor('pt-BR').id).toBe('pt-br-feminina');
    expect(defaultPresetFor('es').id).toBe('es-femenina');
    expect(defaultPresetFor('ja').id).toBe('en-female');
  });
  it('escolha vinda do navegador', () => {
    expect(parseChatVoiceChoice('preset:en-male')).toMatchObject({ kind: 'preset' });
    expect(parseChatVoiceChoice(`mine:${OTHER}`)).toEqual({ kind: 'mine', voiceId: OTHER });
    expect(parseChatVoiceChoice('preset:nada')).toBeNull();
    expect(parseChatVoiceChoice('browser')).toBeNull();
  });
  it('voz efetiva: escolha que não existe mais cai na voz pronta do idioma', () => {
    const cfg = { enabled: true, own_voice: true, voices: [{ id: OTHER, name: 'Eu', language: 'pt' }], presets: CHAT_VOICE_PRESETS.map((p) => ({ ...p })) };
    expect(effectiveVoice(cfg, { voice: `mine:${OTHER}`, auto: false }, 'pt-BR')).toBe(`mine:${OTHER}`);
    expect(effectiveVoice({ ...cfg, own_voice: false }, { voice: `mine:${OTHER}`, auto: false }, 'pt-BR')).toBe('preset:pt-br-feminina');
    expect(effectiveVoice(cfg, { voice: 'browser', auto: false }, 'en')).toBe('browser');
  });
});

describe('texto falável', () => {
  it('tira código, links e formatação', () => {
    const t = speakableText('# Título\n**Olá** [site](https://x.com) `npm`\n```js\nconst a=1\n```\n- item um\n😀 fim');
    expect(t).not.toMatch(/https|```|\*\*|const a/);
    expect(t).toMatch(/Título\./);
    expect(t).toMatch(/Olá site npm/);
  });
  it('primeiro trecho curto, demais até 1.200, corta em frase', () => {
    const long = Array.from({ length: 80 }, (_, i) => `Esta é a frase número ${i} da resposta.`).join(' ');
    const p = planSpeech(long);
    expect(p.chunks[0].length).toBeLessThanOrEqual(261);
    expect(p.chunks.slice(1).every((c) => c.length <= 1201)).toBe(true);
    expect(p.chunks.every((c) => /\.$/.test(c))).toBe(true);
  });
  it('corta respostas enormes e avisa', () => {
    const p = planSpeech('Frase curta aqui. '.repeat(1000));
    expect(p.truncated).toBe(true);
    expect(p.text.length).toBeLessThanOrEqual(9000);
  });
});

describe('tocador', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function deps(over: Partial<PlayerDeps> = {}) {
    const calls = { cancel: [] as Array<[string, boolean]>, browser: [] as string[], played: [] as string[], speak: 0 };
    const d: Partial<PlayerDeps> = {
      newKey: () => 'rtestkey123',
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      speakChunk: vi.fn(async () => { calls.speak++; return { job_id: `j${calls.speak}`, cost: 1, charged: true }; }),
      chunkStatus: vi.fn(async (id: string) => ({ job_id: id, status: 'completed', audio_url: `https://a/${id}.mp3` })),
      cancelReply: vi.fn(async (k: string, heard: boolean) => { calls.cancel.push([k, heard]); return { refunded: !heard }; }),
      playUrl: vi.fn(async (u: string) => { calls.played.push(u); }),
      browserSpeak: vi.fn(async (t: string) => { calls.browser.push(t); }),
      ...over,
    };
    return { player: new ChatVoicePlayer(d), calls };
  }

  it('toca os trechos com a voz do Vertal e não devolve nada', async () => {
    const { player, calls } = deps();
    const p = player.speak('m1', 'Olá. Tudo bem com você hoje?', { voice: 'preset:pt-br-feminina' });
    await vi.runAllTimersAsync();
    await p;
    expect(calls.played).toEqual(['https://a/j1.mp3']);
    expect(calls.cancel).toEqual([]);
    expect(player.getState().phase).toBe('idle');
  });

  it('início frio: "Preparando a voz…", aos 12 s oferece a voz do navegador; tocar nela devolve o crédito', async () => {
    const { player, calls } = deps({ chunkStatus: vi.fn(async (id: string) => ({ job_id: id, status: 'processing', audio_url: null })) });
    const p = player.speak('m1', 'Olá. Tudo bem com você hoje?', { voice: 'preset:pt-br-feminina' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(player.getState()).toMatchObject({ phase: 'preparing', cold: false });
    await vi.advanceTimersByTimeAsync(COLD_AFTER_MS);
    expect(player.getState().cold).toBe(true);
    const seen: string[] = [];
    player.subscribe((s) => seen.push(`${s.phase}:${s.note ?? ''}`));
    player.useBrowserNow();
    await vi.advanceTimersByTimeAsync(10);
    await p;
    expect(seen).toContain('fallback:fallbackWhy'); // "Voz do navegador (reserva)" aparece
    expect(calls.cancel).toEqual([['rtestkey123', false]]);
    expect(calls.browser.length).toBe(1);
  });

  it('120 s sem áudio: cancela (crédito volta) e lê com a voz do navegador (reserva)', async () => {
    const { player, calls } = deps({ chunkStatus: vi.fn(async (id: string) => ({ job_id: id, status: 'processing', audio_url: null })) });
    const p = player.speak('m1', 'Olá. Tudo bem com você hoje?', { voice: 'preset:pt-br-feminina' });
    await vi.advanceTimersByTimeAsync(FIRST_CHUNK_DEADLINE_MS - 1000);
    expect(player.getState().phase).toBe('preparing');
    await vi.advanceTimersByTimeAsync(2000);
    await p;
    expect(calls.cancel).toEqual([['rtestkey123', false]]);
    expect(calls.browser.length).toBe(1);
  });

  it('falha do motor: devolve e usa a reserva; sem créditos avisa', async () => {
    const err = Object.assign(new Error('x'), { code: 'insufficient_credits' });
    const { player, calls } = deps({ speakChunk: vi.fn(async () => { throw err; }) });
    const p = player.speak('m1', 'Olá. Tudo bem com você hoje?', { voice: 'preset:pt-br-feminina' });
    await vi.runAllTimersAsync();
    await p;
    expect(calls.browser.length).toBe(1);
    expect(calls.cancel[0]?.[1]).toBe(false);
  });

  it('Parar no meio cancela no servidor dizendo se algo foi ouvido', async () => {
    const { player, calls } = deps({ chunkStatus: vi.fn(async (id: string) => ({ job_id: id, status: 'processing', audio_url: null })) });
    void player.speak('m1', 'Olá. Tudo bem com você hoje?', { voice: 'preset:pt-br-feminina' });
    await vi.advanceTimersByTimeAsync(3000);
    player.stop();
    expect(calls.cancel).toEqual([['rtestkey123', false]]);
    expect(player.getState().phase).toBe('idle');
  });

  it('voz do navegador escolhida: não chama o servidor (grátis)', async () => {
    const { player, calls } = deps();
    const p = player.speak('m1', 'Olá mundo.', { voice: 'browser' });
    await vi.runAllTimersAsync();
    await p;
    expect(calls.speak).toBe(0);
    expect(calls.browser).toEqual(['Olá mundo.']);
  });
});
