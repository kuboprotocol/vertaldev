// Vertal Game Kit 3D · living characters (engine file, do not edit).
// v4.0: everyone on screen is alive. Body gestures (nod, shrug, point, hands on hips, crossed arms, laugh, sad slump,
// surprise, hug, high-five, gentle "leave me be"…), emotion faces driven by the line being said (data tag or read from
// the text), listeners that react, idle fidgets (look around, scratch the head, hoist the sack, stretch), a greeting when
// the player walks up, and a motion meter the self-test uses to catch frozen characters.
// Gestures blend smoothly over the procedural storybook rig; the rig keeps breathing/blinking underneath.
import * as THREE from "three";
import type { Rig } from "./characters";
import type { Emotion, Gesture, Mood } from "./types";

type J = "armL" | "armR" | "foreL" | "foreR" | "torso" | "head" | "neck" | "hips" | "legL" | "legR" | "shinL" | "shinR";
type V3 = [number, number, number];
interface GPose { set?: Partial<Record<J, V3>>; add?: Partial<Record<J, V3>>; lift?: number; turn?: number; eye?: number }
interface GDef { dur: number; loop?: boolean; hands?: 0 | 1 | 2; f: (t: number, k: number) => GPose }

const S = Math.sin, PI = Math.PI;
const bell = (k: number) => S(Math.min(1, Math.max(0, k)) * PI);
/** Right-handed gesture poses (the engine mirrors them for the left hand). x<0 raises an arm forward, z<0 opens the right arm sideways. */
export const GESTURES: Record<Gesture, GDef> = {
  nod: { dur: 1.0, hands: 0, f: (t) => ({ add: { head: [S(t * 10) * 0.16, 0, 0] } }) },
  shake: { dur: 1.1, hands: 0, f: (t) => ({ add: { head: [0.03, S(t * 9) * 0.3, 0] } }) },
  tilt: { dur: 1.5, hands: 0, f: (_t, k) => ({ add: { head: [-0.05 * bell(k), 0, 0.2 * bell(k)] } }) },
  point: { dur: 1.7, hands: 1, f: () => ({ set: { armR: [-1.4, 0, -0.2], foreR: [-0.15, 0, 0] }, add: { torso: [0, -0.12, 0], head: [-0.04, 0, 0] } }) },
  shrug: { dur: 1.4, hands: 2, f: (_t, k) => ({ set: { armL: [-0.25, 0, 0.45], armR: [-0.25, 0, -0.45], foreL: [-1.35, 0.5, 0], foreR: [-1.35, -0.5, 0] }, add: { head: [0, 0, 0.16 * bell(k)] }, lift: 0.012 * bell(k) }) },
  hips: { dur: 2.6, hands: 2, f: () => ({ set: { armL: [0.15, 0, 0.8], armR: [0.15, 0, -0.8], foreL: [-1.7, 0, 0], foreR: [-1.7, 0, 0] }, add: { torso: [-0.05, 0, 0] } }) },
  crossed: { dur: 2.8, hands: 2, f: () => ({ set: { armL: [-0.5, 0.5, 0.3], armR: [-0.5, -0.5, -0.3], foreL: [-1.9, 0, 0], foreR: [-1.9, 0, 0] }, add: { head: [0.08, 0, 0], torso: [-0.05, 0, 0] } }) },
  laugh: { dur: 1.8, hands: 2, f: (t) => ({ set: { armL: [-0.5, 0, 0.25], armR: [-0.5, 0, -0.25], foreL: [-1.4, 0, 0], foreR: [-1.4, 0, 0] }, add: { torso: [-0.1 + S(t * 13) * 0.05, 0, 0], head: [-0.18 + S(t * 13) * 0.06, 0, 0] }, eye: 0.45 }) },
  slump: { dur: 2.6, hands: 2, f: () => ({ set: { armL: [0.05, 0, 0.04], armR: [0.05, 0, -0.04], foreL: [-0.1, 0, 0], foreR: [-0.1, 0, 0] }, add: { torso: [0.28, 0, 0], head: [0.3, 0, 0] }, lift: -0.02 }) },
  surprised: { dur: 1.3, hands: 2, f: () => ({ set: { armL: [-0.8, 0, 0.55], armR: [-0.8, 0, -0.55], foreL: [-1.3, 0, 0], foreR: [-1.3, 0, 0] }, add: { torso: [-0.12, 0, 0], head: [-0.1, 0, 0] }, lift: 0.01, eye: 1.3 }) },
  think: { dur: 2.2, hands: 1, f: () => ({ set: { armR: [-0.55, 0, -0.05], foreR: [-2.3, 0, 0] }, add: { head: [-0.12, 0, 0.14] } }) },
  clap: { dur: 1.6, hands: 2, f: (t) => { const o = 0.5 + 0.5 * S(t * 14); return { set: { armL: [-1.0, 0, 0.05 + 0.3 * o], armR: [-1.0, 0, -0.05 - 0.3 * o], foreL: [-1.0, 0, 0], foreR: [-1.0, 0, 0] } }; } },
  wave: { dur: 1.9, hands: 1, f: (t) => ({ set: { armR: [-0.35, 0, -1.6], foreR: [-1.3 + S(t * 9) * 0.3, 0, 0] } }) },
  hug: { dur: 2.4, hands: 2, f: () => ({ set: { armL: [-1.35, 0.45, 0.2], armR: [-1.35, -0.45, -0.2], foreL: [-0.7, 0, 0], foreR: [-0.7, 0, 0] }, add: { torso: [0.1, 0, 0] } }) },
  highfive: { dur: 1.2, hands: 1, f: () => ({ set: { armR: [-2.7, 0, -0.2], foreR: [-0.2, 0, 0] }, lift: 0.01 }) },
  pushaway: { dur: 1.7, hands: 1, f: () => ({ set: { armR: [-1.2, 0, -0.15], foreR: [-0.35, 0, 0] }, add: { head: [0.05, 0.45, 0] }, turn: 0.35 }) },
  turnaway: { dur: 3.0, hands: 2, f: () => ({ set: { armL: [-0.5, 0.5, 0.3], armR: [-0.5, -0.5, -0.3], foreL: [-1.9, 0, 0], foreR: [-1.9, 0, 0] }, add: { head: [0.15, 0, 0] }, turn: 0.9 }) },
  jump: { dur: 1.4, hands: 2, f: (t) => { const s = Math.abs(S(t * PI * 2.2)); return { set: { armL: [-2.4, 0, 0.3], armR: [-2.4, 0, -0.3], foreL: [-0.3, 0, 0], foreR: [-0.3, 0, 0] }, add: { legL: [-0.3 * s, 0, 0], legR: [-0.3 * s, 0, 0], shinL: [0.6 * s, 0, 0], shinR: [0.6 * s, 0, 0] }, lift: s * 0.16 }; } },
  cheer: { dur: 1.6, hands: 2, f: (t) => ({ set: { armL: [-2.6, 0, 0.35], armR: [-2.6, 0, -0.35], foreL: [-0.3, 0, 0], foreR: [-0.3, 0, 0] }, lift: Math.abs(S(t * 8)) * 0.02 }) },
  scratch: { dur: 1.8, hands: 1, f: (t) => ({ set: { armR: [-2.4, 0, -0.55], foreR: [-2.1 + S(t * 16) * 0.12, 0, 0] }, add: { head: [0, 0, -0.1] } }) },
  lookaround: { dur: 3.2, hands: 0, f: (t, k) => ({ add: { head: [-0.04, S(t * 1.9) * 0.6 * bell(k), 0] } }) },
  stretch: { dur: 2.2, hands: 2, f: () => ({ set: { armL: [-2.8, 0, 0.25], armR: [-2.8, 0, -0.25], foreL: [-0.1, 0, 0], foreR: [-0.1, 0, 0] }, add: { torso: [-0.12, 0, 0] }, lift: 0.01 }) },
  hoist: { dur: 1.4, hands: 0, f: (_t, k) => ({ add: { torso: [0.08 * bell(k), 0, 0], hips: [0, 0, 0.05 * bell(k)] }, lift: 0.025 * bell(k * 2) }) },
  beat: { dur: 1.2, hands: 1, f: (t) => ({ set: { armR: [-0.35, 0, -0.12], foreR: [-0.9 - 0.35 * (0.5 + 0.5 * S(t * 7)), -0.3, 0] } }) },
  cover: { dur: 3.0, hands: 2, f: () => ({ set: { armL: [-1.6, 0.6, 0.25], armR: [-1.6, -0.6, -0.25], foreL: [-1.9, 0, 0], foreR: [-1.9, 0, 0] }, add: { head: [0.12, 0, 0] } }) },
  kick: { dur: 0.8, hands: 0, f: (_t, k) => ({ add: { legR: [-0.9 * bell(k), 0, 0], shinR: [0.3 * bell(k), 0, 0], torso: [-0.05, 0, 0] } }) },
  throw: { dur: 0.9, hands: 1, f: (_t, k) => ({ set: { armR: [-2.2 + k * 1.6, 0, -0.2], foreR: [-0.4, 0, 0] } }) },
  catch: { dur: 0.9, hands: 2, f: () => ({ set: { armL: [-1.2, 0.3, 0.15], armR: [-1.2, -0.3, -0.15], foreL: [-0.6, 0, 0], foreR: [-0.6, 0, 0] } }) },
  /** v4.1: turning your own jump rope (wrists circle by the hips); the hop itself comes from the rope (play.ts), in time with it. */
  jumprope: { dur: 4, loop: true, hands: 2, f: (t) => ({ set: { armL: [-0.25, 0, 0.42], armR: [-0.25, 0, -0.42], foreL: [-0.75 + Math.cos(t * 5.2) * 0.3, 0, 0], foreR: [-0.75 + Math.cos(t * 5.2) * 0.3, 0, 0] } }) },
  /** v4.1: turning one end of a real jump rope (forearm circles, the hand stays near the hip). */
  turnrope: { dur: 1.2, loop: true, hands: 1, f: (t) => ({ set: { armR: [-0.55 + S(t * 5.2) * 0.22, 0, -0.32 + Math.cos(t * 5.2) * 0.18], foreR: [-0.7 + Math.cos(t * 5.2) * 0.25, 0, 0] } }) },
  /** v4.1: clapping game with a partner (own clap, then both palms forward to meet theirs). */
  pat: { dur: 1.6, loop: true, hands: 2, f: (t) => { const k = (t * 2.5) % 2 < 1; return { set: { armL: [k ? -0.9 : -1.25, 0, k ? 0.12 : 0.28], armR: [k ? -0.9 : -1.25, 0, k ? -0.12 : -0.28], foreL: [k ? -1.1 : -0.55, 0, 0], foreR: [k ? -1.1 : -0.55, 0, 0] } }; } },
  // v4.2: a gentle two-hand push of a swing seat (arms reach forward at waist height and come back; never at a person)
  push: { dur: 1.1, hands: 2, f: (_t, k) => ({ set: { armL: [-1.25 - bell(k) * 0.25, 0.2, 0.12], armR: [-1.25 - bell(k) * 0.25, -0.2, -0.12], foreL: [-0.35 + bell(k) * 0.25, 0, 0], foreR: [-0.35 + bell(k) * 0.25, 0, 0] }, add: { torso: [0.12 * bell(k), 0, 0] } }) },
  bow: { dur: 1.6, hands: 0, f: (_t, k) => ({ add: { torso: [0.3 * bell(k), 0, 0], head: [0.2 * bell(k), 0, 0] } }) },
};
export const GESTURE_NAMES = Object.keys(GESTURES) as Gesture[];

/** Face targets per emotion: brow raise, inner-brow tilt (+ worried, - cross), smile (-1..1), mouth open, mouth width, eye openness. */
export const EMOTION_FACES: Record<Emotion, { up: number; tilt: number; smile: number; open: number; wide: number; eye: number }> = {
  calm: { up: 0, tilt: 0, smile: 0.3, open: 0, wide: 1, eye: 1 },
  curious: { up: 0.9, tilt: 0.15, smile: 0.1, open: 0.5, wide: 0.75, eye: 1.1 },
  tense: { up: -0.5, tilt: 0.55, smile: -0.2, open: 0.2, wide: 0.85, eye: 1.05 },
  warm: { up: 0.25, tilt: 0.1, smile: 0.8, open: 0, wide: 1.1, eye: 0.9 },
  sad: { up: -0.2, tilt: 0.9, smile: -0.7, open: 0, wide: 0.8, eye: 0.8 },
  joy: { up: 0.7, tilt: -0.05, smile: 1, open: 0.35, wide: 1.25, eye: 0.85 },
  surprised: { up: 1.2, tilt: 0.1, smile: 0, open: 0.9, wide: 0.6, eye: 1.3 },
  cross: { up: -0.7, tilt: -0.6, smile: -0.45, open: 0, wide: 0.8, eye: 0.8 },
  shy: { up: 0.2, tilt: 0.4, smile: 0.4, open: 0, wide: 0.8, eye: 0.7 },
  laugh: { up: 0.6, tilt: -0.1, smile: 1, open: 0.8, wide: 1.35, eye: 0.4 },
  proud: { up: 0.2, tilt: -0.2, smile: 0.7, open: 0, wide: 1.1, eye: 0.85 },
  sulky: { up: -0.4, tilt: 0.5, smile: -0.6, open: 0, wide: 0.6, eye: 0.8 },
  thinking: { up: 0.5, tilt: 0.3, smile: 0, open: 0, wide: 0.8, eye: 0.9 },
  scared: { up: 1, tilt: 0.8, smile: -0.4, open: 0.5, wide: 0.7, eye: 1.25 },
};
export const EMOTION_NAMES = Object.keys(EMOTION_FACES) as Emotion[];

export interface Life {
  g: { name: Gesture; t: number; dur: number; left: boolean; w: number } | null;
  q: Array<{ name: Gesture; at: number }>;
  fidget: number;
  beatT: number;
  greeted: boolean;
  /** motion meter: joint + root change per second (rad or m), averaged; seconds without motion while visible */
  energy: number; still: number; prev: number[] | null;
}
export function lifeOf(r: Rig): Life {
  return (r.life ??= { g: null, q: [], fidget: 4 + Math.random() * 6, beatT: 1 + Math.random(), greeted: false, energy: 0, still: 0, prev: null });
}

/** Queue a gesture (delay in seconds). A gesture already playing finishes first unless `now`. */
export function gesture(r: Rig, name: Gesture | undefined, delay = 0, now = false) {
  if (!name || !GESTURES[name]) return;
  const L = lifeOf(r);
  if (now) { L.q.length = 0; L.g = null; }
  if (L.q.length < 3) L.q.push({ name, at: delay });
}
/** v4.0.1: end what the hands are doing (a fidget) with a quick blend out — a speaker starting a line never talks behind a raised arm. */
export function settle(r: Rig) { const L = r.life; if (!L) return; L.q.length = 0; if (L.g) L.g.t = Math.max(L.g.t, L.g.dur * 0.8); L.fidget = Math.max(L.fidget, 6); }
export function busy(r: Rig) { const L = r.life; return !!(L && (L.g || L.q.length)); }

/** What a line feels like and the gesture that goes with it: the data tags win, else read from the words and the mood. */
export function readLine(text: string, mood?: Mood, emotion?: Emotion, tag?: Gesture): { emotion: Emotion; gesture?: Gesture } {
  const s = (text ?? "").trim(), low = s.toLowerCase();
  let e: Emotion = emotion ?? mood ?? "calm", g: Gesture | undefined = tag;
  const pick = (em: Emotion, ge?: Gesture) => { if (!emotion) e = em; if (!tag && ge) g = ge; };
  if (/\b(ha(ha)+|he(he)+|hi(hi)+|k{3,})\b/i.test(s)) pick("laugh", "laugh");
  else if (/\?!|!\?|^(wow|whoa|uau|nossa|caramba|oh!|what!|ei!|hey!)/i.test(s)) pick("surprised", "surprised");
  else if (/(i don't know|i dunno|maybe|perhaps|who knows|não sei|talvez|sei lá)/i.test(low)) pick("thinking", "shrug");
  else if (/^(no|nope|never|não|nunca|no way)(?![\p{L}])/iu.test(low)) pick(mood === "tense" ? "cross" : e, "shake");
  else if (/^(yes|yeah|yep|okay|ok|sure|right|alright|sim|tá|certo|claro|isso)(?![\p{L}])/iu.test(low)) pick(e, "nod");
  else if (/(sorry|i'm sorry|forgive|desculp|perdão)/i.test(low)) pick(mood === "sad" ? "sad" : "shy", "bow");
  else if (/\b(look|over there|see that|that one|there he|there she|olha|ali|lá)\b/i.test(low)) pick(mood === "tense" ? "scared" : "curious", "point");
  else if (/\b(thank you|thanks|obrigad)/i.test(low)) pick("warm", "nod");
  else if (/\b(we did it|hooray|yay|hurray|conseguimos|eba|oba)\b/i.test(low)) pick("joy", "cheer");
  else if (s.endsWith("?")) pick(mood === "tense" ? "tense" : "curious", "tilt");
  else if (mood === "sad") pick("sad", "slump");
  else if (mood === "joy" && s.endsWith("!")) pick("joy", "clap");
  return { emotion: e, gesture: g };
}
/** How a listener answers a line with their face and body (a beat later). */
export function reaction(e: Emotion, kid: boolean, seed: number): { emotion: Emotion; gesture?: Gesture } {
  const r = (seed * 9301 + 49297) % 233280 / 233280;
  if (e === "laugh" || e === "joy") return { emotion: "joy", gesture: kid && r < 0.5 ? "laugh" : "nod" };
  if (e === "sad") return { emotion: "sad", gesture: r < 0.5 ? "nod" : undefined };
  if (e === "surprised" || e === "scared") return { emotion: e, gesture: r < 0.6 ? "surprised" : undefined };
  if (e === "cross") return { emotion: "sulky", gesture: kid && r < 0.4 ? "crossed" : undefined };
  if (e === "curious" || e === "thinking") return { emotion: "thinking", gesture: r < 0.4 ? "tilt" : undefined };
  return { emotion: "calm", gesture: r < 0.45 ? "nod" : undefined };
}
/** A quiet idle fidget fitting the character (elders hoist the sack and look around; kids stretch, scratch, bounce). */
export function fidgetFor(r: Rig, sitting: boolean): Gesture {
  const x = Math.random();
  if (sitting) return x < 0.5 ? "lookaround" : x < 0.75 ? "nod" : "scratch";
  if (r.hunch > 0.25) return r.sack && x < 0.45 ? "hoist" : x < 0.8 ? "lookaround" : "scratch";
  if (r.kid) return x < 0.3 ? "lookaround" : x < 0.5 ? "scratch" : x < 0.7 ? "stretch" : x < 0.85 ? "hips" : "jump";
  return x < 0.4 ? "lookaround" : x < 0.6 ? "hips" : x < 0.8 ? "crossed" : "scratch";
}

const JOINTS: J[] = ["armL", "armR", "foreL", "foreR", "torso", "head", "neck", "hips", "legL", "legR", "shinL", "shinR"];
const mirror = (v: V3): V3 => [v[0], -v[1], -v[2]];
const swapJ = (j: J): J => (j.endsWith("L") ? (j.slice(0, -1) + "R") : j.endsWith("R") ? (j.slice(0, -1) + "L") : j) as J;

/**
 * Runs after animate(): plays the queued gesture with a smooth blend in/out, idle fidgets when nothing else happens, and
 * the motion meter. Hands that hold something (sack rope, cane) are left alone; one-hand gestures use the free hand.
 */
export function live(r: Rig, dt: number, o: { idle: boolean; sitting: boolean; sleeping: boolean; talking: boolean; reduce?: boolean; /** v4.2: on a swing: hands stay on the chains, legs keep pumping (face, head and chest still react) */ riding?: boolean }) {
  const L = lifeOf(r);
  // queue → current
  for (const q of L.q) q.at -= dt;
  if (!L.g && L.q.length && L.q[0].at <= 0) {
    const n = L.q.shift()!.name, d = GESTURES[n];
    // one-hand gestures use the free hand: the right one holds the sack rope, a cane alone sits in the right hand
    L.g = { name: n, t: 0, dur: d.dur * (r.hunch > 0.25 ? 1.25 : 1), left: d.hands === 1 && !!(r.sack || r.cane), w: 0 };
  }
  // idle fidgets
  if (!o.sleeping && !o.talking && !L.g && !L.q.length && (o.idle || o.sitting)) {
    L.fidget -= dt;
    if (L.fidget <= 0) { L.fidget = 5 + Math.random() * 7; if (!o.reduce) gesture(r, fidgetFor(r, o.sitting)); }
  }
  // talking hands: a small beat every couple of seconds while the line plays (not over another gesture)
  if (o.talking && !o.sleeping) { L.beatT -= dt; if (L.beatT <= 0) { L.beatT = 1.8 + Math.random() * 1.6; if (!L.g && !L.q.length && !o.sitting) gesture(r, Math.random() < 0.75 ? "beat" : "nod"); } }
  const g = L.g;
  if (g && !o.sleeping) {
    g.t += dt; const d = GESTURES[g.name], k = g.t / g.dur;
    const target = k < 0.78 || d.loop ? 1 : 0;
    g.w += (target - g.w) * (1 - Math.exp(-(target ? 9 : 7) * dt));
    const p = d.f(g.t, Math.min(1, k)), w = g.w * (o.sitting ? 0.7 : 1);
    const apply = (set: boolean, rec?: Partial<Record<J, V3>>) => {
      if (!rec) return;
      for (const j0 of Object.keys(rec) as J[]) {
        let j = j0, v = rec[j0]!;
        if (g.left) { j = swapJ(j0); v = mirror(v); }
        if (o.sitting && (j.startsWith("leg") || j.startsWith("shin"))) continue;
        if (o.riding && (j.startsWith("leg") || j.startsWith("shin") || j.startsWith("arm") || j.startsWith("fore") || j === "hips")) continue;
        const side = j === "armR" || j === "foreR" ? "R" : j === "armL" || j === "foreL" ? "L" : "";
        if (side === "R" && r.sack) continue; // never let go of the sack rope (the cane hand may gesture: the cane goes along)
        const obj = r[j] as THREE.Object3D;
        if (set) { obj.rotation.x += (v[0] - obj.rotation.x) * w; obj.rotation.y += (v[1] - obj.rotation.y) * w; obj.rotation.z += (v[2] - obj.rotation.z) * w; }
        else {
          // v4.0.1: whoever is talking keeps the face up (a slump/bow while speaking hid the face under a hat brim)
          const down = o.talking && (j === "head" || j === "torso" || j === "neck") && v[0] > 0 ? 0.3 : 1;
          obj.rotation.x += v[0] * w * down; obj.rotation.y += v[1] * w; obj.rotation.z += v[2] * w;
        }
      }
    };
    apply(true, p.set); apply(false, p.add);
    if (p.lift && !o.riding) r.body.position.y += p.lift * r.height * w;
    if (p.turn && !o.riding) r.body.rotation.y += (g.left ? -p.turn : p.turn) * w;
    if (p.eye) for (const e of r.eyes) e.scale.y *= 1 + (p.eye - 1) * w;
    if (k >= 1 && (!d.loop || L.q.length) && g.w < 0.04) L.g = null;
    else if (d.loop && k >= 1 && !L.q.length) g.t = g.t % g.dur + 0.0001;
  }
  // motion meter (self-test: frozen characters): how much the joints and the body moved this second
  const cur: number[] = [r.root.position.x, r.root.position.z, r.root.rotation.y, r.body.position.y];
  for (const j of JOINTS) { const ob = r[j] as THREE.Object3D; cur.push(ob.rotation.x, ob.rotation.y, ob.rotation.z); }
  for (const e of r.eyes) cur.push(e.scale.y);
  if (L.prev && dt > 0) {
    let s = 0; for (let i = 0; i < cur.length; i++) s += Math.abs(cur[i] - L.prev[i]);
    const rate = s / dt; L.energy += (rate - L.energy) * Math.min(1, dt / 1.5);
    L.still = rate < 0.02 ? L.still + dt : 0;
  }
  L.prev = cur;
}

/**
 * v4.0 friendly argument timeline (seconds from the start): words → sulking back to back → one says sorry (the other holds
 * up a palm: "leave me be", no contact) → making up (high-five or hug) → friends again. Kid-safe by construction.
 */
export const ARGUE_BEATS: Array<{ from: number; phase: "argue" | "sulk" | "sorry" | "makeup" | "friends" }> = [
  { from: 0, phase: "argue" }, { from: 9, phase: "sulk" }, { from: 14, phase: "sorry" }, { from: 17.5, phase: "makeup" }, { from: 21, phase: "friends" },
];
export function arguePhase(t: number) { let p = ARGUE_BEATS[0].phase; for (const b of ARGUE_BEATS) if (t >= b.from) p = b.phase; return p; }
/** Gestures a social beat may use (never rough): what the self-test and the docs promise. */
export const KIND_GESTURES: Gesture[] = ["hips", "point", "shake", "shrug", "crossed", "turnaway", "pushaway", "bow", "scratch", "highfive", "hug", "laugh", "nod", "beat", "throw", "catch", "kick", "cheer", "clap", "jumprope", "cover", "lookaround", "wave", "turnrope", "pat", "push"];
/** Ball flight between two hands: a soft arc (apex above the higher hand). k = 0..1. */
export function ballArc(from: THREE.Vector3, to: THREE.Vector3, k: number, apex = 0.9): THREE.Vector3 {
  const p = from.clone().lerp(to, k); p.y += Math.sin(Math.PI * k) * apex; return p;
}
