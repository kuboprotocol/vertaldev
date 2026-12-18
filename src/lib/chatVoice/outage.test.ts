// Vertal Chat · Voz (18/12/2026, mesmo conserto do Picucho 1.14.14): queda do motor lembrada por 3 min, voz do aparelho só
// quando existe, aviso claro quando nenhuma voz pode ler.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/voiceClone/client', () => ({ callVoice: vi.fn(async () => ({ enabled: false })) }));

import { CLOUD_DOWN_MEMORY_MS, ChatVoicePlayer, deviceChunkCapMs, deviceVoiceReadyDefault, type PlayerDeps } from './player';
import { tv } from './texts';

describe('voz: queda do motor e voz do aparelho', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  function mk(over: Partial<PlayerDeps> = {}) {
    let clock = 1_000_000;
    const calls = { speak: 0, browser: [] as string[], cancel: 0 };
    const unavailable = Object.assign(new Error('workspace disabled'), { code: 'unavailable' });
    const d: Partial<PlayerDeps> = {
      newKey: () => 'rtestkey123',
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      speakChunk: vi.fn(async () => { calls.speak++; throw unavailable; }),
      chunkStatus: vi.fn(async (id: string) => ({ job_id: id, status: 'completed', audio_url: `https://a/${id}.mp3` })),
      cancelReply: vi.fn(async () => { calls.cancel++; return { refunded: true }; }),
      playUrl: vi.fn(async () => undefined),
      browserSpeak: vi.fn(async (t: string) => { calls.browser.push(t); }),
      now: () => clock,
      ...over,
    };
    return { player: new ChatVoicePlayer(d), calls, tick: (ms: number) => { clock += ms; } };
  }

  it('motor fora do ar: lê com a voz do aparelho e, por 3 min, nem tenta a nuvem de novo', async () => {
    const { player, calls, tick } = mk();
    let p = player.speak('m1', 'Olá. Tudo bem?', { voice: 'preset:pt-br-feminina' });
    await vi.runAllTimersAsync();
    await p;
    expect(calls.speak).toBe(1);
    expect(calls.browser.length).toBe(1);
    expect(player.cloudDown()).toBe(true);

    p = player.speak('m2', 'Outra resposta.', { voice: 'preset:pt-br-feminina' });
    await vi.runAllTimersAsync();
    await p;
    expect(calls.speak).toBe(1); // não chamou (nem cobrou) a nuvem
    expect(calls.browser.length).toBe(2);

    tick(CLOUD_DOWN_MEMORY_MS + 1);
    expect(player.cloudDown()).toBe(false);
    p = player.speak('m3', 'Mais uma.', { voice: 'preset:pt-br-feminina' });
    await vi.runAllTimersAsync();
    await p;
    expect(calls.speak).toBe(2); // depois de 3 min tenta a nuvem outra vez
  });

  it('sem voz no aparelho: não fica mudo, avisa que nenhuma voz pode ler agora', async () => {
    const { player, calls } = mk({ deviceVoiceReady: async () => false });
    const p = player.speak('m1', 'Olá. Tudo bem?', { voice: 'preset:pt-br-feminina' });
    await vi.runAllTimersAsync();
    await p;
    expect(calls.browser).toEqual([]);
    expect(player.getState()).toMatchObject({ phase: 'error', note: 'voiceOff', messageId: 'm1' });
    expect(tv('voiceOff', {}, 'pt')).toMatch(/fora do ar agora e este aparelho não tem voz/);
  });

  it('voz do navegador escolhida e aparelho sem voz: "sem voz para ler"', async () => {
    const { player } = mk({ deviceVoiceReady: async () => false });
    const p = player.speak('m1', 'Olá.', { voice: 'browser' });
    await vi.runAllTimersAsync();
    await p;
    expect(player.getState()).toMatchObject({ phase: 'error', note: 'noSpeech' });
  });

  it('sem créditos não conta como queda do motor', async () => {
    const err = Object.assign(new Error('x'), { code: 'insufficient_credits' });
    const { player } = mk({ speakChunk: vi.fn(async () => { throw err; }) });
    const p = player.speak('m1', 'Olá.', { voice: 'preset:pt-br-feminina' });
    await vi.runAllTimersAsync();
    await p;
    expect(player.cloudDown()).toBe(false);
  });

  it('detecção da voz do aparelho', async () => {
    const g = globalThis as Record<string, unknown>;
    const old = { s: g.speechSynthesis, u: g.SpeechSynthesisUtterance };
    try {
      delete g.speechSynthesis;
      expect(await deviceVoiceReadyDefault(10)).toBe(false);
      g.SpeechSynthesisUtterance = function U() { /* nada */ };
      g.speechSynthesis = { getVoices: () => [], addEventListener: () => undefined, removeEventListener: () => undefined };
      const p = deviceVoiceReadyDefault(10);
      await vi.advanceTimersByTimeAsync(20);
      expect(await p).toBe(false); // WebView com speechSynthesis mas sem nenhuma voz
      g.speechSynthesis = { getVoices: () => [{ lang: 'pt-BR' }] };
      expect(await deviceVoiceReadyDefault(10)).toBe(true);
    } finally {
      g.speechSynthesis = old.s;
      g.SpeechSynthesisUtterance = old.u;
    }
    expect(deviceChunkCapMs('a')).toBe(15_000);
  });
});
