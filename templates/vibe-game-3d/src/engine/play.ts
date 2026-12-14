// Vertal Game Kit 3D · playing with the characters (engine file, do not edit).
// v4.1: the player plays WITH the characters. Context actions next to someone (wave, high-five, hug, pass/kick the ball,
// join the jump rope or the clapping game, sit together, hide-and-seek), real play props (a jump rope turned by two
// holders, a ball with gravity, bounces, rolling and catching), and the short kind reactions characters answer with.
// Kid-safe by construction: no action pushes, grabs, chases or catches anybody.
import * as THREE from "three";
import type { Rig } from "./characters";
import type { Emotion, Gesture } from "./types";

export type PlayAct = "wave" | "highfive" | "hug" | "pass" | "kick" | "rope" | "clap" | "sit" | "stand" | "hide" | "ball" | "swing" | "pushswing" | "getoff";
export const PLAY_ACTS: PlayAct[] = ["wave", "highfive", "hug", "ball", "pass", "kick", "rope", "clap", "sit", "stand", "hide", "swing", "pushswing", "getoff"];

/** Who someone is to the player: family and friends may get a hug, everyone gets a wave. */
export type Bond = "family" | "friend" | "other";
const FAMILY = /\b(mom|mum|mother|mama|dad|daddy|father|papa|grand(ma|pa|mother|father)|granny|aunt|uncle|sister|brother|m[ãa]e|pai|av[óô]|tia|tio|irm[ãa]o?|abuel[oa]|madre|padre|hermano|hermana)\b/i;
export function bondOf(def: { id: string; name?: string; role?: string; bond?: Bond }, kid: boolean, playerKid: boolean, companion: boolean): Bond {
  if (def.bond) return def.bond;
  if (FAMILY.test(`${def.id} ${def.name ?? ""} ${def.role ?? ""}`)) return "family";
  if (companion || (kid && playerKid)) return "friend";
  return "other";
}

export interface PlayTarget {
  bond: Bond; kid: boolean; pose: string; sleeping: boolean;
  /** the kind of group game they are in right now (ball, jumprope, clap…) */
  game?: string;
  /** the player already plays in that group */
  joined?: boolean;
}
export interface PlayCtx { hasBall: boolean; sitting: boolean; calm: boolean; sneaking: boolean; carrying: boolean; /** v4.2: the player rides a swing / a free swing seat is right here */ riding?: boolean; freeSwing?: boolean }

/** The actions on offer next to someone, best first (the first one is what E / A / a tap does). */
export function actionsFor(t: PlayTarget, c: PlayCtx): PlayAct[] {
  if (c.riding) return ["getoff", "wave"];
  if (t.sleeping || c.sneaking || c.carrying) return [];
  if (c.sitting) return ["stand", "wave"];
  const out: PlayAct[] = [];
  if (c.freeSwing) out.push("swing");
  // v4.2: someone on a swing: push the seat gently from behind (kids and family), or wave
  if (t.pose === "swing") return t.bond !== "other" || t.kid ? [...out, "pushswing", "wave"] : [...out, "wave"];
  if (c.hasBall) out.push("pass", "kick");
  if (t.game === "ball" && !t.joined && !c.hasBall) out.push("ball");
  if (t.game === "jumprope" && !t.joined) out.push("rope");
  if (t.pose === "sit") out.push("sit");
  if (t.bond !== "other" && t.kid) out.push("highfive");
  if (t.bond !== "other") out.push("hug");
  out.push("wave");
  if (c.calm && t.kid && t.bond !== "other" && t.pose === "stand" && !t.game) out.push("clap", "hide");
  return [...new Set(out)];
}

export interface Reaction { gesture?: Gesture; emotion: Emotion; player?: Gesture; text: Record<"en" | "pt" | "es", string[]> }
/** What the other person does back: face, body and a short bubble (no story words, nothing that changes the plot). */
export const REACTIONS: Record<PlayAct, Reaction> = {
  wave: { gesture: "wave", player: "wave", emotion: "warm", text: { en: ["Hi!", "Hello!", "Hey there!"], pt: ["Oi!", "Olá!", "E aí!"], es: ["¡Hola!", "¡Ey!", "¡Qué tal!"] } },
  highfive: { gesture: "highfive", player: "highfive", emotion: "joy", text: { en: ["Up top!", "Yes!", "Nice one!"], pt: ["Toca aqui!", "Isso!", "Boa!"], es: ["¡Choca!", "¡Sí!", "¡Bien!"] } },
  hug: { gesture: "hug", player: "hug", emotion: "warm", text: { en: ["Aww.", "Good to see you.", "Hehe."], pt: ["Own.", "Que bom te ver.", "Hehe."], es: ["Aww.", "Qué bueno verte.", "Jeje."] } },
  ball: { gesture: "catch", emotion: "joy", text: { en: ["Catch!", "Over here!", "Your turn!"], pt: ["Pega!", "Aqui!", "Sua vez!"], es: ["¡Atrapa!", "¡Aquí!", "¡Te toca!"] } },
  pass: { gesture: "catch", player: "throw", emotion: "joy", text: { en: ["Got it!", "Nice pass!", "Mine!"], pt: ["Peguei!", "Belo passe!", "Minha!"], es: ["¡La tengo!", "¡Buen pase!", "¡Mía!"] } },
  kick: { gesture: "kick", player: "kick", emotion: "joy", text: { en: ["Good kick!", "Wow!", "Goal!"], pt: ["Belo chute!", "Uau!", "Gol!"], es: ["¡Buen tiro!", "¡Guau!", "¡Gol!"] } },
  rope: { gesture: "cheer", emotion: "laugh", text: { en: ["Jump in!", "One, two, three!", "Go go go!"], pt: ["Entra!", "Um, dois, três!", "Vai, vai!"], es: ["¡Entra!", "¡Uno, dos, tres!", "¡Vamos!"] } },
  clap: { gesture: "clap", player: "clap", emotion: "laugh", text: { en: ["Clap, clap!", "Faster!", "Hehe!"], pt: ["Bate, bate!", "Mais rápido!", "Hehe!"], es: ["¡Palmas!", "¡Más rápido!", "¡Jeje!"] } },
  sit: { gesture: "nod", emotion: "warm", text: { en: ["Sit with me.", "Nice spot, huh?", "Mm."], pt: ["Senta aqui.", "Lugar bom, né?", "Hum."], es: ["Siéntate.", "Buen sitio, ¿eh?", "Mm."] } },
  stand: { gesture: "wave", emotion: "warm", text: { en: ["See you!", "Bye!", "Later!"], pt: ["Até mais!", "Tchau!", "Até já!"], es: ["¡Hasta luego!", "¡Adiós!", "¡Nos vemos!"] } },
  hide: { gesture: "cover", emotion: "joy", text: { en: ["I'll count to ten!", "Ready or not…", "Go hide!"], pt: ["Vou contar até dez!", "Lá vou eu…", "Vai esconder!"], es: ["¡Cuento hasta diez!", "Allá voy…", "¡Escóndete!"] } },
  swing: { gesture: "cheer", emotion: "joy", text: { en: ["Your turn!", "Hold on tight!", "Go higher!"], pt: ["Sua vez!", "Segura firme!", "Mais alto!"], es: ["¡Te toca!", "¡Agárrate fuerte!", "¡Más alto!"] } },
  pushswing: { gesture: "laugh", emotion: "laugh", player: "push", text: { en: ["Wheee!", "Higher!", "Hehe, thanks!"], pt: ["Uhuuu!", "Mais alto!", "Hehe, valeu!"], es: ["¡Yupiii!", "¡Más alto!", "¡Jeje, gracias!"] } },
  getoff: { gesture: "wave", emotion: "warm", text: { en: ["That was fun!", "My turn next!", "Nice swinging!"], pt: ["Que divertido!", "Agora é minha vez!", "Balançou bonito!"], es: ["¡Qué divertido!", "¡Ahora me toca!", "¡Bien columpiado!"] } },
};
export function reactionText(act: PlayAct, lang: string, seed: number): string {
  const L = lang.startsWith("pt") ? "pt" : lang.startsWith("es") ? "es" : "en";
  const xs = REACTIONS[act].text[L]; return xs[Math.abs(Math.floor(seed)) % xs.length];
}
/** The button text for an action next to `name`. */
export function actLabel(act: PlayAct, name: string, lang: string): string {
  const L = lang.startsWith("pt") ? 1 : lang.startsWith("es") ? 2 : 0;
  const T: Record<PlayAct, [string, string, string]> = {
    wave: ["Wave to {n}", "Acenar para {n}", "Saludar a {n}"],
    highfive: ["High-five {n}", "Toca aqui com {n}", "Chocar los cinco con {n}"],
    hug: ["Hug {n}", "Abraçar {n}", "Abrazar a {n}"],
    ball: ["Play ball with {n}", "Jogar bola com {n}", "Jugar a la pelota con {n}"],
    pass: ["Pass the ball to {n}", "Passar a bola para {n}", "Pasar la pelota a {n}"],
    kick: ["Kick the ball to {n}", "Chutar a bola para {n}", "Patear la pelota a {n}"],
    rope: ["Join the jump rope", "Entrar na corda", "Saltar a la cuerda"],
    clap: ["Clapping game with {n}", "Jogo de palmas com {n}", "Juego de palmas con {n}"],
    sit: ["Sit with {n}", "Sentar com {n}", "Sentarse con {n}"],
    stand: ["Stand up", "Levantar", "Levantarse"],
    hide: ["Hide-and-seek with {n}", "Esconde-esconde com {n}", "Escondite con {n}"],
    swing: ["Ride the swing", "Balançar", "Columpiarse"],
    pushswing: ["Push {n}'s swing", "Empurrar o balanço de {n}", "Empujar el columpio de {n}"],
    getoff: ["Get off the swing", "Descer do balanço", "Bajar del columpio"],
  };
  return T[act][L].replace("{n}", name);
}
export const ACT_ICON: Record<PlayAct, string> = { wave: "👋", highfive: "✋", hug: "🤗", ball: "⚽", pass: "🏐", kick: "⚽", rope: "🪢", clap: "👏", sit: "🪑", stand: "🧍", hide: "🙈", swing: "🎠", pushswing: "🤲", getoff: "🧍" };

/** World position of a storybook rig's hand (the end of the forearm). */
export function handOf(r: Rig, side: "L" | "R", out = new THREE.Vector3()): THREE.Vector3 {
  const f = side === "L" ? r.foreL : r.foreR;
  out.set(0, -(r.dims?.fore ?? r.height * 0.14) - r.height * 0.02, 0);
  f.updateWorldMatrix(true, false); return f.localToWorld(out);
}

// ---------------------------------------------------------------- ball physics
export interface BallFacts { clips: number; bounces: number; catches: number; misses: number; maxSpeed: number }
/**
 * A real ball: gravity, bounces that lose energy, rolling with friction, slides off solids, caught by a hand that is
 * close enough. Throws are aimed (the flight time decides the arc); kicks go low and roll.
 */
export class BallBody {
  pos = new THREE.Vector3(); vel = new THREE.Vector3(); r = 0.11; held = true; airT = 0; rest = 0;
  facts: BallFacts = { clips: 0, bounces: 0, catches: 0, misses: 0, maxSpeed: 0 };
  constructor(public mesh: THREE.Mesh) {}
  /** Throw so the ball reaches `to` after `T` seconds (soft arc). */
  throwTo(from: THREE.Vector3, to: THREE.Vector3, T = 0.9, g = 9.8) {
    this.pos.copy(from); this.held = false; this.airT = 0; this.rest = 0;
    this.vel.set((to.x - from.x) / T, (to.y - from.y + 0.5 * g * T * T) / T, (to.z - from.z) / T);
  }
  /** Kick along the ground toward `to` (it hops once, then rolls). */
  kickTo(from: THREE.Vector3, to: THREE.Vector3, speed = 5.2) {
    this.pos.copy(from); this.held = false; this.airT = 0; this.rest = 0;
    const d = new THREE.Vector3(to.x - from.x, 0, to.z - from.z); const L = Math.max(0.01, d.length());
    // rolling friction slows it: start fast enough to arrive (v² = 2·μg·L + arrive²)
    const v = Math.min(speed, Math.sqrt(2 * 1.1 * L + 1.2));
    this.vel.copy(d.multiplyScalar(v / L)); this.vel.y = 1.6;
  }
  /**
   * One physics step. `ground(x,z)` = terrain height, `solid(x,z,r)` = true inside a prop/wall/trunk. Returns true while
   * the ball still moves.
   */
  step(dt: number, ground: (x: number, z: number) => number, solid: (x: number, z: number, r: number) => boolean) {
    if (this.held) return false;
    const sub = Math.max(1, Math.ceil(dt / 0.016));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) {
      this.airT += h;
      this.vel.y -= 9.8 * h;
      const nx = this.pos.x + this.vel.x * h, nz = this.pos.z + this.vel.z * h;
      if (solid(nx, nz, this.r)) {
        // slide off the solid: bounce back on the blocked axis, lose a little energy
        if (solid(nx, this.pos.z, this.r)) this.vel.x *= -0.5; else this.pos.x = nx;
        if (solid(this.pos.x, nz, this.r)) this.vel.z *= -0.5; else this.pos.z = nz;
      } else { this.pos.x = nx; this.pos.z = nz; }
      this.pos.y += this.vel.y * h;
      const gy = ground(this.pos.x, this.pos.z) + this.r;
      if (this.pos.y < gy) {
        this.pos.y = gy;
        if (this.vel.y < -1.2) { this.vel.y = -this.vel.y * 0.55; this.vel.x *= 0.86; this.vel.z *= 0.86; this.facts.bounces++; }
        else { this.vel.y = 0; const k = Math.max(0, 1 - 1.1 * h / Math.max(0.05, Math.hypot(this.vel.x, this.vel.z))); this.vel.x *= k; this.vel.z *= k; }
      }
    }
    const sp = this.vel.length(); this.facts.maxSpeed = Math.max(this.facts.maxSpeed, sp);
    // rolling: spin about the axis across the motion
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 0.01) { const ax = new THREE.Vector3(this.vel.z, 0, -this.vel.x).normalize(); this.mesh.rotateOnWorldAxis(ax, (hs / this.r) * dt); }
    this.rest = sp < 0.08 && this.pos.y <= ground(this.pos.x, this.pos.z) + this.r + 0.01 ? this.rest + dt : 0;
    this.mesh.position.copy(this.pos);
    return this.rest < 0.4;
  }
  /** Caught when it comes within reach of a hand (or the feet, for a rolling ball). */
  catchable(hand: THREE.Vector3, feet: THREE.Vector3): boolean {
    if (this.held) return false;
    return this.pos.distanceTo(hand) < 0.42 || (this.pos.y < feet.y + 0.35 && Math.hypot(this.pos.x - feet.x, this.pos.z - feet.z) < 0.5 && this.airT > 0.25);
  }
  hold(at: THREE.Vector3) { this.held = true; this.vel.set(0, 0, 0); this.pos.copy(at); this.mesh.position.copy(at); }
}

// ---------------------------------------------------------------- jump rope
/**
 * A real rope between two hands, turning round the line between them (two holders turn it for a jumper in the middle;
 * a child alone turns it from hand to hand over the head and under the feet). The jumper hops when the rope sweeps the
 * ground. Cheap: a 20-segment tube rebuilt in place.
 */
export class Rope {
  mesh: THREE.Mesh; angle = 0; speed = 5.2; pts: THREE.Vector3[] = []; private curve: THREE.CatmullRomCurve3;
  /** lowest point of the rope above the ground the last frame (the jumper must be in the air when it is ~0) */
  low = 1; sweeps = 0; private wasDown = false;
  constructor(material: THREE.Material, segs = 20) {
    for (let i = 0; i <= segs; i++) this.pts.push(new THREE.Vector3(i / segs, 0, 0));
    this.curve = new THREE.CatmullRomCurve3(this.pts);
    this.mesh = new THREE.Mesh(new THREE.TubeGeometry(this.curve, segs, 0.02, 5, false), material);
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
  }
  /**
   * Shape the rope between hands A and B. `reach` = how far it swings out from the line (m), `ground` = height under
   * the middle. Returns the phase 0..1 (0 = rope at the top).
   */
  update(dt: number, A: THREE.Vector3, B: THREE.Vector3, reach: number, ground: number, solo: boolean, fwd?: THREE.Vector3) {
    this.angle = (this.angle + dt * this.speed) % (Math.PI * 2);
    const axis = B.clone().sub(A); const L = Math.max(0.05, axis.length()); axis.multiplyScalar(1 / L);
    const up = new THREE.Vector3(0, 1, 0); const side = solo && fwd ? fwd.clone().setY(0).normalize() : new THREE.Vector3().crossVectors(axis, up).normalize();
    const n = this.pts.length - 1; let low = 1e9;
    for (let i = 0; i <= n; i++) {
      const s = i / n, bulge = Math.sin(Math.PI * s);
      const p = this.pts[i].copy(A).lerp(B, s);
      // turning: the middle travels a circle (up → front → down → back); the ends stay in the hands
      const dy = Math.cos(this.angle) * reach * bulge, ds = Math.sin(this.angle) * reach * bulge;
      p.y += dy; p.addScaledVector(side, ds);
      // the rope may brush the ground but never goes through it (it slides along it, flattened)
      const minY = ground + 0.015; if (p.y < minY) p.y = minY;
      if (p.y < low) low = p.y;
    }
    this.low = low - ground;
    const down = Math.cos(this.angle) < -0.85; if (down && !this.wasDown) this.sweeps++; this.wasDown = down;
    // same vertex count every frame: copy the new shape into the existing buffers (no new GPU buffers per frame)
    this.curve.updateArcLengths(); // the curve caches its arc lengths: without this the tube keeps the first (empty) shape
    const fresh = new THREE.TubeGeometry(this.curve, n, 0.02, 5, false), g = this.mesh.geometry;
    for (const k of ["position", "normal"] as const) { const dst = g.getAttribute(k) as THREE.BufferAttribute; dst.copyArray(fresh.getAttribute(k).array as Float32Array); dst.needsUpdate = true; }
    g.computeBoundingSphere(); fresh.dispose();
    return this.angle / (Math.PI * 2);
  }
  /** How high the jumper should be (m) for the rope's phase: up while the rope passes under the feet. */
  hop(height: number): number {
    const c = Math.cos(this.angle); // -1 = rope at the bottom
    return c < -0.2 ? (-c - 0.2) / 0.8 * height : 0;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.removeFromParent(); }
}

// ---------------------------------------------------------------- speech bubble
/** A short bubble above someone's head, placed on screen every frame (DOM, no canvas text). */
export class Bubble {
  el: HTMLDivElement; t = 0; who = ""; private at = new THREE.Vector3();
  constructor(root: HTMLElement) {
    this.el = document.createElement("div"); this.el.className = "vgk-bubble"; root.appendChild(this.el);
  }
  say(who: string, text: string, secs = 2.2) { this.who = who; this.t = secs; this.el.textContent = text; this.el.classList.add("on"); }
  tick(dt: number, cam: THREE.Camera, head: THREE.Vector3 | null, w: number, h: number) {
    if (this.t <= 0) return;
    this.t -= dt;
    if (this.t <= 0 || !head) { this.el.classList.remove("on"); this.t = 0; return; }
    this.at.copy(head).project(cam);
    if (this.at.z > 1) { this.el.style.opacity = "0"; return; }
    this.el.style.opacity = "";
    this.el.style.transform = `translate(${((this.at.x + 1) / 2) * w}px, ${((1 - this.at.y) / 2) * h}px) translate(-50%, -100%)`;
  }
  hide() { this.t = 0; this.el.classList.remove("on"); }
}
export const PLAY_CSS = `
.vgk-bubble{position:absolute;left:0;top:0;pointer-events:none;z-index:6;max-width:220px;padding:6px 12px;border-radius:14px;background:rgba(255,252,244,.96);color:#2b2118;font:600 15px/1.25 var(--vgk-font,inherit);box-shadow:0 4px 14px rgba(0,0,0,.22);opacity:0;transition:opacity .18s;white-space:nowrap}
.vgk-bubble.on{opacity:1}
.vgk-bubble::after{content:"";position:absolute;left:50%;bottom:-6px;margin-left:-6px;border:6px solid transparent;border-top-color:rgba(255,252,244,.96);border-bottom:0}
.vgk-acts{position:absolute;left:50%;bottom:118px;transform:translateX(-50%);display:none;gap:6px;z-index:5;flex-wrap:wrap;justify-content:center;max-width:92vw}
.vgk-acts.on{display:flex}
.vgk-acts button{all:unset;cursor:pointer;padding:6px 11px;border-radius:999px;background:rgba(20,16,12,.62);color:#fff7e8;font:600 14px/1.2 var(--vgk-font,inherit);backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.16)}
.vgk-acts button.sel{background:rgba(255,236,200,.95);color:#2b2118}
.vgk-acts button b{opacity:.65;margin-right:6px;font-weight:700}
`;

/** Where a companion walks while following: behind the player and a little to one side (they never queue in a line). */
export function followSlot(player: THREE.Vector3, yaw: number, k: number, dist: number): THREE.Vector3 {
  const side = k % 2 === 0 ? 1 : -1, row = Math.floor(k / 2);
  const back = dist + row * 0.8, lat = 0.75 * side;
  return new THREE.Vector3(player.x - Math.sin(yaw) * back + Math.cos(yaw) * lat, player.y, player.z - Math.cos(yaw) * back - Math.sin(yaw) * lat);
}
/** A child's pace: match the leader's speed plus a catch-up that grows with the gap, capped at a walk / jog / run for their age. */
export function followSpeed(gap: number, want: number, kid: boolean, elder: boolean, leader = 0): number {
  const over = gap - want; if (over <= 0) return 0;
  const run = elder ? 2.6 : kid ? 5.4 : 4.8, walk = elder ? 1.1 : 1.6;
  return Math.min(run, Math.max(walk, leader + 1.4 * over));
}
