// Toques do Vertal Clock: gravações reais (public/sounds/clock, créditos em CREDITS.md)
// e os sons que o usuário enviou do aparelho (tocados de um arquivo no IndexedDB).
//
// Navegadores só liberam som depois de um gesto do usuário na página. Por isso
// `unlockAudio` fica ligado ao primeiro toque/clique; se o alarme disparar antes
// disso, ele aparece na tela (e na notificação) mesmo sem som.
//
// Alarme (não a amostra): cada vez toca no mínimo ALARM_MIN_SECONDS (35 s), a gravação
// ou a música do cliente repete sem cortes até completar esse tempo, e "Até desligar"
// (RING_FOREVER) repete até a pessoa tocar em Parar ou Soneca. O som sai mais alto:
// cada gravação sobe até o mesmo nível (ALARM_TARGET_LUFS) e passa por um limitador,
// para ficar alto sem estourar.
import { ALARM_MIN_SECONDS, RING_FOREVER } from './alarms';
import { getSoundFile } from './soundFiles';
import { customSoundId, isBuiltinSound, type AlarmSound, type BuiltinSound } from './store';

let ctx: AudioContext | null = null;
let loop: ReturnType<typeof setInterval> | null = null;
let stopAt: ReturnType<typeof setTimeout> | null = null;
/** Saída do toque atual: desligá-la cala na hora as notas já agendadas. */
let out: GainNode | null = null;
/** Limitador depois de `out`: deixa o volume alto sem distorcer. */
let limiter: AudioNode | null = null;
let media: HTMLAudioElement | null = null;
let mediaUrl = '';
/** Muda a cada tocar/parar: um arquivo que termina de carregar depois disso não toca. */
let turn = 0;
let alarmActive = false;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    ctx = Ctor ? new Ctor() : null;
  } catch {
    ctx = null;
  }
  preferPlaybackSession();
  return ctx;
}

/**
 * iPhone (Safari 17+): pede a sessão de áudio de "reprodução", que toca mesmo com a chave
 * de silencioso ligada, como um despertador. Nos outros navegadores não faz nada.
 */
function preferPlaybackSession(): void {
  try {
    const session = (navigator as unknown as { audioSession?: { type?: string } }).audioSession;
    if (session && session.type !== 'playback') session.type = 'playback';
  } catch {
    /* sem a API: segue normal */
  }
}

/** Volume medido (LUFS integrado, EBU R128) de cada gravação embutida em public/sounds/clock. */
export const BUILTIN_LOUDNESS_LUFS: Record<BuiltinSound, number> = {
  bell: -23.4, birds: -20.0, bugle: -16.0, chime: -18.4, classic: -20.6, cuckoo: -15.9, digital: -15.6, gentle: -18.9,
  harp: -15.0, musicbox: -15.2, phone: -16.5, ring: -19.8, rooster: -15.4, rooster2: -15.1, sea: -18.9, vintage: -16.3,
};

/** Nível em que o alarme toca: bem acima das gravações (entre -15 e -23 LUFS), como um despertador de celular. */
export const ALARM_TARGET_LUFS = -9;
/** Quanto o som pode subir, no máximo, em dB. O limitador segura os picos. */
export const MAX_BOOST_DB = 15;

/** Ganho (linear) para levar um som medido em `measuredDb` até `targetDb`. Só sobe, nunca abaixa. */
export function loudnessGain(measuredDb: number, targetDb = ALARM_TARGET_LUFS, maxBoostDb = MAX_BOOST_DB): number {
  if (!Number.isFinite(measuredDb)) return 1;
  const db = Math.min(Math.max(targetDb - measuredDb, 0), maxBoostDb);
  return 10 ** (db / 20);
}

/** Volume médio (RMS) em dB de um áudio, lendo uma amostra a cada `step`. Silêncio = -Infinity. */
export function rmsDb(channels: ArrayLike<number>[], step = 1): number {
  let sum = 0;
  let count = 0;
  const every = Math.max(1, Math.floor(step));
  for (const data of channels) {
    for (let i = 0; i < data.length; i += every) {
      sum += data[i] * data[i];
      count++;
    }
  }
  if (count === 0 || sum === 0) return -Infinity;
  return 10 * Math.log10(sum / count);
}

const measured = new WeakMap<AudioBuffer, number>();

/** Ganho para uma música enviada: mede o volume dela uma vez e sobe até o nível do alarme. */
function customGain(buffer: AudioBuffer): number {
  let db = measured.get(buffer);
  if (db === undefined) {
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) channels.push(buffer.getChannelData(ch));
    db = rmsDb(channels, Math.max(1, Math.floor(buffer.length / 200_000)));
    measured.set(buffer, db);
  }
  return loudnessGain(db);
}

const builtinGain = (sound: BuiltinSound): number => loudnessGain(BUILTIN_LOUDNESS_LUFS[sound] ?? ALARM_TARGET_LUFS);

/** Abre a saída do toque: volume → limitador → alto-falante. Desligar `out` cala na hora. */
function openOutput(c: AudioContext, volume: number): GainNode {
  const gain = c.createGain();
  gain.gain.value = volume;
  let next: AudioNode = c.destination;
  try {
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -3;
    comp.knee.value = 0;
    comp.ratio.value = 20;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    comp.connect(c.destination);
    limiter = comp;
    next = comp;
  } catch {
    limiter = null; // navegador sem compressor: toca direto
  }
  gain.connect(next);
  out = gain;
  return gain;
}

/** Chame em um gesto do usuário para o navegador liberar o som. */
export function unlockAudio(): void {
  const c = audio();
  if (c && c.state === 'suspended') void c.resume().catch(() => undefined);
}

let unlockInstalled = false;

/** Libera o som no primeiro toque ou tecla em qualquer lugar da página. */
export function installAudioUnlock(): void {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const unlock = () => unlockAudio();
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

const sink = (c: AudioContext): AudioNode => out ?? c.destination;

/** Nota percussiva: ataque rápido e queda até o silêncio. `to` desliza a altura. */
function beep(c: AudioContext, at: number, freq: number, dur: number, type: OscillatorType, peak: number, to?: number): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(sink(c));
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** Pausa entre repetições de cada gravação, em ms: o galo canta, respira e canta de novo. */
const GAP_MS: Record<BuiltinSound, number> = {
  classic: 600, vintage: 600, ring: 500, digital: 300, rooster: 1500, rooster2: 1500, birds: 0, cuckoo: 0,
  bell: 0, phone: 800, bugle: 1500, gentle: 0, chime: 0, musicbox: 800, harp: 1200, sea: 0,
};

/** Endereço das gravações. Um site que embute o relógio pode apontar para outra origem. */
function soundBase(): string {
  const custom = (globalThis as { VERTAL_CLOCK_SOUND_BASE?: unknown }).VERTAL_CLOCK_SOUND_BASE;
  return typeof custom === 'string' && custom ? custom.replace(/\/?$/, '/') : '/sounds/clock/';
}

export const builtinSoundUrl = (sound: BuiltinSound): string => `${soundBase()}${sound}.mp3`;

/** Plano B, sem rede: dois bipes sintetizados, para o alarme nunca ficar mudo. */
function fallbackBeep(c: AudioContext, peak = 0.3): number {
  const t = c.currentTime + 0.02;
  beep(c, t, 880, 0.18, 'triangle', peak);
  beep(c, t + 0.25, 880, 0.18, 'triangle', peak);
  return 1000;
}

function silence(): void {
  turn++;
  if (loop) clearInterval(loop);
  if (stopAt) clearTimeout(stopAt);
  loop = null;
  stopAt = null;
  if (out) {
    try {
      out.disconnect();
    } catch {
      /* já desligada */
    }
    out = null;
  }
  if (limiter) {
    try {
      limiter.disconnect();
    } catch {
      /* já desligado */
    }
    limiter = null;
  }
  if (media) {
    media.pause();
    media.removeAttribute('src');
    media = null;
  }
  if (mediaUrl) URL.revokeObjectURL(mediaUrl);
  mediaUrl = '';
}

function playFallback(repeat: boolean, mine: number): void {
  const c = audio();
  if (!c || mine !== turn) return;
  unlockAudio();
  openOutput(c, 1);
  // Alarme: bipe forte (o limitador segura o pico). Amostra: o bipe de antes.
  const peak = repeat ? 0.9 : 0.3;
  const every = fallbackBeep(c, peak);
  if (repeat) {
    loop = setInterval(() => {
      if (c.state === 'running') fallbackBeep(c, peak);
    }, every);
  }
}

const buffers = new Map<string, Promise<AudioBuffer>>();
/** Músicas enviadas podem ser grandes: guarda só as últimas decodificadas. */
const MAX_CUSTOM_BUFFERS = 3;

function remember(key: string, pending: Promise<AudioBuffer>): Promise<AudioBuffer> {
  pending.catch(() => buffers.delete(key)); // tenta de novo na próxima vez
  buffers.set(key, pending);
  const customs = [...buffers.keys()].filter((k) => k.startsWith('custom:'));
  if (customs.length > MAX_CUSTOM_BUFFERS) buffers.delete(customs[0]);
  return pending;
}

/** Baixa e decodifica a gravação uma vez; as próximas vezes saem da memória (e do cache do service worker). */
function loadBuiltin(c: AudioContext, sound: BuiltinSound): Promise<AudioBuffer> {
  return buffers.get(sound) ?? remember(sound, fetch(builtinSoundUrl(sound))
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .then((data) => c.decodeAudioData(data)));
}

/** Lê o arquivo enviado do IndexedDB e decodifica (MP3, M4A, WAV, OGG... o que o navegador souber abrir). */
function loadCustom(c: AudioContext, id: string): Promise<AudioBuffer> {
  const key = `custom:${id}`;
  return buffers.get(key) ?? remember(key, getSoundFile(id).then(async (blob) => {
    if (!blob) throw new Error('som apagado');
    return c.decodeAudioData(await blob.arrayBuffer());
  }));
}

/** Deixa a gravação pronta antes do alarme tocar (chamar ao escolher o toque ou agendar um alarme). */
export function preloadAlarmSound(sound: AlarmSound): void {
  const c = audio();
  if (!c) return;
  const custom = customSoundId(sound);
  if (custom) void loadCustom(c, custom).catch(() => undefined);
  else if (isBuiltinSound(sound)) void loadBuiltin(c, sound).catch(() => undefined);
}

/** Duração da amostra (botão Ouvir), em segundos. O alarme de verdade toca no mínimo ALARM_MIN_SECONDS (35 s) por vez. */
export const CLIP_SECONDS = 15;

/**
 * Onde começa cada repetição de uma gravação dentro de uma unidade de `unitSec` segundos.
 * Uma gravação que não cabe inteira no fim da unidade não entra (o galo não é cortado no meio
 * do canto); uma gravação maior que a unidade é cortada na própria unidade.
 */
export function clipOffsets(durSec: number, unitSec: number, gapSec: number): number[] {
  const offsets: number[] = [];
  if (!(durSec > 0) || !(unitSec > 0)) return offsets;
  for (let off = 0; off < unitSec - 0.01; off += durSec + gapSec) {
    if (off > 0 && off + durSec > unitSec) break;
    offsets.push(off);
  }
  return offsets;
}

/**
 * Agenda `times` unidades de `unitSec` segundos, uma depois da outra, com o áudio decodificado.
 * Toque embutido: cada unidade tem 15 s e a gravação repete dentro dela. Arquivo enviado:
 * a unidade é a própria música (gapSec = 0).
 */
function playBuffer(c: AudioContext, buffer: AudioBuffer, times: number, unitSec: number, gapSec: number, volume = 1): void {
  const gain = openOutput(c, volume);
  const start = c.currentTime + 0.02;
  const offsets = clipOffsets(buffer.duration, unitSec, gapSec);
  for (let n = 0; n < times; n++) {
    for (const off of offsets) {
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.connect(gain);
      src.start(start + n * unitSec + off, 0, Math.min(buffer.duration, unitSec - off));
    }
  }
}

/** Quantas vezes a gravação (com a pausa depois dela) toca para cada vez do alarme durar no mínimo `minSec`. */
export function repeatsPerRing(durSec: number, gapSec: number, minSec = ALARM_MIN_SECONDS): number {
  if (!(durSec > 0) || !Number.isFinite(durSec)) return 1;
  const cycle = durSec + Math.max(0, gapSec || 0);
  // O som da última repetição tem de terminar depois de `minSec` (a pausa final não conta).
  return Math.max(1, Math.ceil((minSec + Math.max(0, gapSec || 0)) / cycle - 1e-9));
}

/** Duração de uma vez do alarme, em segundos (com a pausa final): repetições inteiras, com som até pelo menos `minSec`. */
export function ringSeconds(durSec: number, gapSec: number, minSec = ALARM_MIN_SECONDS): number {
  if (!(durSec > 0) || !Number.isFinite(durSec)) return minSec;
  return repeatsPerRing(durSec, gapSec, minSec) * (durSec + Math.max(0, gapSec || 0));
}

/** Tempo total do alarme tocando: `times` vezes; "Até desligar" (RING_FOREVER) não tem fim. */
export function alarmTotalSeconds(durSec: number, gapSec: number, times: number, minSec = ALARM_MIN_SECONDS): number {
  if (times === RING_FOREVER) return Infinity;
  return Math.max(1, Math.round(times) || 1) * ringSeconds(durSec, gapSec, minSec);
}

const padded = new WeakMap<AudioBuffer, Map<number, AudioBuffer>>();

/** A gravação seguida da pausa dela, num só buffer, para repetir em laço sem depender de timer. */
function withGap(c: AudioContext, buffer: AudioBuffer, gapSec: number): AudioBuffer {
  if (!(gapSec > 0)) return buffer;
  const byGap = padded.get(buffer) ?? new Map<number, AudioBuffer>();
  padded.set(buffer, byGap);
  const ready = byGap.get(gapSec);
  if (ready) return ready;
  const next = c.createBuffer(buffer.numberOfChannels, buffer.length + Math.round(gapSec * buffer.sampleRate), buffer.sampleRate);
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) next.getChannelData(ch).set(buffer.getChannelData(ch));
  byGap.set(gapSec, next);
  return next;
}

/**
 * Alarme de verdade: a gravação (com a pausa) repete em laço no próprio Web Audio, então
 * continua tocando com a aba em segundo plano. Para sozinho depois de `times` vezes de no
 * mínimo 35 s; com RING_FOREVER só para em Parar/Soneca (ou no limite de segurança).
 */
function playAlarmBuffer(c: AudioContext, buffer: AudioBuffer, times: number, gapSec: number, volume: number): void {
  const gain = openOutput(c, volume);
  const src = c.createBufferSource();
  src.buffer = withGap(c, buffer, gapSec);
  src.loop = true;
  src.connect(gain);
  const start = c.currentTime + 0.02;
  src.start(start);
  const total = alarmTotalSeconds(buffer.duration, gapSec, times);
  if (Number.isFinite(total)) src.stop(start + total);
}

/**
 * Toca a gravação pelo Web Audio (o mesmo contexto liberado no primeiro toque, então
 * funciona quando o alarme dispara sozinho). Em repetição: toca, espera a pausa do toque e recomeça.
 */
async function playBuiltin(sound: BuiltinSound, times: number, mine: number, alarm = false): Promise<boolean> {
  const c = audio();
  if (!c) return false;
  unlockAudio();
  let buffer: AudioBuffer;
  try {
    buffer = await loadBuiltin(c, sound);
  } catch {
    return mine !== turn;
  }
  if (mine !== turn) return true;
  if (alarm) playAlarmBuffer(c, buffer, times, GAP_MS[sound] / 1000, builtinGain(sound));
  else playBuffer(c, buffer, times, CLIP_SECONDS, GAP_MS[sound] / 1000, builtinGain(sound));
  return true;
}

/**
 * Toca o arquivo enviado pelo usuário. Primeiro pelo Web Audio (funciona quando o alarme
 * dispara sozinho, sem toque na tela); se o navegador não decodificar o formato, tenta o
 * player de mídia. Devolve false se não deu (arquivo apagado, formato não suportado, som bloqueado).
 */
async function playFile(id: string, times: number, mine: number, alarm = false): Promise<boolean> {
  const c = audio();
  if (c) {
    unlockAudio();
    try {
      const buffer = await loadCustom(c, id);
      if (mine === turn) {
        if (alarm) playAlarmBuffer(c, buffer, times, 0, customGain(buffer));
        else playBuffer(c, buffer, times, buffer.duration, 0, customGain(buffer));
      }
      return true;
    } catch {
      if (mine !== turn) return true;
    }
  }
  const blob = await getSoundFile(id);
  if (!blob || mine !== turn) return mine !== turn;
  try {
    mediaUrl = URL.createObjectURL(blob);
    media = new Audio(mediaUrl);
    media.volume = 1; // o máximo que o player de mídia permite
    if (alarm && times === RING_FOREVER) {
      media.loop = true; // "Até desligar": repete a música até Parar/Soneca
    } else {
      // Plano B sem Web Audio: toca de novo a cada fim, até completar `times` vezes
      // (no alarme, cada vez dura no mínimo 35 s: uma música curta repete até lá).
      let played = 0;
      media.onended = () => {
        played += 1;
        const perRing = alarm && media ? repeatsPerRing(media.duration, 0) : 1;
        if (played < Math.max(1, times) * perRing && mine === turn && media) {
          media.currentTime = 0;
          void media.play().catch(() => undefined);
        }
      };
    }
    await media.play();
    return true;
  } catch {
    return mine !== turn;
  }
}

/** Esquece o áudio decodificado de um som enviado que foi removido. */
export function forgetCustomSound(id: string): void {
  buffers.delete(`custom:${id}`);
}

function play(sound: AlarmSound, times: number, maxMs: number, alarm: boolean): void {
  silence();
  const mine = turn;
  const custom = customSoundId(sound);
  // Se o arquivo não tocar (apagado, sem rede, formato), o alarme não fica mudo: cai no bipe.
  const started = custom ? playFile(custom, times, mine, alarm) : playBuiltin(isBuiltinSound(sound) ? sound : 'classic', times, mine, alarm);
  void started.then((ok) => {
    if (!ok && mine === turn) {
      if (media) {
        media.pause();
        media = null;
      }
      playFallback(alarm, mine);
    }
  });
  stopAt = setTimeout(() => {
    alarmActive = false;
    silence();
  }, maxMs);
}

export function stopAlarmSound(): void {
  alarmActive = false;
  silence();
}

/** "Até desligar" para de tocar sozinho depois deste tempo, se ninguém desligar (bateria, aparelho esquecido). */
export const FOREVER_CAP_MS = 60 * 60_000;

/**
 * Toca o alarme `times` vezes (ver RING_TIMES). Cada vez dura no mínimo 35 s: a gravação, ou a
 * música enviada, repete inteira até passar disso. `times` = RING_FOREVER (0) toca até `stopAlarmSound`.
 */
export function startAlarmSound(sound: AlarmSound, times = 1): void {
  alarmActive = true;
  const forever = times === RING_FOREVER;
  const n = forever ? RING_FOREVER : Math.max(1, Math.round(Number.isFinite(times) ? times : 1));
  // Limite de segurança: o áudio agendado termina sozinho; isto só impede um arquivo travado de tocar para sempre.
  // Toque embutido: cada vez dura no máximo ~46 s (clarim: 2 × 22,8 s); 60 s por vez sobra.
  const cap = forever ? FOREVER_CAP_MS : customSoundId(sound) ? n * 600_000 : n * 60_000 + 1000;
  play(sound, n, cap, true);
}

/** Toca uma amostra (um toque de 15 s) para o usuário ouvir o que escolheu. */
export function previewAlarmSound(sound: AlarmSound): void {
  if (alarmActive) return; // não cala um alarme que está tocando
  play(sound, 1, CLIP_SECONDS * 1000, false);
}

/** Para a amostra (ao fechar a folha, por exemplo). Não mexe em alarme tocando. */
export function stopSoundPreview(): void {
  if (!alarmActive) silence();
}
