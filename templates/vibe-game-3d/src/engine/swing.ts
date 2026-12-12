// Vertal Game Kit 3D · swings (engine file, do not edit).
// v4.2: a playground swing is a real pendulum. The seat and its two chains hang from the top bar and swing together
// (θ'' = −g/L·sin θ − damping·θ′); a child on the seat pumps with the legs (stretched forward on the way forward,
// tucked back on the way back), holds the chains with both hands and is carried by the seat; a friend standing behind
// gives the SEAT a gentle push when it comes back to them (never the child, never hard: the swing stays low).
// Kid-safe by construction: the amplitude is capped, a push only adds a little speed at the back of the swing, and
// getting off always brakes the seat first.
import * as THREE from "three";

export const SWING = {
  /** hinge height above the ground (m) and the seat's height at rest */
  top: 2.45, seat: 0.5,
  /** never higher than this (rad, ~34°); a child pumping alone aims at `pumpTo`, a push may take it to `pushTo` */
  maxAngle: 0.6, pumpTo: 0.38, pushTo: 0.5,
  /** one push adds this much speed (rad/s) */
  push: 0.32,
  /** chain spacing (m, either side of the middle) and seat size */
  chainX: 0.25, seatW: 0.62, seatD: 0.26,
};

export interface SwingFacts { maxAngle: number; pushes: number; rides: number; attachErr: number; footClear: number; clips: number; turns: number }

/** One swing on the map: the pivot (seat + chains) and its pendulum state. */
export class SwingBody {
  angle = 0; vel = 0; brake = false; pump = 0; L: number;
  /** who sits on it (actor id) and who pushes it */
  rider: string | null = null; pusher: string | null = null;
  facts: SwingFacts = { maxAngle: 0, pushes: 0, rides: 0, attachErr: 0, footClear: 9, clips: 0, turns: 0 };
  private lastVel = 0;
  constructor(public id: string, public pivot: THREE.Object3D, public x: number, public z: number, public yaw: number, public ground: number, public top = SWING.top, seatY = SWING.seat) {
    this.L = top - seatY;
  }
  /** Highest angle the swing reaches with its energy now (rad). */
  amplitude(g = 9.8): number {
    const c = Math.cos(this.angle) - (this.vel * this.vel * this.L) / (2 * g);
    return Math.acos(THREE.MathUtils.clamp(c, -1, 1));
  }
  /**
   * One step. The rider pumps toward `pumpTo` (or `pushTo` while someone pushes); `brake` (getting off, a
   * conversation) slows it down with the feet. Returns true when the swing passed its back end this step (time to push).
   */
  step(dt: number, g = 9.8): boolean {
    const sub = Math.max(1, Math.ceil(dt / 0.01)), h = dt / sub; let back = false;
    for (let i = 0; i < sub; i++) {
      const amp = this.amplitude(g);
      let acc = -(g / this.L) * Math.sin(this.angle) - (this.brake ? 2.2 : 0.09) * this.vel;
      // pumping: a small push along the motion while under the target height (legs + lean, like a real child)
      if (this.rider && !this.brake && this.pump > 0) { const want = this.pusher ? SWING.pushTo : SWING.pumpTo; if (amp < want) acc += Math.sign(this.vel || 1) * 0.55 * this.pump * Math.cos(this.angle); }
      this.vel += acc * h; this.angle += this.vel * h;
      if (this.angle > SWING.maxAngle) { this.angle = SWING.maxAngle; this.vel = Math.min(0, this.vel); }
      if (this.angle < -SWING.maxAngle) { this.angle = -SWING.maxAngle; this.vel = Math.max(0, this.vel); }
      if (this.lastVel < 0 && this.vel >= 0 && this.angle < 0) back = true; // turned round at the back
      this.lastVel = this.vel;
    }
    if (this.brake && Math.abs(this.angle) < 0.02 && Math.abs(this.vel) < 0.05) { this.angle = 0; this.vel = 0; }
    this.facts.maxAngle = Math.max(this.facts.maxAngle, Math.abs(this.angle));
    this.pivot.rotation.x = -this.angle;
    return back;
  }
  /** A gentle push on the seat (only at the back, only while it is still low). Returns true when it pushed. */
  push(strength = SWING.push): boolean {
    if (this.angle > -0.05 || this.vel < -0.05 || this.amplitude() >= SWING.pushTo) return false;
    this.vel += strength; this.facts.pushes++; return true;
  }
  /** Still enough to climb on or off. */
  still(): boolean { return Math.abs(this.angle) < 0.06 && Math.abs(this.vel) < 0.25; }
  /** Prop-local seat point (x across, y up, z forward) → world. */
  local(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return out.set(this.x + x * c + z * s, this.ground + y, this.z - x * s + z * c);
  }
  /** The middle of the seat's top in the world. */
  seatTop(out = new THREE.Vector3()): THREE.Vector3 {
    return this.local(0, this.top - this.L * Math.cos(this.angle) + 0.03, this.L * Math.sin(this.angle), out);
  }
  /** Unit vector from the seat up the chains (the rider's "up"). */
  up(out = new THREE.Vector3()): THREE.Vector3 {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), ly = Math.cos(this.angle), lz = -Math.sin(this.angle);
    return out.set(lz * s, ly, lz * c);
  }
  /** Where the pusher stands: behind the back end of the swing, `gap` m clear of the seat. */
  pushSpot(gap = 0.42): THREE.Vector3 {
    const back = this.L * Math.sin(SWING.pushTo) + SWING.seatD / 2 + gap;
    return this.local(0, 0, -back);
  }
  /** Where someone waits their turn: beside the frame, clear of the seat's path. */
  waitSpot(side = 1): THREE.Vector3 { return this.local(side * 1.75, 0, -0.6); }
  /** Rider leg pump (−1 tucked .. 1 stretched) and lean from the motion: stretch going forward, tuck going back. */
  pumpPose(): { pump: number; lean: number } {
    const w = Math.sqrt(9.8 / this.L); const v = THREE.MathUtils.clamp(this.vel / (w * 0.45), -1, 1);
    return { pump: v, lean: THREE.MathUtils.clamp(this.angle / 0.45, -1, 1) };
  }
}

/** Places a rider's rig on the seat: root at the seat, tilted with the chains, facing the way the swing goes. */
export function seatRider(root: THREE.Object3D, s: SwingBody, sitH: number, out = new THREE.Vector3()): THREE.Vector3 {
  const top = s.seatTop(new THREE.Vector3()), up = s.up(new THREE.Vector3());
  // the hips sit a little behind the middle of the seat so the thighs lie on it
  const fwd = new THREE.Vector3(Math.sin(s.yaw) * Math.cos(s.angle), Math.sin(s.angle), Math.cos(s.yaw) * Math.cos(s.angle));
  out.copy(top).addScaledVector(up, -sitH).addScaledVector(fwd, -0.07);
  root.position.copy(out); root.rotation.order = "YXZ"; root.rotation.set(-s.angle, s.yaw, 0);
  return out;
}

/** The QA numbers for a swing ride: is the rider on the seat, are their feet clear of the ground, is the swing sane. */
export function swingQa(f: SwingFacts): { ok: boolean; why: string[] } {
  const why: string[] = [];
  if (f.attachErr > 0.12) why.push(`rider ${f.attachErr.toFixed(2)} m off the seat`);
  if (f.footClear < 0.02) why.push(`feet ${f.footClear.toFixed(2)} m above the ground`);
  if (f.maxAngle > SWING.maxAngle + 1e-3) why.push(`swing too high (${Math.round((f.maxAngle * 180) / Math.PI)}°)`);
  if (f.clips) why.push(`${f.clips} clip(s) with the frame or the ground`);
  return { ok: why.length === 0, why };
}
