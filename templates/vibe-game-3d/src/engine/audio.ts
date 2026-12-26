// Vertal Game Kit 3D · procedural audio (engine file, do not edit).
// Everything is synthesised with WebAudio: no sound files, nothing to license.
import type { Mood, TimeOfDay, Weather } from "./types";

export type Surface = "stone" | "earth" | "grass";
export type Bed = "street" | "park" | "market" | "quiet";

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
    // v3.6 music stems (adaptive): lead, bass and percussion each on their own gain, mixed by the scene's intensity
    for (const k of ["lead", "bass", "perc"] as const) { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.music); this.stems[k] = g; }
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.connect(this.master);
    // v3.5 room echo (a short generated impulse): voices and steps send a little to it, more indoors
    try {
      this.verb = ctx.createConvolver(); const n = Math.floor(ctx.sampleRate * 0.9); const ir = ctx.createBuffer(2, n, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
      this.verb.buffer = ir; this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.08; this.verbIn.connect(this.verb).connect(this.master);
      this.sfx.connect(this.verbIn);
    } catch { this.verb = null; }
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
  // ---- v3.6 adaptive music: intensity 0 (calm, under voices) .. 1 (chase/sneak); each stem fades in at its threshold ----
  private stems: Partial<Record<"lead" | "bass" | "perc", GainNode>> = {};
  private intensity = 0.45;
  /** Scene intensity (0..1): the game sets it from the chapter mood, dialogue, sneaking and minigames. */
  setIntensity(v: number) { this.intensity = Math.max(0, Math.min(1, v)); }
  get musicIntensity() { return this.intensity; }
  private mixStems() {
    const ctx = this.ctx; if (!ctx) return;
    const x = this.intensity, t = ctx.currentTime;
    const want = { lead: Math.min(1, Math.max(0, (x - 0.2) / 0.25)), bass: Math.min(1, Math.max(0, (x - 0.5) / 0.2)), perc: Math.min(1, Math.max(0, (x - 0.7) / 0.2)) };
    for (const k of ["lead", "bass", "perc"] as const) this.stems[k]?.gain.setTargetAtTime(want[k], t, 1.2);
  }
  // ---- v3.5 ambience beds, weather, room echo, 3D voices ----
  private verb: ConvolverNode | null = null;
  private verbIn: GainNode | null = null;
  private bed: Bed = "quiet";
  private bedSrc: AudioBufferSourceNode | null = null;
  private bedGain: GainNode | null = null;
  private rainSrc: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private time: TimeOfDay = "dusk";
  /** Indoors (a zone with indoor: true): more echo on voices and steps. */
  setIndoor(on: boolean) { if (this.ctx && this.verbIn) this.verbIn.gain.setTargetAtTime(on ? 0.34 : 0.08, this.ctx.currentTime, 0.3); }
  /** Ambience bed for the place: street (distant traffic hum + voices), market (busy murmur), park (more birds), quiet. */
  setBed(b: Bed) {
    if (!this.ctx || b === this.bed && this.bedSrc) return;
    this.bed = b; const ctx = this.ctx; const t = ctx.currentTime;
    if (this.bedGain && this.bedSrc) { const old = this.bedSrc; this.bedGain.gain.setTargetAtTime(0, t, 0.6); setTimeout(() => { try { old.stop(); } catch { /* stopped */ } }, 2500); }
    this.bedSrc = null; this.bedGain = null;
    if (b === "quiet" || b === "park") { this.birdsBoost = b === "park" ? 1.6 : 1; return; }
    this.birdsBoost = 1;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = b === "market" ? 520 : 180; f.Q.value = b === "market" ? 0.9 : 0.6;
    const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(b === "market" ? 0.11 : 0.07, t, 1.2);
    // slow swell, like voices and cars far away
    const lfo = ctx.createOscillator(); lfo.frequency.value = b === "market" ? 0.35 : 0.08; const lg = ctx.createGain(); lg.gain.value = b === "market" ? 0.03 : 0.025; lfo.connect(lg).connect(g.gain); lfo.start();
    src.connect(f).connect(g).connect(this.amb); src.start(t, Math.random()); this.bedSrc = src; this.bedGain = g;
  }
  private birdsBoost = 1;
  setWeather(w: Weather) {
    if (!this.ctx) { this.pendingWeather = w; return; }
    const ctx = this.ctx, t = ctx.currentTime;
    if (w === "rain" && !this.rainSrc) {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 900;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 7000;
      const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(0.16, t, 1);
      src.connect(hp).connect(lp).connect(g).connect(this.amb); src.start(); this.rainSrc = src; this.rainGain = g;
    } else if (w !== "rain" && this.rainSrc) {
      const s = this.rainSrc; this.rainGain!.gain.setTargetAtTime(0, t, 0.5); setTimeout(() => { try { s.stop(); } catch { /* stopped */ } }, 2500); this.rainSrc = null; this.rainGain = null;
    }
    this.raining = w === "rain";
  }
  private pendingWeather: Weather | null = null;
  private raining = false;
  /** Where the ears are (the camera) — for positional voices. */
  setListener(x: number, y: number, z: number, fx: number, fy: number, fz: number) {
    const l = this.ctx?.listener; if (!l) return;
    if (l.positionX) { l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z; l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; }
    else { (l as AudioListener & { setPosition(a: number, b: number, c: number): void }).setPosition(x, y, z); (l as AudioListener & { setOrientation(a: number, b: number, c: number, d: number, e: number, f: number): void }).setOrientation(fx, fy, fz, 0, 1, 0); }
  }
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
    this.time = t;
    if (this.pendingWeather) { const w = this.pendingWeather; this.pendingWeather = null; this.setWeather(w); }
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
      // v3.6 stems: bass on the strong beats, soft percussion (heartbeat when tense, light shaker otherwise)
      if (this.stems.bass && this.step % 4 === 0) this.bassNote(root - 24 + scale[(this.step / 4) % 2 === 1 ? 2 : 0], this.nextNote, beat * 3.5);
      if (this.stems.perc && this.step % 2 === 0) this.percHit(this.nextNote, this.mood === "tense" ? "heart" : "shaker", this.step % 4 === 0);
      if (this.crickets && !this.raining && Math.random() < 0.18) this.cricket(this.nextNote);
      if (this.birds && !this.raining && Math.random() < 0.09 * this.birds * this.birdsBoost) this.bird(this.nextNote);
      if (this.wind && Math.random() < 0.02 * this.wind) this.gust(this.nextNote);
      this.nextNote += beat;
      this.step++;
    }
    this.mixStems();
  }
  private bassNote(m: number, t: number, dur: number) {
    const ctx = this.ctx!, out = this.stems.bass!;
    const o = ctx.createOscillator(); o.type = "sine"; o.frequency.value = this.hz(m);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  private percHit(t: number, kind: "heart" | "shaker", strong: boolean) {
    const ctx = this.ctx!, out = this.stems.perc!;
    if (kind === "heart") {
      for (const [dt, v] of [[0, strong ? 0.22 : 0.12], [0.16, strong ? 0.14 : 0.07]] as const) {
        const o = ctx.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(70, t + dt); o.frequency.exponentialRampToValueAtTime(42, t + dt + 0.12);
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t + dt); g.gain.linearRampToValueAtTime(v, t + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.18);
        o.connect(g).connect(out); o.start(t + dt); o.stop(t + dt + 0.2);
      }
      return;
    }
    const len = Math.floor(ctx.sampleRate * 0.06), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 5200;
    const g = ctx.createGain(); g.gain.value = strong ? 0.06 : 0.035;
    src.connect(f).connect(g).connect(out); src.start(t);
  }
  private hz(m: number) { return 440 * Math.pow(2, (m - 69) / 12); }
  private pluck(m: number, t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = "triangle"; o.frequency.value = this.hz(m);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    o.connect(g).connect(this.stems.lead ?? this.music); o.start(t); o.stop(t + 1.7);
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
  /** Footstep: left/right feet differ a little; stone paving is brighter and clickier than earth; grass is a soft swish. */
  step_(quiet: boolean, left = false, surface: Surface = "earth") {
    if (surface === "grass") { const f = 3200 * (left ? 0.9 : 1.1) * (0.9 + Math.random() * 0.2); this.noiseBurst(0.13, quiet ? f * 0.7 : f, (quiet ? 0.03 : 0.07) * (this.raining ? 1.4 : 1), 0.5); return; }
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
  // v3.5: decoded recordings, played through a 3D panner at the speaker's head (falls back to a plain <audio> element)
  private bufs = new Map<string, Promise<AudioBuffer | null>>();
  private lineSrc: AudioBufferSourceNode | null = null;
  private lineTok = 0;
  /** Fetches and decodes a recording ahead of time (next lines), so playback starts at once. */
  preload(url: string) {
    if (!this.ctx || this.bufs.has(url)) return this.bufs.get(url);
    const ctx = this.ctx;
    const p = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => ctx.decodeAudioData(b)).catch(() => null);
    this.bufs.set(url, p); return p;
  }
  /** Plays a line at a place in the world (x, y, z = the speaker's head); null position = centred (narrator). */
  speakAt(url: string, rate: number, at: { x: number; y: number; z: number } | null) {
    this.stopLine();
    if (!this.ctx) return;
    const ctx = this.ctx, tok = ++this.lineTok;
    this.duck(true); this.lineEl = null;
    void this.preload(url)!.then((buf) => {
      if (tok !== this.lineTok) return;
      if (!buf) { this.speakLine(url, rate); return; }
      const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
      const g = ctx.createGain(); g.gain.value = 1.15;
      let out: AudioNode = g;
      if (at) {
        const pn = ctx.createPanner(); pn.panningModel = "HRTF"; pn.distanceModel = "inverse"; pn.refDistance = 2.2; pn.rolloffFactor = 0.5; pn.maxDistance = 40;
        if (pn.positionX) { pn.positionX.value = at.x; pn.positionY.value = at.y; pn.positionZ.value = at.z; } else (pn as PannerNode & { setPosition(a: number, b: number, c: number): void }).setPosition(at.x, at.y, at.z);
        g.connect(pn); out = pn;
      }
      src.connect(g); out.connect(this.master); if (this.verbIn) out.connect(this.verbIn);
      // v3.6 lip-sync: the mouth follows the loudness and brightness of the recording
      if (!this.lipAn) { this.lipAn = ctx.createAnalyser(); this.lipAn.fftSize = 512; this.lipAn.smoothingTimeConstant = 0.55; this.lipBuf = byteBuf(this.lipAn.frequencyBinCount); }
      g.connect(this.lipAn);
      src.onended = () => { if (this.lineSrc === src) { this.lineSrc = null; this.duck(false); } };
      this.lineSrc = src; src.start();
    });
  }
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
    this.lineTok++;
    if (this.lineSrc) { const s = this.lineSrc; this.lineSrc = null; s.onended = null; try { s.stop(); } catch { /* not started */ } }
    if (this.lineEl) { this.lineEl.onended = null; this.lineEl.pause(); this.lineEl.removeAttribute("src"); this.lineEl = null; }
    this.duck(false);
  }
  private lipAn: AnalyserNode | null = null;
  private lipBuf: ReturnType<typeof byteBuf> | null = null;
  /**
   * v3.6 visemes from the voice clip: open = loudness of the speech band (0..1), wide = how bright the sound is
   * (≈ "ee" wide vs "oo" round, 0.75..1.3). null when no recording is playing (the mouth then uses the text rhythm).
   */
  lip(): { open: number; wide: number } | null {
    if (!this.lineSrc || !this.lipAn || !this.lipBuf || !this.ctx) return null;
    this.lipAn.getByteFrequencyData(this.lipBuf);
    const hz = this.ctx.sampleRate / 2 / this.lipBuf.length;
    let lo = 0, hi = 0;
    for (let i = 1; i < this.lipBuf.length; i++) { const f = i * hz, v = this.lipBuf[i] / 255; if (f >= 120 && f < 1000) lo += v; else if (f >= 1000 && f < 4000) hi += v; }
    const nLo = Math.max(1, Math.floor((1000 - 120) / hz)), nHi = Math.max(1, Math.floor(3000 / hz));
    const open = Math.min(1, Math.max(0, (lo / nLo - 0.18) * 2.4));
    const wide = 0.75 + Math.min(0.55, (hi / nHi) / Math.max(0.05, lo / nLo) * 0.9);
    return { open, wide };
  }
  get lineSpeaking() { return !!this.lineSrc || (!!this.lineEl && !this.lineEl.paused); }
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
/** A byte buffer typed the way every TypeScript version's DOM lib accepts for AnalyserNode reads. */
function byteBuf(n: number) { return new Uint8Array(new ArrayBuffer(n)); }
