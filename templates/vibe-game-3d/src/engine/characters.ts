// Vertal Game Kit 3D · low-poly characters built from data (engine file, do not edit).
// Storybook proportions (big heads, soft shapes), flat shading, procedural animation.
import * as THREE from "three";
import type { CharacterDef, CharacterLook } from "./types";

const mats = new Map<string, THREE.MeshStandardMaterial>();
export function mat(color: string, opts: { rough?: number; emissive?: string; flat?: boolean } = {}) {
  const key = `${color}|${opts.rough ?? 0.85}|${opts.emissive ?? ""}|${opts.flat ?? true}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.85, metalness: 0, flatShading: opts.flat ?? true });
    if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = 1; }
    mats.set(key, m);
  }
  return m;
}
const G = {
  sphere: new THREE.IcosahedronGeometry(1, 1),
  sphereHi: new THREE.IcosahedronGeometry(1, 2),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
  cone: new THREE.ConeGeometry(1, 1, 8),
  capsule: new THREE.CapsuleGeometry(1, 1, 3, 8),
  torus: new THREE.TorusGeometry(1, 0.12, 6, 14),
};
function mesh(g: THREE.BufferGeometry, m: THREE.Material, s: [number, number, number], p: [number, number, number] = [0, 0, 0]) {
  const o = new THREE.Mesh(g, m);
  o.scale.set(...s); o.position.set(...p);
  o.castShadow = true; o.receiveShadow = true;
  return o;
}

export interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group; armR: THREE.Group;
  legL: THREE.Group; legR: THREE.Group;
  sack?: THREE.Object3D;
  height: number;
  phase: number;
}

export function buildCharacter(def: CharacterDef): Rig {
  const L: CharacterLook = def.look;
  const H = L.height ?? 1.4;
  const s = H / 1.4; // everything is authored for a 1.4 m kid and scaled
  const kid = H < 1.55;
  const wide = L.build === "sturdy" ? 1.15 : L.build === "slim" ? 0.88 : 1;
  const root = new THREE.Group(); root.name = def.id;
  const body = new THREE.Group(); root.add(body);
  const skin = mat(L.skin), shirt = mat(L.shirt), pants = mat(L.pants), shoes = mat(L.shoes ?? "#3b2a20"), hair = mat(L.hair);

  // legs
  const leg = (x: number) => {
    const g = new THREE.Group(); g.position.set(x * s, 0.62 * s, 0);
    g.add(mesh(G.capsule, pants, [0.085 * s * wide, 0.22 * s, 0.085 * s * wide], [0, -0.28 * s, 0]));
    g.add(mesh(G.box, shoes, [0.13 * s, 0.08 * s, 0.22 * s], [0, -0.58 * s, 0.03 * s]));
    if (L.bandage && x < 0) g.add(mesh(G.box, mat("#f1d9b8"), [0.18 * s, 0.05 * s, 0.05 * s], [0, -0.3 * s, 0.085 * s]));
    body.add(g); return g;
  };
  const legL = leg(-0.1), legR = leg(0.1);
  // torso
  const torso = new THREE.Group(); torso.position.y = 0.62 * s; body.add(torso);
  torso.add(mesh(G.capsule, shirt, [0.2 * s * wide, 0.14 * s, 0.15 * s * wide], [0, 0.28 * s, 0]));
  if (L.dress) torso.add(mesh(G.cone, shirt, [0.28 * s, 0.42 * s, 0.24 * s], [0, 0.08 * s, 0]));
  if (L.coat) {
    const c = mat(L.coat);
    torso.add(mesh(G.cyl, c, [0.25 * s * wide, 0.62 * s, 0.19 * s * wide], [0, 0.12 * s, 0]));
  }
  // head
  const head = new THREE.Group(); head.position.y = (kid ? 0.66 : 0.62) * s; torso.add(head);
  const hs = (kid ? 0.2 : 0.17) * s;
  head.add(mesh(G.sphereHi, skin, [hs, hs * 1.05, hs]));
  head.add(mesh(G.sphere, skin, [hs * 0.22, hs * 0.2, hs * 0.18], [0, -0.01 * s, hs * 0.95])); // nose
  const eye = mat("#1d1712", { rough: 0.3 });
  head.add(mesh(G.sphere, eye, [hs * 0.11, hs * 0.13, hs * 0.08], [-hs * 0.36, hs * 0.12, hs * 0.86]));
  head.add(mesh(G.sphere, eye, [hs * 0.11, hs * 0.13, hs * 0.08], [hs * 0.36, hs * 0.12, hs * 0.86]));
  const white = mat("#ffffff", { rough: 0.2 });
  head.add(mesh(G.sphere, white, [hs * 0.035, hs * 0.035, hs * 0.03], [-hs * 0.33, hs * 0.17, hs * 0.93]));
  head.add(mesh(G.sphere, white, [hs * 0.035, hs * 0.035, hs * 0.03], [hs * 0.39, hs * 0.17, hs * 0.93]));
  const style = L.hairStyle ?? "short";
  if (style !== "bald") {
    if (style === "curly") {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, r = hs * 0.95;
        head.add(mesh(G.sphere, hair, [hs * 0.38, hs * 0.38, hs * 0.38], [Math.cos(a) * r * 0.85, hs * 0.35 + Math.sin(i * 1.7) * hs * 0.15, Math.sin(a) * r * 0.75 - hs * 0.15]));
      }
      head.add(mesh(G.sphere, hair, [hs * 0.9, hs * 0.55, hs * 0.85], [0, hs * 0.55, -hs * 0.1]));
    } else {
      head.add(mesh(G.sphereHi, hair, [hs * 1.04, hs * 0.72, hs * 1.04], [0, hs * 0.32, -hs * 0.06]));
      if (style === "long") head.add(mesh(G.box, hair, [hs * 1.9, hs * 1.5, hs * 0.7], [0, -hs * 0.35, -hs * 0.55]));
      if (style === "bun") head.add(mesh(G.sphere, hair, [hs * 0.4, hs * 0.4, hs * 0.4], [0, hs * 0.75, -hs * 0.65]));
      if (style === "spiky") for (let i = 0; i < 6; i++) head.add(mesh(G.cone, hair, [hs * 0.22, hs * 0.5, hs * 0.22], [(i - 2.5) * hs * 0.3, hs * 0.95, -hs * 0.1 + (i % 2) * hs * 0.2]));
    }
  }
  if (L.beard) {
    const b = mat(L.beardColor ?? "#e9e6df");
    head.add(mesh(G.sphere, b, [hs * 0.82, hs * 0.75, hs * 0.6], [0, -hs * 0.55, hs * 0.38]));
    head.add(mesh(G.box, b, [hs * 0.7, hs * 0.12, hs * 0.2], [0, -hs * 0.12, hs * 0.86]));
  }
  if (L.glasses) {
    const fr = mat("#2a2a2a", { rough: 0.4 });
    for (const x of [-1, 1]) {
      const ring = mesh(G.torus, fr, [hs * 0.26, hs * 0.26, hs * 0.26], [x * hs * 0.36, hs * 0.12, hs * 0.95]);
      head.add(ring);
    }
    head.add(mesh(G.box, mat("#f5f0e1"), [hs * 0.18, hs * 0.08, hs * 0.04], [hs * 0.36, hs * 0.3, hs * 0.99])); // tape
  }
  const hatC = mat(L.hatColor ?? (L.hat === "straw" ? "#d8b46a" : L.hat === "cap" ? "#b3262c" : "#6b4a2e"));
  if (L.hat === "cap") {
    head.add(mesh(G.sphereHi, hatC, [hs * 1.08, hs * 0.62, hs * 1.08], [0, hs * 0.42, -hs * 0.02]));
    head.add(mesh(G.box, hatC, [hs * 1.2, hs * 0.08, hs * 0.75], [0, hs * 0.4, hs * 0.85]));
  } else if (L.hat === "straw" || L.hat === "felt") {
    head.add(mesh(G.cyl, hatC, [hs * 1.75, hs * 0.07, hs * 1.75], [0, hs * 0.55, 0]));
    head.add(mesh(G.cyl, hatC, [hs * 0.92, hs * 0.55, hs * 0.92], [0, hs * 0.82, 0]));
    head.add(mesh(G.cyl, mat(L.hat === "straw" ? "#7a4b2a" : "#3d2a1a"), [hs * 0.94, hs * 0.1, hs * 0.94], [0, hs * 0.62, 0]));
  } else if (L.hat === "beanie") head.add(mesh(G.sphereHi, hatC, [hs * 1.08, hs * 0.75, hs * 1.08], [0, hs * 0.38, 0]));

  // arms
  const arm = (x: number) => {
    const g = new THREE.Group(); g.position.set(x * 0.25 * s * wide, 0.42 * s, 0);
    g.add(mesh(G.capsule, L.coat ? mat(L.coat) : shirt, [0.065 * s, 0.2 * s, 0.065 * s], [0, -0.2 * s, 0]));
    g.add(mesh(G.sphere, skin, [0.07 * s, 0.07 * s, 0.07 * s], [0, -0.44 * s, 0]));
    torso.add(g); return g;
  };
  const armL = arm(-1), armR = arm(1);
  if (L.cane) {
    const cane = mesh(G.cyl, mat("#6a4526"), [0.02 * s, 0.95 * s, 0.02 * s], [0, -0.85 * s, 0.05 * s]);
    armR.add(cane);
    armR.add(mesh(G.cyl, mat("#8fb8c8", { rough: 0.3 }), [0.05 * s, 0.14 * s, 0.05 * s], [0.04 * s, -0.6 * s, 0.08 * s])); // water bottle
  }
  let sack: THREE.Object3D | undefined;
  if (L.sack) {
    const sc = mat(L.sackColor ?? "#a59f92");
    const g = new THREE.Group();
    const big = mesh(G.sphereHi, sc, [0.42 * s, 0.5 * s, 0.36 * s]);
    g.add(big);
    g.add(mesh(G.cone, sc, [0.12 * s, 0.25 * s, 0.12 * s], [0.05 * s, 0.55 * s, 0.05 * s]));
    g.add(mesh(G.box, mat("#7d7466"), [0.16 * s, 0.14 * s, 0.03 * s], [-0.18 * s, 0.05 * s, 0.33 * s])); // patch
    g.add(mesh(G.box, mat("#8d8577"), [0.12 * s, 0.12 * s, 0.03 * s], [0.2 * s, -0.2 * s, 0.31 * s]));
    g.position.set(0.05 * s, 0.38 * s, -0.36 * s);
    torso.add(g); sack = g;
  }
  if (L.hunch) { torso.rotation.x = L.hunch * 0.45; head.rotation.x = -L.hunch * 0.25; }
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  return { root, body, head, armL, armR, legL, legR, sack, height: H, phase: Math.random() * 6 };
}

/** Procedural animation: speed in m/s, pose. */
export function animate(r: Rig, dt: number, speed: number, pose: "stand" | "sit" | "sleep" | "crouch" | "carry" | "wave" = "stand") {
  const run = Math.min(speed / 3.2, 1.6);
  r.phase += dt * (3 + speed * 2.6);
  const sw = Math.sin(r.phase) * 0.75 * Math.min(run, 1);
  const s = r.height / 1.4;
  r.legL.rotation.x = sw; r.legR.rotation.x = -sw;
  r.armL.rotation.x = -sw * 0.8; r.armR.rotation.x = sw * 0.8;
  r.armL.rotation.z = 0.06; r.armR.rotation.z = -0.06;
  r.body.position.y = Math.abs(Math.sin(r.phase)) * 0.04 * s * Math.min(run, 1) + Math.sin(r.phase * 0.35) * 0.006;
  r.body.rotation.set(0, 0, 0);
  r.body.position.z = 0;
  if (pose === "crouch") { r.body.position.y -= 0.18 * s; r.body.rotation.x = 0.25; r.legL.rotation.x += 0.5; r.legR.rotation.x += 0.5; }
  if (pose === "carry") { r.armL.rotation.x = -1.2; r.armR.rotation.x = -1.2; }
  if (pose === "wave") { r.armR.rotation.z = -2.6 + Math.sin(r.phase * 3) * 0.3; }
  if (pose === "sit") { r.legL.rotation.x = -1.45; r.legR.rotation.x = -1.45; r.body.position.y = -0.3 * s; r.armL.rotation.x = -0.4; r.armR.rotation.x = -0.4; }
  if (pose === "sleep") { r.body.rotation.x = -Math.PI / 2; r.body.position.y = 0.16 * s; r.body.position.z = -0.4 * s; r.legL.rotation.x = 0; r.legR.rotation.x = 0; r.armL.rotation.x = 0; r.armR.rotation.x = 0; r.body.position.y += Math.sin(r.phase * 0.25) * 0.01; }
}
