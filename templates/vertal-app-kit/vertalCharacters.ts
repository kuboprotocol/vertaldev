// Vertal Dev · vertalCharacters (absorvido do Vertal Game Kit 4.0 "personagens vivos") — arquivo do Vertal, não edite.
// Dá vida a qualquer personagem de um app: 3D (three.js / R3F, qualquer esqueleto) ou avatar 2D / talking head (DOM/CSS).
//   - vida parada: respiração, troca de peso, piscar, olhar em volta, manias de vez em quando
//   - 14 emoções (calm, curious, tense, warm, sad, joy, surprised, cross, shy, laugh, proud, sulky, thinking, scared)
//   - gestos (nod, shake, tilt, point, shrug, hips, crossed, laugh, slump, surprised, think, clap, wave, hug, highfive, cheer, bow…)
//   - readLine(texto): a emoção e o gesto de uma fala (pt/en/es), para avatares que falam
// Tudo roda no aparelho (sem servidor, sem crédito). Nada de gesto agressivo: discussão = braços cruzados, virar de costas.

export type Emotion = "calm" | "curious" | "tense" | "warm" | "sad" | "joy" | "surprised" | "cross" | "shy" | "laugh" | "proud" | "sulky" | "thinking" | "scared";
export type Gesture = "nod" | "shake" | "tilt" | "point" | "shrug" | "hips" | "crossed" | "laugh" | "slump" | "surprised" | "think" | "clap" | "wave" | "hug" | "highfive" | "cheer" | "bow" | "lookaround" | "scratch" | "stretch" | "beat";
export type Joint = "head" | "neck" | "torso" | "hips" | "armL" | "armR" | "foreL" | "foreR";
type Rot = { rotation: { x: number; y: number; z: number } };
type V3 = [number, number, number];

/** Face targets: brow raise, inner-brow tilt (+ worried / - cross), smile (-1..1), mouth open, mouth width, eye openness. */
export const EMOTIONS: Record<Emotion, { brow: number; tilt: number; smile: number; open: number; wide: number; eye: number }> = {
  calm: { brow: 0, tilt: 0, smile: 0.3, open: 0, wide: 1, eye: 1 }, curious: { brow: 0.9, tilt: 0.15, smile: 0.1, open: 0.5, wide: 0.75, eye: 1.1 },
  tense: { brow: -0.5, tilt: 0.55, smile: -0.2, open: 0.2, wide: 0.85, eye: 1.05 }, warm: { brow: 0.25, tilt: 0.1, smile: 0.8, open: 0, wide: 1.1, eye: 0.9 },
  sad: { brow: -0.2, tilt: 0.9, smile: -0.7, open: 0, wide: 0.8, eye: 0.8 }, joy: { brow: 0.7, tilt: -0.05, smile: 1, open: 0.35, wide: 1.25, eye: 0.85 },
  surprised: { brow: 1.2, tilt: 0.1, smile: 0, open: 0.9, wide: 0.6, eye: 1.3 }, cross: { brow: -0.7, tilt: -0.6, smile: -0.45, open: 0, wide: 0.8, eye: 0.8 },
  shy: { brow: 0.2, tilt: 0.4, smile: 0.4, open: 0, wide: 0.8, eye: 0.7 }, laugh: { brow: 0.6, tilt: -0.1, smile: 1, open: 0.8, wide: 1.35, eye: 0.4 },
  proud: { brow: 0.2, tilt: -0.2, smile: 0.7, open: 0, wide: 1.1, eye: 0.85 }, sulky: { brow: -0.4, tilt: 0.5, smile: -0.6, open: 0, wide: 0.6, eye: 0.8 },
  thinking: { brow: 0.5, tilt: 0.3, smile: 0, open: 0, wide: 0.8, eye: 0.9 }, scared: { brow: 1, tilt: 0.8, smile: -0.4, open: 0.5, wide: 0.7, eye: 1.25 },
};
const S = Math.sin, bell = (k: number) => S(Math.min(1, Math.max(0, k)) * Math.PI);
/** Gesture offsets around the model's own pose (radians, right hand; mirrored for the left). x<0 raises an arm forward. */
export const GESTURES: Record<Gesture, { dur: number; f: (t: number, k: number) => Partial<Record<Joint, V3>> }> = {
  nod: { dur: 1, f: (t) => ({ head: [S(t * 10) * 0.16, 0, 0] }) },
  shake: { dur: 1.1, f: (t) => ({ head: [0.03, S(t * 9) * 0.3, 0] }) },
  tilt: { dur: 1.5, f: (_t, k) => ({ head: [-0.05 * bell(k), 0, 0.2 * bell(k)] }) },
  point: { dur: 1.7, f: () => ({ armR: [-1.3, 0, -0.1], foreR: [0.1, 0, 0], torso: [0, -0.12, 0] }) },
  shrug: { dur: 1.4, f: (_t, k) => ({ armL: [-0.2, 0, 0.4], armR: [-0.2, 0, -0.4], foreL: [-1.1, 0.5, 0], foreR: [-1.1, -0.5, 0], head: [0, 0, 0.16 * bell(k)] }) },
  hips: { dur: 2.6, f: () => ({ armL: [0.15, 0, 0.75], armR: [0.15, 0, -0.75], foreL: [-1.4, 0, 0], foreR: [-1.4, 0, 0] }) },
  crossed: { dur: 2.8, f: () => ({ armL: [-0.45, 0.5, 0.25], armR: [-0.45, -0.5, -0.25], foreL: [-1.6, 0, 0], foreR: [-1.6, 0, 0], head: [0.08, 0, 0] }) },
  laugh: { dur: 1.8, f: (t) => ({ torso: [-0.1 + S(t * 13) * 0.05, 0, 0], head: [-0.18 + S(t * 13) * 0.06, 0, 0], armL: [-0.4, 0, 0.2], armR: [-0.4, 0, -0.2], foreL: [-1.1, 0, 0], foreR: [-1.1, 0, 0] }) },
  slump: { dur: 2.6, f: () => ({ torso: [0.28, 0, 0], head: [0.3, 0, 0] }) },
  surprised: { dur: 1.3, f: () => ({ armL: [-0.7, 0, 0.5], armR: [-0.7, 0, -0.5], foreL: [-1.0, 0, 0], foreR: [-1.0, 0, 0], torso: [-0.12, 0, 0], head: [-0.1, 0, 0] }) },
  think: { dur: 2.2, f: () => ({ armR: [-0.5, 0, 0], foreR: [-2.0, 0, 0], head: [-0.12, 0, 0.14] }) },
  clap: { dur: 1.6, f: (t) => { const o = 0.5 + 0.5 * S(t * 14); return { armL: [-0.9, 0, 0.3 * o], armR: [-0.9, 0, -0.3 * o], foreL: [-0.9, 0, 0], foreR: [-0.9, 0, 0] }; } },
  wave: { dur: 1.9, f: (t) => ({ armR: [-0.3, 0, -1.5], foreR: [-1.1 + S(t * 9) * 0.3, 0, 0] }) },
  hug: { dur: 2.4, f: () => ({ armL: [-1.3, 0.45, 0.2], armR: [-1.3, -0.45, -0.2], foreL: [-0.6, 0, 0], foreR: [-0.6, 0, 0], torso: [0.1, 0, 0] }) },
  highfive: { dur: 1.2, f: () => ({ armR: [-2.6, 0, -0.2], foreR: [-0.2, 0, 0] }) },
  cheer: { dur: 1.6, f: () => ({ armL: [-2.5, 0, 0.35], armR: [-2.5, 0, -0.35] }) },
  bow: { dur: 1.6, f: (_t, k) => ({ torso: [0.3 * bell(k), 0, 0], head: [0.2 * bell(k), 0, 0] }) },
  lookaround: { dur: 3.2, f: (t, k) => ({ head: [-0.04, S(t * 1.9) * 0.6 * bell(k), 0] }) },
  scratch: { dur: 1.8, f: (t) => ({ armR: [-2.3, 0, -0.5], foreR: [-1.9 + S(t * 16) * 0.12, 0, 0], head: [0, 0, -0.1] }) },
  stretch: { dur: 2.2, f: () => ({ armL: [-2.7, 0, 0.25], armR: [-2.7, 0, -0.25], torso: [-0.12, 0, 0] }) },
  beat: { dur: 1.2, f: (t) => ({ armR: [-0.3, 0, -0.1], foreR: [-0.7 - 0.3 * (0.5 + 0.5 * S(t * 7)), -0.3, 0] }) },
};

/** The feeling of a line and the gesture that goes with it (pt / en / es). */
export function readLine(text: string, base: Emotion = "calm"): { emotion: Emotion; gesture?: Gesture } {
  const s = (text ?? "").trim(), low = s.toLowerCase();
  if (/\b(ha(ha)+|he(he)+|k{3,}|jaja)/i.test(s)) return { emotion: "laugh", gesture: "laugh" };
  if (/\?!|!\?|^(wow|whoa|uau|nossa|caramba|vaya|oh!)/i.test(s)) return { emotion: "surprised", gesture: "surprised" };
  if (/(i don't know|maybe|perhaps|não sei|talvez|sei lá|no sé|quizás)/i.test(low)) return { emotion: "thinking", gesture: "shrug" };
  if (/^(no|nope|never|não|nunca)(?![\p{L}])/iu.test(low)) return { emotion: base === "tense" ? "cross" : base, gesture: "shake" };
  if (/^(yes|yeah|ok|okay|sure|sim|claro|isso|sí|vale)(?![\p{L}])/iu.test(low)) return { emotion: base, gesture: "nod" };
  if (/(sorry|desculp|perdão|perdón|lo siento)/i.test(low)) return { emotion: "shy", gesture: "bow" };
  if (/(thank|obrigad|gracias)/i.test(low)) return { emotion: "warm", gesture: "nod" };
  if (/\b(look|olha|ali|mira)\b/i.test(low)) return { emotion: "curious", gesture: "point" };
  if (/(we did it|conseguimos|eba|oba|hooray|yay|lo logramos)/i.test(low)) return { emotion: "joy", gesture: "cheer" };
  if (s.endsWith("?")) return { emotion: "curious", gesture: "tilt" };
  if (base === "sad") return { emotion: "sad", gesture: "slump" };
  return { emotion: base, gesture: s.endsWith("!") ? "beat" : undefined };
}

const NAMES: Record<Joint, RegExp> = {
  head: /(^|[:_ ])head$/i, neck: /neck$/i, torso: /(spine2|spine_?0?2|chest|upperchest|spine1)$/i, hips: /(hips|pelvis)$/i,
  armL: /(left ?arm|upperarm_?l|arm_?l|l_?upperarm)$/i, armR: /(right ?arm|upperarm_?r|arm_?r|r_?upperarm)$/i,
  foreL: /(left ?fore ?arm|lowerarm_?l|forearm_?l|l_?forearm)$/i, foreR: /(right ?fore ?arm|lowerarm_?r|forearm_?r|r_?forearm)$/i,
};
/** Finds the usual bones in a loaded model (Mixamo, Ready Player Me, VRM-like, Unreal names). Pass the result to createCharacter. */
export function findBones(root: { traverse: (f: (o: { name: string } & Rot) => void) => void }): Partial<Record<Joint, Rot>> {
  const out: Partial<Record<Joint, Rot>> = {};
  root.traverse((o) => { for (const j of Object.keys(NAMES) as Joint[]) if (!out[j] && NAMES[j].test(o.name ?? "")) out[j] = o; });
  return out;
}

export interface Character {
  /** Call every frame (after your own animation mixer, if any). */
  update(dt: number, state?: { talking?: boolean; moving?: boolean }): void;
  gesture(g: Gesture): void;
  emotion(e: Emotion): void;
  /** Reads a line: sets the face + plays its gesture. Returns what it picked. */
  say(text: string): { emotion: Emotion; gesture?: Gesture };
  /** Current face values (0..1-ish) to drive blend shapes / a 2D face. */
  face(): { brow: number; tilt: number; smile: number; open: number; wide: number; eye: number; blink: number };
  /** Motion meter (rad/s): a character that never moves reads ~0. */
  energy(): number;
}
/** Fase 11 (Game Kit 4.2): the most a head may roll to one side (rad ≈ 4°). People keep their eyes level. */
export const HEAD_ROLL_MAX = 0.07;
/**
 * Keeps a head upright: the head's roll offset plus the body's (hips + torso + neck) is held within ±max, so a tilt /
 * shrug / scratch gesture or the idle weight shift never leaves a crooked head. Changes `off.head` in place.
 */
export function uprightOffsets(off: Partial<Record<Joint, V3>>, max = HEAD_ROLL_MAX): number {
  const body = (off.hips?.[2] ?? 0) + (off.torso?.[2] ?? 0) + (off.neck?.[2] ?? 0), h = off.head ?? [0, 0, 0];
  const total = Math.max(-max, Math.min(max, h[2] + body)); off.head = [h[0], h[1], total - body];
  return total;
}
/**
 * Fase 12 (Game Kit 4.3): pés plantados. Passada de uma caminhada em que o pé no chão fica parado: uma passada por meio
 * ciclo, do tamanho exato do que o corpo anda; a cadência sobe com a velocidade (crianças 1,7–4 passos/s, idosos 1,3–2,4).
 * `leg` = coxa + canela (m). Devolve a frequência (passos/s), o comprimento da passada e, para a fase q de UMA perna
 * (0..π apoio, π..2π balanço), o ângulo da coxa (rad, + para trás), o joelho (rad) e se o pé está no chão; `drop` é quanto
 * o quadril desce com as pernas abertas. Use as duas pernas com meia volta de diferença (q e q + π).
 */
export function plantedGait(speed: number, leg: number, opts: { elder?: boolean } = {}) {
  const old = !!opts.elder, cl = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
  const fMax = old ? 2.4 : 4, f0 = old ? cl(1.3 + 0.4 * speed, 1.3, 2.4) : cl(1.7 + 0.45 * speed, 1.7, 4);
  const f = Math.min(fMax, Math.max(f0, speed / (2 * leg * 0.7))), sl = speed < 0.05 ? 0 : Math.min(speed / f, 2 * leg * 0.7);
  const lift = Math.min(1, 0.35 + Math.min(speed / (old ? 1.4 : 3), 1.4)) * (old ? 0.8 : 1.1) * (speed < 0.05 ? 0 : 1);
  const legAt = (q: number) => {
    q = ((q % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const st = q < Math.PI, z = st ? sl / 2 - sl * (q / Math.PI) : -sl / 2 + sl * (1 - Math.cos(q - Math.PI)) / 2;
    const th = -Math.asin(cl(z / leg, -0.95, 0.95));
    return { thigh: th, knee: st ? 0 : Math.sin(q - Math.PI) * lift, planted: st, drop: st ? leg * (1 - Math.cos(th)) : 0 };
  };
  /** Phase advance per second (rad/s): add `dt * phaseRate` to the walk phase. */
  return { stepsPerSec: f, stepLen: sl, phaseRate: f * Math.PI, legAt };
}
/** Brings a rigged character to life: idle breathing / weight / glances, gestures, emotion faces. reduceMotion skips fidgets. */
export function createCharacter(bones: Partial<Record<Joint, Rot>>, opts: { reduceMotion?: boolean; elder?: boolean; /** max head roll (rad), default 0.07 ≈ 4° */ headRoll?: number } = {}): Character {
  const rest = new Map<Joint, V3>(); for (const [j, b] of Object.entries(bones) as [Joint, Rot][]) rest.set(j, [b.rotation.x, b.rotation.y, b.rotation.z]);
  let t = Math.random() * 10, g: { name: Gesture; t: number; w: number } | null = null, fid = 4 + Math.random() * 6, blinkT = 2, mood: Emotion = "calm", en = 0;
  const f = { ...EMOTIONS.calm };
  const mirror = (v: V3): V3 => [v[0], -v[1], -v[2]];
  return {
    gesture(n) { if (GESTURES[n]) g = { name: n, t: 0, w: 0 }; },
    emotion(e) { if (EMOTIONS[e]) mood = e; },
    say(text) { const r = readLine(text, mood); mood = r.emotion; if (r.gesture) g = { name: r.gesture, t: 0, w: 0 }; return r; },
    face() { return { ...f, blink: blinkT < 0.12 ? 0.1 : 1 }; },
    energy() { return en; },
    update(dt, st = {}) {
      t += dt; blinkT -= dt; if (blinkT < 0) blinkT = 2.4 + Math.random() * 3.5;
      const tg = EMOTIONS[mood], k = 1 - Math.exp(-7 * dt); for (const key of Object.keys(f) as (keyof typeof f)[]) f[key] += (tg[key] - f[key]) * k;
      if (!g && !st.talking && !opts.reduceMotion) { fid -= dt; if (fid < 0) { fid = 5 + Math.random() * 7; g = { name: (["lookaround", "scratch", "stretch", "lookaround"] as Gesture[])[Math.floor(Math.random() * 4)], t: 0, w: 0 }; } }
      if (!g && st.talking && Math.random() < dt * 0.5) g = { name: Math.random() < 0.7 ? "beat" : "nod", t: 0, w: 0 };
      const off: Partial<Record<Joint, V3>> = {};
      const add = (j: Joint, v: V3, w = 1) => { const o = off[j] ?? [0, 0, 0]; off[j] = [o[0] + v[0] * w, o[1] + v[1] * w, o[2] + v[2] * w]; };
      // idle life: breathing, weight shift, a slow glance
      const sway = S(t * 0.55), br = S(t * 1.6);
      add("torso", [br * 0.02, 0, -sway * 0.03]); add("hips", [0, 0, sway * 0.04]); add("head", [S(t * 1.6 + 0.6) * 0.012, S(t * 0.23) > 0.75 ? 0.35 : 0, 0]);
      add("armL", [0, 0, S(t * 1.1) * 0.025]); add("armR", [0, 0, -S(t * 1.1 + 1) * 0.025]);
      if (st.talking) add("head", [Math.abs(S(t * 4.3)) * 0.035, S(t * 2) * 0.05, 0]);
      if (g) {
        const d = GESTURES[g.name]; g.t += dt * (opts.elder ? 0.8 : 1); const kk = g.t / d.dur; const want = kk < 0.78 ? 1 : 0;
        g.w += (want - g.w) * (1 - Math.exp(-(want ? 9 : 7) * dt));
        for (const [j, v] of Object.entries(d.f(g.t, Math.min(1, kk))) as [Joint, V3][]) add(j, v, g.w);
        if (kk >= 1 && g.w < 0.04) g = null;
      }
      // fase 11 (Game Kit 4.2): cabeça sempre reta — o giro lateral da cabeça (roll) somado ao do corpo fica em ±4°
      uprightOffsets(off, opts.headRoll);
      let move = 0;
      for (const [j, b] of Object.entries(bones) as [Joint, Rot][]) {
        const r = rest.get(j)!, o = off[j] ?? [0, 0, 0], left = j.endsWith("L"), v = left ? mirror(o) : o;
        const nx = r[0] + v[0], ny = r[1] + v[1], nz = r[2] + v[2];
        move += Math.abs(nx - b.rotation.x) + Math.abs(ny - b.rotation.y) + Math.abs(nz - b.rotation.z);
        b.rotation.x = nx; b.rotation.y = ny; b.rotation.z = nz;
      }
      if (dt > 0) en += (move / dt - en) * Math.min(1, dt / 1.5);
    },
  };
}

/**
 * Talking head / 2D avatar: writes CSS variables on an element every frame so a DOM/SVG face moves (brows, eyes, mouth,
 * head tilt and nod): --vc-brow (px), --vc-brow-tilt (deg), --vc-eye (scaleY), --vc-mouth-open (scaleY), --vc-mouth-wide (scaleX),
 * --vc-smile (-1..1), --vc-head-tilt (deg), --vc-head-nod (px). Returns { say(text), emotion(e), talking(on), stop() }.
 */
export function startTalkingHead(el: HTMLElement, opts: { reduceMotion?: boolean } = {}) {
  const c = createCharacter({}, opts); let talking = false, raf = 0, last = performance.now(), t = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt; c.update(dt, { talking });
    const f = c.face(), mouth = talking ? 0.35 + Math.abs(S(t * 13)) * 0.65 : f.open;
    const css: Record<string, string> = {
      "--vc-brow": `${(-f.brow * 4).toFixed(2)}px`, "--vc-brow-tilt": `${(f.tilt * 12).toFixed(2)}deg`, "--vc-eye": (f.eye * f.blink).toFixed(3),
      "--vc-mouth-open": (0.15 + mouth).toFixed(3), "--vc-mouth-wide": f.wide.toFixed(3), "--vc-smile": f.smile.toFixed(3),
      "--vc-head-tilt": `${opts.reduceMotion ? 0 : (S(t * 0.7) * 2 + f.tilt * 3).toFixed(2)}deg`, "--vc-head-nod": `${opts.reduceMotion ? 0 : (talking ? Math.abs(S(t * 4.3)) * 3 : S(t * 1.6) * 0.8).toFixed(2)}px`,
    };
    for (const [k, v] of Object.entries(css)) el.style.setProperty(k, v);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return { say: (text: string) => c.say(text), emotion: (e: Emotion) => c.emotion(e), talking: (on: boolean) => { talking = on; }, stop: () => cancelAnimationFrame(raf) };
}
