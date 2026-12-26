// Regressão (07/12/2026, teste ao vivo): com a voz do navegador sem vozes instaladas, o player ia para phase "error"
// ("Este navegador não tem voz para ler em voz alta.") e o botão da resposta ficava preso em "Parar".
import { describe, expect, it } from 'vitest';
import { ChatVoicePlayer, voiceButtonActive } from './player';

describe('botão Ouvir/Parar da resposta', () => {
  it('só mostra Parar enquanto prepara/toca', () => {
    expect(voiceButtonActive(true, 'preparing')).toBe(true);
    expect(voiceButtonActive(true, 'playing')).toBe(true);
    expect(voiceButtonActive(true, 'fallback')).toBe(true);
    expect(voiceButtonActive(true, 'error')).toBe(false);
    expect(voiceButtonActive(true, 'blocked')).toBe(false);
    expect(voiceButtonActive(true, 'idle')).toBe(false);
    expect(voiceButtonActive(false, 'playing')).toBe(false);
  });

  it('voz do navegador sem vozes → erro com aviso, e o botão volta a Ouvir', async () => {
    const p = new ChatVoicePlayer({ browserSpeak: () => Promise.reject(new Error('no_speech')) });
    await p.speak('m1', 'Olá, tudo bem?', { voice: 'browser' });
    const s = p.getState();
    expect(s.phase).toBe('error');
    expect(s.note).toBe('noSpeech');
    expect(voiceButtonActive(s.messageId === 'm1', s.phase)).toBe(false);
  });
});
