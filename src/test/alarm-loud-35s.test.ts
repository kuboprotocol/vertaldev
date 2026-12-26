// Despertador mais alto, no mínimo 35 s por vez e "Até desligar" (pedido de 17/12/2026).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STRINGS } from '@/embed/clock/strings';
import {
  ALARM_MIN_SECONDS, RING_CHOICES, RING_FOREVER, RING_TIMES, describeRingTimes, isRingTimes, parseRingTimes,
} from '@/lib/clock/alarms';
import { scheduleChatAlarm } from '@/lib/clock/chatAlarm';
import { dueRings } from '@/lib/clock/engine';
import {
  ALARM_TARGET_LUFS, BUILTIN_LOUDNESS_LUFS, FOREVER_CAP_MS, MAX_BOOST_DB, alarmTotalSeconds, loudnessGain,
  previewAlarmSound, repeatsPerRing, ringSeconds, rmsDb, startAlarmSound, stopAlarmSound,
} from '@/lib/clock/sound';
import { ALARM_SOUNDS, getClockState, resetClockCache, sanitizeState, saveAlarm } from '@/lib/clock/store';
import { zonedToUtc } from '@/lib/clock/zones';

/** Duração real (ffprobe) e pausa entre repetições de cada gravação de public/sounds/clock. */
const BUILTIN: Record<string, { dur: number; gap: number }> = {
  bell: { dur: 20.715, gap: 0 }, birds: { dur: 20.036, gap: 0 }, bugle: { dur: 21.29, gap: 1.5 },
  chime: { dur: 15.047, gap: 0 }, classic: { dur: 14.42, gap: 0.6 }, cuckoo: { dur: 17.58, gap: 0 },
  digital: { dur: 10.841, gap: 0.3 }, gentle: { dur: 12.852, gap: 0 }, harp: { dur: 5.094, gap: 1.2 },
  musicbox: { dur: 7.105, gap: 0.8 }, phone: { dur: 12.042, gap: 0.8 }, ring: { dur: 9.221, gap: 0.5 },
  rooster: { dur: 2.847, gap: 1.5 }, rooster2: { dur: 3.631, gap: 1.5 }, sea: { dur: 20.924, gap: 0 },
  vintage: { dur: 14.002, gap: 0.6 },
};

const memory = new Map<string, string>();
beforeEach(() => {
  memory.clear();
  (globalThis as unknown as Record<string, unknown>).localStorage = {
    getItem: (k: string) => (memory.has(k) ? memory.get(k)! : null),
    setItem: (k: string, v: string) => void memory.set(k, String(v)),
    removeItem: (k: string) => void memory.delete(k),
    clear: () => memory.clear(),
    key: () => null,
    length: 0,
  };
  resetClockCache();
});

describe('cada vez do alarme dura no mínimo 35 s', () => {
  it('o mínimo é 35 s', () => {
    expect(ALARM_MIN_SECONDS).toBe(35);
  });

  it('todo toque embutido toca pelo menos 35 s por vez, com repetições inteiras (sem cortar o som)', () => {
    for (const [name, { dur, gap }] of Object.entries(BUILTIN)) {
      const secs = ringSeconds(dur, gap);
      const n = repeatsPerRing(dur, gap);
      // O som da última repetição termina depois dos 35 s.
      expect(secs - gap, name).toBeGreaterThanOrEqual(35);
      expect(secs, name).toBeCloseTo(n * (dur + gap), 6);
      // E não sobra uma repetição inteira a mais do que o necessário.
      expect((n - 1) * (dur + gap) - gap, name).toBeLessThan(35);
    }
  });

  it('galo: 9 cantos de 2,85 s com pausa de 1,5 s (39 s)', () => {
    expect(repeatsPerRing(2.847, 1.5)).toBe(9);
    expect(ringSeconds(2.847, 1.5)).toBeCloseTo(9 * 4.347, 3);
  });

  it('música curta do cliente repete até passar de 35 s; música longa toca inteira uma vez', () => {
    expect(repeatsPerRing(10, 0)).toBe(4);
    expect(ringSeconds(10, 0)).toBe(40);
    expect(repeatsPerRing(35, 0)).toBe(1);
    expect(repeatsPerRing(180, 0)).toBe(1);
    expect(ringSeconds(180, 0)).toBe(180);
  });

  it('tempo total: N vezes, e "Até desligar" não tem fim', () => {
    expect(alarmTotalSeconds(10, 0, 3)).toBe(120);
    expect(alarmTotalSeconds(180, 0, 2)).toBe(360);
    expect(alarmTotalSeconds(10, 0, RING_FOREVER)).toBe(Infinity);
  });

  it('duração inválida não quebra: vale o mínimo', () => {
    expect(repeatsPerRing(0, 0)).toBe(1);
    expect(ringSeconds(Number.NaN, 0)).toBe(35);
  });
});

describe('som mais alto', () => {
  it('toda gravação embutida tem volume medido e sobe', () => {
    for (const sound of Object.keys(BUILTIN)) {
      expect(BUILTIN_LOUDNESS_LUFS[sound as keyof typeof BUILTIN_LOUDNESS_LUFS], sound).toBeLessThan(ALARM_TARGET_LUFS);
      expect(loudnessGain(BUILTIN_LOUDNESS_LUFS[sound as keyof typeof BUILTIN_LOUDNESS_LUFS]), sound).toBeGreaterThan(1.5);
    }
    for (const s of ALARM_SOUNDS) expect(BUILTIN_LOUDNESS_LUFS).toHaveProperty(s);
  });

  it('o ganho leva ao nível alvo, tem teto e nunca abaixa um som já alto', () => {
    expect(loudnessGain(-15)).toBeCloseTo(10 ** (6 / 20), 6);
    expect(loudnessGain(-40)).toBeCloseTo(10 ** (MAX_BOOST_DB / 20), 6);
    expect(loudnessGain(-3)).toBe(1);
    expect(loudnessGain(-Infinity)).toBe(1);
  });

  it('mede o volume de uma música: senoide cheia ≈ -3 dB, silêncio = -Infinity', () => {
    const sine = Float32Array.from({ length: 48_000 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 48_000));
    expect(rmsDb([sine])).toBeCloseTo(-3.01, 1);
    expect(rmsDb([sine], 7)).toBeCloseTo(-3.01, 1);
    expect(rmsDb([new Float32Array(100)])).toBe(-Infinity);
    expect(rmsDb([])).toBe(-Infinity);
  });
});

describe('repetir quantas vezes quiser ou até desligar', () => {
  it('opções: as vezes de antes, mais 15, 20, 30 e "Até desligar"', () => {
    for (const n of [1, 2, 3, 4, 5, 10]) expect(RING_TIMES).toContain(n);
    expect(RING_TIMES).toEqual([1, 2, 3, 4, 5, 10, 15, 20, 30]);
    expect(RING_CHOICES.at(-1)).toBe(RING_FOREVER);
    expect(isRingTimes(RING_FOREVER)).toBe(true);
    expect(isRingTimes(7)).toBe(false);
  });

  it('lê "infinito", "até desligar", "20x" e 30', () => {
    expect(parseRingTimes('infinito')).toBe(RING_FOREVER);
    expect(parseRingTimes('Até desligar')).toBe(RING_FOREVER);
    expect(parseRingTimes('sem parar')).toBe(RING_FOREVER);
    expect(parseRingTimes(0)).toBe(RING_FOREVER);
    expect(parseRingTimes('20x')).toBe(20);
    expect(parseRingTimes(30)).toBe(30);
    expect(parseRingTimes('')).toBe(1);
    expect(parseRingTimes('bobagem')).toBe(1);
  });

  it('texto curto da repetição', () => {
    expect(describeRingTimes(RING_FOREVER)).toBe('Até desligar');
    expect(describeRingTimes(RING_FOREVER, 'en')).toBe('Until stopped');
    expect(describeRingTimes(5)).toBe('5×');
    expect(describeRingTimes(1)).toBe('');
    expect(describeRingTimes(undefined)).toBe('');
  });

  it('"Até desligar" é gravado, sobrevive à leitura e chega ao toque', () => {
    const a = saveAlarm({ time: '06:00', repeat: RING_FOREVER });
    expect(a?.repeat).toBe(RING_FOREVER);
    const clean = sanitizeState(getClockState());
    expect(clean.alarms[0].repeat).toBe(RING_FOREVER);
    const SP = 'America/Sao_Paulo';
    const before = zonedToUtc(SP, 2026, 12, 17, 5, 59);
    const rings = dueRings(getClockState(), before, before + 120_000, SP);
    expect(rings[0].repeat).toBe(RING_FOREVER);
  });

  it('pedido do chat "até desligar" vira alarme sem fim', () => {
    const res = scheduleChatAlarm({ time: '06:30', ringTimes: 'até desligar' });
    expect(res.ok && res.alarm?.repeat).toBe(RING_FOREVER);
  });

  it('textos novos em português e inglês', () => {
    expect(STRINGS.pt.ringForever).toBe('Até desligar');
    expect(STRINGS.en.ringForever).toBe('Until stopped');
    expect(STRINGS.pt.ringTimesHint).toMatch(/35 segundos/);
    expect(STRINGS.en.ringTimesHint).toMatch(/35 seconds/);
  });
});

// ─── Ligação com o Web Audio (contexto falso) ──────────────────────────────

class Param {
  value = 0;
  setValueAtTime() { return this; }
  exponentialRampToValueAtTime() { return this; }
}
class Node {
  to: unknown[] = [];
  connect<T>(n: T): T { this.to.push(n); return n; }
  disconnect() { this.to = []; }
}
class Gain extends Node { gain = new Param(); }
class Comp extends Node {
  threshold = new Param(); knee = new Param(); ratio = new Param(); attack = new Param(); release = new Param();
}
class Source extends Node {
  buffer: FakeBuffer | null = null;
  loop = false;
  starts: number[] = [];
  stops: number[] = [];
  start(at: number) { this.starts.push(at); }
  stop(at: number) { this.stops.push(at); }
}
class FakeBuffer {
  private data: Float32Array[];
  constructor(public numberOfChannels: number, public length: number, public sampleRate: number) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length).fill(0.05));
  }
  get duration() { return this.length / this.sampleRate; }
  getChannelData(ch: number) { return this.data[ch]; }
}
class FakeCtx {
  static last: FakeCtx | null = null;
  state = 'running';
  currentTime = 0;
  destination = new Node();
  sources: Source[] = [];
  gains: Gain[] = [];
  comps: Comp[] = [];
  constructor() { FakeCtx.last = this; }
  resume() { return Promise.resolve(); }
  createGain() { const g = new Gain(); this.gains.push(g); return g; }
  createDynamicsCompressor() { const c = new Comp(); this.comps.push(c); return c; }
  createBufferSource() { const s = new Source(); this.sources.push(s); return s; }
  createBuffer(ch: number, len: number, sr: number) { return new FakeBuffer(ch, len, sr); }
  // Toda gravação "decodificada" aqui é um galo: 2,847 s a 1000 Hz.
  decodeAudioData() { return Promise.resolve(new FakeBuffer(1, 2847, 1000)); }
}

describe('toque no Web Audio', () => {
  beforeAll(() => {
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeCtx;
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })));
  });
  afterEach(() => stopAlarmSound());

  const ctx = () => {
    if (!FakeCtx.last) throw new Error('sem contexto');
    return FakeCtx.last;
  };

  it('alarme: laço com a pausa, para depois de N vezes de no mínimo 35 s, mais alto e com limitador', async () => {
    startAlarmSound('rooster', 2);
    await vi.waitFor(() => expect(ctx().sources.length).toBeGreaterThan(0));
    const c = ctx();
    const src = c.sources.at(-1)!;
    expect(src.loop).toBe(true);
    // Galo de 2,847 s + pausa de 1,5 s num só buffer.
    expect(src.buffer!.duration).toBeCloseTo(4.347, 3);
    const total = 2 * 9 * 4.347;
    expect(src.stops[0] - src.starts[0]).toBeCloseTo(total, 3);
    expect(total / 2).toBeGreaterThanOrEqual(35);
    const gain = c.gains.at(-1)!;
    expect(gain.gain.value).toBeCloseTo(loudnessGain(BUILTIN_LOUDNESS_LUFS.rooster), 6);
    expect(gain.gain.value).toBeGreaterThan(1);
    const comp = c.comps.at(-1)!;
    expect(gain.to).toContain(comp);
    expect(comp.to).toContain(c.destination);
  });

  it('"Até desligar": o laço não tem hora para parar', async () => {
    const before = FakeCtx.last?.sources.length ?? 0;
    startAlarmSound('rooster2', RING_FOREVER);
    await vi.waitFor(() => expect(ctx().sources.length).toBeGreaterThan(before));
    const src = ctx().sources.at(-1)!;
    expect(src.loop).toBe(true);
    expect(src.stops).toEqual([]);
    expect(FOREVER_CAP_MS).toBe(60 * 60_000);
  });

  it('a amostra (Ouvir) continua com 15 s, sem laço, mas também mais alta', async () => {
    const before = FakeCtx.last?.sources.length ?? 0;
    previewAlarmSound('harp');
    await vi.waitFor(() => expect(ctx().sources.length).toBeGreaterThan(before));
    const added = ctx().sources.slice(before);
    expect(added.every((s) => !s.loop)).toBe(true);
    expect(ctx().gains.at(-1)!.gain.value).toBeGreaterThan(1);
  });
});
