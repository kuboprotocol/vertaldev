// Vertal Game Kit 3D · environment kit v3.5 (engine file, do not edit).
// Dresses any world from its data, with nothing to download and nothing to license:
//   - street dressing: kerb stones along paved roads, pebbles on road edges, wildflower patches in the grass,
//     flower pots by every front door, flower boxes under front windows, a laundry line beside some houses;
//   - ambient particles that follow the camera: dust motes in sunlight, falling leaves, fireflies at night;
//   - weather per chapter (ChapterDef.weather = "rain" | "mist"): rain streaks, wet (shinier) ground, closer fog;
//   - soft contact shadows under characters (a dark blob that keeps people "on" the ground, also on the low preset).
// Decorations never collide and stay clear of story spots, so playtest reachability does not change.
import * as THREE from "three";
import type { TimeOfDay, Weather, WorldDef } from "./types";
import { rng } from "./util";

export interface EnvHost {
  group: THREE.Group;
  /** Props that never move: merged into a few meshes after dressing (cheap draw calls). */
  staticRoot: THREE.Group;
  height(x: number, z: number): number;
  isRoad(x: number, z: number, margin?: number): boolean;
  insideAny(pos: THREE.Vector3, pad?: number): boolean;
}

const BLOSSOM = ["#f2c14e", "#f6f1e9", "#e86a6a", "#b388eb", "#ff9fb2", "#ffd27a", "#8fc1ff"];
const CLOTH = ["#f3efe6", "#c8402a", "#3a6ab8", "#e8c85a", "#8a5ab8", "#6fae7a"];

function radialTex(inner: string, outer: string, size = 64) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d")!; const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let blobTex: THREE.Texture | null = null;
/** Soft contact shadow under a character (multiply-like dark blob). */
export function contactShadow(): THREE.Mesh {
  blobTex ??= radialTex("rgba(0,0,0,0.85)", "rgba(0,0,0,0)");
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.rotation.x = -Math.PI / 2; m.renderOrder = 1; m.frustumCulled = false;
  return m;
}

/** Street dressing built once from the world data. Returns the decoration count (for tests/logs). */
export function dressWorld(host: EnvHost, def: WorldDef, quality: string): number {
  if (def.dressing === false) return 0;
  const low = quality === "low", k = quality === "cinematic" ? 1.4 : quality === "high" ? 1 : quality === "medium" ? 0.65 : 0.3;
  const r = rng(1234);
  const spots = Object.values(def.spots ?? {});
  const nearSpot = (x: number, z: number, d: number) => spots.some(([sx, sz]) => (sx - x) ** 2 + (sz - z) ** 2 < d * d);
  const free = (x: number, z: number, pad = 0.3) => !host.isRoad(x, z, 0.25) && !host.insideAny(new THREE.Vector3(x, host.height(x, z) + 0.5, z), pad);
  const S = def.size;
  let count = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
  const put = (im: THREE.InstancedMesh, i: number, x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number, c?: string) => {
    e.set(0, ry, 0); q.setFromEuler(e); v.set(x, y, z); s.set(sx, sy, sz); m4.compose(v, q, s); im.setMatrixAt(i, m4);
    if (c) im.setColorAt(i, col.set(c));
  };

  // 1) wildflower patches in the grass (clusters, instanced)
  const nFlowers = Math.round(2600 * k);
  if (nFlowers > 0) {
    const head = new THREE.IcosahedronGeometry(1, 0);
    const im = new THREE.InstancedMesh(head, new THREE.MeshStandardMaterial({ roughness: 0.65 }), nFlowers);
    let i = 0;
    const clusters = Math.round(60 * Math.min(1.4, k + 0.2));
    for (let c = 0; c < clusters * 4 && i < nFlowers; c++) {
      const cx = (r() - 0.5) * S * 1.9, cz = (r() - 0.5) * S * 1.9;
      if (!free(cx, cz, 0.6)) continue;
      const hue = BLOSSOM[Math.floor(r() * BLOSSOM.length)];
      const per = 18 + Math.floor(r() * 30);
      for (let j = 0; j < per && i < nFlowers; j++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * (1 + r() * 1.6);
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        if (host.isRoad(x, z, 0.2)) continue;
        const sz = 0.035 + r() * 0.03;
        put(im, i++, x, host.height(x, z) + 0.1 + r() * 0.16, z, r() * 6, sz, sz * 0.7, sz, r() < 0.8 ? hue : BLOSSOM[Math.floor(r() * BLOSSOM.length)]);
      }
    }
    im.count = i; im.castShadow = false; im.receiveShadow = true; host.group.add(im); count += i;
  }

  // 2) kerb stones along paved roads + pebbles on every road edge
  const kerbs: Array<[number, number, number]> = []; const pebbles: Array<[number, number]> = [];
  for (const road of def.roads ?? []) {
    const w = (road.width ?? 5) / 2, paved = road.surface === "cobble" || road.surface === "asphalt";
    for (let i = 0; i < road.points.length - 1; i++) {
      const [x1, z1] = road.points[i], [x2, z2] = road.points[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1); if (len < 0.5) continue;
      const dx = (x2 - x1) / len, dz = (z2 - z1) / len, nx = dz, nz = -dx, ang = Math.atan2(dx, dz);
      for (let t = 0.4; t < len - 0.2; t += 0.62) {
        for (const side of [-1, 1]) {
          const x = x1 + dx * t + nx * side * (w + 0.12), z = z1 + dz * t + nz * side * (w + 0.12);
          const ox = x + nx * side * 0.25, oz = z + nz * side * 0.25;
          if (host.isRoad(ox, oz, 0)) continue; // a crossing: no kerb across the other road
          if (paved && !low) kerbs.push([x, z, ang]);
          if (r() < 0.35 * k) pebbles.push([x + nx * side * (0.2 + r() * 0.5), z + nz * side * (0.2 + r() * 0.5)]);
        }
      }
    }
  }
  if (kerbs.length) {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.58, 0.12, 0.22), new THREE.MeshStandardMaterial({ color: "#a8a296", roughness: 0.92 }), kerbs.length);
    kerbs.forEach(([x, z, a], i) => put(im, i, x, host.height(x, z) + 0.05, z, a + Math.PI / 2, 1, 1, 1));
    im.receiveShadow = true; im.castShadow = quality === "cinematic" || quality === "high"; host.group.add(im); count += kerbs.length;
  }
  if (pebbles.length) {
    const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: "#9b968c", roughness: 0.95 }), pebbles.length);
    pebbles.forEach(([x, z], i) => { const sz = 0.05 + r() * 0.09; put(im, i, x, host.height(x, z) + sz * 0.3, z, r() * 6, sz, sz * 0.6, sz * (0.8 + r() * 0.4), ["#9b968c", "#a8a094", "#8a857c"][i % 3]); });
    im.receiveShadow = true; host.group.add(im); count += pebbles.length;
  }

  // 3) houses: flower pots by the door, flower boxes under the front windows, a laundry line beside some
  const terracotta = new THREE.MeshStandardMaterial({ color: "#b5643c", roughness: 0.85 });
  const leafM = new THREE.MeshStandardMaterial({ color: "#3e6b35", roughness: 0.8 });
  const potG = new THREE.CylinderGeometry(0.22, 0.15, 0.36, 14); potG.translate(0, 0.18, 0);
  const bushG = new THREE.IcosahedronGeometry(0.26, 1); bushG.translate(0, 0.5, 0);
  const boxG = new THREE.BoxGeometry(1.0, 0.18, 0.22);
  const blossomG = new THREE.IcosahedronGeometry(0.045, 0);
  const blossomMats = BLOSSOM.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
  const deco = new THREE.Group();
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = deco) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = !low; o.receiveShadow = true; parent.add(o); return o; };
  for (const p of def.props) {
    if (p.kind !== "house" || p.hidden) continue;
    const [w, h, d] = p.size ?? [7, 4, 6];
    const rot = ((p.rotation ?? 0) * Math.PI) / 180, c = Math.cos(rot), sn = Math.sin(rot);
    const local = (lx: number, lz: number): [number, number] => [p.at[0] + lx * c + lz * sn, p.at[1] - lx * sn + lz * c];
    const hg = new THREE.Group(); hg.position.set(p.at[0], host.height(p.at[0], p.at[1]), p.at[1]); hg.rotation.y = rot;
    const dyn = new THREE.Group(); dyn.position.copy(hg.position); dyn.rotation.y = rot; host.group.add(dyn); // cloth sways: not merged
    const seed = Math.abs(Math.round(p.at[0] * 7 + p.at[1] * 13));
    // pots either side of the door step
    for (const sx of [-1.15, 1.15]) {
      const [x, z] = local(sx, d / 2 + 0.45);
      if (host.isRoad(x, z, 0)) continue;
      add(potG, terracotta, sx, 0, d / 2 + 0.45, hg); add(bushG, leafM, sx, 0, d / 2 + 0.45, hg);
      for (let b = 0; b < 6; b++) add(blossomG, blossomMats[(seed + b) % blossomMats.length], sx + Math.cos(b) * 0.18, 0.62 + (b % 2) * 0.08, d / 2 + 0.45 + Math.sin(b) * 0.18, hg);
      count++;
    }
    // flower boxes under the two front windows
    if (!low) for (const x of [-w / 3, w / 3]) {
      const y = h * 0.58 - 0.82; add(boxG, terracotta, x, y, d / 2 + 0.17, hg);
      add(new THREE.BoxGeometry(0.92, 0.12, 0.16), leafM, x, y + 0.13, d / 2 + 0.17, hg);
      for (let b = 0; b < 7; b++) add(blossomG, blossomMats[(seed + b * 3) % blossomMats.length], x - 0.4 + b * 0.13, y + 0.22, d / 2 + 0.15 + (b % 2) * 0.05, hg);
    }
    // a laundry line on the side yard of about a third of the houses
    if (!low && seed % 3 === 0) {
      const side = seed % 2 ? 1 : -1, ox = side * (w / 2 + 1.6);
      const ends = [local(ox, -d / 2 + 0.6), local(ox, d / 2 - 0.6)];
      const ok = ends.every(([x, z]) => free(x, z, 0.4) && !nearSpot(x, z, 2.5));
      if (ok) {
        const poleM = new THREE.MeshStandardMaterial({ color: "#7a5a3a", roughness: 0.85 });
        const poleG = new THREE.CylinderGeometry(0.04, 0.05, 2.1, 8); poleG.translate(0, 1.05, 0);
        for (const lz of [-d / 2 + 0.6, d / 2 - 0.6]) add(poleG, poleM, ox, 0, lz, hg);
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, d - 1.2, 4), new THREE.MeshStandardMaterial({ color: "#e8e0d0" }));
        rope.rotation.x = Math.PI / 2; rope.position.set(ox, 2.0, 0); hg.add(rope);
        const n = 3 + (seed % 3);
        for (let i = 0; i < n; i++) {
          const cw = 0.45 + ((seed + i) % 3) * 0.15, ch = 0.5 + ((seed + i * 2) % 3) * 0.12;
          const cloth = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), new THREE.MeshStandardMaterial({ color: CLOTH[(seed + i) % CLOTH.length], roughness: 0.9, side: THREE.DoubleSide }));
          cloth.geometry.translate(0, -ch / 2, 0);
          cloth.position.set(ox, 1.99, -d / 2 + 1.0 + (i + 0.5) * ((d - 2.0) / n)); cloth.rotation.y = Math.PI / 2;
          cloth.castShadow = true; cloth.userData.sway = i + seed; dyn.add(cloth); swaying.push(cloth);
        }
        count++;
      }
    }
    deco.add(hg);
  }
  host.staticRoot.add(deco);
  return count;
}

const swaying: THREE.Object3D[] = [];
/** Wind on cloth (called every frame from World.tick). */
export function swayDecor(t: number) { for (const o of swaying) o.rotation.z = Math.sin(t * 1.6 + o.userData.sway) * 0.12; }

/**
 * Particles and weather around the camera. Cheap: three Points clouds and one LineSegments, positions wrapped in a box
 * that follows the camera, updated on the CPU (a few hundred points).
 */
export class Ambient {
  private motes: THREE.Points;
  private flies: THREE.Points;
  private leaves: THREE.Points;
  private rain: THREE.LineSegments;
  private wet: Array<{ m: THREE.MeshStandardMaterial; r: number }> = [];
  weather: Weather = "clear";
  private time: TimeOfDay = "dusk";
  constructor(private scene: THREE.Scene, private quality: string, private height: (x: number, z: number) => number) {
    const k = quality === "low" ? 0.35 : quality === "medium" ? 0.7 : 1;
    const pts = (n: number, box: [number, number, number]) => {
      const g = new THREE.BufferGeometry(); const a = new Float32Array(n * 3); const r = rng(n);
      for (let i = 0; i < n; i++) { a[i * 3] = (r() - 0.5) * box[0]; a[i * 3 + 1] = r() * box[1]; a[i * 3 + 2] = (r() - 0.5) * box[2]; }
      g.setAttribute("position", new THREE.BufferAttribute(a, 3)); return g;
    };
    const glow = radialTex("rgba(255,255,255,1)", "rgba(255,255,255,0)");
    this.motes = new THREE.Points(pts(Math.round(260 * k), [26, 7, 26]), new THREE.PointsMaterial({ map: glow, color: "#fff1cf", size: 0.06, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flies = new THREE.Points(pts(Math.round(90 * k), [34, 2.2, 34]), new THREE.PointsMaterial({ map: glow, color: "#d9ff7a", size: 0.22, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.leaves = new THREE.Points(pts(Math.round(60 * k), [30, 9, 30]), new THREE.PointsMaterial({ color: "#b8782e", size: 0.09, transparent: true, opacity: 0.9, depthWrite: false }));
    const n = Math.round(1700 * k); const rg = new THREE.BufferGeometry(); const ra = new Float32Array(n * 6); const r = rng(77);
    for (let i = 0; i < n; i++) { const x = (r() - 0.5) * 30, y = r() * 14, z = (r() - 0.5) * 30; ra.set([x, y, z, x + 0.03, y + 0.55, z + 0.02], i * 6); }
    rg.setAttribute("position", new THREE.BufferAttribute(ra, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: "#c9d6e8", transparent: true, opacity: 0.38, depthWrite: false }));
    for (const o of [this.motes, this.flies, this.leaves, this.rain]) { o.frustumCulled = false; o.visible = false; scene.add(o); }
  }
  /** Remember the world's materials so rain can make them look wet (lower roughness) and dry them again. */
  collectWet(root: THREE.Object3D) {
    root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined; if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial && !this.wet.some((w) => w.m === m)) this.wet.push({ m, r: m.roughness }); });
  }
  set(time: TimeOfDay, weather: Weather) {
    this.time = time; this.weather = weather;
    const night = time === "night" || time === "moonless", rain = weather === "rain";
    this.motes.visible = !night && !rain && this.quality !== "low";
    (this.motes.material as THREE.PointsMaterial).color.set(time === "dusk" ? "#ffcf9a" : "#fff4d6");
    this.flies.visible = night && !rain;
    this.leaves.visible = !night && !rain && this.quality !== "low";
    this.rain.visible = rain;
    for (const w of this.wet) w.m.roughness = rain ? Math.max(0.18, w.r * 0.45) : w.r;
  }
  tick(t: number, dt: number, cam: THREE.Vector3) {
    const wrap = (o: THREE.Object3D, bx: number, by: number, bz: number, y0: number, fall: number, drift: (i: number, a: Float32Array) => void) => {
      if (!o.visible) return;
      const g = (o as THREE.Points).geometry; const a = g.attributes.position.array as Float32Array; const stride = o === this.rain ? 6 : 3;
      for (let i = 0; i < a.length; i += stride) {
        drift(i, a);
        if (fall) { a[i + 1] -= fall * dt; if (stride === 6) a[i + 4] -= fall * dt; }
        let dx = a[i] - cam.x, dz = a[i + 2] - cam.z;
        if (dx > bx / 2) dx -= bx; else if (dx < -bx / 2) dx += bx;
        if (dz > bz / 2) dz -= bz; else if (dz < -bz / 2) dz += bz;
        const nx = cam.x + dx, nz = cam.z + dz, ground = this.height(nx, nz);
        if (stride === 6) { const ox = nx - a[i], oz = nz - a[i + 2]; a[i + 3] += ox; a[i + 5] += oz; }
        a[i] = nx; a[i + 2] = nz;
        if (a[i + 1] < ground + y0 - (fall ? 0.2 : 0) || a[i + 1] > ground + y0 + by + 2) { const ny = ground + y0 + (fall ? by : Math.random() * by); if (stride === 6) a[i + 4] = ny + (a[i + 4] - a[i + 1]); a[i + 1] = ny; }
      }
      g.attributes.position.needsUpdate = true;
    };
    wrap(this.motes, 26, 7, 26, 0.3, 0, (i, a) => { a[i] += Math.sin(t * 0.3 + i) * 0.003; a[i + 1] += Math.sin(t * 0.5 + i * 0.7) * 0.002; });
    wrap(this.flies, 34, 2.2, 34, 0.3, 0, (i, a) => { a[i] += Math.sin(t * 0.8 + i) * 0.012; a[i + 2] += Math.cos(t * 0.7 + i * 1.3) * 0.012; a[i + 1] += Math.sin(t * 1.1 + i) * 0.004; });
    if (this.flies.visible) (this.flies.material as THREE.PointsMaterial).opacity = 0.55 + Math.sin(t * 2.3) * 0.35;
    wrap(this.leaves, 30, 9, 30, 0, 0.45, (i, a) => { a[i] += Math.sin(t * 1.4 + i) * 0.012 + 0.004; a[i + 2] += Math.cos(t * 1.1 + i) * 0.01; });
    wrap(this.rain, 30, 14, 30, 0, 17, () => {});
  }
  dispose() { for (const o of [this.motes, this.flies, this.leaves, this.rain]) this.scene.remove(o); }
}

