// Vertal Game Kit 3D · characters built from data (engine file, do not edit).
// v2: jointed humanoid rig (hips, knees, ankles, shoulders, elbows, neck), smooth storybook shapes,
// faces with blinking eyes, brows and a talking mouth, cloth/wool/burlap PBR textures, and a
// hand-tuned walk/idle/talk animation set. Everything is procedural: no downloaded models to license.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { pbr } from "./textures";
import type { CharacterDef, CharacterLook, Emotion } from "./types";
import { EMOTION_FACES } from "./life";

const mats = new Map<string, THREE.MeshStandardMaterial>();
/** Plain material (kept for props and the old API). flat=false gives smooth shading. */
export function mat(color: string, opts: { rough?: number; emissive?: string; flat?: boolean; metal?: number } = {}) {
  const key = `${color}|${opts.rough ?? 0.85}|${opts.emissive ?? ""}|${opts.flat ?? false}|${opts.metal ?? 0}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.85, metalness: opts.metal ?? 0, flatShading: opts.flat ?? false });
    if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = 1; }
    mats.set(key, m);
  }
  return m;
}

const G = {
  sphere: new THREE.SphereGeometry(1, 28, 20),
  sphereLo: new THREE.SphereGeometry(1, 14, 10),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
  cone: new THREE.ConeGeometry(1, 1, 14),
  capsule: new THREE.CapsuleGeometry(1, 1, 6, 16),
  torus: new THREE.TorusGeometry(1, 0.12, 8, 24),
};
/** A limb segment: capsule hanging down from its joint (length l, radius r1 top → r2 bottom). */
function limbGeo(l: number, r1: number, r2: number) {
  const pts: THREE.Vector2[] = [];
  const N = 10;
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r2, -l + r2 - Math.cos(a) * r2)); }
  for (let i = N; i >= 0; i--) { const a = (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r1, -r1 + Math.cos(a) * r1)); }
  pts.sort((a, b) => a.y - b.y);
  const g = new THREE.LatheGeometry(pts, 14); g.computeVertexNormals(); return g;
}
function mesh(g: THREE.BufferGeometry, m: THREE.Material, s: [number, number, number] = [1, 1, 1], p: [number, number, number] = [0, 0, 0], r?: [number, number, number]) {
  const o = new THREE.Mesh(g, m);
  o.scale.set(...s); o.position.set(...p); if (r) o.rotation.set(...r);
  o.castShadow = true; o.receiveShadow = true;
  return o;
}
/** Lumpy, gathered cloth sack (displaced sphere, pinched neck). */
function sackGeo(seed: number) {
  const g = new THREE.SphereGeometry(1, 40, 30); const p = g.attributes.position as THREE.BufferAttribute; const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const lump = Math.sin(v.x * 5 + seed) * Math.sin(v.y * 4 + seed * 2) * Math.cos(v.z * 6) * 0.07 + Math.sin(v.x * 13 + v.z * 11) * 0.015;
    let k = 1 + lump;
    if (v.y > 0.55) k *= 1 - (v.y - 0.55) * 1.35; // gathered neck
    if (v.y < -0.6) k *= 1 + (v.y + 0.6) * 0.35;   // sagging bottom
    v.multiplyScalar(k); v.y *= 1.05; p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return g;
}
/** Lathe torso: hips → waist → chest → shoulders (flattened front-to-back by the mesh scale). */
function torsoGeo(T: number, hipR: number, chestR: number, flare = 0, len = 0) {
  const pts = [
    [0.001, -0.02 * T - len], [hipR * (1 + flare), -0.02 * T - len], [hipR * (1 + flare * 0.6), -len * 0.5 - 0.02 * T],
    [hipR, 0.06 * T], [hipR * 0.92, 0.3 * T], [chestR * 0.97, 0.62 * T], [chestR, 0.8 * T], [chestR * 0.82, 0.95 * T], [chestR * 0.35, 1.02 * T], [0.001, 1.03 * T],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 24); g.computeVertexNormals(); return g;
}
/** Hat brim / crown profiles. */
function brimGeo(r0: number, r1: number, curl: number, ragged = 0) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector2(r0 + (r1 - r0) * t, curl * t * t)); }
  for (let i = 8; i >= 0; i--) { const t = i / 8; pts.push(new THREE.Vector2(r0 + (r1 - r0) * t, curl * t * t - 0.012)); }
  const g = new THREE.LatheGeometry(pts, 36);
  if (ragged) { const p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z); if (r > r1 * 0.9) { const a = Math.atan2(z, x); const k = 1 - ragged * (0.5 + 0.5 * Math.sin(a * 23)) * Math.abs(Math.sin(a * 7)); p.setX(i, x * k); p.setZ(i, z * k); } } }
  g.computeVertexNormals(); return g;
}
function crownGeo(r: number, h: number, pinch: number) {
  const pts = [[0.001, h * (1 - pinch * 0.35)], [r * 0.55, h * (1 - pinch * 0.1)], [r * 0.88, h * 0.95], [r * 0.98, h * 0.6], [r, 0]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 28); g.computeVertexNormals(); return g;
}
/** Long coat: flares from the chest down to the knees, ragged hem. */
function coatGeo(T: number, chestR: number, hipR: number, below: number, ragged: boolean) {
  const pts = [[chestR * 0.38, 1.0 * T], [chestR * 1.07, 0.92 * T], [chestR * 1.09, 0.62 * T], [hipR * 1.08, 0.2 * T], [hipR * 1.18, -below * 0.45], [hipR * 1.32, -below]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 28, Math.PI * 0.06, Math.PI * 1.88); // open slit at the front
  if (ragged) { const p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < -below * 0.92) { const a = Math.atan2(p.getZ(i), p.getX(i)); p.setY(i, y + Math.abs(Math.sin(a * 9)) * below * 0.12); } } }
  g.computeVertexNormals(); return g;
}

const hairMats = new Map<string, THREE.MeshStandardMaterial>();
function hairMat(color: string) { let m = hairMats.get(color); if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.75 }); m.userData.vgkKind = "hair"; hairMats.set(color, m); } return m; }
let blushM: THREE.MeshStandardMaterial | null = null;
function blush() { return blushM ??= new THREE.MeshStandardMaterial({ color: "#e98a78", roughness: 0.9, transparent: true, opacity: 0.38, depthWrite: false }); }
/**
 * v3.7: merges the static pieces of a character (everything but the animated mouth, smile, brows and the jointed groups)
 * into one mesh per material per joint. Same look, far fewer draw calls.
 */
export function compactRig(root: THREE.Object3D) {
  const groups: THREE.Object3D[] = []; root.traverse((o) => { if (!(o as THREE.Mesh).isMesh) groups.push(o); });
  for (const g of groups) {
    const by = new Map<THREE.Material, THREE.Mesh[]>();
    for (const c of g.children) { const m = c as THREE.Mesh; if (!m.isMesh || m.children.length || m.userData.keep || Array.isArray(m.material)) continue; const k = m.material as THREE.Material; if (!by.has(k)) by.set(k, []); by.get(k)!.push(m); }
    for (const [mt, list] of by) {
      if (list.length < 2) continue;
      const geos: THREE.BufferGeometry[] = [];
      for (const m of list) {
        m.updateMatrix();
        let geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") geo.deleteAttribute(k);
        if (!geo.attributes.uv) geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
        geo.clearGroups(); geo.applyMatrix4(m.matrix); geos.push(geo); geo = null!;
      }
      const merged = mergeGeometries(geos, false); if (!merged) continue;
      const one = new THREE.Mesh(merged, mt); one.castShadow = list.some((m) => m.castShadow); one.receiveShadow = true;
      for (const m of list) g.remove(m);
      g.add(one);
    }
  }
}

export interface Rig {
  /** Cinematic tier: the dressed, animated library body (humanoid.ts). */
  skinned?: import("./humanoid").Skinned;
  root: THREE.Group;
  body: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  neck: THREE.Group;
  armL: THREE.Group; armR: THREE.Group; foreL: THREE.Group; foreR: THREE.Group;
  legL: THREE.Group; legR: THREE.Group; shinL: THREE.Group; shinR: THREE.Group; footL: THREE.Group; footR: THREE.Group;
  eyes: THREE.Group[];
  mouth: THREE.Mesh;
  sack?: THREE.Object3D;
  cane?: THREE.Object3D;
  /** v3.3: carried props (sack, cane) — kept even after the cinematic body moves them onto its bones, so the dialogue camera can keep them out of the face. */
  props: THREE.Object3D[];
  height: number;
  phase: number;
  hunch: number;
  kid: boolean;
  blinkT: number;
  talking: boolean;
  /** v3.6 lip-sync from the voice recording (game.ts sets it while the line plays). */
  lip?: { open: number; wide: number } | null;
  breath: number;
  /** v2.1 face: brows (with their rest pose), a smile arc and the current/target expression. */
  brows: THREE.Mesh[];
  smile: THREE.Mesh;
  mood: Emotion;
  face: { up: number; tilt: number; smile: number; open: number; wide: number; eye?: number };
  /** v4.0 living characters: gesture queue, idle fidgets, motion meter (life.ts). */
  life?: import("./life").Life;
  /** v2.1 idle: slow look-around and weight shift when standing still. */
  idleT: number;
  look: number;
  /** v3.7: where the character is looking, relative to its body (radians; set by the game: the speaker, the listener, the player nearby). */
  gaze?: { yaw: number; pitch: number } | null;
  /** v3.7: tiny eye darts (saccades) so faces never stare like dolls. */
  sacc: { t: number; x: number; y: number };
  dims: { hipY: number; thigh: number; shin: number; upper: number; fore: number; T: number };
  /** v4.2 swing: the rider's leg pump (-1 tucked back .. 1 stretched forward) and lean, set by the game while riding. */
  ride?: { pump: number; lean: number } | null;
  /** v4.3 hand-meet: the wrist groups and the elbow → palm-centre length (high-five palms meet; Auto-QA measures the gap). */
  handL?: THREE.Group; handR?: THREE.Group; palm?: number;
}

export function buildCharacter(def: CharacterDef): Rig {
  const L: CharacterLook = def.look;
  const H = L.height ?? 1.4;
  const kid = H < 1.55;
  const wide = L.build === "sturdy" ? 1.14 : L.build === "slim" ? 0.9 : 1;
  const elder = !!(L.beard && (L.hunch ?? 0) > 0.2) || !!L.cane;
  // proportions (storybook: kids have bigger heads)
  const headH = kid ? H / 5.0 : H / 6.9;
  const hs = headH / 2;
  const hipY = kid ? H * 0.46 : H * 0.49;
  const thigh = hipY * 0.5, shin = hipY * 0.44;
  const neckL = H * 0.025;
  const T = H - hipY - headH - neckL;
  const shoulderW = (kid ? 0.25 : 0.245) * H * wide;
  const upper = H * 0.17, fore = H * 0.15;
  const limbR = (kid ? 0.034 : 0.036) * H * Math.sqrt(wide);

  const skinM = pbr("skin", L.skin, { rough: 0.62, normal: 0.4 });
  const fab = (c: string) => pbr("fabric", c, { rough: 0.92, repeat: 2, normal: 0.8 });
  const shirtM = fab(L.shirt), pantsM = fab(L.pants);
  const shoeM = mat(L.shoes ?? "#3b2a20", { rough: 0.55 });
  const hairM = hairMat(L.hair); // v3.7: own material (shaded as hair, never shared with props)
  const coatM = L.coat ? pbr("wool", L.coat, { rough: 0.95, repeat: 2, normal: 1.1, side: THREE.DoubleSide }) : null;
  const shorts = kid && !!L.bandage;
  const sleeveM = coatM ?? shirtM;
  const shortSleeve = kid && !L.coat;

  const root = new THREE.Group(); root.name = def.id;
  const body = new THREE.Group(); root.add(body);
  const hips = new THREE.Group(); hips.position.y = hipY; body.add(hips);
  hips.add(mesh(G.sphereLo, pantsM, [shoulderW * 0.42, H * 0.05, shoulderW * 0.3], [0, 0.0, 0]));

  // ---- legs: hip → knee → ankle ----
  const leg = (side: number) => {
    const g = new THREE.Group(); g.position.set(side * shoulderW * 0.22, 0, 0); hips.add(g);
    g.add(mesh(limbGeo(thigh + limbR * 0.4, limbR * 1.35, limbR * 1.05), pantsM));
    const knee = new THREE.Group(); knee.position.y = -thigh; g.add(knee);
    knee.add(mesh(limbGeo(shin, limbR * 1.0, limbR * 0.78), shorts ? skinM : pantsM));
    if (shorts) { knee.add(mesh(G.cyl, pantsM, [limbR * 1.25, thigh * 0.25, limbR * 1.25], [0, thigh * 0.12, 0])); knee.add(mesh(G.cyl, mat("#f1ede4", { rough: 0.95 }), [limbR * 0.86, shin * 0.18, limbR * 0.86], [0, -shin * 0.86, 0])); }
    if (L.bandage && side < 0) knee.add(mesh(G.box, mat("#f1d9b8", { rough: 0.8 }), [limbR * 1.6, limbR * 0.6, limbR * 0.4], [0, -limbR * 0.3, limbR * 0.98]));
    const ankle = new THREE.Group(); ankle.position.y = -shin; knee.add(ankle);
    const fl = H * 0.115;
    ankle.add(mesh(G.sphere, shoeM, [limbR * 1.25, H * 0.03, fl * 0.55], [0, -H * 0.012, fl * 0.28]));
    ankle.add(mesh(G.cyl, mat("#2a221c", { rough: 0.8 }), [limbR * 1.3, H * 0.006, fl * 0.56], [0, -H * 0.038, fl * 0.27]));
    return { g, knee, ankle };
  };
  const LL = leg(-1), LR = leg(1);

  // ---- torso ----
  const torso = new THREE.Group(); hips.add(torso);
  const hipR = shoulderW * 0.42, chestR = shoulderW * 0.47;
  const torsoMesh = mesh(torsoGeo(T, hipR, chestR, L.dress ? 0.9 : 0, L.dress ? hipY * 0.55 : 0), shirtM, [1, 1, kid ? 0.78 : 0.72]);
  torso.add(torsoMesh);
  if (!L.dress) torso.add(mesh(G.cyl, mat("#2d241d", { rough: 0.6 }), [hipR * 1.01, H * 0.012, hipR * 0.74], [0, 0.04 * T, 0])); // belt
  else torso.add(mesh(G.cone, shirtM, [hipR * 1.9, hipY * 0.62, hipR * 1.4], [0, -hipY * 0.24, 0], [0, 0, 0]));
  if (coatM) {
    const below = elder ? hipY * 0.72 : hipY * 0.55;
    torso.add(mesh(coatGeo(T, chestR, hipR, below, elder), coatM, [1, 1, 0.8]));
    // lapels / collar
    torso.add(mesh(G.torus, coatM, [chestR * 0.55, chestR * 0.45, chestR * 1.6], [0, T * 0.98, 0.0], [Math.PI / 2, 0, 0]));
    torso.add(mesh(G.box, coatM, [chestR * 0.22, T * 0.34, H * 0.008], [-chestR * 0.24, T * 0.78, chestR * 0.74], [0.1, 0, -0.35]));
    torso.add(mesh(G.box, coatM, [chestR * 0.22, T * 0.34, H * 0.008], [chestR * 0.24, T * 0.78, chestR * 0.74], [0.1, 0, 0.35]));
    for (let i = 0; i < 3; i++) torso.add(mesh(G.sphereLo, mat("#3a2a1c", { rough: 0.5 }), [H * 0.007, H * 0.007, H * 0.004], [chestR * 0.3, T * (0.6 - i * 0.18), chestR * 0.78]));
  } else if (!L.dress && !kid) {
    torso.add(mesh(G.box, mat("#000000", { rough: 1 }), [H * 0.004, T * 0.5, H * 0.002], [0, T * 0.6, chestR * 0.73])); // placket line
  }

  // ---- neck + head ----
  const neck = new THREE.Group(); neck.position.y = T * 0.98; torso.add(neck);
  neck.add(mesh(G.cyl, skinM, [limbR * (kid ? 1.15 : 1.45), neckL * 2.2, limbR * (kid ? 1.15 : 1.45)], [0, neckL * 0.6, 0]));
  const head = new THREE.Group(); head.position.y = neckL + hs * 0.95; neck.add(head);
  head.add(mesh(G.sphere, skinM, [hs * 0.9, hs, hs * 0.95]));
  head.add(mesh(G.sphere, skinM, [hs * 0.74, hs * 0.55, hs * 0.78], [0, -hs * 0.42, hs * 0.12])); // jaw/cheeks
  for (const x of [-1, 1]) head.add(mesh(G.sphereLo, skinM, [hs * (kid ? 0.1 : 0.12), hs * (kid ? 0.18 : 0.22), hs * 0.08], [x * hs * 0.87, -hs * 0.05, -hs * 0.02])); // ears
  const noseS = elder ? 1.35 : kid ? 0.7 : 1.05; // v3.7: smaller button nose on kids
  head.add(mesh(G.sphere, skinM, [hs * 0.13 * noseS, hs * 0.17 * noseS, hs * 0.16 * noseS], [0, -hs * 0.1, hs * 0.94]));
  // eyes (each eye is a group so it can blink)
  const eyes: THREE.Group[] = [];
  const brows: THREE.Mesh[] = [];
  const white = mat("#f8f4ec", { rough: 0.25 }), iris = mat(elder ? "#4a5a6a" : "#3a2716", { rough: 0.2 }), pupil = mat("#0c0907", { rough: 0.1 });
  const eyeR = hs * (kid ? 0.15 : 0.12);
  for (const x of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(x * hs * 0.34, hs * 0.1, hs * 0.78); head.add(e);
    e.add(mesh(G.sphere, white, [eyeR, eyeR, eyeR * 0.7]));
    e.add(mesh(G.sphere, iris, [eyeR * (kid ? 0.68 : 0.6), eyeR * (kid ? 0.68 : 0.6), eyeR * 0.3], [0, 0, eyeR * 0.52])); // v3.7: kids' irises a touch larger (friendlier, still not anime)
    e.add(mesh(G.sphereLo, pupil, [eyeR * 0.3, eyeR * 0.3, eyeR * 0.15], [0, 0, eyeR * 0.68]));
    e.add(mesh(G.sphereLo, mat("#ffffff", { emissive: "#ffffff" }), [eyeR * 0.1, eyeR * 0.1, eyeR * 0.05], [eyeR * 0.22 * x, eyeR * 0.22, eyeR * 0.74]));
    if (elder) e.add(mesh(G.sphere, skinM, [eyeR * 1.12, eyeR * 0.55, eyeR * 0.8], [0, eyeR * 0.52, eyeR * 0.05])); // heavy lids
    eyes.push(e);
    // brow
    const browM = mat(L.beard ? (L.beardColor ?? L.hair) : L.hair, { rough: 0.8 });
    const brow = mesh(G.capsule, browM, [hs * (elder ? 0.06 : 0.035), hs * 0.14, hs * 0.04], [x * hs * 0.34, hs * 0.33, hs * 0.86], [0, 0, Math.PI / 2 + x * (elder ? -0.25 : 0.12)]);
    brow.userData.rest = { y: brow.position.y, z: brow.rotation.z, side: x, hs }; brow.userData.keep = true; head.add(brow); brows.push(brow);
  }
  const mouth = mesh(G.sphereLo, mat("#6e2e2a", { rough: 0.5 }), [hs * 0.17, hs * 0.035, hs * 0.06], [0, -hs * 0.45, hs * 0.86]);
  mouth.userData.keep = true; mouth.userData.baseY = hs * 0.035; mouth.userData.baseX = hs * 0.17; mouth.userData.y0 = -hs * 0.45; head.add(mouth);
  // smile arc (shown for warm / joyful lines; flipped for sad ones)
  const smile = mesh(new THREE.TorusGeometry(hs * 0.16, hs * 0.028, 6, 14, Math.PI * 0.8), mat("#5e2724", { rough: 0.5 }), [1, 1, 0.6], [0, -hs * 0.36, hs * 0.88], [0, 0, Math.PI + Math.PI * 0.1]);
  smile.visible = false; smile.userData.keep = true; smile.userData.hs = hs; head.add(smile);
  if (kid) for (const x of [-1, 1]) { const ch = mesh(G.sphereLo, blush(), [hs * 0.12, hs * 0.065, hs * 0.04], [x * hs * 0.5, -hs * 0.2, hs * 0.79]); ch.castShadow = false; ch.userData.keep = true; head.add(ch); } // cheeks (v3.7: soft blush, not stickers)
  // hair
  const style = L.hairStyle ?? "short";
  const HAIRCAP = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const capHair = (sx = 1.0, sy = 1.0, y = 0.1, z = -0.02) => {
    const g = new THREE.Group();
    g.add(mesh(HAIRCAP, hairM, [hs * 0.96 * sx, hs * 0.98 * sy, hs * 0.99 * sx], [0, hs * y, hs * z], [-0.3, 0, 0]));
    g.add(mesh(G.sphere, hairM, [hs * 0.9 * sx, hs * 0.78, hs * 0.72], [0, hs * 0.04, -hs * 0.24])); // back of the head
    return g;
  };
  const hatOn = L.hat === "cap" || L.hat === "beanie";
  if (style === "bald") {
    // fringe of hair around the back and sides (old men)
    const band = new THREE.SphereGeometry(1, 28, 8, Math.PI * 5 / 6, Math.PI * 4 / 3, Math.PI * 0.36, Math.PI * 0.26);
    head.add(mesh(band, pbr("wool", L.hair, { rough: 0.9, repeat: 3 }), [hs * 0.95, hs * 1.02, hs * 1.0], [0, hs * 0.02, -hs * 0.02]));
  } else if (style === "curly") {
    head.add(capHair(1.04, 1.02, 0.12, -0.04));
    for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2, b = (i % 3) * 0.35; head.add(mesh(G.sphereLo, hairM, [hs * 0.3, hs * 0.3, hs * 0.3], [Math.cos(a) * hs * 0.86, hs * (0.3 + b) + Math.sin(i * 1.7) * hs * 0.1, Math.sin(a) * hs * 0.82 - hs * 0.12])); }
  } else {
    if (hatOn) head.add(mesh(G.sphere, hairM, [hs * 0.9, hs * 0.78, hs * 0.72], [0, hs * 0.02, -hs * 0.26]));
    else head.add(capHair());
    if (style !== "spiky" && !hatOn) head.add(mesh(G.sphere, hairM, [hs * 0.62, hs * 0.2, hs * 0.3], [-hs * 0.14, hs * 0.5, hs * 0.66], [0.55, 0, 0.2])); // fringe
    if (style === "long") { head.add(mesh(G.capsule, hairM, [hs * 0.8, hs * 0.65, hs * 0.38], [0, -hs * 0.45, -hs * 0.48])); }
    if (style === "bun") head.add(mesh(G.sphere, hairM, [hs * 0.36, hs * 0.36, hs * 0.36], [0, hs * 0.72, -hs * 0.62]));
    // v3.7: spiky = soft tufts swept back over the crown (the old upright cones read as horns from the side)
    if (style === "spiky") for (let i = 0; i < 11; i++) { const row = i < 4 ? 0 : i < 8 ? 1 : 2, k = row === 0 ? i - 1.5 : row === 1 ? i - 5.5 : i - 9; head.add(mesh(G.cone, hairM, [hs * 0.19, hs * 0.34, hs * 0.15], [k * hs * 0.27, hs * (0.86 - row * 0.12), hs * (0.3 - row * 0.32)], [-1.05 - row * 0.2, 0, -k * 0.22])); }
  }
  if (L.beard) {
    const bM = pbr("wool", L.beardColor ?? "#e9e6df", { rough: 0.9, repeat: 3, normal: 1.4 });
    const beard = new THREE.SphereGeometry(1, 24, 18, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.48);
    const p = beard.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); const k = 1 + Math.sin(p.getX(i) * 20) * 0.04 + Math.cos(p.getZ(i) * 17) * 0.03; p.setXYZ(i, p.getX(i) * k, y * (y < -0.6 ? 1.35 : 1), p.getZ(i) * k); }
    // v3.9: the beard parts around the lips: the front of the beard is pressed back behind the mouth (head space: mouth at
    // y -0.45, z 0.86), so lip-sync stays visible in close-ups instead of opening behind the wool
    for (let i = 0; i < p.count; i++) {
      const hx = p.getX(i) * 0.86, hy = -0.16 + p.getY(i) * 0.95, hz = 0.14 + p.getZ(i) * 0.86;
      if (hz < 0.55) continue;
      const e = Math.hypot(hx / 0.3, (hy + 0.45) / 0.15); if (e >= 1) continue;
      const f = 1 - e * e * (3 - 2 * e), want = 0.79; // smoothstep falloff to the edge of the opening
      if (hz > want) p.setZ(i, (hz - (hz - want) * f - 0.14) / 0.86);
    }
    beard.computeVertexNormals();
    head.add(mesh(beard, bM, [hs * 0.86, hs * 0.95, hs * 0.86], [0, -hs * 0.16, hs * 0.14]));
    for (const x of [-1, 1]) head.add(mesh(G.capsule, bM, [hs * 0.07, hs * 0.16, hs * 0.07], [x * hs * 0.16, -hs * 0.28, hs * 0.92], [0, 0, Math.PI / 2 + x * 0.5])); // moustache (v3.9: a touch higher, clear of the lips)
  }
  if (L.glasses) {
    const fr = mat("#1f1f22", { rough: 0.35, metal: 0.4 });
    for (const x of [-1, 1]) head.add(mesh(G.torus, fr, [eyeR * 1.7, eyeR * 1.6, eyeR * 1.6], [x * hs * 0.34, hs * 0.1, hs * 0.93]));
    head.add(mesh(G.cyl, fr, [hs * 0.012, hs * 0.12, hs * 0.012], [0, hs * 0.12, hs * 0.97], [0, 0, Math.PI / 2]));
    head.add(mesh(G.box, mat("#f5f0e1", { rough: 0.9 }), [hs * 0.16, hs * 0.07, hs * 0.03], [hs * 0.34, hs * 0.28, hs * 0.98], [0, 0, 0.3])); // tape
  }
  const hatC = L.hatColor ?? (L.hat === "straw" ? "#d8b46a" : L.hat === "cap" ? "#b3262c" : "#6b4a2e");
  if (L.hat === "cap") {
    const capM = fab(hatC);
    head.add(mesh(new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2), capM, [hs * 0.99, hs * 1.0, hs * 1.03], [0, hs * 0.14, -hs * 0.02], [-0.12, 0, 0]));
    head.add(mesh(new THREE.CylinderGeometry(1, 1, 1, 20, 1, false, -Math.PI / 2, Math.PI), capM, [hs * 0.72, hs * 0.04, hs * 0.62], [0, hs * 0.24, hs * 0.72], [0.14, 0, 0])); // visor
    head.add(mesh(G.sphereLo, capM, [hs * 0.08, hs * 0.05, hs * 0.08], [0, hs * 1.12, -hs * 0.1]));
  } else if (L.hat === "felt" || L.hat === "straw") {
    const straw = L.hat === "straw";
    const hatM = straw ? pbr("wood", hatC, { rough: 0.9, repeat: 3, normal: 0.6, side: THREE.DoubleSide }) : pbr("wool", hatC, { rough: 0.85, repeat: 2, normal: 0.7, side: THREE.DoubleSide });
    const hat = new THREE.Group(); hat.position.set(0, hs * 0.42, -hs * 0.02); hat.rotation.set(0.12, 0, -0.06); head.add(hat);
    hat.add(mesh(brimGeo(hs * 0.85, hs * (straw ? 1.85 : 1.62), hs * (straw ? 0.08 : 0.3), elder ? 0.12 : 0), hatM));
    hat.add(mesh(crownGeo(hs * 0.86, hs * 0.74, straw ? 0.1 : 0.9), hatM, [1, 1, 0.92]));
    hat.add(mesh(G.cyl, mat(straw ? "#6a4528" : "#2c1f16", { rough: 0.7 }), [hs * 0.875, hs * 0.13, hs * 0.81], [0, hs * 0.08, 0]));
  } else if (L.hat === "beanie") head.add(mesh(new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI / 1.9), fab(hatC), [hs * 1.02, hs * 0.9, hs * 1.02], [0, hs * 0.12, 0]));

  // ---- arms: shoulder → elbow → wrist ----
  const arm = (side: number) => {
    const g = new THREE.Group(); g.position.set(side * shoulderW * 0.43, T * 0.9, 0); torso.add(g);
    g.add(mesh(G.sphere, sleeveM, [limbR * 0.98, limbR * 0.96, limbR * 0.96])); // v3.7: rounder, not puffed
    g.add(mesh(limbGeo(upper, limbR * 1.15, limbR * 0.95), shortSleeve ? skinM : sleeveM));
    if (shortSleeve) g.add(mesh(limbGeo(upper * 0.4, limbR * 1.08, limbR * 1.05), shirtM));
    const elbow = new THREE.Group(); elbow.position.y = -upper; g.add(elbow);
    elbow.add(mesh(limbGeo(fore, limbR * 0.92, limbR * 0.72), shortSleeve ? skinM : sleeveM));
    if (!shortSleeve) elbow.add(mesh(G.cyl, sleeveM, [limbR * 0.98, fore * 0.12, limbR * 0.98], [0, -fore * 0.9, 0])); // cuff
    const hand = new THREE.Group(); hand.position.y = -fore - limbR * 0.4; elbow.add(hand);
    hand.add(mesh(G.sphere, skinM, [limbR * 0.78, limbR * 1.05, limbR * 0.55], [0, -limbR * 0.45, 0]));
    hand.add(mesh(G.capsule, skinM, [limbR * 0.24, limbR * 0.4, limbR * 0.24], [side * -limbR * 0.6, -limbR * 0.3, limbR * 0.3], [0.4, 0, side * 0.5])); // thumb
    return { g, elbow, hand };
  };
  const AL = arm(-1), AR = arm(1);

  let cane: THREE.Object3D | undefined;
  if (L.cane) {
    const cg = new THREE.Group(); const caneM = pbr("wood", "#7a5130", { rough: 0.6, normal: 0.5 });
    const len = hipY * 0.9;
    cg.add(mesh(G.cyl, caneM, [H * 0.011, len, H * 0.011], [0, -len / 2, H * 0.02]));
    cg.add(mesh(new THREE.TorusGeometry(1, 0.22, 8, 16, Math.PI), caneM, [H * 0.04, H * 0.04, H * 0.05], [0, H * 0.005, -H * 0.02], [0, Math.PI / 2, 0]));
    cg.position.set(0, -limbR * 0.7, 0);
    (L.sack ? AL : AR).hand.add(cg); cane = cg;
  }
  let sack: THREE.Object3D | undefined;
  if (L.sack) {
    const sc = pbr("burlap", L.sackColor ?? "#a59f92", { rough: 0.97, repeat: 1, normal: 0.9 });
    const g = new THREE.Group();
    const S = H * (elder ? 0.2 : 0.17);
    g.add(mesh(sackGeo(3), sc, [S, S * 1.08, S * 0.9]));
    const neckS = new THREE.Group(); neckS.position.set(0, S * 1.05, 0); g.add(neckS);
    neckS.add(mesh(G.cone, sc, [S * 0.22, S * 0.42, S * 0.22], [0, S * 0.16, 0]));
    neckS.add(mesh(G.torus, mat("#5c4630", { rough: 0.9 }), [S * 0.17, S * 0.17, S * 0.3], [0, S * 0.02, 0], [Math.PI / 2, 0, 0])); // rope
    // slung over the right shoulder, gripped at the neck in front (as in the book's art)
    g.position.set(shoulderW * 0.3, T * 0.72, -chestR - S * 0.5);
    g.rotation.set(1.05, 0.1, -0.2);
    torso.add(g); sack = g;
    // rope from the gripping hand, over the shoulder, to the sack's neck
    AR.g.rotation.set(-0.45, 0.2, -0.12); AR.elbow.rotation.set(-2.15, 0, 0);
    root.updateMatrixWorld(true);
    const a = new THREE.Vector3(0, -limbR * 0.5, 0); AR.hand.localToWorld(a); torso.worldToLocal(a);
    const b = new THREE.Vector3(0, S * 1.1, 0); g.localToWorld(b); torso.worldToLocal(b);
    const len = a.distanceTo(b); const rope = mesh(new THREE.CylinderGeometry(H * 0.009, H * 0.009, len, 8), mat("#5c4630", { rough: 0.9 }));
    rope.position.copy(a).add(b).multiplyScalar(0.5); rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    torso.add(rope);
  }
  const hunch = L.hunch ?? 0;
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.keep) { o.castShadow = true; o.receiveShadow = true; } });
  compactRig(root); // v3.7: fewer draw calls per character
  return {
    root, body, hips, torso, head, neck,
    armL: AL.g, armR: AR.g, foreL: AL.elbow, foreR: AR.elbow,
    legL: LL.g, legR: LR.g, shinL: LL.knee, shinR: LR.knee, footL: LL.ankle, footR: LR.ankle,
    eyes, mouth, sack, cane, props: [sack, cane].filter((o): o is THREE.Object3D => !!o), height: H, phase: Math.random() * 6, hunch, kid, blinkT: 1 + Math.random() * 3, talking: false, breath: Math.random() * 6,
    brows, smile, mood: "calm", face: { up: 0, tilt: 0, smile: 0.3, open: 0, wide: 1 }, idleT: Math.random() * 10, look: 0, gaze: null, sacc: { t: Math.random() * 2, x: 0, y: 0 },
    dims: { hipY, thigh, shin, upper, fore, T },
    handL: AL.hand, handR: AR.hand, palm: fore + limbR * 0.85, // v4.3 hand-meet
  };
}

export type Pose = "stand" | "sit" | "sleep" | "crouch" | "carry" | "wave" | "swing";
/** Face targets per mood: brow raise, inner-brow tilt (+ worried, - cross), smile (-1 frown .. 1 grin), mouth open, mouth width. */
// v4.0: 14 emotions (life.ts EMOTION_FACES), each with brows, smile, mouth and eye openness; eased smoothly
const FACES = EMOTION_FACES;
/** Set the face a character should ease into (dialogue line mood / emotion). */
export function setExpression(r: Rig, m: Emotion | undefined) { if (m && FACES[m]) r.mood = m; }
function applyFace(r: Rig, dt: number) {
  const t = FACES[r.mood] ?? FACES.calm, k = 1 - Math.exp(-7 * dt), f = r.face;
  f.eye = (f.eye ?? 1) + (t.eye - (f.eye ?? 1)) * k;
  f.up += (t.up - f.up) * k; f.tilt += (t.tilt - f.tilt) * k; f.smile += (t.smile - f.smile) * k; f.open += (t.open - f.open) * k; f.wide += (t.wide - f.wide) * k;
  for (const b of r.brows) { const rs = b.userData.rest as { y: number; z: number; side: number; hs: number }; b.position.y = rs.y + f.up * rs.hs * 0.07 + f.tilt * rs.hs * 0.02; b.rotation.z = rs.z - rs.side * f.tilt * 0.35; }
  const sm = r.smile, hs = sm.userData.hs as number, a = Math.abs(f.smile);
  sm.visible = a > 0.25 && !r.talking;
  if (sm.visible) { sm.rotation.z = f.smile > 0 ? Math.PI + Math.PI * 0.1 : Math.PI * 0.1; sm.position.y = f.smile > 0 ? -hs * 0.36 : -hs * 0.54; sm.scale.set(f.wide * (0.7 + a * 0.4), 0.45 + a * 0.55, 0.6); }
  r.mouth.visible = !sm.visible || f.open > 0.2;
  r.mouth.scale.x = (r.mouth.userData.baseX as number) * f.wide;
}
/** Procedural animation: speed in m/s, pose. */
export function animate(r: Rig, dt: number, speed: number, pose: Pose = "stand") {
  const H = r.height, d = r.dims;
  const old = r.hunch > 0.25;
  const move = Math.min(speed / (old ? 1.4 : 3.0), 1.4);
  // v4.3 planted feet: one step per half cycle, and the step is exactly as long as the body travels in it, so the foot on the
  // ground stays put (before 4.3 the leg swept ~0.3 m per step while the body moved ~0.9 m: the feet skated). Cadence rises
  // with speed (kids 1.7–4 steps/s, elders 1.3–2.4); the leg angle comes from the step length. The knee bends on the forward
  // swing (lifting that foot), not during the stance as before.
  const leg = d.thigh + d.shin;
  const f0 = old ? THREE.MathUtils.clamp(1.3 + 0.4 * speed, 1.3, 2.4) : THREE.MathUtils.clamp(1.7 + 0.45 * speed, 1.7, 4);
  const f = Math.min(old ? 2.4 : 4, Math.max(f0, speed / (2 * leg * 0.7)));
  const stepLen = speed / f;
  r.phase += dt * f * Math.PI;
  const ph = r.phase, sw = Math.sin(ph), cw = Math.cos(ph);
  const sMax = 2 * leg * 0.7, sl = speed < 0.05 ? 0 : Math.min(stepLen, sMax);
  const A = Math.asin(sl / (2 * leg));
  // each foot: on the ground it moves back at exactly the body's speed (linear in the phase), in the air it swings forward
  // on a smooth curve with the knee lifting it. q = the leg's own phase: [0, π) stance, [π, 2π) swing.
  const lift = Math.min(1, 0.35 + move) * (old ? 0.8 : 1.1) * (speed < 0.05 ? 0 : 1);
  const legPose = (q: number) => {
    q = ((q % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const st = q < Math.PI, z = st ? sl / 2 - sl * (q / Math.PI) : -sl / 2 + sl * (1 - Math.cos(q - Math.PI)) / 2;
    return { th: -Math.asin(THREE.MathUtils.clamp(z / leg, -0.95, 0.95)), knee: st ? 0 : Math.sin(q - Math.PI) * lift, st };
  };
  const pl = legPose(ph + Math.PI / 2), pr = legPose(ph + Math.PI / 2 + Math.PI);
  // legs
  r.legL.rotation.set(pl.th, 0, 0); r.legR.rotation.set(pr.th, 0, 0);
  const kneeL = pl.knee + 0.05, kneeR = pr.knee + 0.05;
  const stanceTh = pl.st ? pl.th : pr.th;
  r.shinL.rotation.set(kneeL, 0, 0); r.shinR.rotation.set(kneeR, 0, 0);
  r.footL.rotation.set(-pl.th * 0.4 - kneeL * 0.3, 0, 0); r.footR.rotation.set(-pr.th * 0.4 - kneeR * 0.3, 0, 0);
  // arms swing opposite the legs, elbows bend more on the forward swing
  const AA = Math.min(move, 1) * (old ? 0.3 : 0.55);
  r.armL.rotation.set(-sw * AA, 0, 0.08); r.armR.rotation.set(sw * AA, 0, -0.08);
  r.foreL.rotation.set(-(0.25 + Math.max(0, -sw) * 0.5 * Math.min(move, 1)), 0, 0);
  r.foreR.rotation.set(-(0.25 + Math.max(0, sw) * 0.5 * Math.min(move, 1)), 0, 0);
  // body
  r.breath += dt;
  // v4.3: the hips drop as the legs spread (a straight stance leg at angle a holds the hip at leg·cos a), so the planted foot
  // stays on the ground instead of lifting off at the end of each step
  const drop = leg * (1 - Math.cos(stanceTh));
  r.body.position.set(0, -drop - (old ? 0.015 * H : 0), 0);
  r.body.rotation.set(0, 0, 0);
  r.hips.rotation.set(0, sw * 0.12 * Math.min(move, 1), cw * 0.04 * Math.min(move, 1));
  r.torso.rotation.set(r.hunch * 0.42 + Math.min(move, 1.4) * 0.06, -sw * 0.16 * Math.min(move, 1), 0);
  r.torso.scale.set(1, 1 + Math.sin(r.breath * 1.6) * 0.008, 1);
  r.neck.rotation.set(-r.hunch * 0.3, 0, 0);
  // elder with cane: cane arm plants with the opposite leg; sack hand holds the rope at the shoulder
  if (r.sack) {
    r.armR.rotation.set(-0.45, 0.2, -0.12); r.foreR.rotation.set(-2.15, 0, 0);
    r.sack.rotation.z = -0.2 + Math.sin(ph) * 0.04 * Math.min(move, 1);
  }
  if (r.cane) { const cr = r.sack ? r.armL : r.armR, cf = r.sack ? r.foreL : r.foreR; cr.rotation.set(-0.35 - sw * 0.22 * Math.min(move, 1), 0, r.sack ? 0.12 : -0.12); cf.rotation.set(-0.45, 0, 0); }
  // face: blink + talk
  r.blinkT -= dt;
  const blink = r.blinkT < 0.12 ? Math.max(0.08, Math.abs(r.blinkT - 0.06) / 0.06) : 1;
  if (r.blinkT < 0) r.blinkT = 2.4 + Math.random() * 3.5;
  for (const e of r.eyes) e.scale.y = blink * (r.face.eye ?? 1);
  r.mouth.scale.y = (r.mouth.userData.baseY as number) * ((r.lip ? 1 + r.lip.open * 2.6 : r.talking ? 1 + Math.abs(Math.sin(r.breath * 13)) * 1.8 : 1) + r.face.open * 1.6);
  applyFace(r, dt);
  if (r.lip) r.mouth.scale.x *= r.lip.wide;
  // idle life: when standing still, shift weight, breathe in the shoulders and glance around now and then
  if (speed < 0.05 && pose === "stand") {
    r.idleT += dt;
    // v4.0: a real weight shift (one knee softens, the hips drop on that side, the chest counters) and visible breathing
    const sway = Math.sin(r.idleT * 0.55), soft = Math.max(0, sway), soft2 = Math.max(0, -sway);
    r.hips.rotation.z += sway * 0.045; r.body.position.x = sway * 0.02 * H; r.body.position.y -= (soft + soft2) * 0.006 * H;
    r.legL.rotation.x -= soft * 0.08; r.shinL.rotation.x += soft * 0.16; r.legR.rotation.x -= soft2 * 0.08; r.shinR.rotation.x += soft2 * 0.16;
    r.torso.rotation.z -= sway * 0.03;
    r.armL.rotation.z += 0.05 + Math.sin(r.idleT * 1.1) * 0.025; r.armR.rotation.z -= 0.05 + Math.sin(r.idleT * 1.1 + 1) * 0.025;
    r.torso.rotation.x += Math.sin(r.breath * 1.6) * 0.02; r.torso.scale.set(1 + Math.sin(r.breath * 1.6) * 0.01, 1 + Math.sin(r.breath * 1.6) * 0.012, 1);
    const want = Math.sin(r.idleT * 0.23) > 0.75 ? 0.45 : Math.sin(r.idleT * 0.23) < -0.8 ? -0.35 : 0;
    r.look += (want - r.look) * (1 - Math.exp(-2.5 * dt));
  } else r.look += (0 - r.look) * (1 - Math.exp(-6 * dt));
  // v3.7 gaze: the head turns part of the way to whoever they look at, the eyes do the rest; small saccades always
  if (r.gaze && pose !== "sleep") {
    const want = THREE.MathUtils.clamp(r.gaze.yaw * 0.65, -0.75, 0.75);
    r.look += (want - r.look) * (1 - Math.exp(-5 * dt));
  }
  r.head.rotation.y = r.look;
  // v4.2: the head's roll starts from zero every frame. Before 4.2 nothing reset it, so every tilt / shrug / think /
  // scratch gesture added its roll on top of the last frame's (rotation.z += …) and heads stayed crooked for good.
  r.head.rotation.z = 0;
  r.sacc.t -= dt;
  if (r.sacc.t < 0) { r.sacc.t = 0.45 + Math.random() * 1.8; r.sacc.x = (Math.random() - 0.5) * 0.12; r.sacc.y = (Math.random() - 0.5) * 0.06; }
  const ey = r.gaze ? THREE.MathUtils.clamp(r.gaze.yaw - r.look, -0.38, 0.38) : 0, ex = r.gaze ? THREE.MathUtils.clamp(-r.gaze.pitch * 0.7, -0.25, 0.25) : 0;
  for (const e of r.eyes) { e.rotation.y += (ey + r.sacc.x - e.rotation.y) * (1 - Math.exp(-18 * dt)); e.rotation.x += (ex + r.sacc.y - e.rotation.x) * (1 - Math.exp(-18 * dt)); }
  // walking: slight lean into the stride, heel-strike dip
  if (speed > 0.3) { r.head.rotation.x = -Math.min(speed / 5, 1) * 0.08; } else r.head.rotation.x = 0;
  // v3.7 micro-motion: small nods that follow the voice while talking; a slow breath in the neck when quiet
  if (r.talking) r.head.rotation.x += (r.lip ? r.lip.open * 0.07 : Math.abs(Math.sin(r.breath * 4.3)) * 0.035) - 0.015;
  else r.head.rotation.x += Math.sin(r.breath * 1.6 + 0.6) * 0.012;
  if (r.gaze && pose !== "sleep") r.head.rotation.x += THREE.MathUtils.clamp(-r.gaze.pitch * 0.4, -0.18, 0.18);
  // poses
  if (pose === "crouch") {
    r.body.position.y -= 0.13 * H; r.torso.rotation.x += 0.35;
    r.legL.rotation.x -= 0.9; r.legR.rotation.x -= 0.9; r.shinL.rotation.x += 1.3; r.shinR.rotation.x += 1.3; r.footL.rotation.x -= 0.4; r.footR.rotation.x -= 0.4;
  }
  if (pose === "carry") { r.armL.rotation.set(-1.15, 0, 0.25); r.armR.rotation.set(-1.15, 0, -0.25); r.foreL.rotation.set(-0.5, 0, 0); r.foreR.rotation.set(-0.5, 0, 0); }
  if (pose === "wave") {
    // v3.6 natural wave: a short greeting (≈2 s) every few seconds, hand beside the head (not over it), then the arm rests
    const cyc = r.breath % 6.5, on = cyc < 2.2 ? Math.min(1, cyc / 0.35, (2.2 - cyc) / 0.35) : 0;
    if (on > 0) { r.armR.rotation.set(-0.35 * on, 0, -0.08 - 1.55 * on); r.foreR.rotation.set(0, 0, 0); r.foreR.rotation.z = 0; r.foreR.rotation.x = -(0.25 + 1.15 * on) + Math.sin(r.breath * 9) * 0.28 * on; }
  }
  if (pose === "sit" || pose === "swing") {
    r.legL.rotation.x = -1.5; r.legR.rotation.x = -1.5; r.shinL.rotation.x = 1.5; r.shinR.rotation.x = 1.5; r.footL.rotation.x = 0; r.footR.rotation.x = 0;
    r.body.position.y = d.shin + H * 0.04 - d.hipY; r.armL.rotation.set(-0.5, 0, 0.1); r.armR.rotation.set(-0.5, 0, -0.1); r.foreL.rotation.x = -0.6; r.foreR.rotation.x = -0.6;
    // v4.0 seated life: breathing in the chest, a slow lean, the head looking around; kids swing their feet
    r.idleT += dt;
    r.torso.rotation.x += Math.sin(r.breath * 1.5) * 0.035 + Math.sin(r.idleT * 0.21) * 0.06;
    r.torso.rotation.z += Math.sin(r.idleT * 0.37) * 0.03;
    r.torso.scale.y = 1 + Math.sin(r.breath * 1.5) * 0.014;
    r.armL.rotation.x += Math.sin(r.idleT * 0.5) * 0.05; r.armR.rotation.x += Math.sin(r.idleT * 0.5 + 1.3) * 0.05;
    if (!r.gaze) { const want = Math.sin(r.idleT * 0.27) > 0.7 ? 0.5 : Math.sin(r.idleT * 0.27) < -0.75 ? -0.4 : 0; r.look += (want - r.look) * (1 - Math.exp(-2 * dt)); r.head.rotation.y = r.look; }
    if (r.kid && pose === "sit") { r.shinL.rotation.x += Math.sin(r.idleT * 3.1) * 0.25; r.shinR.rotation.x += Math.sin(r.idleT * 3.1 + 2.2) * 0.25; }
  }
  if (pose === "swing") swingPose(r);
  if (pose === "sleep") {
    r.body.rotation.set(-Math.PI / 2, 0, 0); r.body.position.set(0, 0.17 * H, -d.hipY * 0.9);
    r.legL.rotation.set(0.05, 0, 0); r.legR.rotation.set(0.1, 0, 0); r.shinL.rotation.x = 0.15; r.shinR.rotation.x = 0.2;
    r.armL.rotation.set(0, 0, 0.15); r.armR.rotation.set(0, 0, -0.15); r.foreL.rotation.x = -0.2; r.foreR.rotation.x = -0.2;
    r.torso.rotation.set(0, 0, 0); r.neck.rotation.set(0, 0, 0); r.torso.scale.y = 1 + Math.sin(r.breath * 0.9) * 0.02;
    for (const e of r.eyes) e.scale.y = 0.08;
  }
}

/**
 * v4.2 swing rider: seated on the swing seat, both hands up on the chains, legs pumping (stretched forward on the forward
 * swing, tucked under the seat on the way back), the body leaning back against the pump. The game tilts the whole rig
 * with the chains (root pitch) and puts it on the seat; this only shapes the limbs. No idle torso sway on a swing.
 */
export function swingPose(r: Rig) {
  const p = THREE.MathUtils.clamp(r.ride?.pump ?? 0, -1, 1), lean = THREE.MathUtils.clamp(r.ride?.lean ?? 0, -1, 1);
  r.torso.rotation.set(-0.12 - lean * 0.16, 0, 0); r.hips.rotation.set(0, 0, 0);
  // hands on the chains: upper arms up and a little out, elbows bent forward so the fists sit on the chain at head height
  r.armL.rotation.set(-0.35, 0, 2.55); r.armR.rotation.set(-0.35, 0, -2.55);
  r.foreL.rotation.set(-0.55, 0, 0); r.foreR.rotation.set(-0.55, 0, 0);
  // legs: thighs on the seat, shins swing from tucked (1.9) to stretched (0.35)
  const shin = 1.12 - p * 0.78;
  r.legL.rotation.x = -1.45 - Math.max(0, p) * 0.12; r.legR.rotation.x = -1.45 - Math.max(0, p) * 0.12;
  r.shinL.rotation.x = shin; r.shinR.rotation.x = shin; r.footL.rotation.x = -0.25 * Math.max(0, p); r.footR.rotation.x = -0.25 * Math.max(0, p);
}

/** v4.2 head limits relative to the body (radians): roll ±4°, pitch 29° up / 34° down, yaw ±63°. */
export const HEAD_LIMITS = { roll: 0.07, up: -0.5, down: 0.6, yaw: 1.1 };
const _hq = new THREE.Quaternion(), _rq = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _dq = new THREE.Quaternion(), _he = new THREE.Euler(0, 0, 0, "YXZ");
/**
 * v4.2 upright heads: after every animation layer (clip, gesture, gaze, talk nods) the head's turn relative to the body is
 * read in body axes (yaw, then pitch, then roll) and clamped: the roll to ±4° (people keep their eyes level), the pitch
 * and yaw to what a neck can do. Works on the storybook head and on a library body's Head bone (its upright rest turn is
 * taken at build time). Returns the roll before the clamp (`raw`) and after it (`roll`), in radians, for Auto-QA.
 */
export function uprightHead(r: Rig, pose: Pose = "stand", lim = HEAD_LIMITS): { raw: number; roll: number } {
  if (pose === "sleep") return { raw: 0, roll: 0 };
  const sk = r.skinned && r.skinned.shown ? r.skinned : null;
  const obj: THREE.Object3D | undefined = sk ? sk.bones.get("Head") ?? sk.bones.get("head") : r.head;
  if (!obj) return { raw: 0, roll: 0 };
  obj.updateWorldMatrix(true, false);
  obj.getWorldQuaternion(_hq); r.root.getWorldQuaternion(_rq);
  const rest = sk?.headRest;
  _dq.copy(_rq).invert().multiply(_hq); if (rest) _dq.multiply(_pq.copy(rest).invert());
  _he.setFromQuaternion(_dq, "YXZ");
  const raw = _he.z, roll = THREE.MathUtils.clamp(raw, -lim.roll, lim.roll);
  const pitch = THREE.MathUtils.clamp(_he.x, lim.up, lim.down), yaw = THREE.MathUtils.clamp(_he.y, -lim.yaw, lim.yaw);
  if (roll !== raw || pitch !== _he.x || yaw !== _he.y) {
    _he.set(pitch, yaw, roll, "YXZ"); _dq.setFromEuler(_he); if (rest) _dq.multiply(rest);
    _hq.copy(_rq).multiply(_dq); // wanted world turn
    if (obj.parent) { obj.parent.getWorldQuaternion(_pq); obj.quaternion.copy(_pq.invert().multiply(_hq)); } else obj.quaternion.copy(_hq);
    obj.updateMatrixWorld(true);
  }
  return { raw, roll };
}

/**
 * v4.3 hand-meet (high-five): before 4.3 each child raised a straight arm over its own head and the palms never touched.
 * Now both palms go to one shared point (between the two raised shoulders, at the height their arms reach), solved as a
 * two-bone arm (shoulder aim + elbow bend in the arm's plane), blended in by the gesture's weight. Storybook bodies only.
 */
export const HAND_MEET = { reach: 0.94, elev: 0.62, maxElev: 1.05, gap: 0.06 };
const _hs = new THREE.Vector3(), _ht = new THREE.Vector3(), _hb = new THREE.Vector3(), _hq2 = new THREE.Quaternion(), _hq3 = new THREE.Quaternion(), _hx = new THREE.Vector3(1, 0, 0), _hdn = new THREE.Vector3(0, -1, 0);
/** Shoulder → palm-centre length of one arm (metres). */
export function armReach(r: Rig) { return r.dims.upper + (r.palm ?? r.dims.fore * 1.2); }
/** The height (world y) two people high-five at: a hand above the taller one's shoulder, as long as the shorter arm reaches. */
function meetHeight(ya: number, yb: number, ra: number, rb: number) {
  const top = Math.min(ya + ra * 0.8, yb + rb * 0.8), low = Math.max(ya, yb) + 0.05;
  return Math.max(low, Math.min(top, Math.max(ya, yb) + Math.min(ra, rb) * Math.sin(HAND_MEET.elev)));
}
/** Where two facing people's palms meet: midway between the gesturing shoulders, as high as both arms reach (`out`, world). */
export function meetPoint(a: Rig, leftA: boolean, b: Rig, leftB: boolean, out: THREE.Vector3): THREE.Vector3 {
  (leftA ? a.armL : a.armR).getWorldPosition(_hs); (leftB ? b.armL : b.armR).getWorldPosition(_hb);
  out.copy(_hs).add(_hb).multiplyScalar(0.5);
  const ra = armReach(a) * HAND_MEET.reach, rb = armReach(b) * HAND_MEET.reach;
  const h = Math.hypot(_hs.x - out.x, _hs.z - out.z); // the same for both (the midpoint)
  const va = Math.sqrt(Math.max(0, ra * ra - h * h)), vb = Math.sqrt(Math.max(0, rb * rb - h * h));
  const lo = Math.max(_hs.y - va, _hb.y - vb), hi = Math.min(_hs.y + va, _hb.y + vb), want = meetHeight(_hs.y, _hb.y, ra, rb);
  out.y = lo <= hi ? THREE.MathUtils.clamp(want, lo, hi) : (lo + hi) / 2;
  return out;
}
/** Root distance at which two facing people's palms meet (the walk-up distance; both standing, rest pose). */
export function meetDistance(a: Rig, b: Rig) {
  const ra = armReach(a) * HAND_MEET.reach, rb = armReach(b) * HAND_MEET.reach;
  const sy = (r: Rig) => { r.root.updateMatrixWorld(true); return r.armR.getWorldPosition(_ht).y - r.root.getWorldPosition(_hb).y; };
  const ya = sy(a), yb = sy(b), y = meetHeight(ya, yb, ra, rb);
  const lat = (Math.abs(a.armR.position.x) + Math.abs(b.armR.position.x)) / 2; // the raised shoulders sit this far off the line
  const hz = (r: number, ys: number) => { const v = Math.max(0, r * r * 0.96 - (y - ys) * (y - ys)); return Math.sqrt(Math.max(0.0004, v - lat * lat)); };
  return THREE.MathUtils.clamp(2 * Math.min(hz(ra, ya), hz(rb, yb)), 0.58, 0.85); // never closer than the 0.55 m personal space (game.separate)
}
/** Aim one arm so its palm reaches `target` (world): shoulder turn + elbow bend, blended by `w`. Returns the palm gap (m). */
export function reachArm(r: Rig, left: boolean, target: THREE.Vector3, w: number): number {
  const arm = left ? r.armL : r.armR, fore = left ? r.foreL : r.foreR, par = arm.parent;
  if (!par || w <= 0) return 9;
  arm.updateWorldMatrix(true, false); arm.getWorldPosition(_hs);
  const u = r.dims.upper, f = r.palm ?? r.dims.fore * 1.2;
  _ht.copy(target).sub(_hs); const d = THREE.MathUtils.clamp(_ht.length(), Math.abs(u - f) + 0.01, (u + f) * 0.999);
  par.getWorldQuaternion(_hq2); _ht.applyQuaternion(_hq2.invert()).normalize(); // the direction in the shoulder's parent space
  const flex = Math.PI - Math.acos(THREE.MathUtils.clamp((u * u + f * f - d * d) / (2 * u * f), -1, 1)); // elbow bend
  const alpha = Math.acos(THREE.MathUtils.clamp((u * u + d * d - f * f) / (2 * u * d), -1, 1)); // the upper arm leans back by this
  _hq3.setFromUnitVectors(_hdn, _ht).multiply(_hq2.setFromAxisAngle(_hx, alpha));
  const k = THREE.MathUtils.smoothstep(w, 0.05, 0.75); // full reach while the gesture holds, eased in and out
  arm.quaternion.slerp(_hq3, k);
  fore.rotation.set(fore.rotation.x + (-flex - fore.rotation.x) * k, fore.rotation.y * (1 - k), fore.rotation.z * (1 - k));
  arm.updateMatrixWorld(true);
  return palmAt(r, left, _hb).distanceTo(target);
}
/** The palm centre of one hand (world). */
export function palmAt(r: Rig, left: boolean, out: THREE.Vector3): THREE.Vector3 {
  const fore = left ? r.foreL : r.foreR; fore.updateWorldMatrix(true, false);
  return out.set(0, -(r.palm ?? r.dims.fore * 1.2), 0).applyMatrix4(fore.matrixWorld);
}

/** Head-and-shoulders snapshot of a character for the dialogue portrait (used when the game has no portrait art). */
export function portraitOf(renderer: THREE.WebGLRenderer, def: CharacterDef, bg: string): string {
  const rig = buildCharacter(def);
  animate(rig, 0.016, 0, "stand");
  for (const e of rig.eyes) e.scale.y = 1;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(bg);
  scene.add(rig.root);
  scene.add(new THREE.HemisphereLight("#fff5e6", "#4a3a2a", 1.6));
  const key = new THREE.DirectionalLight("#ffe2c0", 2.6); key.position.set(1.2, 2.2, 2.5); scene.add(key);
  const rim = new THREE.DirectionalLight("#9ab8ff", 1.4); rim.position.set(-2, 1.5, -2); scene.add(rim);
  rig.root.updateMatrixWorld(true);
  const hp = new THREE.Vector3(); rig.head.getWorldPosition(hp);
  const cam = new THREE.PerspectiveCamera(24, 1, 0.05, 20);
  const dist = rig.height * (rig.kid ? 0.95 : 0.85);
  cam.position.set(hp.x + dist * 0.25, hp.y + rig.height * 0.02, hp.z + dist); cam.lookAt(hp.x, hp.y - rig.height * 0.04, hp.z);
  const N = 192; const rt = new THREE.WebGLRenderTarget(N, N, { samples: 4 });
  const prevT = renderer.getRenderTarget(), prevS = renderer.shadowMap.enabled;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(rt); renderer.render(scene, cam);
  const px = new Uint8Array(N * N * 4); renderer.readRenderTargetPixels(rt, 0, 0, N, N, px);
  renderer.setRenderTarget(prevT); renderer.shadowMap.enabled = prevS; rt.dispose();
  const c = document.createElement("canvas"); c.width = c.height = N; const x = c.getContext("2d")!; const img = x.createImageData(N, N);
  const lut = new Uint8Array(256); for (let i = 0; i < 256; i++) { const v = i / 255; const t = v / (1 + v * 0.35); lut[i] = Math.round(255 * (t <= 0.0031308 ? t * 12.92 : 1.055 * Math.pow(t, 1 / 2.4) - 0.055)); }
  for (let y = 0; y < N; y++) for (let xx = 0; xx < N; xx++) { const s = ((N - 1 - y) * N + xx) * 4, o = (y * N + xx) * 4; img.data[o] = lut[px[s]]; img.data[o + 1] = lut[px[s + 1]]; img.data[o + 2] = lut[px[s + 2]]; img.data[o + 3] = 255; }
  x.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}
