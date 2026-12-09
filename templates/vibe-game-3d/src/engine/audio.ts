// Vertal Game Kit 3D · procedural audio (engine file, do not edit).
// Everything is synthesised with WebAudio: no sound files, nothing to license.
import type { Mood, TimeOfDay } from "./types";

const SCALES: Record<Mood, number[]> = {
  calm: [0, 2, 4, 7, 9, 12],
  curious: [0, 2, 3, 7, 9, 10],
  tense: [0, 1, 3, 6, 7, 10],
  warm: [0, 4, 7, 9, 11, 14],
  sad: [0, 3, 5, 7, 8, 12],
  joy: [0, 2, 4, 5, 7, 9, 12],
};

export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private sfx!: GainNode;
  private amb!: GainNode;
  private noise!: AudioBuffer;
  private mood: Mood = "calm";
  private nextNote = 0;
  private step = 0;
  private ambSrc: AudioBufferSourceNode | null = null;
  private crickets = 0;
  private birds = 0;
  private wind = 0;
  vol = { master: 0.8, music: 0.6, sfx: 0.8 };
  private themeEl: HTMLAudioElement | null = null;
  private themeOn = false;
  themeUrl: string | null = null;
  /** Title/ending theme (a music file from config.art.music): plays instead of the generative music while on. */
  theme(on: boolean) { this.themeOn = on; this.syncTheme(); }
  private syncTheme() {
    if (!this.themeUrl || !this.ctx) return;
    if (!this.themeEl) { const a = document.createElement("audio"); a.src = this.themeUrl; a.loop = true; a.crossOrigin = "anonymous"; a.preload = "auto"; this.themeEl = a; }
    this.themeEl.volume = Math.max(0, Math.min(1, this.vol.master * this.vol.music));
    if (this.themeOn) void this.themeEl.play().catch(() => {}); else this.themeEl.pause();
  }
  private get themePlaying() { return !!(this.themeOn && this.themeEl && !this.themeEl.paused); }

  /** Must be called from a user gesture (click / key / tap). */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.music = ctx.createGain(); this.music.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.apply();
    this.nextNote = ctx.currentTime + 0.2;
    this.syncTheme();
  }
  setVolumes(v: { master: number; music: number; sfx: number }) { this.vol = v; this.apply(); this.syncTheme(); }
  private apply() {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master;
    this.music.gain.value = this.vol.music * 0.35;
    this.sfx.gain.value = this.vol.sfx;
    this.amb.gain.value = this.vol.sfx * 0.5;
  }
  setMood(m: Mood) { this.mood = m; }
  setAmbience(t: TimeOfDay) {
    if (!this.ctx) return;
    this.ambSrc?.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = t === "noon" || t === "morning" ? 900 : 380;
    const g = this.ctx.createGain(); g.gain.value = t === "noon" ? 0.05 : 0.09;
    src.connect(f).connect(g).connect(this.amb);
    src.start();
    this.ambSrc = src;
    this.crickets = t === "night" || t === "moonless" || t === "dusk" ? 1 : 0;
    this.birds = t === "morning" ? 1 : t === "noon" ? 0.6 : 0;
    this.wind = t === "moonless" || t === "night" ? 1 : 0.6;
  }

  /** Called every frame: schedules the gentle generative music. */
  tick() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.themePlaying) { this.nextNote = ctx.currentTime + 0.3; return; }
    while (this.nextNote < ctx.currentTime + 0.3) {
      const scale = SCALES[this.mood];
      const beat = this.mood === "tense" ? 0.55 : this.mood === "joy" ? 0.32 : 0.45;
      const root = this.mood === "tense" || this.mood === "sad" ? 57 : 60;
      if (this.step % 8 === 0) this.pad(root - 12 + scale[(this.step / 8) % 3 === 2 ? 3 : 0], this.nextNote, beat * 8);
      if (Math.random() < (this.mood === "tense" ? 0.35 : 0.55)) {
        const n = root + scale[Math.floor(Math.random() * scale.length)] + (Math.random() < 0.3 ? 12 : 0);
        this.pluck(n, this.nextNote);
      }
      if (this.crickets && Math.random() < 0.18) this.cricket(this.nextNote);
      if (this.birds && Math.random() < 0.09 * this.birds) this.bird(this.nextNote);
      if (this.wind && Math.random() < 0.02 * this.wind) this.gust(this.nextNote);
      this.nextNote += beat;
      this.step++;
    }
  }
  private hz(m: number) { return 440 * Math.pow(2, (m - 69) / 12); }
  private pluck(m: number, t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = this.hz(m);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    o.connect(g).connect(this.music); o.start(t); o.stop(t + 1.7);
  }
  private pad(m: number, t: number, dur: number) {
    const ctx = this.ctx!;
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = this.hz(m); o.detune.value = det;
      const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 700;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + dur * 0.3); g.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(f).connect(g).connect(this.music); o.start(t); o.stop(t + dur + 0.1);
    }
  }
  private cricket(t: number) {
    const ctx = this.ctx!;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = 4200 + Math.random() * 300;
      const g = ctx.createGain(); const s = t + i * 0.07;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.02, s + 0.01); g.gain.linearRampToValueAtTime(0, s + 0.04);
      o.connect(g).connect(this.amb); o.start(s); o.stop(s + 0.05);
    }
  }
  /** Little two- or three-note bird call (morning/noon ambience). */
  private bird(t: number) {
    const ctx = this.ctx!; const base = 2400 + Math.random() * 1400; const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(); o.type = "sine"; const s = t + i * 0.11;
      o.frequency.setValueAtTime(base * (1 + i * 0.12), s); o.frequency.exponentialRampToValueAtTime(base * (1.25 + i * 0.1), s + 0.07);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.025, s + 0.015); g.gain.linearRampToValueAtTime(0, s + 0.09);
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null; if (pan) pan.pan.value = Math.random() * 1.6 - 0.8;
      (pan ? o.connect(g).connect(pan) : o.connect(g)).connect(this.amb); o.start(s); o.stop(s + 0.1);
    }
  }
  /** Slow swell of wind through the trees (night ambience). */
  private gust(t: number) {
    const ctx = this.ctx!; const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 0.7; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(650, t + 1.8); f.frequency.linearRampToValueAtTime(280, t + 3.6);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 1.6); g.gain.linearRampToValueAtTime(0, t + 3.8);
    s.connect(f).connect(g).connect(this.amb); s.start(t, Math.random()); s.stop(t + 4);
  }
  private noiseBurst(dur: number, freq: number, gain: number, q = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); const t = ctx.currentTime;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur);
  }
  /** Footstep: left/right feet differ a little; stone paving is brighter and clickier than earth/grass. */
  step_(quiet: boolean, left = false, surface: "stone" | "earth" = "earth") {
    const f = (surface === "stone" ? 1500 : 750) * (left ? 0.9 : 1.08) * (0.94 + Math.random() * 0.12);
    this.noiseBurst(surface === "stone" ? 0.06 : 0.1, quiet ? f * 0.6 : f, (quiet ? 0.05 : 0.13) * (surface === "stone" ? 1.1 : 1), surface === "stone" ? 1.6 : 0.8);
    if (surface === "stone" && !quiet) this.tone(30 + Math.random() * 4, 0.05, "sine", 0.05);
  }
  /** Soft murmur when a character starts a line (pitch: kids high, elders low). Not speech, just a warm cue. */
  voice(pitch = 1) {
    const ctx = this.ctx; if (!ctx) return; const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(); o.type = "triangle"; const s = t + i * 0.07;
      o.frequency.setValueAtTime(this.hz(60 + [0, 4, 2][i]) * pitch, s);
      const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1200;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.035, s + 0.02); g.gain.exponentialRampToValueAtTime(0.001, s + 0.12);
      o.connect(f).connect(g).connect(this.sfx); o.start(s); o.stop(s + 0.14);
    }
  }
  // ---- v3.1 voiced dialogue: one recorded line at a time, music ducked while it plays ----
  private lineEl: HTMLAudioElement | null = null;
  /** Plays the recording of a dialogue line (rate < 1 deeper/slower for elders, > 1 brighter for kids). Needs unlock(). */
  speakLine(url: string, rate = 1) {
    this.stopLine();
    if (!this.ctx) return;
    const a = document.createElement("audio");
    a.src = url; a.crossOrigin = "anonymous"; a.preload = "auto";
    a.playbackRate = rate; (a as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = rate === 1;
    a.volume = Math.max(0, Math.min(1, this.vol.master));
    a.onended = () => { if (this.lineEl === a) this.stopLine(); };
    this.lineEl = a;
    this.duck(true);
    void a.play().catch(() => { if (this.lineEl === a) this.stopLine(); });
  }
  stopLine() {
    if (this.lineEl) { this.lineEl.onended = null; this.lineEl.pause(); this.lineEl.removeAttribute("src"); this.lineEl = null; }
    this.duck(false);
  }
  get lineSpeaking() { return !!this.lineEl && !this.lineEl.paused; }
  private duck(on: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.music.gain.cancelScheduledValues(t); this.music.gain.setTargetAtTime(this.vol.music * 0.35 * (on ? 0.35 : 1), t, 0.12);
    if (this.themeEl) this.themeEl.volume = Math.max(0, Math.min(1, this.vol.master * this.vol.music * (on ? 0.35 : 1)));
  }
  hover() { this.tone(88, 0.035, "sine", 0.025); }
  tone(m: number, dur = 0.25, type: OscillatorType = "sine", gain = 0.2) {
    const ctx = this.ctx; if (!ctx) return;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = this.hz(m);
    const g = ctx.createGain(); const t = ctx.currentTime;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + dur);
  }
  click() { this.tone(84, 0.06, "square", 0.04); }
  blip() { this.tone(76, 0.08, "triangle", 0.08); }
  chime() { [72, 76, 79, 84].forEach((n, i) => setTimeout(() => this.tone(n, 0.6, "sine", 0.12), i * 90)); }
  success() { [67, 71, 74, 79].forEach((n, i) => setTimeout(() => this.tone(n, 0.5, "triangle", 0.12), i * 110)); }
  soft() { this.tone(60, 0.4, "sine", 0.1); }
  heartbeat() { this.tone(40, 0.12, "sine", 0.35); setTimeout(() => this.tone(38, 0.14, "sine", 0.3), 160); }
  sand() { this.noiseBurst(0.18, 2600, 0.12, 0.6); }
  page() { this.noiseBurst(0.25, 3000, 0.06, 0.4); }
}
