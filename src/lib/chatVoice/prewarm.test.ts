// Regressão (07/12/2026): a voz do Vertal Chat esperava ~75–81 s a cada uso porque o motor (GPU Modal) só subia no
// 1º "Ouvir". Agora o chat liga o motor antes (voice_chat_warm) — com limite de 1×/min, nunca para a voz do navegador,
// e com interruptores no build e no servidor.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CHAT_VOICE_FIRST_CHUNK_CHARS, chatVoicePrewarmOn, shouldSendWarm } from '../../../supabase/functions/_shared/chatVoice';
import { __resetChatVoiceWarm, CHAT_VOICE_WARM_EVERY_MS, setChatVoicePrefs, warmChatVoice } from './client';

const ROOT = resolve(__dirname, '../../..');

describe('pré-aquecimento da voz (navegador)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_VERTAL_CHAT_VOICE', 'true');
    __resetChatVoiceWarm({ enabled: true, engine: true });
    setChatVoicePrefs({ voice: null, auto: false });
  });
  afterEach(() => { vi.unstubAllEnvs(); __resetChatVoiceWarm(); });

  it('envia voice_chat_warm uma vez por minuto', async () => {
    const send = vi.fn().mockResolvedValue({});
    expect(warmChatVoice('picker', 1_000_000, send)).toBe(true);
    expect(warmChatVoice('send', 1_000_000 + 5_000, send)).toBe(false);
    expect(warmChatVoice('auto', 1_000_000 + CHAT_VOICE_WARM_EVERY_MS + 1, send)).toBe(true);
    await Promise.resolve(); await Promise.resolve();
    expect(send).toHaveBeenCalledWith({ action: 'voice_chat_warm', reason: 'picker' });
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('não aquece com a voz do navegador, sem motor ou sem liberação', () => {
    const send = vi.fn().mockResolvedValue({});
    setChatVoicePrefs({ voice: 'browser' });
    expect(warmChatVoice('picker', 1, send)).toBe(false);
    setChatVoicePrefs({ voice: null });
    __resetChatVoiceWarm({ enabled: true, engine: false });
    expect(warmChatVoice('picker', 1, send)).toBe(false);
    __resetChatVoiceWarm({ enabled: false });
    expect(warmChatVoice('picker', 1, send)).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it('interruptor do build VITE_VERTAL_CHAT_VOICE_PREWARM=false', () => {
    vi.stubEnv('VITE_VERTAL_CHAT_VOICE_PREWARM', 'false');
    expect(warmChatVoice('picker', 1, vi.fn())).toBe(false);
  });
  it('erro de rede não quebra nada', async () => {
    const send = vi.fn().mockRejectedValue(new Error('offline'));
    expect(warmChatVoice('send', 10_000_000, send)).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
  });
});

describe('pré-aquecimento da voz (servidor)', () => {
  it('interruptor VERTAL_CHAT_VOICE_PREWARM (padrão ligado)', () => {
    expect(chatVoicePrewarmOn({})).toBe(true);
    expect(chatVoicePrewarmOn({ VERTAL_CHAT_VOICE_PREWARM: 'false' })).toBe(false);
    expect(chatVoicePrewarmOn({ VERTAL_CHAT_VOICE_PREWARM: 'true' })).toBe(true);
  });
  it('limita por usuário', () => {
    const m = new Map<string, number>();
    expect(shouldSendWarm(m, 'a', 100_000)).toBe(true);
    expect(shouldSendWarm(m, 'a', 120_000)).toBe(false);
    expect(shouldSendWarm(m, 'b', 120_000)).toBe(true);
    expect(shouldSendWarm(m, 'a', 161_000)).toBe(true);
  });
  it('1º trecho curto para começar a tocar cedo', () => {
    expect(CHAT_VOICE_FIRST_CHUNK_CHARS).toBeLessThanOrEqual(160);
  });
  it('app Modal: /warm, método warm e janela curta (sem contêiner sempre ligado)', () => {
    const py = readFileSync(resolve(ROOT, 'infra/vertal-gpu-modal/vertal_voice.py'), 'utf8');
    expect(py).toContain('@api.post("/warm")');
    expect(py).toContain('def warm(self)');
    expect(py).not.toMatch(/min_containers\s*=\s*[1-9]/);
    expect(py).not.toMatch(/keep_warm\s*=\s*[1-9]/);
    const windows = [...py.matchAll(/scaledown_window=(\d+)/g)].map((m) => Number(m[1]));
    expect(windows.length).toBeGreaterThan(0);
    expect(Math.max(...windows)).toBeLessThanOrEqual(300);
  });
  it('edge: voice_chat_warm não cobra nem usa banco', () => {
    const ts = readFileSync(resolve(ROOT, 'supabase/functions/creative-music/chatVoice.ts'), 'utf8');
    const warm = ts.slice(ts.indexOf('async function warmEngine'), ts.indexOf('const chunkText'));
    expect(warm).not.toMatch(/deductCredits|from\(/);
  });
});
