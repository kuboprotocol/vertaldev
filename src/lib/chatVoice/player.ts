// Vertal Chat · Voz — toca uma resposta em trechos: pede o trecho 1 (curto) e já os próximos (até 2 à frente),
// toca cada um assim que fica pronto. O motor (Modal) dorme quando ninguém usa: o 1º trecho pode levar até
// ~2 min ("Preparando a voz…"). Passou do prazo ou falhou → cancela no servidor (crédito volta se nada foi
// ouvido) e lê o resto com a voz do navegador, avisando "Voz do navegador (reserva)".
// 18/12/2026 (mesmo conserto do Picucho 1.14.14, quando a voz "sumia" sem som): a queda do motor fica lembrada por 3 min
// (os próximos "Ouvir" não esperam 2 min nem cobram: vão direto para a voz do aparelho); a voz do aparelho só é usada se
// existir de verdade (o WebView do app Android e alguns navegadores têm speechSynthesis sem nenhuma voz, e ficava mudo);
// sem voz nenhuma, a nota "voiceOff" diz isso claramente. O toque em Ouvir/Enviar destrava o <audio> antes da espera.
import { planSpeech } from './text';
import { bcp47, cancelReply, chunkStatus, replySpeechLang, speakChunk } from './client';

export type PlayerPhase = 'idle' | 'preparing' | 'playing' | 'fallback' | 'blocked' | 'error';
export type PlayerNote = 'fallbackWhy' | 'noCredits' | 'engineOff' | 'noSpeech' | 'tapToPlay' | 'voiceOff' | null;
export interface PlayerState {
  messageId: string | null;
  phase: PlayerPhase;
  /** Esperando o motor ligar há mais de alguns segundos. */
  cold: boolean;
  voiceLabel?: string;
  note: PlayerNote;
  /** A resposta passou do máximo; só os primeiros N caracteres foram lidos. */
  truncatedAt?: number;
}

export interface PlayerDeps {
  speakChunk: typeof speakChunk;
  chunkStatus: typeof chunkStatus;
  cancelReply: typeof cancelReply;
  playUrl: (url: string, isCurrent: () => boolean) => Promise<void>;
  browserSpeak: (text: string, lang: string, isCurrent: () => boolean) => Promise<void>;
  sleep: (ms: number) => Promise<void>;
  newKey: () => string;
  /** O aparelho tem mesmo uma voz para ler (speechSynthesis com pelo menos uma voz)? */
  deviceVoiceReady: () => Promise<boolean>;
  now: () => number;
}

/** Depois de uma queda do motor de voz, os próximos "Ouvir" pulam a nuvem por este tempo. */
export const CLOUD_DOWN_MEMORY_MS = 3 * 60_000;

/** O botão da resposta mostra "Parar" só enquanto algo prepara/toca; em erro/bloqueado volta a "Ouvir" (tocar de novo). */
export function voiceButtonActive(mine: boolean, phase: PlayerPhase): boolean {
  return mine && phase !== 'idle' && phase !== 'error' && phase !== 'blocked';
}

export const FIRST_CHUNK_DEADLINE_MS = 120_000;
export const NEXT_CHUNK_DEADLINE_MS = 90_000;
export const COLD_AFTER_MS = 12_000;
const POLL_MS = 1_500; // 07/12/2026: 2,5 → 1,5 s (1º áudio mais cedo; a consulta é barata)
const LOOKAHEAD = 2;

class Aborted extends Error {}
class Deadline extends Error {}

function codeOf(e: unknown): string {
  return (e as { code?: string })?.code ?? '';
}

export class ChatVoicePlayer {
  private state: PlayerState = { messageId: null, phase: 'idle', cold: false, note: null };
  private listeners = new Set<(s: PlayerState) => void>();
  private run = 0;
  private audio: HTMLAudioElement | null = null;
  private skipWait: (() => void) | null = null;
  private live: { replyKey: string; heard: () => boolean } | null = null;
  private deps: PlayerDeps;
  /** Até quando a voz da nuvem é tratada como fora do ar (0 = no ar). */
  private cloudDownUntil = 0;

  constructor(deps?: Partial<PlayerDeps>) {
    this.deps = {
      speakChunk, chunkStatus, cancelReply,
      playUrl: (url, isCurrent) => this.playUrlDefault(url, isCurrent),
      browserSpeak: browserSpeakDefault,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      newKey: () => `r${(globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '')}`.slice(0, 40),
      // Quem injeta a própria leitura (testes) decide sozinho; o padrão confere se o aparelho tem voz.
      deviceVoiceReady: deps?.browserSpeak ? async () => true : deviceVoiceReadyDefault,
      now: () => Date.now(),
      ...deps,
    };
  }

  getState(): PlayerState { return this.state; }
  subscribe(fn: (s: PlayerState) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l(this.state));
  }

  /** Chame num toque do usuário (Ouvir, ligar "Falar automaticamente", Enviar): libera o áudio no celular. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.audio) this.audio = new Audio();
      const a = this.audio;
      if (!a.src) {
        // 0,1 s de silêncio: o iOS/Android passam a aceitar play() neste elemento sem novo toque.
        a.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
        void a.play().catch(() => undefined);
      }
    } catch { /* sem áudio */ }
  }

  /** A voz da nuvem caiu há pouco (lembrado por 3 min)? */
  cloudDown(): boolean {
    return this.deps.now() < this.cloudDownUntil;
  }

  /** Ouvir já com a voz do navegador (enquanto o motor liga). */
  useBrowserNow(): void {
    this.skipWait?.();
  }

  stop(): void {
    this.run++;
    this.skipWait = null;
    try { this.audio?.pause(); } catch { /* nada */ }
    try { globalThis.speechSynthesis?.cancel(); } catch { /* nada */ }
    if (this.live) {
      void this.deps.cancelReply(this.live.replyKey, this.live.heard());
      this.live = null;
    }
    this.set({ messageId: null, phase: 'idle', cold: false, note: null, truncatedAt: undefined });
  }

  async speak(messageId: string, markdown: string, opts: { voice: string; voiceLabel?: string }): Promise<void> {
    this.stop();
    const myRun = this.run;
    const isCurrent = () => this.run === myRun;
    const plan = planSpeech(markdown);
    if (!plan.chunks.length) return;
    const lang = replySpeechLang(plan.text);
    this.set({ messageId, phase: 'preparing', cold: false, note: null, voiceLabel: opts.voiceLabel, truncatedAt: plan.truncated ? plan.text.length : undefined });

    if (opts.voice === 'browser') {
      this.set({ phase: 'playing' });
      await this.browserFrom(plan.chunks, 0, lang, isCurrent, null);
      return;
    }

    // Motor caiu há menos de 3 min: não espera nem cobra de novo, vai direto para a voz do aparelho (ou avisa que não há voz).
    if (this.cloudDown()) {
      await this.browserFrom(plan.chunks, 0, lang, isCurrent, 'engineOff');
      return;
    }

    const replyKey = this.deps.newKey();
    let heard = false;
    this.live = { replyKey, heard: () => heard };
    const totalChars = plan.text.length;
    const submitted: Array<Promise<string>> = [];
    const results: Array<Promise<string>> = [];
    const start = (i: number) => {
      if (i >= plan.chunks.length || results[i]) return;
      const prev = i === 0 ? Promise.resolve('') : submitted[i - 1];
      submitted[i] = prev.then(async () => {
        if (!isCurrent()) throw new Aborted();
        const r = await this.deps.speakChunk({ text: plan.chunks[i], replyKey, chunkIndex: i, totalChars, voice: opts.voice, speechLanguage: lang });
        // Parou enquanto o pedido ia: cancela de novo (o 1º cancelamento pode ter chegado antes do trecho existir).
        if (!isCurrent()) {
          void this.deps.cancelReply(replyKey, heard);
          throw new Aborted();
        }
        return r.job_id;
      });
      results[i] = submitted[i].then((jobId) => this.poll(jobId, isCurrent));
      submitted[i].catch(() => undefined);
      results[i].catch(() => undefined);
    };

    for (let i = 0; i < plan.chunks.length; i++) {
      for (let k = i; k <= i + LOOKAHEAD; k++) start(k);
      let url: string;
      try {
        url = await this.waitChunk(results[i], i === 0 ? FIRST_CHUNK_DEADLINE_MS : NEXT_CHUNK_DEADLINE_MS, i === 0, isCurrent);
      } catch (e) {
        if (!isCurrent() || e instanceof Aborted) return;
        const code = codeOf(e);
        const note: PlayerNote = code === 'insufficient_credits' ? 'noCredits' : code === 'unavailable' || code === 'disabled' ? 'engineOff' : 'fallbackWhy';
        // Queda do motor (fora do ar, desligado, sem resposta no prazo, falha do trabalho): lembrada por 3 min.
        const skipped = e instanceof Deadline && e.message === 'skip'; // "Ouvir já com a voz do navegador": escolha, não queda
        if (!skipped && code !== 'insufficient_credits' && code !== 'Unauthorized' && code !== 'unauthorized') this.cloudDownUntil = this.deps.now() + CLOUD_DOWN_MEMORY_MS;
        void this.deps.cancelReply(replyKey, heard);
        this.live = null;
        await this.browserFrom(plan.chunks, i, lang, isCurrent, note);
        return;
      }
      if (!isCurrent()) return;
      this.set({ phase: 'playing', cold: false });
      try {
        await this.deps.playUrl(url, isCurrent);
      } catch {
        if (!isCurrent()) return;
        // O navegador bloqueou o som (celular sem toque): para e pede um toque. Nada ouvido → crédito volta.
        void this.deps.cancelReply(replyKey, heard);
        this.live = null;
        this.set({ phase: 'blocked', note: 'tapToPlay' });
        return;
      }
      if (!isCurrent()) return;
      heard = true;
    }
    if (isCurrent()) {
      this.live = null;
      this.set({ messageId: null, phase: 'idle', cold: false, note: null });
    }
  }

  private async poll(jobId: string, isCurrent: () => boolean): Promise<string> {
    for (;;) {
      if (!isCurrent()) throw new Aborted();
      let st: Awaited<ReturnType<typeof chunkStatus>> | null = null;
      try {
        st = await this.deps.chunkStatus(jobId);
      } catch (e) {
        // Uma consulta que falha não derruba o trecho (o prazo total decide); erro de permissão derruba.
        if (codeOf(e) === 'disabled') throw e;
      }
      if (st?.status === 'completed' && st.audio_url) return st.audio_url;
      if (st && st.status !== 'processing' && st.status !== 'completed') throw Object.assign(new Error('failed'), { code: 'failed' });
      await this.deps.sleep(POLL_MS);
    }
  }

  private waitChunk(p: Promise<string>, deadlineMs: number, first: boolean, isCurrent: () => boolean): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timers: Array<ReturnType<typeof setTimeout>> = [];
      const done = () => { timers.forEach(clearTimeout); this.skipWait = null; };
      timers.push(setTimeout(() => { done(); reject(new Deadline('deadline')); }, deadlineMs));
      if (first) timers.push(setTimeout(() => { if (isCurrent() && this.state.phase === 'preparing') this.set({ cold: true }); }, COLD_AFTER_MS));
      this.skipWait = () => { done(); reject(new Deadline('skip')); };
      p.then((v) => { done(); resolve(v); }, (e) => { done(); reject(e); });
    });
  }

  private async browserFrom(chunks: string[], from: number, lang: string, isCurrent: () => boolean, note: PlayerNote) {
    // Sem voz no aparelho: nada de "falar" mudo. Diz claramente que nenhuma voz pode ler agora.
    let ready = false;
    try { ready = await this.deps.deviceVoiceReady(); } catch { ready = false; }
    if (!isCurrent()) return;
    if (!ready) {
      this.set({ phase: 'error', cold: false, note: note ? 'voiceOff' : 'noSpeech' });
      return;
    }
    if (note) this.set({ phase: 'fallback', cold: false, note });
    try {
      for (let i = from; i < chunks.length; i++) {
        if (!isCurrent()) return;
        await this.deps.browserSpeak(chunks[i], bcp47(lang), isCurrent);
      }
    } catch {
      if (isCurrent()) this.set({ phase: 'error', note: note ? 'voiceOff' : 'noSpeech' });
      return;
    }
    if (isCurrent()) this.set({ messageId: null, phase: 'idle', cold: false, note: null });
  }

  private playUrlDefault(url: string, isCurrent: () => boolean): Promise<void> {
    if (!this.audio) this.audio = new Audio();
    const a = this.audio;
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => { a.onended = null; a.onerror = null; a.onpause = null; };
      a.onended = () => { cleanup(); resolve(); };
      a.onerror = () => { cleanup(); reject(new Error('audio_error')); };
      a.onpause = () => { if (!isCurrent()) { cleanup(); resolve(); } };
      a.src = url;
      a.play().catch((e) => { cleanup(); reject(e); });
    });
  }
}

/** O aparelho tem uma voz de verdade? (a lista de vozes chega atrasada no Chrome: espera até 1,5 s pelo voiceschanged) */
export async function deviceVoiceReadyDefault(waitMs = 1500): Promise<boolean> {
  const synth = globalThis.speechSynthesis;
  const Utter = (globalThis as { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance }).SpeechSynthesisUtterance;
  if (!synth || !Utter) return false;
  if ((synth.getVoices?.() ?? []).length > 0) return true;
  return new Promise<boolean>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      try { synth.removeEventListener?.('voiceschanged', done); } catch { /* nada */ }
      resolve((synth.getVoices?.() ?? []).length > 0);
    };
    const timer = setTimeout(done, waitMs);
    try { synth.addEventListener?.('voiceschanged', done); } catch { /* nada */ }
  });
}

/** Tempo máximo de um trecho lido pelo aparelho (nunca fica preso esperando um "fim" que não vem). */
export function deviceChunkCapMs(text: string): number {
  return Math.max(15_000, text.length * 150);
}

function browserSpeakDefault(text: string, lang: string, isCurrent: () => boolean): Promise<void> {
  const synth = globalThis.speechSynthesis;
  const Utter = (globalThis as { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance }).SpeechSynthesisUtterance;
  if (!synth || !Utter) return Promise.reject(new Error('no_speech'));
  return new Promise<void>((resolveRaw, rejectRaw) => {
    // Vigia: sem "start" em 5 s o aparelho não está falando (mudo) → falha clara; com start, nunca passa do teto.
    let started = false;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const settle = (fn: () => void) => { timers.forEach(clearTimeout); fn(); };
    const resolve = () => settle(resolveRaw);
    const reject = (e: Error) => settle(() => rejectRaw(e));
    timers.push(setTimeout(() => { if (!started) { try { synth.cancel(); } catch { /* nada */ } reject(new Error('no_speech')); } }, 5_000));
    timers.push(setTimeout(() => resolve(), deviceChunkCapMs(text)));
    const u = new Utter(text);
    u.onstart = () => { started = true; };
    u.lang = lang;
    const base = lang.toLowerCase().split('-')[0];
    const voices = synth.getVoices?.() ?? [];
    const v = voices.find((x) => x.lang?.toLowerCase() === lang.toLowerCase()) ?? voices.find((x) => x.lang?.toLowerCase().startsWith(base));
    if (v) u.voice = v;
    u.onend = () => resolve();
    u.onerror = (ev) => {
      const err = (ev as SpeechSynthesisErrorEvent).error;
      if (!isCurrent() || err === 'interrupted' || err === 'canceled') resolve();
      else reject(new Error(err || 'speech_error'));
    };
    synth.speak(u);
  });
}

/** Um só tocador para a tela inteira (uma resposta por vez). */
export const chatVoicePlayer = new ChatVoicePlayer();
