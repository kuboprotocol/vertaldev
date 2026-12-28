// Vertal Game Kit 3D · world builder: terrain, sky, light, props and colliders from data (engine file, do not edit).
// v2: procedural PBR textures (grass, dirt, cobble, asphalt, plaster, clay tiles, wood, bark, leaves), gable-roof houses
// with framed windows and shutters, a cloud sky with sun/moon glow that also lights the scene (PMREM environment),
// wind in the grass, and colliders with heights so the camera can ray-test walls, stalls and trees.
import * as THREE from "three";
import { SWING, SwingBody } from "./swing";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { cullChunks } from "./quality";
import { compactRig } from "./characters";
const CHUNK = 40;
/** v3.9: LOD cell for trees (full and light versions swap per cell). */
const TREE_CELL = 16;
/** v3.9: small seeded random for the light trees (independent of the full trees' draws). */
function lodRng(seed: number) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return (s % 100000) / 100000; }; }
import { mat } from "./characters";
import { pbr, setTextureQuality, tex } from "./textures";
import { dressWorld, swayDecor } from "./environment";
import type { PropDef, TimeOfDay, Vec2, Weather, WorldDef } from "./types";
import { hills, rng } from "./util";
import { SpatialGrid, findPath, penetration, type V2 } from "./collision";

/** `edge` = v3.8.1 border tree: blocks walking only (the camera and the dialogue spots ignore it). */
export interface Collider { x: number; z: number; r?: number; hw?: number; hd?: number; rot?: number; h?: number; y0?: number; id?: string; kind?: string; edge?: boolean }

interface Light { sky: [string, string, string]; fog: string; fogD: [number, number]; sun: string; sunI: number; hemi: [string, string, number]; sunPos: [number, number, number]; lamps: number; windows: number; stars: number; moon: boolean; exposure: number; clouds: number; cloudC: string; env: number; glow: string }
const LIGHT: Record<TimeOfDay, Light> = {
  morning: { sky: ["#6f9fd0", "#f0d6b4", "#fff0d8"], fog: "#e3d6c0", fogD: [35, 160], sun: "#ffe0b0", sunI: 2.6, hemi: ["#cfe2f3", "#7a6a4f", 0.7], sunPos: [-40, 30, 30], lamps: 0, windows: 0.12, stars: 0, moon: false, exposure: 0.95, clouds: 0.55, cloudC: "#fff1e0", env: 0.7, glow: "#ffd9a0" },
  noon: { sky: ["#3f7fc4", "#9cc4e6", "#e6f0f5"], fog: "#d2e0ea", fogD: [45, 190], sun: "#fff6e5", sunI: 3.0, hemi: ["#d8ecff", "#7d6c4d", 0.75], sunPos: [10, 70, 20], lamps: 0, windows: 0.04, stars: 0, moon: false, exposure: 0.92, clouds: 0.45, cloudC: "#ffffff", env: 0.8, glow: "#fff4d8" },
  dusk: { sky: ["#232a58", "#c45f76", "#f5a35a"], fog: "#6a4f63", fogD: [22, 125], sun: "#ffad70", sunI: 1.7, hemi: ["#8d7fb5", "#3b2a2a", 0.5], sunPos: [-60, 10, -20], lamps: 1, windows: 1, stars: 0.3, moon: false, exposure: 1.05, clouds: 0.6, cloudC: "#ffb38a", env: 0.55, glow: "#ff9a5c" },
  night: { sky: ["#070d24", "#16264a", "#2f4670"], fog: "#1b2742", fogD: [12, 85], sun: "#9fb7e8", sunI: 0.9, hemi: ["#3a4f7a", "#141821", 0.42], sunPos: [30, 50, -40], lamps: 1, windows: 1, stars: 1, moon: true, exposure: 1.18, clouds: 0.35, cloudC: "#43557d", env: 0.45, glow: "#9fb7ff" },
  moonless: { sky: ["#04060d", "#0b1222", "#182134"], fog: "#0e141f", fogD: [8, 62], sun: "#6f82b0", sunI: 0.35, hemi: ["#26324d", "#0b0d12", 0.32], sunPos: [30, 50, -40], lamps: 1, windows: 0.7, stars: 0.8, moon: false, exposure: 1.25, clouds: 0.25, cloudC: "#1c2538", env: 0.3, glow: "#33415f" },
};

const SKY_VS = "varying vec3 vP; void main(){ vP = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }";
const SKY_FS = `
uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 glowC; uniform vec3 cloudC; uniform float clouds; uniform float time; uniform float moon;
varying vec3 vP;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float t = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ t += n(p) * a; p *= 2.03; a *= 0.5; } return t; }
void main(){
  vec3 d = normalize(vP); float y = d.y;
  vec3 c = y > 0.0 ? mix(mid, top, smoothstep(0.0, 0.6, y)) : mix(mid, bot, smoothstep(0.0, -0.3, y));
  c = mix(bot, c, smoothstep(-0.06, 0.14, y));
  float s = max(dot(d, normalize(sunDir)), 0.0);
  c += glowC * (pow(s, 6.0) * 0.35 + pow(s, 64.0) * 0.6) * (1.0 - moon * 0.6);
  c += glowC * pow(s, 900.0) * 3.0 * (1.0 - moon);
  if (y > 0.0) {
    vec2 uv = d.xz / (y + 0.12) * 1.4 + vec2(time * 0.006, time * 0.002);
    float cl = smoothstep(1.0 - clouds, 1.25 - clouds * 0.5, fbm(uv));
    float lit = 0.6 + 0.4 * pow(s, 3.0);
    c = mix(c, cloudC * lit, cl * smoothstep(0.0, 0.25, y) * 0.85);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class World {
  group = new THREE.Group();
  colliders: Collider[] = [];
  /** v4.1: sight-only solids (a signpost's board, up off the ground): the camera and face checks see them, walking does not. */
  sight: Collider[] = [];
  /** v4.2: every swing on the map (a real pendulum with a seat to ride). */
  swings: SwingBody[] = [];
  props = new Map<string, THREE.Object3D>();
  propDefs = new Map<string, PropDef>();
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private skyMat: THREE.ShaderMaterial;
  private stars: THREE.Points;
  private moon: THREE.Mesh;
  private lampLights: THREE.PointLight[] = [];
  private lampGlows: THREE.Sprite[] = [];
  private windowMats: THREE.MeshStandardMaterial[] = [];
  /** v2.1: warm light that spills from doors and windows of the houses nearest the player (a small pool moved around). */
  private doors: THREE.Vector3[] = [];
  private porch: THREE.PointLight[] = [];
  private porchI = 0;
  private porchT = 0;
  private mist: THREE.Points;
  private fill: THREE.DirectionalLight;
  private grassMat: THREE.MeshStandardMaterial | null = null;
  private windU = { value: 0 };
  private envScene = new THREE.Scene();
  private pmrem: THREE.PMREMGenerator | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  amp: number;
  time: TimeOfDay = "dusk";

  /** v3.9: ids the story shows, hides or moves (they keep their own meshes); every other prop with an id is merged like scenery. */
  private dynamicIds: Set<string> | null = null;
  constructor(private scene: THREE.Scene, public def: WorldDef, private quality: string, dynamicIds?: Set<string>) {
    this.dynamicIds = dynamicIds ?? null;
    setTextureQuality(quality);
    this.amp = (def.hilliness ?? 0.4) * 1.2;
    scene.add(this.group);
    // sky dome (also rendered into the environment map so PBR surfaces pick up the sky colour)
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
      uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, glowC: { value: new THREE.Color() }, cloudC: { value: new THREE.Color() }, clouds: { value: 0.5 }, time: { value: 0 }, moon: { value: 0 } },
      vertexShader: SKY_VS, fragmentShader: SKY_FS,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), this.skyMat);
    sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), this.skyMat));
    // stars
    const sg = new THREE.BufferGeometry(); const sp: number[] = []; const r = rng(7);
    for (let i = 0; i < 1400; i++) { const t = r() * Math.PI * 2, p = Math.acos(r() * 0.92); sp.push(Math.cos(t) * Math.sin(p) * 380, Math.cos(p) * 380, Math.sin(t) * Math.sin(p) * 380); }
    sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: "#fff8e6", size: 1.5, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }));
    scene.add(this.stars);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(9, 32, 20), new THREE.MeshBasicMaterial({ color: "#fdf4d8", fog: false }));
    this.moon.position.set(120, 150, -260); scene.add(this.moon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: "#bcd0ff", transparent: true, opacity: 0.5, depthWrite: false, fog: false }));
    halo.scale.set(110, 110, 1); this.moon.add(halo);
    // light
    this.hemi = new THREE.HemisphereLight(); scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = quality !== "low";
    const sz = quality === "high" || quality === "cinematic" ? 2048 : 1024;
    this.sun.shadow.mapSize.set(sz, sz);
    const c = this.sun.shadow.camera; const ext = quality === "high" || quality === "cinematic" ? 32 : 28; c.left = -ext; c.right = ext; c.top = ext; c.bottom = -ext; c.near = 1; c.far = 220;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 3;
    scene.add(this.sun); scene.add(this.sun.target);
    this.fill = new THREE.DirectionalLight("#ffe6c4", 0.5); scene.add(this.fill); scene.add(this.fill.target);
    // the pool is created up front with a fixed size so moving it never recompiles shaders
    for (let i = 0; i < (quality === "low" ? 0 : quality === "medium" ? 2 : 4); i++) { const l = new THREE.PointLight("#ffb866", 0, 9, 1.6); l.castShadow = false; scene.add(l); this.porch.push(l); }
    scene.fog = new THREE.Fog("#000", 10, 100);
    // mist near the ground
    const mg = new THREE.BufferGeometry(); const mp: number[] = [];
    for (let i = 0; i < 220; i++) { const x = (r() - 0.5) * def.size * 2, z = (r() - 0.5) * def.size * 2; mp.push(x, this.height(x, z) + 0.5 + r() * 1.6, z); }
    mg.setAttribute("position", new THREE.Float32BufferAttribute(mp, 3));
    this.mist = new THREE.Points(mg, new THREE.PointsMaterial({ map: glowTex(), color: "#c8d4ee", size: 9, transparent: true, opacity: 0.07, depthWrite: false }));
    scene.add(this.mist);
    this.buildGround();
    for (const road of def.roads ?? []) this.buildRoad(road.points, road.width ?? 5, road.surface ?? "dirt");
    this.staticGroup = new THREE.Group();
    for (const p of def.props) this.addProp(p);
    this.buildBorder();
    // v3.8.1: keep people inside the border tree line (the square's corners reached past it); never cut off a story spot
    { const S = def.size; let far = 0; const at = (v: Vec2) => { if (Math.abs(v[0]) <= S && Math.abs(v[1]) <= S) far = Math.max(far, Math.hypot(v[0], v[1])); };
      for (const p of def.props) at(p.at); for (const v of Object.values(def.spots ?? {})) at(v as Vec2);
      this.bound = Math.max(S + 3.5, far + 1.5); }
    // v3.5 environment kit: kerbs, pebbles, wildflowers, flower pots and boxes, laundry lines (decor only, no colliders)
    try { this.decor = dressWorld({ group: this.group, staticRoot: this.staticGroup!, height: (x, z) => this.height(x, z), isRoad: (x, z, m) => this.onRoad(x, z, m), insideAny: (p, pad) => this.insideAny(p, pad) }, def, quality); }
    catch (e) { console.warn("[vgk] street dressing skipped:", e); }
    this.mergeStatic();
  }
  private staticGroup: THREE.Group | null = null;
  /** v3.7: merged static world pieces, one per material per cell (distance culling + far shadows off). */
  chunks: THREE.Mesh[] = [];
  /** v3.7: hide cells past the fog and stop far cells casting shadows (call once per frame with the camera position). */
  cull(cam: THREE.Vector3) {
    const fog = this.scene.fog as THREE.Fog | null;
    const far = Math.max(60, (fog?.far ?? 200) + 30);
    const shadowD = this.quality === "high" || this.quality === "cinematic" ? 70 : 45;
    cullChunks(this.chunks, cam, far, shadowD);
    // v3.9 tree LOD: full trees near the camera, the light version (same silhouette, ~8× fewer triangles, one draw call per
    // 16 m cell) further out; swapped per cell by the distance to the cell's nearest trees
    if (this.treeHi.length || this.treeLo.length) {
      const lodD = this.lodDistance();
      const dC = (m: THREE.Mesh) => { const s = m.geometry.boundingSphere!; return Math.max(0, Math.hypot(s.center.x - cam.x, s.center.z - cam.z) - s.radius * 0.7); }; // ~nearest tree of the cell
      for (const m of this.treeHi) { const d = dC(m); m.visible = d < lodD && d < far; m.castShadow = d < shadowD; }
      for (const m of this.treeLo) { const d = dC(m); m.visible = d >= lodD && d < far; m.castShadow = false; }
    }
  }
  /** v3.9: full-detail trees in cells whose centre is within this distance of the camera (by quality). */
  lodDistance() { return this.quality === "low" ? 34 : this.quality === "medium" ? 46 : this.quality === "high" ? 60 : 80; }
  /** v3.9 tree LOD meshes: full (merged, per material per cell) and light (one per cell). */
  treeHi: THREE.Mesh[] = [];
  treeLo: THREE.Mesh[] = [];
  private lodTrees = 0;
  /** v3.9: LOD facts for the self-test / tests. */
  lodStats() { return { trees: this.lodTrees, hiMeshes: this.treeHi.length, loMeshes: this.treeLo.length, hiVisible: this.treeHi.filter((m) => m.visible).length, loVisible: this.treeLo.filter((m) => m.visible).length, distance: this.lodDistance() }; }
  /** Builds the light trees: trunk (6 sides) + 3–5 lumpy leaf balls (80 triangles each) in the tree's tones, vertex-coloured. */
  private buildTreeLod(trees: Array<{ x: number; z: number; k: number; col: string; y: number; seed: number }>) {
    this.lodTrees = trees.length; if (!trees.length) return;
    const cells = new Map<string, THREE.BufferGeometry[]>();
    const ball = (() => { const g = new THREE.IcosahedronGeometry(1, 1); const p = g.attributes.position as THREE.BufferAttribute; const v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + Math.sin(v.x * 4.1) * Math.cos(v.y * 3.7) * Math.sin(v.z * 4.6) * 0.12; v.multiplyScalar(k); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; })();
    const paint = (g: THREE.BufferGeometry, c: THREE.Color) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g; };
    const barkC = new THREE.Color("#5a3e2a");
    for (const tr of trees) {
      const r = lodRng(tr.seed), k = tr.k, base = new THREE.Color(tr.col).multiplyScalar(0.92);
      const list: THREE.BufferGeometry[] = [];
      const trunk = new THREE.CylinderGeometry(0.16 * k, 0.3 * k, 2.8 * k, 6, 1).toNonIndexed(); trunk.translate(tr.x, tr.y + 1.4 * k, tr.z); list.push(paint(trunk, barkC));
      const n = k > 1.5 ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const b = ball.clone().toNonIndexed(), s = (0.95 + r() * 0.35) * k * (k > 1.5 ? 1.05 : 1.15);
        b.scale(s * 1.25, s, s * 1.25); b.translate(tr.x + (r() - 0.5) * 1.6 * k, tr.y + 3.0 * k + r() * 1.1 * k, tr.z + (r() - 0.5) * 1.6 * k);
        list.push(paint(b, base.clone().offsetHSL(0, 0, (r() - 0.5) * 0.06)));
      }
      const key = `${Math.floor(tr.x / TREE_CELL)}|${Math.floor(tr.z / TREE_CELL)}`;
      if (!cells.has(key)) cells.set(key, []); cells.get(key)!.push(...list);
    }
    const mt = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    for (const list of cells.values()) {
      for (const g of list) { if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); }
      const merged = mergeGeometries(list, false); if (!merged) continue;
      merged.computeBoundingSphere();
      const m = new THREE.Mesh(merged, mt); m.castShadow = false; m.receiveShadow = true; m.visible = false;
      this.group.add(m); this.treeLo.push(m);
    }
  }
  /** v3.5: how many decorations the environment kit added. */
  decor = 0;

  /** Merge every prop that never changes into one mesh per material (hundreds of draw calls → a few dozen). */
  private mergeStatic() {
    const g = this.staticGroup!; this.staticGroup = null;
    g.updateMatrixWorld(true);
    const byMat = new Map<string, { mt: THREE.Material; list: THREE.BufferGeometry[] }>();
    const keep: THREE.Object3D[] = [];
    const trees: Array<{ x: number; z: number; k: number; col: string; y: number; seed: number }> = [];
    let treePart = false;
    const push = (mt: THREE.Material, geo: THREE.BufferGeometry, mw: THREE.Matrix4) => {
      for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") geo.deleteAttribute(k);
      if (!geo.attributes.uv) geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      geo.clearGroups(); geo.applyMatrix4(mw);
      // v3.7: one mesh per material per 40 m cell (was one per material for the whole map) → the GPU skips what is off
      // screen (frustum culling) and far cells can be hidden / stop casting shadows (cull())
      geo.computeBoundingBox(); const c = geo.boundingBox!.getCenter(new THREE.Vector3());
      const cs = treePart ? TREE_CELL : CHUNK; // v3.9: trees in smaller cells so the full/light swap follows the camera closely
      const key = `${mt.uuid}|${Math.floor(c.x / cs)}|${Math.floor(c.z / cs)}${treePart ? "|t" : ""}`;
      if (!byMat.has(key)) byMat.set(key, { mt, list: [] });
      byMat.get(key)!.list.push(geo);
    };
    g.traverse((o) => {
      if (o.userData.lodTree) trees.push(o.userData.lodTree);
      const m = o as THREE.Mesh;
      if (!m.isMesh) { if ((o as THREE.Sprite).isSprite || (o as THREE.Light).isLight) keep.push(o); return; }
      treePart = !!m.parent?.userData.lodTree;
      const base = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      if (Array.isArray(m.material)) {
        for (const gr of base.groups) {
          const part = new THREE.BufferGeometry();
          for (const [k, a] of Object.entries(base.attributes)) { const at = a as THREE.BufferAttribute; part.setAttribute(k, new THREE.BufferAttribute((at.array as Float32Array).slice(gr.start * at.itemSize, (gr.start + gr.count) * at.itemSize), at.itemSize)); }
          push(m.material[gr.materialIndex ?? 0], part, m.matrixWorld);
        }
      } else push(m.material as THREE.Material, base, m.matrixWorld);
    });
    for (const [key, { mt, list }] of byMat) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mt); mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh);
      if (key.endsWith("|t")) this.treeHi.push(mesh); else this.chunks.push(mesh);
    }
    this.buildTreeLod(trees);
    for (const o of keep) { const w = new THREE.Vector3(); o.getWorldPosition(w); this.group.add(o); o.position.copy(w); }
  }

  height(x: number, z: number) { return hills(x, z, this.amp); }

  setTime(t: TimeOfDay, renderer: THREE.WebGLRenderer) {
    this.time = t;
    const L = LIGHT[t];
    const u = this.skyMat.uniforms;
    u.top.value.set(L.sky[0]); u.mid.value.set(L.sky[1]); u.bot.value.set(L.sky[2]);
    u.glowC.value.set(L.glow); u.cloudC.value.set(L.cloudC); u.clouds.value = L.clouds; u.moon.value = L.moon || t === "moonless" ? 1 : 0;
    u.sunDir.value.set(...L.sunPos).normalize();
    if (L.moon) u.sunDir.value.copy(this.moon.position).normalize();
    const fog = this.scene.fog as THREE.Fog; fog.color.set(L.fog); fog.near = L.fogD[0]; fog.far = L.fogD[1];
    this.sun.color.set(L.sun); this.sun.intensity = L.sunI; this.sun.position.set(...L.sunPos);
    this.hemi.color.set(L.hemi[0]); this.hemi.groundColor.set(L.hemi[1]); this.hemi.intensity = L.hemi[2];
    (this.stars.material as THREE.PointsMaterial).opacity = L.stars;
    this.stars.visible = L.stars > 0; this.moon.visible = L.moon;
    for (const l of this.lampLights) l.intensity = L.lamps * 14;
    this.porchI = L.windows > 0.3 ? 5.5 * L.windows : 0; this.porchT = 0;
    for (const g of this.lampGlows) g.visible = L.lamps > 0;
    for (const m of this.windowMats) m.emissiveIntensity = L.windows * 2.2;
    (this.mist.material as THREE.PointsMaterial).opacity = t === "noon" ? 0.015 : t === "morning" ? 0.05 : 0.08;
    renderer.toneMappingExposure = L.exposure;
    // image-based light from the sky
    try {
      if (!this.pmrem) this.pmrem = new THREE.PMREMGenerator(renderer);
      this.envRT?.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0.04);
      this.scene.environment = this.envRT.texture;
      (this.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = L.env;
    } catch { /* environment light is optional */ }
  }

  /** v3.5 weather on top of the time of day: rain = overcast sky, dimmer sun, closer fog; mist = low fog. Call after setTime. */
  setWeather(w: Weather) {
    const L = LIGHT[this.time]; const fog = this.scene.fog as THREE.Fog; const u = this.skyMat.uniforms;
    fog.near = L.fogD[0]; fog.far = L.fogD[1]; this.sun.intensity = L.sunI; u.clouds.value = L.clouds; u.cloudC.value.set(L.cloudC);
    if (w === "rain") {
      fog.near = L.fogD[0] * 0.45; fog.far = L.fogD[1] * 0.5; this.sun.intensity = L.sunI * 0.4; u.clouds.value = 0.97;
      u.cloudC.value.multiplyScalar(0.55); fog.color.lerp(new THREE.Color("#7d8794"), this.time === "noon" || this.time === "morning" ? 0.5 : 0.15);
    } else if (w === "mist") {
      fog.near = L.fogD[0] * 0.3; fog.far = L.fogD[1] * 0.45; (this.mist.material as THREE.PointsMaterial).opacity = 0.16;
    }
  }

  /** Soft key light from the camera so faces read at night. */
  /** v3.6: where the sun/moon is for the current time of day (direction, not normalised). */
  sunPos(): [number, number, number] { return LIGHT[this.time].sunPos; }
  fillFrom(cam: THREE.Vector3, target: THREE.Vector3) {
    this.fill.position.copy(cam).add(new THREE.Vector3(0, 2, 0)); this.fill.target.position.copy(target);
    this.fill.intensity = this.time === "noon" ? 0.2 : this.time === "morning" ? 0.3 : 0.6;
  }
  /** Keep the shadow camera around the player. */
  follow(p: THREE.Vector3) {
    const L = LIGHT[this.time];
    const d = new THREE.Vector3(...L.sunPos).normalize().multiplyScalar(80);
    this.sun.position.set(p.x + d.x, p.y + d.y, p.z + d.z);
    this.sun.target.position.copy(p);
    // warm door/window spill on the nearest houses (re-picked a few times a second)
    if (this.porch.length && (this.porchT -= 1) <= 0) {
      this.porchT = 20;
      const near = this.doors.map((d) => ({ d, k: (d.x - p.x) ** 2 + (d.z - p.z) ** 2 })).sort((a, b) => a.k - b.k);
      this.porch.forEach((l, i) => { const n = near[i]; if (n && n.k < 30 * 30) { l.position.copy(n.d); l.intensity = this.porchI; } else l.intensity = 0; });
    }
  }

  private buildGround() {
    const S = this.def.size + 34;
    const seg = this.quality === "low" ? 80 : 140;
    const g = new THREE.PlaneGeometry(S * 2, S * 2, seg, seg); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const col: number[] = []; const base = new THREE.Color(this.def.ground ?? "#5f7a3c"); const r = rng(3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, this.height(x, z));
      uv.setXY(i, x / 7, z / 7);
      const n = Math.sin(x * 0.13) * Math.cos(z * 0.11) * 0.5 + Math.sin((x + z) * 0.05) * 0.5;
      const c = base.clone().offsetHSL((r() - 0.5) * 0.015 + n * 0.02, n * 0.04, (r() - 0.5) * 0.04 + n * 0.05);
      col.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const t = tex.grass();
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1 });
    m.normalScale.setScalar(0.8);
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true; this.group.add(mesh);
    // grass blades (instanced, swaying in the wind)
    // a tuft = 7 bent blades; normals point up so tufts light like the ground they grow from
    const blades: THREE.BufferGeometry[] = []; const rb = rng(5);
    for (let k = 0; k < 7; k++) {
      const h = 0.18 + rb() * 0.2;
      const b = new THREE.PlaneGeometry(0.035, h, 1, 3); b.translate(0, h / 2, 0);
      const bp = b.attributes.position as THREE.BufferAttribute; const lean = (rb() - 0.5) * 0.5;
      for (let i = 0; i < bp.count; i++) { const y = bp.getY(i); bp.setX(i, bp.getX(i) * (1 - y / (h * 1.05)) + lean * y); bp.setZ(i, y * y * 0.6); }
      b.rotateY(rb() * Math.PI * 2); b.translate((rb() - 0.5) * 0.12, 0, (rb() - 0.5) * 0.12);
      const nn = b.attributes.normal as THREE.BufferAttribute; for (let i = 0; i < nn.count; i++) nn.setXYZ(i, 0, 1, 0);
      blades.push(b);
    }
    const blade = mergeGeometries(blades, false)!;
    const n = this.quality === "low" ? 900 : this.quality === "medium" ? 3200 : this.quality === "cinematic" ? 11000 : 7000;
    const gm = new THREE.MeshStandardMaterial({ color: "#9ab865", roughness: 0.9, side: THREE.DoubleSide });
    gm.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = this.windU;
      sh.vertexShader = "uniform float uWind;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n#ifdef USE_INSTANCING\nvec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);\ntransformed.x += sin(uWind * 1.7 + ip.x * 0.35 + ip.z * 0.21) * position.y * 0.35;\ntransformed.z += cos(uWind * 1.3 + ip.z * 0.3) * position.y * 0.2;\n#endif");
    };
    this.grassMat = gm;
    const inst = new THREE.InstancedMesh(blade, gm, n); const d = new THREE.Object3D(); const r2 = rng(11);
    const colr = new THREE.Color();
    let k = 0;
    for (let i = 0; i < n * 3 && k < n; i++) {
      const x = (r2() - 0.5) * this.def.size * 2, z = (r2() - 0.5) * this.def.size * 2;
      if (this.onRoad(x, z, 0.6)) continue;
      d.position.set(x, this.height(x, z) - 0.02, z); d.rotation.set(0, r2() * 6.28, 0); d.scale.set(0.8 + r2() * 0.8, 0.6 + r2() * 1.1, 1);
      d.updateMatrix(); inst.setMatrixAt(k, d.matrix);
      inst.setColorAt(k, colr.set("#8fae5a").offsetHSL((r2() - 0.5) * 0.05, 0, (r2() - 0.5) * 0.12));
      k++;
    }
    inst.count = k; inst.receiveShadow = true;
    this.group.add(inst);
  }

  /** v3.5: the road surface under (x,z) ("dirt" | "cobble" | "asphalt"), or null on grass. */
  surfaceAt(x: number, z: number): string | null {
    for (const road of this.def.roads ?? []) {
      const w = (road.width ?? 5) / 2;
      for (let i = 0; i < road.points.length - 1; i++) {
        const [x1, z1] = road.points[i], [x2, z2] = road.points[i + 1];
        const dx = x2 - x1, dz = z2 - z1, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / l2));
        if (Math.hypot(x - (x1 + dx * t), z - (z1 + dz * t)) < w) return road.surface ?? "dirt";
      }
    }
    return null;
  }
  /** Is (x,z) on a road (plus margin)? */
  private onRoad(x: number, z: number, margin = 0) {
    for (const road of this.def.roads ?? []) {
      const w = (road.width ?? 5) / 2 + margin;
      for (let i = 0; i < road.points.length - 1; i++) {
        const [x1, z1] = road.points[i], [x2, z2] = road.points[i + 1];
        const dx = x2 - x1, dz = z2 - z1, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / l2));
        if (Math.hypot(x - (x1 + dx * t), z - (z1 + dz * t)) < w) return true;
      }
    }
    return false;
  }

  private buildRoad(points: Vec2[], width: number, surface: string) {
    const kind = surface === "cobble" ? "cobble" : surface === "asphalt" ? "asphalt" : "dirt";
    const color = surface === "dirt" ? "#c9a77c" : surface === "cobble" ? "#b8b0a2" : "#8a8a90";
    const t = tex[kind]();
    const m = new THREE.MeshStandardMaterial({ color, map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const tile = kind === "cobble" ? 3 : 5;
    let vAcc = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const [x1, z1] = points[i], [x2, z2] = points[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1), seg = Math.max(2, Math.ceil(len / 1.5));
      const g = new THREE.PlaneGeometry(width, len, 3, seg); g.rotateX(-Math.PI / 2);
      const ang = Math.atan2(x2 - x1, z2 - z1);
      const pos = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const lx = pos.getX(k), lz = pos.getZ(k);
        const wx = (x1 + x2) / 2 + lx * Math.cos(ang) + lz * Math.sin(ang);
        const wz = (z1 + z2) / 2 - lx * Math.sin(ang) + lz * Math.cos(ang);
        pos.setXYZ(k, wx, this.height(wx, wz) + 0.035, wz);
        uv.setXY(k, (lx + width / 2) / tile, (vAcc + lz + len / 2) / tile);
      }
      vAcc += len;
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; this.group.add(mesh);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(width / 2, 20), m); disc.rotation.x = -Math.PI / 2;
      const du = disc.geometry.attributes.uv as THREE.BufferAttribute, dp = disc.geometry.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < du.count; k++) du.setXY(k, (dp.getX(k) + x2) / tile, (dp.getY(k) + z2) / tile);
      disc.position.set(x2, this.height(x2, z2) + 0.03, z2); disc.receiveShadow = true; this.group.add(disc);
    }
  }

  private buildBorder() {
    // soft tree line around the edge keeps the world feeling enclosed
    const S = this.def.size, r = rng(19);
    const n = this.quality === "low" ? 50 : 80;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, d = S + 5 + r() * 12;
      this.addProp({ kind: r() > 0.8 ? "bush" : "tree", at: [Math.cos(a) * d, Math.sin(a) * d] }, false);
    }
  }

  addProp(p: PropDef, collide = true) {
    const o = buildProp(p, this.windowMats);
    const [x, z] = p.at;
    o.position.set(x, this.height(x, z), z);
    o.rotation.y = ((p.rotation ?? 0) * Math.PI) / 180;
    if (p.kind === "lamp") {
      if (this.lampLights.length < (this.quality === "low" ? 3 : this.quality === "medium" ? 6 : 8)) {
        const light = new THREE.PointLight("#ffc27a", 14, 18, 1.7);
        light.position.set(0, 3.5, 0.62); light.castShadow = false; o.add(light); this.lampLights.push(light);
      }
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: "#ffcf8a", transparent: true, opacity: 0.8, depthWrite: false }));
      glow.scale.set(2.4, 2.4, 1); glow.position.set(0, 3.42, 0.62); o.add(glow); this.lampGlows.push(glow);
    }
    if (p.kind === "house" && p.litWindows !== false) { const d = (p.size ?? [7, 4, 6])[2], rot = ((p.rotation ?? 0) * Math.PI) / 180, f = d / 2 + 1.1; this.doors.push(new THREE.Vector3(x + Math.sin(rot) * f, this.height(x, z) + 2.3, z + Math.cos(rot) * f)); }
    // v3.9: a prop with an id that the story never shows/hides/moves draws like scenery (merged per cell); its group stays for lookups
    const isStatic = !!this.staticGroup && !p.hidden && (!p.id || (!!this.dynamicIds && !this.dynamicIds.has(p.id)));
    if ((p.kind === "tree" || p.kind === "bigTree") && isStatic && this.def.lod === true) o.userData.lodTree = { x, z, k: p.kind === "bigTree" ? 2.1 : 1, col: p.color ?? (p.kind === "bigTree" ? "#3f6a33" : "#4c7a3a"), y: this.height(x, z), seed: Math.floor(x * 13 + z * 7) + 5 }; // v3.9 LOD
    if (p.kind === "swing") { this.group.add(o); const pv = o.getObjectByName("swingPivot"); if (pv) this.swings.push(new SwingBody(p.id ?? `swing${this.swings.length}`, pv, x, z, o.rotation.y, this.height(x, z))); } // v4.2: moves, never merged
    else if (isStatic) this.staticGroup!.add(o); else { compactRig(o); this.group.add(o); } // v3.7: props the story moves/shows keep one group but few meshes
    if (p.id) { this.props.set(p.id, o); this.propDefs.set(p.id, p); }
    if (p.hidden) o.visible = false;
    // v3.8.1: border trees (collide = false) now block walking too, as edge colliders the camera ignores
    for (const c of collidersFor(p)) { const rot = ((p.rotation ?? 0) * Math.PI) / 180, lx = c.x, lz = c.z; c.x = x + lx * Math.cos(rot) + lz * Math.sin(rot); c.z = z - lx * Math.sin(rot) + lz * Math.cos(rot); c.rot = -rot; c.kind = p.kind; c.id = p.id; c.y0 = this.height(x, z); if (!collide) c.edge = true; this.colliders.push(c); }
    if (collide && p.solid !== false) for (const c of sightFor(p)) { const rot = ((p.rotation ?? 0) * Math.PI) / 180; c.rot = -rot; c.x = x; c.z = z; c.kind = p.kind; c.id = p.id; c.y0 = this.height(x, z) + (c.y0 ?? 0); this.sight.push(c); } // v2.1: -rot = the inverse turn resolve()/rayHit() expect (boxes at 15°/20° were mirrored before)
    return o;
  }

  /** v2.1: is this point inside any solid (box or trunk), at its height? Used to reject camera spots. */
  insideAny(pos: THREE.Vector3, pad = 0.25): boolean {
    for (const c of this.near(pos.x, pos.z, pad + 0.5)) {
      if (c.edge || !this.active(c)) continue;
      const y0 = c.y0 ?? 0; if (pos.y < y0 - pad || pos.y > y0 + (c.h ?? 2.5) + pad) continue;
      if (c.r !== undefined) { if (Math.hypot(pos.x - c.x, pos.z - c.z) < c.r + pad) return true; continue; }
      if (c.hw === undefined || c.hd === undefined) continue;
      const cos = Math.cos(-(c.rot ?? 0)), sin = Math.sin(-(c.rot ?? 0));
      const lx = (pos.x - c.x) * cos - (pos.z - c.z) * sin, lz = (pos.x - c.x) * sin + (pos.z - c.z) * cos;
      if (Math.abs(lx) < c.hw + pad && Math.abs(lz) < c.hd + pad) return true;
    }
    return false;
  }
  /** v2.1: bad data can put a spot inside a house box; move it out to the front (door side). Returns true when moved. */
  outside(pos: THREE.Vector3): boolean {
    for (const c of this.colliders) {
      if (c.kind !== "house" || c.hw === undefined || c.hd === undefined || !this.active(c)) continue;
      const cos = Math.cos(-(c.rot ?? 0)), sin = Math.sin(-(c.rot ?? 0));
      const lx = (pos.x - c.x) * cos - (pos.z - c.z) * sin, lz = (pos.x - c.x) * sin + (pos.z - c.z) * cos;
      if (Math.abs(lx) >= c.hw || Math.abs(lz) >= c.hd) continue;
      const nx = Math.max(-c.hw + 0.6, Math.min(c.hw - 0.6, lx)), nz = c.hd + 1.4;
      const c2 = Math.cos(c.rot ?? 0), s2 = Math.sin(c.rot ?? 0);
      pos.x = c.x + nx * c2 - nz * s2; pos.z = c.z + nx * s2 + nz * c2; pos.y = this.height(pos.x, pos.z);
      return true;
    }
    return false;
  }
  setVisible(id: string, v: boolean) { const o = this.props.get(id); if (o) o.visible = v; }

  private active(c: Collider) { return !(c.id && this.props.get(c.id) && !this.props.get(c.id)!.visible); }

  // ---------------- v3.8.1 collision: grid lookup, capsule slide, free spots, paths ----------------
  private grid = new SpatialGrid<Collider>(4);
  private nearBuf: Collider[] = [];
  /** Playable radius: the square ±size, but never out past the border tree line (corners used to walk through it). */
  bound = Infinity;
  /** Colliders whose bounding circle reaches within r of (x, z) (grid lookup; rebuilt when colliders change). */
  near(x: number, z: number, r: number): Collider[] {
    if (this.grid.count !== this.colliders.length) this.grid.rebuild(this.colliders);
    return this.grid.near(x, z, r, this.nearBuf).slice();
  }
  private clampBound(pos: THREE.Vector3) {
    const S = this.def.size;
    pos.x = Math.max(-S, Math.min(S, pos.x)); pos.z = Math.max(-S, Math.min(S, pos.z));
    const l = Math.hypot(pos.x, pos.z); if (l > this.bound) { pos.x *= this.bound / l; pos.z *= this.bound / l; }
  }
  /** Push a circle (x,z,radius) out of colliders (a few passes, so two solids side by side never wedge it inside one). */
  resolve(pos: THREE.Vector3, radius: number) {
    this.clampBound(pos);
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const c of this.near(pos.x, pos.z, radius + 0.5)) {
        if (!this.active(c)) continue;
        const p = penetration(c, pos.x, pos.z, radius);
        if (p.d > 1e-4) { pos.x += p.nx * (p.d + 1e-3); pos.z += p.nz * (p.d + 1e-3); moved = true; }
      }
      if (!moved) break;
      this.clampBound(pos);
    }
  }
  /** Deepest overlap of a circle with any solid (0 = clear) and what it overlaps. */
  overlap(x: number, z: number, radius: number): { d: number; c: Collider | null } {
    let best = 0, bc: Collider | null = null;
    for (const c of this.near(x, z, radius + 0.5)) { if (!this.active(c)) continue; const d = penetration(c, x, z, radius).d; if (d > best) { best = d; bc = c; } }
    return { d: best, c: bc };
  }
  /** Is a point inside any solid (used to check that story spots are reachable). */
  blocked(x: number, z: number, radius = 0.3) { return this.overlap(x, z, radius).d > 0.05; }
  /** Can a person of this radius stand here (inside the playable area, touching nothing)? */
  free(x: number, z: number, radius = 0.35) { const S = this.def.size; return Math.abs(x) <= S && Math.abs(z) <= S && Math.hypot(x, z) <= this.bound && this.overlap(x, z, radius).d <= 0.01; }
  /**
   * v3.8.1 capsule slide: move a person by (dx, dz) in small sub-steps, pushing out of every solid after each one. A
   * step that would still leave them inside something (wedged in a corner) is retried along x, then z, then dropped, so
   * nobody is ever pushed through a trunk, a fence or a wall.
   */
  move(pos: THREE.Vector3, dx: number, dz: number, radius: number) {
    const l = Math.hypot(dx, dz), n = Math.max(1, Math.ceil(l / 0.2));
    const sx = dx / n, sz = dz / n;
    for (let i = 0; i < n; i++) {
      const ox = pos.x, oz = pos.z;
      for (const [ax, az] of [[sx, sz], [sx, 0], [0, sz]] as const) {
        if (!ax && !az) continue;
        pos.x = ox + ax; pos.z = oz + az; this.resolve(pos, radius);
        if (this.overlap(pos.x, pos.z, radius).d <= 0.02) break;
        pos.x = ox; pos.z = oz;
      }
    }
  }
  /** Is the straight walk from a to b clear for a person of this radius? (sampled every 0.35 m) */
  lineFree(ax: number, az: number, bx: number, bz: number, radius = 0.35) {
    const l = Math.hypot(bx - ax, bz - az), n = Math.ceil(l / 0.35);
    for (let k = 1; k <= n; k++) { const t = k / n; if (this.overlap(ax + (bx - ax) * t, az + (bz - az) * t, radius).d > 0.02) return false; }
    return true;
  }
  /** Nearest spot where a person can stand (rings out to maxR m); inside a house it prefers the door side. */
  freeSpot(x: number, z: number, radius = 0.35, maxR = 8): V2 | null {
    if (this.free(x, z, radius)) return [x, z];
    const p = new THREE.Vector3(x, 0, z);
    if (this.outside(p) && this.free(p.x, p.z, radius)) return [p.x, p.z];
    for (let r = 0.35; r <= maxR; r += 0.35) {
      const n = Math.max(8, Math.round((r * Math.PI * 2) / 0.5));
      let best: V2 | null = null, bd = Infinity;
      for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, qx = x + Math.cos(a) * r, qz = z + Math.sin(a) * r; if (!this.free(qx, qz, radius)) continue; const d = Math.hypot(qx - x, qz - z); if (d < bd) { bd = d; best = [qx, qz]; } }
      if (best) return best;
    }
    return null;
  }
  /** A walkable path (corner points, last = target) around solids, or null when there is none nearby. */
  path(from: V2, to: V2, radius = 0.35): V2[] | null {
    return findPath(from, to, (x, z) => this.free(x, z, radius), { size: this.def.size });
  }
  /** v3.8.1 debug overlay (?colliders=1 or config.debugColliders): every collider drawn as a wire outline. */
  private debugLines: THREE.LineSegments | null = null;
  showColliders(on: boolean) {
    if (!on) { if (this.debugLines) this.debugLines.visible = false; return; }
    if (this.debugLines) { this.debugLines.visible = true; return; }
    const pts: number[] = [];
    for (const c of this.colliders) {
      const y = (c.y0 ?? this.height(c.x, c.z)) + 0.08, ring: [number, number][] = [];
      if (c.r !== undefined) for (let k = 0; k <= 16; k++) { const a = (k / 16) * Math.PI * 2; ring.push([c.x + Math.cos(a) * c.r, c.z + Math.sin(a) * c.r]); }
      else if (c.hw !== undefined && c.hd !== undefined) { const r2 = c.rot ?? 0, co = Math.cos(r2), si = Math.sin(r2); for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]) { const px = lx * c.hw, pz = lz * c.hd; ring.push([c.x + px * co - pz * si, c.z + px * si + pz * co]); } }
      for (let k = 0; k + 1 < ring.length; k++) pts.push(ring[k][0], y, ring[k][1], ring[k + 1][0], y, ring[k + 1][1]);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    this.debugLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#ff3b6b", depthTest: false, transparent: true, opacity: 0.85 }));
    this.debugLines.renderOrder = 999; this.group.add(this.debugLines);
  }

  /** Distance along a ray to the first wall/house/stall/trunk (or terrain), up to max. */
  rayHit(o: THREE.Vector3, d: THREE.Vector3, max: number): number {
    let best = max;
    for (const c of this.sight.length ? [...this.colliders, ...this.sight] : this.colliders) {
      if (c.edge || !this.active(c)) continue;
      const y0 = c.y0 ?? 0, y1 = y0 + (c.h ?? 2.5);
      if (c.r !== undefined) {
        const ox = o.x - c.x, oz = o.z - c.z; const a = d.x * d.x + d.z * d.z; if (a < 1e-6) continue;
        const b = 2 * (ox * d.x + oz * d.z), cc = ox * ox + oz * oz - c.r * c.r; const disc = b * b - 4 * a * cc; if (disc < 0) continue;
        const t = (-b - Math.sqrt(disc)) / (2 * a); if (t <= 0 || t >= best) continue;
        const y = o.y + d.y * t; if (y >= y0 && y <= y1) best = t;
      } else if (c.hw !== undefined && c.hd !== undefined) {
        const cos = Math.cos(-(c.rot ?? 0)), sin = Math.sin(-(c.rot ?? 0));
        const lx = (o.x - c.x) * cos - (o.z - c.z) * sin, lz = (o.x - c.x) * sin + (o.z - c.z) * cos;
        const dx = d.x * cos - d.z * sin, dz = d.x * sin + d.z * cos;
        let tmin = 0, tmax = best;
        const slab = (p: number, v: number, h: number) => { if (Math.abs(v) < 1e-6) return Math.abs(p) <= h; let t1 = (-h - p) / v, t2 = (h - p) / v; if (t1 > t2) [t1, t2] = [t2, t1]; tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2); return tmin <= tmax; };
        if (!slab(lx, dx, c.hw) || !slab(lz, dz, c.hd)) continue;
        if (!slab(o.y - (y0 + y1) / 2, d.y, (y1 - y0) / 2)) continue;
        if (tmin > 0 && tmin < best) best = tmin;
      }
    }
    for (let t = 0.5; t < best; t += 0.5) { const q = o.clone().addScaledVector(d, t); if (q.y < this.height(q.x, q.z) + 0.25) { best = t; break; } }
    return best;
  }

  tick(t: number) {
    this.windU.value = t;
    swayDecor(t);
    this.skyMat.uniforms.time.value = t;
    const pos = this.mist.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 7) pos.setX(i, pos.getX(i) + Math.sin(t * 0.1 + i) * 0.004);
    pos.needsUpdate = true;
    for (const g of this.lampGlows) g.material.opacity = 0.74 + Math.sin(t * 3 + g.id) * 0.04;
  }
}

/** v3.8.1: every solid prop's colliders (several for goals). `solid: false` = none, a number = a round solid of that radius. */
function collidersFor(p: PropDef): Collider[] {
  if (p.solid === false) return [];
  if (typeof p.solid === "number" && p.solid > 0) return [{ x: 0, z: 0, r: p.solid, h: (p.size?.[1] || 1.5) }];
  if (p.kind === "goal") return [{ x: -1.8, z: 0, r: 0.12, h: 2 }, { x: 1.8, z: 0, r: 0.12, h: 2 }]; // the two posts (the bar is overhead)
  const c = colliderFor(p); return c ? [c] : [];
}
/** v4.1: sight-only boxes (y0 = height of the bottom above the ground). A signpost's board stands 1.8–2.4 m up, past the
 * post's round solid, and hid a face in a shot the camera thought was clear. */
export function sightFor(p: PropDef): Collider[] {
  if (p.kind === "sign") return [{ x: 0, z: 0, hw: 0.74, hd: 0.08, y0: 1.75, h: 0.7 }];
  return [];
}
function colliderFor(p: PropDef): Collider | null {
  const [w, h, d] = p.size ?? [0, 0, 0];
  switch (p.kind) {
    case "house": return { x: 0, z: 0, hw: (w || 7) / 2 + 0.05, hd: (d || 6) / 2 + 0.05, h: (h || 4) + 2.4 };
    case "wall": return { x: 0, z: 0, hw: (w || 6) / 2, hd: (d || 0.4) / 2, h: h || 0.9 };
    case "stall": return { x: 0, z: 0, hw: (w || 2.4) / 2, hd: (d || 1.1) / 2 + 0.2, h: 2.5 };
    case "table": case "workbench": return { x: 0, z: 0, hw: (w || 2.2) / 2, hd: (d || 1) / 2, h: 1 };
    case "awning": return { x: 0, z: -(d || 3) / 2, hw: (w || 8) / 2, hd: 0.3, h: (h || 3.2) + 1 };
    case "tree": return { x: 0, z: 0, r: 0.4, h: 2.4 };
    case "bush": return { x: 0, z: 0, r: 0.6, h: 1.1 }; // v3.8.1: bushes were walk-through (people passed through the leaves)
    case "bigTree": return { x: 0, z: 0, r: 1.0, h: 4 };
    case "lamp": case "mailbox": case "sign": return { x: 0, z: 0, r: 0.22, h: 3.5 };
    case "bench": return { x: 0, z: 0, hw: 1, hd: 0.3, h: 0.9 };
    case "bin": case "crate": case "rock": return { x: 0, z: 0, r: 0.45, h: 0.9 };
    case "fence": return { x: 0, z: 0, hw: (w || 4) / 2, hd: 0.1, h: 1 };
    // v2.1: thin things the camera must not slide into either (free-standing doors, windows, beds, stools, swings)
    case "door": return { x: 0, z: 0, hw: 0.6, hd: 0.12, h: 2.3 };
    case "window": return { x: 0, z: 0, hw: (w || 1) / 2 + 0.1, hd: 0.12, h: (h || 1) + 1.2 };
    case "bed": return { x: 0, z: 0, hw: 0.5, hd: 1, h: 0.6 };
    case "stool": return { x: 0, z: 0, r: 0.25, h: 0.5 };
    case "swing": return { x: 0, z: 0, hw: 1.2, hd: 0.95, h: 2.4 }; // v4.2: the seat's whole path (nobody stands where it swings)
    case "goal": return null;
    case "pond": return { x: 0, z: 0, r: Math.min(w || 6, d || w || 6) * 0.45, h: 0.3 };
    default: return null;
  }
}

let _glow: THREE.Texture | null = null;
export function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const x = c.getContext("2d")!; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.35, "rgba(255,255,255,0.35)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  _glow = new THREE.CanvasTexture(c); return _glow;
}

let _beamA: THREE.Texture | null = null;
/** v4.2.1: alpha for the objective light column (uv.y 0 = ground → 1 = top): soft foot, brightest low, fades out up high. */
export function beamAlpha() {
  if (_beamA) return _beamA;
  const c = document.createElement("canvas"); c.width = 4; c.height = 64;
  const x = c.getContext("2d")!; const g = x.createLinearGradient(0, 64, 0, 0);
  g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.12, "rgba(255,255,255,0.85)"); g.addColorStop(0.35, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = g; x.fillRect(0, 0, 4, 64);
  _beamA = new THREE.CanvasTexture(c); return _beamA;
}

const B = new THREE.BoxGeometry(1, 1, 1), C = new THREE.CylinderGeometry(1, 1, 1, 14), S = new THREE.SphereGeometry(1, 18, 12), K = new THREE.ConeGeometry(1, 1, 12);
const Lumpy = (() => { const g = new THREE.IcosahedronGeometry(1, 2); const p = g.attributes.position as THREE.BufferAttribute; const v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + Math.sin(v.x * 4.1) * Math.cos(v.y * 3.7) * Math.sin(v.z * 4.6) * 0.12; v.multiplyScalar(k); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; })();
function part(g: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], s: [number, number, number], p: [number, number, number], rot?: [number, number, number]) {
  const o = new THREE.Mesh(g, m); o.scale.set(...s); o.position.set(...p); if (rot) o.rotation.set(...rot);
  o.castShadow = true; o.receiveShadow = true; return o;
}
/** Box whose UVs are in metres / tile, so textures keep their scale on any size. */
function boxUV(w: number, h: number, d: number, tile: number) {
  const g = new THREE.BoxGeometry(w, h, d); const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: Array<[number, number]> = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  return g;
}
/** Gable roof (ridge along x), eaves overhanging. Material 0 = gable ends, 1 = tiles. */
function gableGeo(w: number, d: number, rh: number) {
  const sh = new THREE.Shape(); sh.moveTo(-d / 2, 0); sh.lineTo(d / 2, 0); sh.lineTo(0, rh); sh.lineTo(-d / 2, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); return g;
}
function roofSlabs(w: number, d: number, rh: number, over: number, m: THREE.Material) {
  const grp = new THREE.Group();
  const ang = Math.atan2(rh, d / 2), run = d / 2 + over, L = run / Math.cos(ang), th = 0.16;
  for (const s of [-1, 1]) {
    const o = part(boxUV(w + over * 2, th, L, 2.4), m, [1, 1, 1], [0, (rh - over * Math.tan(ang)) / 2 + th / 2, s * run / 2], [s * ang, 0, 0]);
    grp.add(o);
  }
  grp.add(part(C, m, [0.13, w + over * 2, 0.13], [0, rh + 0.1, 0], [0, 0, Math.PI / 2])); // ridge
  return grp;
}
const shade = (c: string, k: number) => "#" + new THREE.Color(c).multiplyScalar(k).getHexString();

function buildProp(p: PropDef, windowMats: THREE.MeshStandardMaterial[]): THREE.Group {
  const g = new THREE.Group(); const col = p.color;
  const wood = pbr("wood", "#8a5e3b", { rough: 0.8 }), dark = pbr("wood", "#4a3424", { rough: 0.85 }), metal = pbr("metal", "#3d4146", { rough: 0.5, metal: 0.6 });
  // v3.7: every lit window shares one material (they always glow together) → one draw call per cell instead of one per house
  const windowMat = () => { if (windowMats[0]) return windowMats[0]; const wm = new THREE.MeshStandardMaterial({ color: "#2b2420", emissive: new THREE.Color("#ffb45a"), emissiveIntensity: 2, roughness: 0.15, metalness: 0.1 }); windowMats.push(wm); return wm; };
  switch (p.kind) {
    case "house": {
      const [w, h, d] = p.size ?? [7, 4, 6];
      const wallC = col ?? "#e3c26b";
      const plaster = pbr("plaster", wallC, { rough: 0.95 });
      g.add(part(boxUV(w, h, d, 3), plaster, [1, 1, 1], [0, h / 2, 0]));
      g.add(part(boxUV(w + 0.12, 0.5, d + 0.12, 2), pbr("plaster", shade(wallC, 0.72), { rough: 0.95 }), [1, 1, 1], [0, 0.25, 0])); // base band
      const rh = Math.min(2.6, d * 0.38), over = 0.45;
      const roofC = p.roof ?? "#a4533a";
      g.add(part(gableGeo(w + 0.02, d + 0.02, rh), [plaster, plaster], [1, 1, 1], [0, h, 0]));
      const slabs = roofSlabs(w, d, rh, over, pbr("roof", roofC, { rough: 0.8, repeat: 1, normal: 1.2 })); slabs.position.y = h; g.add(slabs);
      g.add(part(boxUV(w + 0.2, 0.18, d + 0.2, 2), pbr("wood", "#5c3f2a"), [1, 1, 1], [0, h + 0.02, 0])); // eave beam
      const frame = mat("#f2eadb", { rough: 0.6 }), shutterC = shade(col ?? "#5a7a6a", 0.55);
      const shutter = pbr("wood", ["#3f6f6a", "#6a4a3a", "#4a5f8a", "#7a3a34", shutterC][(Math.abs(Math.round(p.at[0] * 3 + p.at[1] * 5))) % 5], { rough: 0.7 });
      const win = (x: number, y: number, z: number, ry: number) => {
        const wg = new THREE.Group(); wg.position.set(x, y, z); wg.rotation.y = ry;
        const wm = p.litWindows === false ? mat("#26313a", { rough: 0.1, metal: 0.2 }) : windowMat();
        wg.add(part(B, frame, [1.2, 1.3, 0.14], [0, 0, 0.0]));
        wg.add(part(B, wm, [0.96, 1.06, 0.06], [0, 0, 0.06]));
        wg.add(part(B, frame, [0.06, 1.06, 0.1], [0, 0, 0.08])); wg.add(part(B, frame, [0.96, 0.06, 0.1], [0, 0.05, 0.08]));
        wg.add(part(B, mat("#e8dfcf", { rough: 0.7 }), [1.4, 0.1, 0.28], [0, -0.7, 0.1])); // sill
        for (const s of [-1, 1]) wg.add(part(B, shutter, [0.5, 1.3, 0.05], [s * 0.88, 0, 0.1], [0, s * 0.35, 0]));
        g.add(wg);
      };
      for (const x of [-w / 3, w / 3]) win(x, h * 0.58, d / 2 + 0.01, 0);
      if (w > 6) win(0, h * 0.58, -d / 2 - 0.01, Math.PI);
      win(-w / 2 - 0.01, h * 0.58, 0, -Math.PI / 2); win(w / 2 + 0.01, h * 0.58, 0, Math.PI / 2);
      // door with frame, panels, knob and a step
      const doorC = "#5b3a26";
      g.add(part(B, frame, [1.35, 2.35, 0.14], [0, 1.17, d / 2 + 0.01]));
      g.add(part(B, pbr("wood", doorC, { rough: 0.7 }), [1.1, 2.15, 0.1], [0, 1.07, d / 2 + 0.06]));
      for (const y of [0.6, 1.5]) g.add(part(B, pbr("wood", shade(doorC, 0.8)), [0.8, 0.6, 0.04], [0, y, d / 2 + 0.12]));
      g.add(part(S, mat("#c9a14a", { rough: 0.3, metal: 0.8 }), [0.05, 0.05, 0.05], [0.4, 1.05, d / 2 + 0.14]));
      g.add(part(boxUV(1.7, 0.2, 0.7, 1), pbr("cobble", "#b5ab9a"), [1, 1, 1], [0, 0.1, d / 2 + 0.35]));
      if ((Math.abs(p.at[0] * 7 + p.at[1] * 3) | 0) % 3 === 0) g.add(part(boxUV(0.7, 1.6, 0.7, 1), pbr("plaster", shade(wallC, 0.85)), [1, 1, 1], [w * 0.28, h + rh * 0.7, -d * 0.15])); // chimney
      break;
    }
    case "tree": case "bigTree": {
      const big = p.kind === "bigTree"; const k = big ? 2.1 : 1;
      const r = rng(Math.floor(p.at[0] * 13 + p.at[1] * 7) + 5);
      const bark = pbr("bark", "#6a4a32", { rough: 0.95, repeat: 1, normal: 1.4 });
      const trunk = new THREE.CylinderGeometry(0.16 * k, 0.3 * k, 2.8 * k, 12, 4); trunk.translate(0, 1.4 * k, 0);
      g.add(part(trunk, bark, [1, 1, 1], [0, 0, 0], [0, 0, (r() - 0.5) * 0.08]));
      for (let i = 0; i < (big ? 4 : 2); i++) { const a = r() * 6.28; g.add(part(C, bark, [0.07 * k, 1.4 * k, 0.07 * k], [Math.cos(a) * 0.45 * k, 2.4 * k, Math.sin(a) * 0.45 * k], [Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7])); }
      const baseC = new THREE.Color(col ?? (big ? "#3f6a33" : "#4c7a3a"));
      for (let i = 0; i < (big ? 12 : 6); i++) {
        // v3.9: leaf shades snap to 4 tones per tree colour (same spread, same random draws) — every distinct shade was its own
        // material, so a village of trees cost hundreds of draw calls; 4 tones read the same at any distance
        const hueJ = r(), lum = (Math.min(3, Math.floor(r() * 4)) - 1.5) / 3; void hueJ;
        const lc = "#" + baseC.clone().offsetHSL(0, 0, lum * 0.1).getHexString();
        const leaf = pbr("leaves", lc, { rough: 0.75, repeat: 1, normal: 1.6 });
        g.add(part(Lumpy, leaf, [1.25 * k * (0.7 + r() * 0.5), 1.0 * k * (0.7 + r() * 0.4), 1.25 * k * (0.7 + r() * 0.5)], [(r() - 0.5) * 2 * k, 2.9 * k + r() * 1.4 * k, (r() - 0.5) * 2 * k], [r(), r(), r()]));
      }
      if (big) for (let i = 0; i < 16; i++) g.add(part(S, mat(r() > 0.4 ? "#e8a832" : "#d07a2a", { rough: 0.4 }), [0.11, 0.15, 0.11], [(r() - 0.5) * 3.8, 2.3 + r() * 2.2, (r() - 0.5) * 3.8])); // mangoes
      break;
    }
    case "bush": {
      const r = rng(Math.floor(p.at[0] * 31 + p.at[1] * 17));
      const leaf = pbr("leaves", col ?? "#3c6232", { rough: 0.8, normal: 1.4 });
      for (let i = 0; i < 5; i++) g.add(part(Lumpy, leaf, [0.6 + r() * 0.3, 0.5 + r() * 0.25, 0.6 + r() * 0.3], [(r() - 0.5) * 1.1, 0.42, (r() - 0.5) * 1.1], [r(), r(), r()]));
      break;
    }
    case "lamp": {
      const pole = new THREE.CylinderGeometry(0.05, 0.09, 3.6, 12); pole.translate(0, 1.8, 0);
      g.add(part(pole, metal, [1, 1, 1], [0, 0, 0]));
      g.add(part(C, metal, [0.16, 0.3, 0.16], [0, 0.15, 0]));
      g.add(part(new THREE.TorusGeometry(0.32, 0.03, 8, 16, Math.PI / 2), metal, [1, 1, 1], [0, 3.28, 0.32], [0, Math.PI / 2, 0]));
      const lantern = new THREE.Group(); lantern.position.set(0, 3.42, 0.62); g.add(lantern);
      lantern.add(part(K, metal, [0.24, 0.18, 0.24], [0, 0.25, 0]));
      lantern.add(part(C, mat("#fff1c9", { emissive: "#ffc77a", rough: 0.2 }), [0.15, 0.32, 0.15], [0, 0.02, 0]));
      lantern.add(part(C, metal, [0.17, 0.04, 0.17], [0, -0.16, 0]));
      break;
    }
    case "swing": {
      for (const x of [-1.2, 1.2]) { g.add(part(C, metal, [0.05, 2.6, 0.05], [x, 1.25, -0.5], [0.2, 0, 0])); g.add(part(C, metal, [0.05, 2.6, 0.05], [x, 1.25, 0.5], [-0.2, 0, 0])); }
      g.add(part(C, metal, [0.05, 2.5, 0.05], [0, 2.45, 0], [0, 0, Math.PI / 2]));
      // v4.2: seat + chains hang from the top bar on a pivot (a real pendulum, swing.ts); the seat is at a child's height
      const pv = new THREE.Group(); pv.name = "swingPivot"; pv.position.set(0, SWING.top, 0); g.add(pv);
      const L = SWING.top - SWING.seat, chain = mat("#9a9a9a", { metal: 0.7, rough: 0.4 });
      for (const x of [-SWING.chainX, SWING.chainX]) { pv.add(part(C, chain, [0.012, L, 0.012], [x, -L / 2, 0])); pv.add(part(C, metal, [0.03, 0.05, 0.03], [x, -0.02, 0])); }
      pv.add(part(B, wood, [SWING.seatW, 0.06, SWING.seatD], [0, -L, 0]));
      break;
    }
    case "goal": {
      const wM = pbr("wood", "#e8e2d4", { rough: 0.7 });
      g.add(part(C, wM, [0.06, 2, 0.06], [-1.8, 1, 0], [0, 0, 0.08]));
      g.add(part(C, wM, [0.06, 2, 0.06], [1.8, 1, 0]));
      g.add(part(C, wM, [0.06, 3.65, 0.06], [0, 2.0, 0], [0, 0, Math.PI / 2 + 0.05]));
      break;
    }
    case "bench":
      for (let i = 0; i < 3; i++) g.add(part(B, wood, [2, 0.05, 0.15], [0, 0.48, -0.17 + i * 0.17]));
      for (let i = 0; i < 2; i++) g.add(part(B, wood, [2, 0.13, 0.04], [0, 0.72 + i * 0.17, -0.24], [-0.15, 0, 0]));
      for (const x of [-0.85, 0.85]) { g.add(part(B, metal, [0.06, 0.48, 0.5], [x, 0.24, 0])); g.add(part(B, metal, [0.06, 0.5, 0.06], [x, 0.75, -0.25], [-0.15, 0, 0])); }
      break;
    case "wall": { const [w, h, d] = p.size ?? [6, 0.9, 0.4]; const c = col ?? "#cfc3ad"; g.add(part(boxUV(w, h, d, 2), pbr("plaster", c, { rough: 0.95 }), [1, 1, 1], [0, h / 2, 0])); g.add(part(boxUV(w + 0.1, 0.08, d + 0.12, 1), pbr("cobble", shade(c, 0.85)), [1, 1, 1], [0, h, 0])); break; }
    case "awning": {
      const [w, h, d] = p.size ?? [8, 3.2, 3];
      g.add(part(boxUV(w, h + 1, 0.4, 3), pbr("plaster", col ?? "#7b6f63"), [1, 1, 1], [0, (h + 1) / 2, -d / 2]));
      g.add(part(boxUV(w + 0.4, 0.12, d + 0.4, 2), pbr("metal", "#6c6a64", { metal: 0.5, rough: 0.6 }), [1, 1, 1], [0, h, 0], [0.08, 0, 0]));
      for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) g.add(part(C, metal, [0.06, h, 0.06], [x, h / 2, d / 2]));
      g.add(part(boxUV(w * 0.4, 1.8, 0.05, 1), pbr("wood", "#4a4038"), [1, 1, 1], [w * 0.2, 0.9, -d / 2 + 0.23]));
      break;
    }
    case "stall": case "table": {
      const [w, , d] = p.size ?? [2.4, 1, 1.1];
      const top = pbr("wood", col ?? "#c9b38f", { rough: 0.7 });
      g.add(part(boxUV(w, 0.07, d, 1.5), top, [1, 1, 1], [0, 0.86, 0]));
      g.add(part(boxUV(w, 0.35, 0.03, 1.5), top, [1, 1, 1], [0, 0.66, d / 2]));
      for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) g.add(part(B, dark, [0.07, 0.85, 0.07], [x, 0.42, z]));
      if (p.kind === "stall") {
        for (const x of [-w / 2, w / 2]) g.add(part(C, dark, [0.04, 2.35, 0.04], [x, 1.17, -d / 2]));
        const stripes = 7; const cloth = (c: string) => pbr("fabric", c, { rough: 0.9, repeat: 2 });
        for (let i = 0; i < stripes; i++) g.add(part(B, cloth(i % 2 ? "#f4efe4" : "#c8553d"), [w / stripes + 0.01, 0.04, d + 0.6], [-w / 2 + (i + 0.5) * (w / stripes), 2.25, 0.15], [0.2, 0, 0]));
        const r = rng(5); for (let i = 0; i < 7; i++) g.add(part(i % 2 ? Lumpy : B, mat(["#d9a441", "#4f7cac", "#c8553d", "#6a9a5b"][i % 4], { rough: 0.6 }), [0.14, 0.12, 0.16], [-w / 2 + 0.25 + i * (w - 0.5) / 6, 0.97, (r() - 0.5) * 0.4]));
      }
      break;
    }
    case "workbench":
      g.add(part(boxUV(2.2, 0.12, 0.9, 1), wood, [1, 1, 1], [0, 0.9, 0]));
      for (const x of [-1, 1]) g.add(part(boxUV(0.1, 0.9, 0.8, 1), dark, [1, 1, 1], [x, 0.45, 0]));
      g.add(part(B, pbr("wood", "#c9b28a"), [0.5, 0.1, 0.25], [-0.5, 1.0, 0])); g.add(part(C, metal, [0.025, 0.3, 0.025], [0.4, 1.0, 0.1], [0, 0, Math.PI / 2]));
      g.add(part(B, metal, [0.18, 0.06, 0.08], [0.55, 1.0, 0.1]));
      break;
    case "stool": g.add(part(C, wood, [0.25, 0.06, 0.25], [0, 0.45, 0])); for (let i = 0; i < 3; i++) g.add(part(C, dark, [0.025, 0.45, 0.025], [Math.cos(i * 2.1) * 0.17, 0.22, Math.sin(i * 2.1) * 0.17])); break;
    case "bin": g.add(part(C, pbr("metal", col ?? "#4a6b4c", { rough: 0.55, metal: 0.4 }), [0.35, 0.9, 0.35], [0, 0.45, 0])); g.add(part(C, mat(shade(col ?? "#4a6b4c", 0.7), { rough: 0.5 }), [0.38, 0.06, 0.38], [0, 0.92, 0])); break;
    case "crate": g.add(part(boxUV(0.8, 0.7, 0.8, 0.8), wood, [1, 1, 1], [0, 0.35, 0])); break;
    case "rock": g.add(part(Lumpy, pbr("cobble", "#9a978f", { rough: 0.9 }), [0.6, 0.42, 0.55], [0, 0.18, 0])); break;
    case "fence": { const [w] = p.size ?? [4, 1, 0.1]; g.add(part(B, wood, [w, 0.08, 0.05], [0, 0.75, 0])); g.add(part(B, wood, [w, 0.08, 0.05], [0, 0.4, 0])); for (let x = -w / 2; x <= w / 2 + 0.01; x += 0.5) g.add(part(B, wood, [0.08, 1, 0.05], [x, 0.5, 0])); break; }
    case "sack": {
      const sc = pbr("burlap", col ?? "#a59f92", { rough: 0.97, normal: 1.6 });
      g.add(part(Lumpy, sc, [0.5, 0.55, 0.42], [0, 0.5, 0])); g.add(part(K, sc, [0.14, 0.3, 0.14], [0, 1.08, 0]));
      g.add(part(new THREE.TorusGeometry(1, 0.25, 8, 16), mat("#5c4630"), [0.11, 0.11, 0.11], [0, 1.0, 0], [Math.PI / 2, 0, 0]));
      break;
    }
    case "cardboard": g.add(part(B, pbr("wood", "#c29a68", { rough: 0.95, normal: 0.3 }), [1.0, 0.03, 2.0], [0, 0.02, 0])); g.add(part(B, pbr("wool", "#56627a"), [0.9, 0.08, 1.4], [0, 0.07, 0.2])); break;
    case "sign": {
      g.add(part(C, wood, [0.05, 2.2, 0.05], [0, 1.1, 0]));
      g.add(part(boxUV(1.4, 0.6, 0.06, 1), pbr("wood", col ?? "#efe3c4"), [1, 1, 1], [0, 2.1, 0]));
      if (p.label) { const t = labelSprite(p.label); t.position.set(0, 2.1, 0.035); g.add(t); }
      break;
    }
    case "mailbox": g.add(part(C, metal, [0.05, 1.1, 0.05], [0, 0.55, 0])); g.add(part(B, pbr("metal", col ?? "#e3b33b", { rough: 0.5, metal: 0.3 }), [0.5, 0.6, 0.4], [0, 1.3, 0])); break;
    case "flowers": { const r = rng(9); g.add(part(Lumpy, pbr("leaves", "#3e6b35"), [0.7, 0.25, 0.7], [0, 0.15, 0])); for (let i = 0; i < 12; i++) g.add(part(S, mat(["#e86a6a", "#f2c14e", "#f6f1e9", "#b388eb"][i % 4], { rough: 0.6 }), [0.08, 0.06, 0.08], [(r() - 0.5) * 1.2, 0.33 + r() * 0.08, (r() - 0.5) * 1.2])); break; }
    case "toy": {
      const c = col ?? "#c8553d"; const tm = mat(c, { rough: 0.45 });
      g.add(part(B, tm, [0.45, 0.16, 0.25], [0, 0.17, 0])); g.add(part(B, tm, [0.22, 0.14, 0.22], [-0.05, 0.31, 0]));
      g.add(part(B, mat("#bfe3f2", { rough: 0.1 }), [0.2, 0.08, 0.23], [-0.05, 0.32, 0]));
      for (const x of [-0.15, 0.15]) for (const z of [-0.13, 0.13]) g.add(part(C, mat("#2b2b2b", { rough: 0.7 }), [0.07, 0.04, 0.07], [x, 0.08, z], [Math.PI / 2, 0, 0]));
      break;
    }
    case "letters": for (let i = 0; i < 4; i++) g.add(part(B, mat(i % 2 ? "#f3ead7" : "#e8dcc2", { rough: 0.9 }), [0.32, 0.02, 0.22], [0, 0.05 + i * 0.025, 0], [0, i * 0.15, 0])); g.add(part(B, mat("#a0522d"), [0.03, 0.12, 0.24], [0, 0.08, 0])); break;
    case "window": { const [w, h] = p.size ?? [1, 1, 0.1]; const wm = windowMat(); g.add(part(B, mat("#f2eadb"), [w + 0.15, h + 0.15, 0.1], [0, h / 2 + 1, 0])); g.add(part(B, wm, [w, h, 0.12], [0, h / 2 + 1, 0.01])); break; }
    case "bed": g.add(part(B, wood, [1, 0.4, 2], [0, 0.2, 0])); g.add(part(B, pbr("fabric", col ?? "#6c8ebf"), [0.95, 0.15, 1.6], [0, 0.45, 0.15])); g.add(part(B, mat("#f3efe6"), [0.7, 0.15, 0.35], [0, 0.48, -0.75])); break;
    case "door": g.add(part(B, pbr("wood", col ?? "#5b3a26"), [1.1, 2.1, 0.12], [0, 1.05, 0])); g.add(part(S, mat("#c9a14a", { rough: 0.3, metal: 0.8 }), [0.05, 0.05, 0.05], [0.4, 1.05, 0.08])); break;
  }
  return g;
}

function labelSprite(text: string) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 192;
  const x = c.getContext("2d")!; x.fillStyle = "#3a2a1e"; x.font = "600 64px Fraunces, Georgia, serif"; x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText(text.slice(0, 18), 256, 96);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.48), new THREE.MeshBasicMaterial({ map: t, transparent: true }));
  return m;
}
