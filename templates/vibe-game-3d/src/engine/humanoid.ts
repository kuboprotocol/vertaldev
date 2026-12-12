// Vertal Game Kit 3D · cinematic humanoids (engine file, do not edit).
// Realism tier "cinematic": every character gets a rigged human body from the CC0 library (library.ts), dressed by the
// engine from its CharacterLook (shirt / pants / shoes / skin colours painted on the body by bone region, hair and beard
// meshes tinted, hats, glasses, cane and sack attached to the bones) and animated with an AnimationMixer
// (idle, talk, walk, jog, crouch, sit). The procedural storybook rig stays underneath: it is the fallback while the
// library loads, if it cannot load (offline, old device), and for poses the clips do not cover (sleeping).
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type { Rig, Pose } from "./characters";
import { mat } from "./characters";
import { LIBRARY } from "./library";
import { pbr } from "./textures";
import type { CharacterDef } from "./types";

interface Lib { male: GLTF; female: GLTF; hair: Map<string, GLTF>; clips: Map<string, THREE.AnimationClip> }
let libP: Promise<Lib> | null = null;
let lib: Lib | null = null;
let failed = false;

/** Loads the library once (bodies, hair, clips). Resolves null when it cannot load: games keep the storybook rig. */
export function loadHumanoidLibrary(): Promise<Lib | null> {
  if (failed) return Promise.resolve(null);
  if (!libP) {
    const L = new GLTFLoader(); L.setCrossOrigin("anonymous");
    const hairUrls = [...new Set(Object.values(LIBRARY.hair))];
    libP = Promise.all([L.loadAsync(LIBRARY.humanoids.male), L.loadAsync(LIBRARY.humanoids.female), L.loadAsync(LIBRARY.animations), ...hairUrls.map((u) => L.loadAsync(u))]).then(([m, f, a, ...h]) => {
      const clips = new Map<string, THREE.AnimationClip>();
      for (const c of a.animations) { const n = c.name.split("|").pop()!; c.name = n; clips.set(n, c); }
      const hair = new Map<string, GLTF>(); hairUrls.forEach((u, i) => hair.set(u, h[i]));
      for (const g of [m, f, ...h]) prepRegions(g);
      lib = { male: m, female: f, hair, clips }; return lib;
    });
    libP.catch((e) => { failed = true; console.warn("[vgk] cinematic characters unavailable, using the storybook rig:", e?.message ?? e); });
  }
  return libP.then((x) => x, () => null);
}
export function humanoidLibraryReady() { return lib; }

// ---------- clothing by bone region ----------
// 0 torso (shirt), 1 forearm (sleeve), 2 hips+thighs (pants/skirt), 3 shins, 4 feet (shoes). Everything else is skin.
function region(name: string): number {
  if (/^(spine_0[1-3]|clavicle_|upperarm_)/.test(name)) return 0;
  if (/^lowerarm_/.test(name)) return 1;
  if (/^(pelvis|thigh_)/.test(name)) return 2;
  if (/^calf_/.test(name)) return 3;
  if (/^(foot_|ball_)/.test(name)) return 4;
  return -1;
}
function prepRegions(g: GLTF) {
  g.scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || m.geometry.getAttribute("vgkA")) return;
    const si = m.geometry.getAttribute("skinIndex"), sw = m.geometry.getAttribute("skinWeight");
    const regs = m.skeleton.bones.map((b) => region(b.name));
    const A = new Float32Array(si.count * 4), B = new Float32Array(si.count);
    for (let v = 0; v < si.count; v++) for (let k = 0; k < 4; k++) {
      const r = regs[si.getComponent(v, k)], w = sw.getComponent(v, k);
      if (r >= 0 && r < 4) A[v * 4 + r] += w; else if (r === 4) B[v] += w;
    }
    m.geometry.setAttribute("vgkA", new THREE.BufferAttribute(A, 4));
    m.geometry.setAttribute("vgkB", new THREE.BufferAttribute(B, 1));
    if (/Superhero/i.test((m.material as THREE.Material).name)) m.geometry.userData.shell = buildShell(m.geometry);
  });
}

/**
 * Garment shell: the clothed part of the body, smoothed (no muscle relief under fabric) and pushed out a little so
 * shirts, coats and trousers have their own soft silhouette. Same skin weights, so it moves with the body.
 */
function buildShell(geo: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const idx = geo.index; if (!idx) return null;
  const pos = geo.getAttribute("position") as THREE.BufferAttribute, A = geo.getAttribute("vgkA") as THREE.BufferAttribute;
  const n = pos.count; geo.computeBoundingBox();
  const bb = geo.boundingBox!, unit = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) / 1.8; // metres → mesh units
  const cover = new Float32Array(n); for (let i = 0; i < n; i++) cover[i] = A.getX(i) + A.getY(i) + A.getZ(i) + A.getW(i);
  // weld UV seams so smoothing does not tear the mesh
  const key = new Map<string, number>(), weld = new Int32Array(n); let w = 0;
  for (let i = 0; i < n; i++) { const k = `${Math.round(pos.getX(i) / unit * 2000)},${Math.round(pos.getY(i) / unit * 2000)},${Math.round(pos.getZ(i) / unit * 2000)}`; let id = key.get(k); if (id === undefined) { id = w++; key.set(k, id); } weld[i] = id; }
  const P = new Float32Array(w * 3), C = new Float32Array(w); const nb: Array<Set<number>> = Array.from({ length: w }, () => new Set());
  for (let i = 0; i < n; i++) { const id = weld[i]; P[id * 3] = pos.getX(i); P[id * 3 + 1] = pos.getY(i); P[id * 3 + 2] = pos.getZ(i); C[id] = Math.max(C[id], cover[i]); }
  for (let f = 0; f < idx.count; f += 3) { const a = weld[idx.getX(f)], b = weld[idx.getX(f + 1)], c = weld[idx.getX(f + 2)]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  const T = new Float32Array(P.length);
  for (let it = 0; it < 10; it++) {
    T.set(P);
    for (let v = 0; v < w; v++) {
      if (C[v] < 0.25 || !nb[v].size) continue; let x = 0, y = 0, z = 0;
      for (const u of nb[v]) { x += T[u * 3]; y += T[u * 3 + 1]; z += T[u * 3 + 2]; }
      const k = nb[v].size, l = 0.55 * Math.min(1, C[v]);
      P[v * 3] += (x / k - T[v * 3]) * l; P[v * 3 + 1] += (y / k - T[v * 3 + 1]) * l; P[v * 3 + 2] += (z / k - T[v * 3 + 2]) * l;
    }
  }
  // keep faces that are mostly clothed
  const keep: number[] = [];
  for (let f = 0; f < idx.count; f += 3) { const a = idx.getX(f), b = idx.getX(f + 1), c = idx.getX(f + 2); if (cover[a] + cover[b] + cover[c] > 1.2) keep.push(a, b, c); }
  const g = geo.clone(); g.setIndex(keep);
  const gp = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < n; i++) { const id = weld[i]; gp.setXYZ(i, P[id * 3], P[id * 3 + 1], P[id * 3 + 2]); }
  g.computeVertexNormals();
  // push out along the smoothed normal: looser on the torso and thighs than on forearms and shins
  const gn = g.getAttribute("normal") as THREE.BufferAttribute;
  const N = new Float32Array(w * 3); for (let i = 0; i < n; i++) { const id = weld[i]; N[id * 3] += gn.getX(i); N[id * 3 + 1] += gn.getY(i); N[id * 3 + 2] += gn.getZ(i); }
  for (let i = 0; i < n; i++) {
    const id = weld[i]; const nx = N[id * 3], ny = N[id * 3 + 1], nz = N[id * 3 + 2], l = Math.hypot(nx, ny, nz) || 1;
    const off = (A.getX(i) * 0.024 + A.getY(i) * 0.014 + A.getZ(i) * 0.02 + A.getW(i) * 0.013) * unit;
    gp.setXYZ(i, gp.getX(i) + nx / l * off, gp.getY(i) + ny / l * off, gp.getZ(i) + nz / l * off);
  }
  g.computeVertexNormals(); gp.needsUpdate = true;
  return g;
}

const SKIN_REF = new THREE.Color().setRGB(156 / 255, 110 / 255, 78 / 255, THREE.SRGBColorSpace);
type Wear = [string | null, string | null, string | null, string | null, string | null];
/** Body material: skin texture tinted to the character's skin, clothes painted over it (fabric keeps the body's folds). */
function dressMaterial(src: THREE.MeshStandardMaterial, skin: string, wear: Wear, shell = false, stylized = false): THREE.MeshStandardMaterial {
  const m = src.clone();
  // v3.3 stylized: soft painted skin (no pores/muscle relief), a touch of sheen
  if (stylized && !shell) { m.map = null; m.color = SKIN_REF.clone(); m.roughnessMap = null; m.roughness = 0.62; }
  if (shell) { const f = pbr("fabric", "#ffffff", { repeat: 10, normal: 0.9 }); m.map = null; m.normalMap = f.normalMap; m.roughnessMap = null; m.roughness = 0.92; m.side = THREE.FrontSide; }
  m.metalness = 0; m.metalnessMap = null; m.normalScale.setScalar(stylized ? 0.15 : 0.7);
  const tint = new THREE.Color(skin); tint.r /= SKIN_REF.r; tint.g /= SKIN_REF.g; tint.b /= SKIN_REF.b;
  const cols = wear.map((c) => (c ? new THREE.Vector4(...new THREE.Color(c).toArray(), 1) : new THREE.Vector4(0, 0, 0, 0)));
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSkin = { value: tint };
    cols.forEach((c, i) => (sh.uniforms[`uC${i}`] = { value: c }));
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 vgkA; attribute float vgkB; varying vec4 vA; varying float vB;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvA = vgkA; vB = vgkB;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uSkin; uniform vec4 uC0; uniform vec4 uC1; uniform vec4 uC2; uniform vec4 uC3; uniform vec4 uC4; varying vec4 vA; varying float vB; float vgkCover;")
      .replace("#include <map_fragment>", `#include <map_fragment>
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec4 w = vA * vec4(uC0.a, uC1.a, uC2.a, uC3.a); float wb = vB * uC4.a;
        float cov = w.x + w.y + w.z + w.w + wb;
        vec3 cloth = (uC0.rgb * w.x + uC1.rgb * w.y + uC2.rgb * w.z + uC3.rgb * w.w + uC4.rgb * wb) / max(cov, 1e-3);
        cloth *= mix(1.0, clamp(lum / 0.2, 0.6, 1.35), 0.5);
        vgkCover = smoothstep(0.3, 0.6, cov);
        ${shell ? "if (cov < 0.45) discard; float mx = max(max(w.x, w.y), max(w.z, w.w)); diffuseColor.rgb = w.x >= mx ? uC0.rgb : w.y >= mx ? uC1.rgb : w.z >= mx ? uC2.rgb : uC3.rgb; vgkCover = 1.0;" : "if (cov > 0.7) discard; diffuseColor.rgb = mix(clamp(diffuseColor.rgb * uSkin, 0.0, 1.0), cloth, vgkCover);"}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.9, vgkCover);")
      // cloth hides the body's muscle relief: flatten the normal map where clothes cover
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, vgkCover * 0.8));");
  };
  m.customProgramCacheKey = () => `vgk-dress-${shell ? "s" : "b"}${stylized ? "y" : ""}`;
  return m;
}
function hairMaterial(src: THREE.MeshStandardMaterial, color: string) {
  const m = src.clone(); m.metalness = 0; m.metalnessMap = null;
  m.color = new THREE.Color(color).multiplyScalar(1.9); m.roughness = 0.75; m.alphaTest = Math.max(m.alphaTest, 0.35); m.transparent = false;
  return m;
}

// ---------- the dressed character ----------
export interface Skinned {
  /** v4.2: the Head bone's upright turn relative to the character (bind pose), for the upright-head clamp. */
  headRest?: THREE.Quaternion;
  root: THREE.Group; // added to rig.root
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  current: string;
  bones: Map<string, THREE.Bone>;
  scale: number;
  hunch: number;
  shown: boolean;
  procedural: THREE.Object3D[]; // the storybook rig's meshes (hidden while the skinned body shows)
  skirt?: THREE.Object3D; // hidden while sitting (the legs come forward out of it)
}

function bindToSkeleton(mesh: THREE.SkinnedMesh, bones: Map<string, THREE.Bone>) {
  const list = mesh.skeleton.bones.map((b) => bones.get(b.name) ?? b);
  mesh.bind(new THREE.Skeleton(list, mesh.skeleton.boneInverses), mesh.bindMatrix);
}

// ---------- v3.5 child body ----------
// The library's base bodies are athletic adults; scaling bones alone gave "small muscular men". For children we pull
// every vertex toward the bones it follows (in the bind pose, so skinning stays exact): thin arms and legs, a narrow,
// shallower chest and waist, slimmer neck. Blended by skin weights, so there are no seams between parts.
const SLIM: Array<[RegExp, number]> = [
  [/upperarm/i, 0.66], [/lowerarm/i, 0.7], [/thigh/i, 0.74], [/calf/i, 0.76],
  [/spine_0[23]/i, 0.8], [/spine_01|pelvis/i, 0.84], [/clavicle/i, 0.82], [/neck/i, 0.82],
];
const slimCache = new Map<string, THREE.BufferGeometry>();
export function childGeometry(geo: THREE.BufferGeometry, skeleton: THREE.Skeleton, bindMatrix: THREE.Matrix4): THREE.BufferGeometry {
  const hit = slimCache.get(geo.uuid); if (hit) return hit;
  const out = geo.clone(); out.userData = { ...geo.userData };
  const pos = out.attributes.position as THREE.BufferAttribute, si = out.attributes.skinIndex as THREE.BufferAttribute, sw = out.attributes.skinWeight as THREE.BufferAttribute;
  if (!si || !sw) { slimCache.set(geo.uuid, out); return out; }
  const bones = skeleton.bones;
  const head: THREE.Vector3[] = [], tail: Array<THREE.Vector3 | null> = [], fac: number[] = [];
  const inv = new THREE.Matrix4();
  bones.forEach((b, i) => {
    head[i] = new THREE.Vector3().setFromMatrixPosition(inv.copy(skeleton.boneInverses[i]).invert());
    const f = SLIM.find(([re]) => re.test(b.name)); fac[i] = f ? f[1] : 1;
  });
  bones.forEach((b, i) => { const c = b.children.find((x) => (x as THREE.Bone).isBone); const j = c ? bones.indexOf(c as THREE.Bone) : -1; tail[i] = j >= 0 ? head[j] : null; });
  const bindInv = bindMatrix.clone().invert(); const v = new THREE.Vector3(), acc = new THREE.Vector3(), q = new THREE.Vector3(), seg = new THREE.Vector3();
  for (let k = 0; k < pos.count; k++) {
    v.fromBufferAttribute(pos, k).applyMatrix4(bindMatrix); acc.set(0, 0, 0); let wsum = 0;
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(k, c); if (w <= 0) continue; const bi = si.getComponent(k, c); const f = fac[bi] ?? 1; const a = head[bi]; const t = tail[bi];
      if (f === 1 || !a) { acc.addScaledVector(v, w); wsum += w; continue; }
      if (t) { seg.subVectors(t, a); const l2 = seg.lengthSq() || 1; const u = THREE.MathUtils.clamp(v.clone().sub(a).dot(seg) / l2, 0, 1); q.copy(a).addScaledVector(seg, u); }
      else q.copy(a);
      acc.addScaledVector(q.clone().add(v.clone().sub(q).multiplyScalar(f)), w); wsum += w;
    }
    if (wsum > 0) { acc.multiplyScalar(1 / wsum).applyMatrix4(bindInv); pos.setXYZ(k, acc.x, acc.y, acc.z); }
  }
  pos.needsUpdate = true; out.computeVertexNormals(); out.computeBoundingBox(); out.computeBoundingSphere();
  slimCache.set(geo.uuid, out);
  return out;
}

/** Builds the dressed, animated body for a character and puts it on its rig. Returns null if the library is not loaded. */
export function dressRig(rig: Rig, def: CharacterDef, opts: { stylized?: boolean } = {}): Skinned | null {
  const sty = !!opts.stylized;
  if (!lib) return null;
  const L = def.look; const H = L.height ?? 1.7; const kid = H < 1.55;
  const female = !kid && (!!L.dress || L.hairStyle === "bun" || L.hairStyle === "long" || (L.hairStyle === "curly" && !L.beard));
  const src = female ? lib.female : lib.male;
  const model = SkeletonUtils.clone(src.scene) as THREE.Group;
  const bones = new Map<string, THREE.Bone>();
  model.traverse((o) => { if ((o as THREE.Bone).isBone) bones.set(o.name, o as THREE.Bone); });
  // clothes: long sleeves unless a kid in a t-shirt; shorts for kids with a plaster on the knee; dresses to the knee
  const shirt = L.coat ?? L.shirt, shortSleeve = kid && !L.coat;
  const wear: Wear = [shirt, shortSleeve ? null : shirt, L.dress ? L.shirt : L.pants, L.dress || (kid && L.bandage) ? null : L.pants, L.shoes ?? "#3b2a20"];
  const hairC = L.hair, browC = L.beard ? L.beardColor ?? L.hair : L.hair;
  const shells: Array<[THREE.SkinnedMesh, THREE.SkinnedMesh]> = [];
  model.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    const sm = m.material as THREE.MeshStandardMaterial;
    if (/Superhero/i.test(sm.name)) {
      m.material = dressMaterial(sm, L.skin, wear, false, sty);
      const sg = (m.geometry as THREE.BufferGeometry).userData.shell as THREE.BufferGeometry | null;
      if (sg) shells.push([m as THREE.SkinnedMesh, new THREE.SkinnedMesh(sg, dressMaterial(sm, L.skin, wear, true, sty))]);
    }
    else if (/Hair/i.test(sm.name)) m.material = hairMaterial(sm, browC);
    else { const c = sm.clone(); c.metalness = 0; c.metalnessMap = null; m.material = c; }
  });
  // v3.5: real child proportions (thin limbs, narrow chest) for kids, body and garment shell alike
  if (kid) {
    model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && /Superhero/i.test((m.material as THREE.Material).name)) m.geometry = childGeometry(m.geometry, m.skeleton, m.bindMatrix); });
    for (const pair of shells) pair[1].geometry = childGeometry(pair[1].geometry, pair[0].skeleton, pair[0].bindMatrix);
  }
  for (const [body, sh] of shells) { sh.castShadow = true; sh.receiveShadow = true; sh.frustumCulled = false; body.parent!.add(sh); sh.bind(body.skeleton, body.bindMatrix); }
  const addHair = (url: string | undefined, color: string) => {
    const g = url ? lib!.hair.get(url) : undefined; if (!g) return;
    g.scene.traverse((o) => {
      const s = o as THREE.SkinnedMesh; if (!s.isSkinnedMesh) return;
      const c = s.clone() as THREE.SkinnedMesh; c.material = hairMaterial(s.material as THREE.MeshStandardMaterial, color);
      c.castShadow = true; c.frustumCulled = false;
      const parent = [...bones.values()][0]?.parent ?? model; // same armature space as the body
      const body = model.getObjectByProperty("isSkinnedMesh", true) as THREE.SkinnedMesh | undefined;
      (body?.parent ?? parent).add(c); bindToSkeleton(c, bones);
    });
  };
  const hatOn = L.hat && L.hat !== "none";
  if (L.hairStyle !== "bald" && !(hatOn && L.hat !== "cap")) addHair(LIBRARY.hair[L.hairStyle ?? "short"], hairC);
  else if (L.hairStyle !== "bald" && hatOn) addHair(LIBRARY.hair.spiky, hairC); // short hair under the hat brim
  if (L.beard) addHair(LIBRARY.hair.beard, L.beardColor ?? hairC);

  // face the engine's +Z and scale to the character's height
  const wrap = new THREE.Group(); wrap.add(model); model.rotation.y = Math.PI;
  const baseH = female ? 1.78 : 1.82;
  const scale = H / baseH;
  wrap.scale.setScalar(scale);
  // children: bigger head, slimmer shoulders (storybook proportions, still realistic shading)
  if (kid) {
    // uniform scales only (no shear when joints bend); children undo their parent's scale where needed
    bones.get("spine_03")?.scale.setScalar(0.88);
    bones.get("neck_01")?.scale.setScalar(1 / 0.88);
    bones.get("Head")?.scale.setScalar(1.18);
    for (const n of ["clavicle_l", "clavicle_r"]) bones.get(n)?.scale.setScalar(0.94 / 0.88);
  }
  // v3.3 stylized: child-friendly storybook proportions for everyone (bigger head, a little shorter neck)
  if (sty) {
    const hd = bones.get("Head"); if (hd) hd.scale.multiplyScalar(kid ? 1.12 : 1.22);
    // kids: slimmer, shorter arms (the base body is athletic); hands get back to size
    if (kid) for (const side of ["l", "r"]) { bones.get(`upperarm_${side}`)?.scale.setScalar(0.84); bones.get(`hand_${side}`)?.scale.setScalar(1 / 0.84); }
  }
  else if (L.build === "sturdy") for (const n of ["spine_02", "spine_03"]) bones.get(n)?.scale.set(1.06, 1, 1.06);
  else if (L.build === "slim") for (const n of ["spine_02", "spine_03"]) bones.get(n)?.scale.set(0.95, 1, 0.95);
  // pose the body in its idle stance first (the bind pose is a T-pose), so things held or worn sit right while animating
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const [n, c] of lib.clips) actions.set(n, mixer.clipAction(c));
  actions.get("Idle_Loop")?.play(); mixer.update(0);
  wrap.updateMatrixWorld(true);

  // accessories, placed in world space at the idle pose (wrap has no parent yet), then attached to their bone
  const head = bones.get("Head"), handR = bones.get("hand_r"), handL = bones.get("hand_l"), chest = bones.get("spine_03"), pelvis = bones.get("pelvis");
  const box = new THREE.Box3(); model.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && /Superhero/.test(((o as THREE.Mesh).material as THREE.Material).name)) box.expandByObject(o); });
  const topY = (box.max.y - box.min.y > 0.5 ? box.max.y : H); // in wrap space (already scaled)
  const hp = new THREE.Vector3(); head?.getWorldPosition(hp);
  const hs = Math.max(0.08, (topY - hp.y) * 0.5) ; // half head height above the neck joint
  const at = (o: THREE.Object3D, bone: THREE.Object3D | undefined, pos: THREE.Vector3, rot = new THREE.Euler()) => {
    if (!bone) return; o.position.copy(pos); o.rotation.copy(rot); o.updateMatrixWorld(true); bone.attach(o); // pos is in world space (wrap has no parent yet)
    o.traverse((x) => { if ((x as THREE.Mesh).isMesh) { x.castShadow = true; } });
  };
  const hatC = L.hatColor ?? (L.hat === "straw" ? "#d8b46a" : L.hat === "cap" ? "#b3262c" : "#6b4a2e");
  if (hatOn && head) {
    const g = new THREE.Group(); const r = hs * 1.02;
    if (L.hat === "felt" || L.hat === "straw") {
      const hm = L.hat === "straw" ? pbr("wood", hatC, { rough: 0.9, repeat: 3, normal: 0.6, side: THREE.DoubleSide }) : pbr("wool", hatC, { rough: 0.85, repeat: 2, normal: 0.7, side: THREE.DoubleSide });
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(r * (L.hat === "straw" ? 1.9 : 1.6), r * (L.hat === "straw" ? 1.95 : 1.65), r * 0.06, 28), hm); g.add(brim);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.82, r * 0.98, r * 0.95, 24, 1), hm); crown.position.y = r * 0.48; g.add(crown);
      const dent = new THREE.Mesh(new THREE.SphereGeometry(r * 0.82, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), hm); dent.scale.y = 0.35; dent.position.y = r * 0.95; g.add(dent);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.985, r * 0.995, r * 0.2, 24, 1, true), mat(L.hat === "straw" ? "#6a4528" : "#2c1f16", { rough: 0.7 })); band.position.y = r * 0.12; g.add(band);
      at(g, head, new THREE.Vector3(0, topY - hs * 0.42, hp.z - hs * 0.04), new THREE.Euler(-0.08, 0, 0.04));
    } else {
      const cm = pbr("fabric", hatC, { rough: 0.9, repeat: 2, normal: 0.8 });
      const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 1.02, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), cm); g.add(cap);
      if (L.hat === "cap") { const v = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.75, r * 0.75, r * 0.05, 20, 1, false, -Math.PI / 2, Math.PI), cm); v.scale.z = 0.8; v.position.set(0, r * 0.02, r * 0.62); v.rotation.x = 0.12; g.add(v); }
      at(g, head, new THREE.Vector3(0, topY - hs * 0.82, hp.z - hs * 0.02), new THREE.Euler(-0.15, 0, 0));
    }
  }
  if (L.glasses && head) {
    const g = new THREE.Group(); const fr = mat("#1f1f22", { rough: 0.35, metal: 0.4 }); const er = hs * 0.24;
    for (const x of [-1, 1]) { const t = new THREE.Mesh(new THREE.TorusGeometry(er, er * 0.12, 8, 20), fr); t.position.x = x * hs * 0.36; g.add(t); }
    const br = new THREE.Mesh(new THREE.CylinderGeometry(er * 0.1, er * 0.1, hs * 0.24, 6), fr); br.rotation.z = Math.PI / 2; g.add(br);
    at(g, head, new THREE.Vector3(0, topY - hs * 0.92, hp.z + hs * 0.86));
  }
  // shoes over the feet (the library body is barefoot)
  const shoeM = mat(L.shoes ?? "#3b2a20", { rough: 0.55 });
  for (const side of ["l", "r"]) {
    const ft = bones.get(`foot_${side}`), ball = bones.get(`ball_${side}`); if (!ft || !ball) continue;
    const a = new THREE.Vector3(), b = new THREE.Vector3(); ft.getWorldPosition(a); ball.getWorldPosition(b);
    const dir = b.clone().sub(a); dir.y = 0; const len = Math.max(0.12 * scale, dir.length() * 2.1); dir.normalize();
    const shoe = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 10), shoeM); shoe.scale.set(0.11 * scale, 0.085 * scale, len);
    const sole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 16), mat("#2a221c", { rough: 0.8 })); sole.scale.set(0.115 * scale, 0.02 * scale, len * 1.02);
    const g = new THREE.Group(); g.add(shoe); g.add(sole); shoe.position.y = 0.04 * scale; sole.position.y = 0.01 * scale;
    at(g, ft, new THREE.Vector3((a.x + b.x) / 2, 0, (a.z + b.z) / 2).addScaledVector(dir, -0.01 * scale), new THREE.Euler(0, Math.atan2(dir.x, dir.z), 0));
  }
  let skirt: THREE.Object3D | undefined;
  // skirts / long coats: a flared fabric shell from the waist (the legs move inside it)
  if ((L.dress || (L.coat && (L.hunch ?? 0) > 0.2)) && pelvis) {
    const pp = new THREE.Vector3(); pelvis.getWorldPosition(pp);
    const len = pp.y * (L.dress ? 0.55 : 0.5), m = pbr(L.dress ? "fabric" : "wool", L.dress ? L.shirt : L.coat!, { rough: 0.92, repeat: 2, normal: 0.8, side: THREE.DoubleSide });
    const sk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.3 * scale, len, 24, 3, true), m);
    at(sk, pelvis, new THREE.Vector3(0, pp.y + 0.06 * scale - len / 2, pp.z)); skirt = sk;
  }
  if (rig.cane && (handR || handL)) {
    const hand = rig.sack ? handL : handR; const p = new THREE.Vector3(); hand?.getWorldPosition(p);
    const cm = pbr("wood", "#7a5130", { rough: 0.6, normal: 0.5 }); const g = new THREE.Group(); const len = p.y + 0.02;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, len, 8), cm); shaft.position.y = -len / 2 + 0.02; g.add(shaft);
    const hook = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 8, 16, Math.PI), cm); hook.position.set(0, 0.03, -0.045); hook.rotation.y = Math.PI / 2; g.add(hook);
    at(g, hand, new THREE.Vector3(p.x, p.y, p.z + 0.03));
  }
  if (rig.sack && chest) {
    const s = rig.sack; s.parent?.remove(s); s.position.set(0, 0, 0); s.rotation.set(0, 0, 0);
    const cp = new THREE.Vector3(); chest.getWorldPosition(cp);
    const g = new THREE.Group(); g.add(s);
    at(g, chest, new THREE.Vector3(-0.12 * scale, cp.y + 0.05, cp.z - 0.26 * scale), new THREE.Euler(1.0, 0.1, 0.2));
  }

  const procedural: THREE.Object3D[] = [];
  rig.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) procedural.push(o); });
  const s: Skinned = { root: wrap, mixer, actions, current: "", bones, scale, hunch: L.hunch ?? 0, shown: false, procedural, skirt };
  rig.root.add(wrap); rig.skinned = s;
  rig.sack = undefined; rig.cane = undefined; // now on the bones
  show(s, true);
  s.current = "Idle_Loop";
  { const hb = bones.get("Head"); if (hb) { rig.root.updateMatrixWorld(true); s.headRest = rig.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(hb.getWorldQuaternion(new THREE.Quaternion())); } } // v4.2 (bind pose: upright)
  mixer.update(Math.random() * 2);
  return s;
}

function show(s: Skinned, skinned: boolean) {
  if (s.shown === skinned) return;
  s.shown = skinned; s.root.visible = skinned;
  for (const o of s.procedural) o.visible = !skinned;
}
function play(s: Skinned, name: string, fade = 0.3, timeScale = 1) {
  const a = s.actions.get(name) ?? s.actions.get("Idle_Loop"); if (!a) return;
  a.timeScale = timeScale;
  if (s.current === name) return;
  const prev = s.actions.get(s.current);
  a.reset().setEffectiveWeight(1).play();
  if (prev && fade > 0) prev.crossFadeTo(a, fade, true); else prev?.stop();
  s.current = name;
}

/** Per frame: picks the clip for the pose/speed, keeps feet in step with the ground speed, adds the elder's hunch. */
export function animateSkinned(r: Rig, dt: number, speed: number, pose: Pose) {
  const s = r.skinned; if (!s) return;
  if (pose === "sleep" || pose === "swing") { show(s, false); return; } // lying down / on a swing: the storybook rig has that pose
  show(s, true);
  if (s.skirt) s.skirt.visible = pose !== "sit";
  const k = s.scale; const old = s.hunch > 0.25;
  if (pose === "sit") play(s, r.talking ? "Sitting_Talking_Loop" : "Sitting_Idle_Loop", 0.4);
  else if (pose === "crouch") play(s, speed > 0.2 ? "Crouch_Fwd_Loop" : "Crouch_Idle_Loop", 0.25, speed > 0.2 ? speed / (1.0 * k) : 1);
  else if (speed > 3.6 && !old) play(s, "Jog_Fwd_Loop", 0.25, speed / (3.4 * k));
  else if (speed > 0.25) play(s, old ? "Walk_Formal_Loop" : "Walk_Loop", 0.25, speed / ((old ? 1.2 : 1.45) * k));
  else play(s, r.talking ? "Idle_Talking_Loop" : "Idle_Loop", 0.4, old ? 0.8 : 1);
  s.mixer.update(dt);
  // additive touches after the clip: elder's stoop, turning the head toward a look target
  if (old) { const sp = s.bones.get("spine_02"), nk = s.bones.get("neck_01"); if (sp) sp.rotateX(-s.hunch * 0.35); if (nk) nk.rotateX(s.hunch * 0.25); }
  const hd = s.bones.get("Head"); if (hd && r.look) hd.rotateY(r.look * 0.8);
}

// ---------- v4.1 gestures on the library bodies ----------
// The gesture poses (life.ts) are written for the storybook rig, which keeps animating underneath the skinned body. While a
// gesture plays, each arm bone of the library skeleton (Mixamo / Unreal-style names) is turned so it points where the
// storybook arm points (direction retarget in world space: no axis conventions needed), blended by the gesture's weight;
// head and spine get the gesture's nod / tilt / bow as world-axis turns. The clip (idle, talk, walk) stays underneath.
const LIMBS: Array<[keyof Rig, string, string]> = [["armR", "upperarm_r", "lowerarm_r"], ["foreR", "lowerarm_r", "hand_r"], ["armL", "upperarm_l", "lowerarm_l"], ["foreL", "lowerarm_l", "hand_l"]];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _w = new THREE.Quaternion(), _id = new THREE.Quaternion();
function boneByName(s: Skinned, n: string): THREE.Bone | undefined { return s.bones.get(n) ?? s.bones.get(n.replace(/_([lr])$/, (_m, c) => `_${c.toUpperCase()}`)); }
/** Turn a bone in world space by quaternion q (keeps the parent chain). */
function turnWorld(b: THREE.Bone, q: THREE.Quaternion) {
  b.updateWorldMatrix(true, false);
  const pw = b.parent ? b.parent.getWorldQuaternion(_p) : _p.identity();
  b.getWorldQuaternion(_w); _w.premultiply(q); b.quaternion.copy(pw.invert().multiply(_w));
  b.updateMatrixWorld(true);
}
/**
 * After the clip and the storybook gesture (call once per frame): w = the gesture's weight (0 = clip only), hands = which
 * arms the gesture uses (0 none, 1 one, 2 both), head/torso = the gesture's extra nod/turn (radians, storybook axes).
 */
export function retargetGesture(r: Rig, w: number, o: { left?: boolean; hands?: number; head?: [number, number, number]; torso?: [number, number, number] } = {}): number {
  const s = r.skinned; if (!s || !s.shown || w < 0.02) return 0;
  let moved = 0;
  const yaw = r.root.rotation.y, right = _d.set(Math.cos(yaw), 0, -Math.sin(yaw)).clone(), up = new THREE.Vector3(0, 1, 0);
  if (o.hands) for (const [j, bn, cn] of LIMBS) {
    const left = (j as string).endsWith("L"); if (o.hands === 1 && left !== !!o.left) continue;
    const src = r[j] as THREE.Object3D, b = boneByName(s, bn), c = boneByName(s, cn); if (!src || !b || !c) continue;
    src.updateWorldMatrix(true, false); const want = _a.set(0, -1, 0).applyQuaternion(src.getWorldQuaternion(_q)).normalize().clone();
    b.updateWorldMatrix(true, true); const now = c.getWorldPosition(_b).sub(b.getWorldPosition(_a)).normalize();
    if (now.lengthSq() < 0.5) continue;
    const q = new THREE.Quaternion().setFromUnitVectors(now, want); q.slerp(_id, 1 - Math.min(1, w));
    moved += 2 * Math.acos(Math.min(1, Math.abs(q.w)));
    turnWorld(b, q);
  }
  const hd = boneByName(s, "Head"), sp = boneByName(s, "spine_03") ?? boneByName(s, "spine_02");
  const nodTurn = (b: THREE.Bone | undefined, v?: [number, number, number]) => {
    if (!b || !v) return; const k = Math.min(1, w);
    if (Math.abs(v[0]) > 1e-3) turnWorld(b, new THREE.Quaternion().setFromAxisAngle(right, v[0] * k)); // nod / bow (storybook +x = head down)
    if (Math.abs(v[1]) > 1e-3) turnWorld(b, new THREE.Quaternion().setFromAxisAngle(up, v[1] * k)); // shake / look
    moved += Math.abs(v[0] * k) + Math.abs(v[1] * k);
  };
  nodTurn(hd, o.head); nodTurn(sp, o.torso);
  return moved;
}
