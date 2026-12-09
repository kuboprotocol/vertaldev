// Vertal Game Kit 3D · world builder: terrain, sky, light, props and colliders from data (engine file, do not edit).
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mat } from "./characters";
import type { PropDef, TimeOfDay, Vec2, WorldDef } from "./types";
import { hills, rng } from "./util";

export interface Collider { x: number; z: number; r?: number; hw?: number; hd?: number; rot?: number }

const LIGHT: Record<TimeOfDay, { sky: [string, string, string]; fog: string; fogD: [number, number]; sun: string; sunI: number; hemi: [string, string, number]; sunPos: [number, number, number]; lamps: number; windows: number; stars: number; moon: boolean; exposure: number }> = {
  morning: { sky: ["#8fb6d9", "#f3d9b5", "#fff3dd"], fog: "#e8dcc6", fogD: [30, 140], sun: "#ffe2b8", sunI: 2.1, hemi: ["#cfe2f3", "#7a6a4f", 1.0], sunPos: [-40, 40, 30], lamps: 0, windows: 0.15, stars: 0, moon: false, exposure: 1.0 },
  noon: { sky: ["#5d93c9", "#a9cbe6", "#e6f0f5"], fog: "#d7e3ea", fogD: [40, 170], sun: "#fff6e5", sunI: 2.6, hemi: ["#d8ecff", "#7d6c4d", 1.1], sunPos: [10, 70, 20], lamps: 0, windows: 0.05, stars: 0, moon: false, exposure: 1.0 },
  dusk: { sky: ["#2b2f5a", "#c0607a", "#f2a65e"], fog: "#6a4f63", fogD: [18, 110], sun: "#ffb27a", sunI: 1.3, hemi: ["#8d7fb5", "#3b2a2a", 0.7], sunPos: [-60, 12, -20], lamps: 1, windows: 0.9, stars: 0.3, moon: false, exposure: 1.05 },
  night: { sky: ["#0a1026", "#1c2b4f", "#3a5277"], fog: "#1d2a44", fogD: [10, 75], sun: "#9fb7e8", sunI: 0.75, hemi: ["#3a4f7a", "#141821", 0.55], sunPos: [30, 50, -40], lamps: 1, windows: 1, stars: 1, moon: true, exposure: 1.15 },
  moonless: { sky: ["#05070f", "#0d1424", "#1b2438"], fog: "#0f1522", fogD: [6, 55], sun: "#6f82b0", sunI: 0.25, hemi: ["#26324d", "#0b0d12", 0.4], sunPos: [30, 50, -40], lamps: 1, windows: 0.6, stars: 0.7, moon: false, exposure: 1.2 },
};

export class World {
  group = new THREE.Group();
  colliders: Collider[] = [];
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
  private mist: THREE.Points;
  private fill: THREE.DirectionalLight;
  amp: number;
  time: TimeOfDay = "dusk";

  constructor(private scene: THREE.Scene, public def: WorldDef, private quality: string) {
    this.amp = (def.hilliness ?? 0.4) * 1.2;
    scene.add(this.group);
    // sky dome
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() } },
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bot, smoothstep(0.0, -0.25, h)); c = mix(bot, c, smoothstep(-0.05, 0.12, h)); gl_FragColor = vec4(c, 1.0); }",
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 16), this.skyMat);
    sky.renderOrder = -1; scene.add(sky);
    // stars
    const sg = new THREE.BufferGeometry(); const sp: number[] = []; const r = rng(7);
    for (let i = 0; i < 900; i++) { const t = r() * Math.PI * 2, p = Math.acos(r() * 0.9); sp.push(Math.cos(t) * Math.sin(p) * 380, Math.cos(p) * 380, Math.sin(t) * Math.sin(p) * 380); }
    sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: "#fff8e6", size: 1.6, sizeAttenuation: false, transparent: true, fog: false }));
    scene.add(this.stars);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 16), new THREE.MeshBasicMaterial({ color: "#fdf4d8", fog: false }));
    this.moon.position.set(120, 150, -260); scene.add(this.moon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: "#bcd0ff", transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    halo.scale.set(90, 90, 1); this.moon.add(halo);
    // light
    this.hemi = new THREE.HemisphereLight(); scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = quality !== "low";
    const sz = quality === "high" ? 2048 : 1024;
    this.sun.shadow.mapSize.set(sz, sz);
    const c = this.sun.shadow.camera; c.left = -40; c.right = 40; c.top = 40; c.bottom = -40; c.near = 1; c.far = 200;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun); scene.add(this.sun.target);
    this.fill = new THREE.DirectionalLight("#ffe6c4", 0.6); scene.add(this.fill); scene.add(this.fill.target);
    scene.fog = new THREE.Fog("#000", 10, 100);
    // mist particles near the ground
    const mg = new THREE.BufferGeometry(); const mp: number[] = [];
    for (let i = 0; i < 260; i++) { const x = (r() - 0.5) * def.size * 2, z = (r() - 0.5) * def.size * 2; mp.push(x, this.height(x, z) + 0.4 + r() * 1.8, z); }
    mg.setAttribute("position", new THREE.Float32BufferAttribute(mp, 3));
    this.mist = new THREE.Points(mg, new THREE.PointsMaterial({ map: glowTex(), color: "#c8d4ee", size: 7, transparent: true, opacity: 0.09, depthWrite: false }));
    scene.add(this.mist);
    this.buildGround();
    for (const road of def.roads ?? []) this.buildRoad(road.points, road.width ?? 5, road.surface ?? "dirt");
    this.staticGroup = new THREE.Group();
    for (const p of def.props) this.addProp(p);
    this.buildBorder();
    this.mergeStatic();
  }
  private staticGroup: THREE.Group | null = null;

  /** Merge every prop that never changes into one mesh per material (hundreds of draw calls → a few dozen). */
  private mergeStatic() {
    const g = this.staticGroup!; this.staticGroup = null;
    g.updateMatrixWorld(true);
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const keep: THREE.Object3D[] = [];
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) { if ((o as THREE.Sprite).isSprite || (o as THREE.Light).isLight) keep.push(o); return; }
      const mt = m.material as THREE.Material;
      let geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal") geo.deleteAttribute(k);
      geo.applyMatrix4(m.matrixWorld);
      if (!byMat.has(mt)) byMat.set(mt, []);
      byMat.get(mt)!.push(geo);
    });
    for (const [mt, list] of byMat) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mt); mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    for (const o of keep) { const w = new THREE.Vector3(); o.getWorldPosition(w); this.group.add(o); o.position.copy(w); }
  }

  height(x: number, z: number) { return hills(x, z, this.amp); }

  setTime(t: TimeOfDay, renderer: THREE.WebGLRenderer) {
    this.time = t;
    const L = LIGHT[t];
    this.skyMat.uniforms.top.value.set(L.sky[0]); this.skyMat.uniforms.mid.value.set(L.sky[1]); this.skyMat.uniforms.bot.value.set(L.sky[2]);
    const fog = this.scene.fog as THREE.Fog; fog.color.set(L.fog); fog.near = L.fogD[0]; fog.far = L.fogD[1];
    this.sun.color.set(L.sun); this.sun.intensity = L.sunI; this.sun.position.set(...L.sunPos);
    this.hemi.color.set(L.hemi[0]); this.hemi.groundColor.set(L.hemi[1]); this.hemi.intensity = L.hemi[2];
    (this.stars.material as THREE.PointsMaterial).opacity = L.stars;
    this.stars.visible = L.stars > 0; this.moon.visible = L.moon;
    for (const l of this.lampLights) l.intensity = L.lamps * 9;
    for (const g of this.lampGlows) g.visible = L.lamps > 0;
    for (const m of this.windowMats) m.emissiveIntensity = L.windows * 1.6;
    (this.mist.material as THREE.PointsMaterial).opacity = t === "noon" ? 0.02 : t === "morning" ? 0.06 : 0.1;
    renderer.toneMappingExposure = L.exposure;
  }

  /** Keep the shadow camera around the player. */
  /** Soft key light from the camera so faces read at night. */
  fillFrom(cam: THREE.Vector3, target: THREE.Vector3) {
    this.fill.position.copy(cam).add(new THREE.Vector3(0, 2, 0)); this.fill.target.position.copy(target);
    this.fill.intensity = this.time === "noon" ? 0.25 : this.time === "morning" ? 0.35 : 0.75;
  }
  follow(p: THREE.Vector3) {
    const L = LIGHT[this.time];
    this.sun.position.set(p.x + L.sunPos[0] * 0.6, p.y + L.sunPos[1] * 0.6, p.z + L.sunPos[2] * 0.6);
    this.sun.target.position.copy(p);
  }

  private buildGround() {
    const S = this.def.size + 30;
    const g = new THREE.PlaneGeometry(S * 2, S * 2, 90, 90); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const col: number[] = []; const base = new THREE.Color(this.def.ground ?? "#5f7a3c"); const r = rng(3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, this.height(x, z));
      const c = base.clone().offsetHSL((r() - 0.5) * 0.03, 0, (r() - 0.5) * 0.06);
      col.push(c.r, c.g, c.b);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
    m.receiveShadow = true; this.group.add(m);
    // grass tufts
    const tuft = new THREE.ConeGeometry(0.05, 0.22, 3); const n = this.quality === "low" ? 500 : 1800;
    const inst = new THREE.InstancedMesh(tuft, mat("#86a653"), n); const d = new THREE.Object3D(); const r2 = rng(11);
    for (let i = 0; i < n; i++) {
      const x = (r2() - 0.5) * this.def.size * 2, z = (r2() - 0.5) * this.def.size * 2;
      d.position.set(x, this.height(x, z) + 0.12, z); d.rotation.set((r2() - 0.5) * 0.4, r2() * 3, (r2() - 0.5) * 0.4); d.scale.setScalar(0.6 + r2() * 0.9);
      d.updateMatrix(); inst.setMatrixAt(i, d.matrix);
    }
    this.group.add(inst);
  }

  private buildRoad(points: Vec2[], width: number, surface: string) {
    const color = surface === "dirt" ? "#a7845a" : surface === "cobble" ? "#8a8378" : "#4a4a4f";
    const m = mat(color);
    for (let i = 0; i < points.length - 1; i++) {
      const [x1, z1] = points[i], [x2, z2] = points[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1), seg = Math.max(2, Math.ceil(len / 2));
      const g = new THREE.PlaneGeometry(width, len, 2, seg); g.rotateX(-Math.PI / 2);
      const ang = Math.atan2(x2 - x1, z2 - z1);
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) {
        const lx = pos.getX(k), lz = pos.getZ(k);
        const wx = (x1 + x2) / 2 + lx * Math.cos(ang) + lz * Math.sin(ang);
        const wz = (z1 + z2) / 2 - lx * Math.sin(ang) + lz * Math.cos(ang);
        pos.setXYZ(k, wx, this.height(wx, wz) + 0.03, wz);
      }
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; this.group.add(mesh);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(width / 2, 12), m); disc.rotation.x = -Math.PI / 2;
      disc.position.set(x2, this.height(x2, z2) + 0.025, z2); disc.receiveShadow = true; this.group.add(disc);
    }
  }

  private buildBorder() {
    // soft tree line around the edge keeps the world feeling enclosed
    const S = this.def.size, r = rng(19);
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2, d = S + 6 + r() * 10;
      this.addProp({ kind: "tree", at: [Math.cos(a) * d, Math.sin(a) * d] }, false);
    }
  }

  addProp(p: PropDef, collide = true) {
    const o = buildProp(p, this.windowMats);
    const [x, z] = p.at;
    o.position.set(x, this.height(x, z), z);
    o.rotation.y = ((p.rotation ?? 0) * Math.PI) / 180;
    if (p.kind === "lamp") {
      if (this.lampLights.length < (this.quality === "low" ? 3 : 6)) {
        const light = new THREE.PointLight("#ffc77a", 9, 16, 1.6);
        light.position.set(0, 3.6, 0.6); light.castShadow = false; o.add(light); this.lampLights.push(light);
      }
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: "#ffcf8a", transparent: true, opacity: 0.85, depthWrite: false }));
      glow.scale.set(2.6, 2.6, 1); glow.position.set(0, 3.55, 0.6); o.add(glow); this.lampGlows.push(glow);
    }
    if (this.staticGroup && !p.id && !p.hidden) this.staticGroup.add(o); else this.group.add(o);
    if (p.id) { this.props.set(p.id, o); this.propDefs.set(p.id, p); }
    if (p.hidden) o.visible = false;
    if (collide) {
      const c = colliderFor(p);
      if (c) { c.x = x; c.z = z; c.rot = ((p.rotation ?? 0) * Math.PI) / 180; (c as Collider & { id?: string }).id = p.id; this.colliders.push(c); }
    }
    return o;
  }

  setVisible(id: string, v: boolean) { const o = this.props.get(id); if (o) o.visible = v; }

  /** Push a circle (x,z,radius) out of colliders. */
  resolve(pos: THREE.Vector3, radius: number) {
    const S = this.def.size;
    pos.x = Math.max(-S, Math.min(S, pos.x)); pos.z = Math.max(-S, Math.min(S, pos.z));
    for (const c of this.colliders) {
      const id = (c as Collider & { id?: string }).id;
      if (id && this.props.get(id) && !this.props.get(id)!.visible) continue;
      if (c.r !== undefined) {
        const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), m = c.r + radius;
        if (d < m && d > 1e-4) { pos.x = c.x + (dx / d) * m; pos.z = c.z + (dz / d) * m; }
      } else if (c.hw !== undefined && c.hd !== undefined) {
        const cos = Math.cos(-(c.rot ?? 0)), sin = Math.sin(-(c.rot ?? 0));
        const lx = (pos.x - c.x) * cos - (pos.z - c.z) * sin, lz = (pos.x - c.x) * sin + (pos.z - c.z) * cos;
        const hw = c.hw + radius, hd = c.hd + radius;
        if (Math.abs(lx) < hw && Math.abs(lz) < hd) {
          const px = hw - Math.abs(lx), pz = hd - Math.abs(lz);
          let nx = lx, nz = lz;
          if (px < pz) nx = Math.sign(lx || 1) * hw; else nz = Math.sign(lz || 1) * hd;
          const c2 = Math.cos(c.rot ?? 0), s2 = Math.sin(c.rot ?? 0);
          pos.x = c.x + nx * c2 - nz * s2; pos.z = c.z + nx * s2 + nz * c2;
        }
      }
    }
  }

  tick(t: number) {
    const pos = this.mist.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 7) pos.setX(i, pos.getX(i) + Math.sin(t * 0.1 + i) * 0.004);
    pos.needsUpdate = true;
    for (const g of this.lampGlows) g.material.opacity = 0.78 + Math.sin(t * 3 + g.id) * 0.04;
  }
}

function colliderFor(p: PropDef): Collider | null {
  const [w, , d] = p.size ?? [0, 0, 0];
  switch (p.kind) {
    case "house": return { x: 0, z: 0, hw: (w || 7) / 2, hd: (d || 6) / 2 };
    case "wall": return { x: 0, z: 0, hw: (w || 6) / 2, hd: (d || 0.4) / 2 };
    case "stall": case "table": case "workbench": return { x: 0, z: 0, hw: (w || 2.2) / 2, hd: (d || 1) / 2 };
    case "tree": return { x: 0, z: 0, r: 0.5 };
    case "bigTree": return { x: 0, z: 0, r: 1.1 };
    case "lamp": case "mailbox": case "sign": return { x: 0, z: 0, r: 0.25 };
    case "bench": return { x: 0, z: 0, hw: 1, hd: 0.3 };
    case "bin": case "crate": case "rock": return { x: 0, z: 0, r: 0.45 };
    case "fence": return { x: 0, z: 0, hw: (w || 4) / 2, hd: 0.1 };
    case "goal": return null;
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

const B = new THREE.BoxGeometry(1, 1, 1), C = new THREE.CylinderGeometry(1, 1, 1, 8), S = new THREE.IcosahedronGeometry(1, 1), K = new THREE.ConeGeometry(1, 1, 7);
function part(g: THREE.BufferGeometry, m: THREE.Material, s: [number, number, number], p: [number, number, number], rot?: [number, number, number]) {
  const o = new THREE.Mesh(g, m); o.scale.set(...s); o.position.set(...p); if (rot) o.rotation.set(...rot);
  o.castShadow = true; o.receiveShadow = true; return o;
}

function buildProp(p: PropDef, windowMats: THREE.MeshStandardMaterial[]): THREE.Group {
  const g = new THREE.Group(); const col = p.color;
  const wood = mat("#7a5233"), dark = mat("#3a2a1e"), metal = mat("#3d4146", { rough: 0.5 });
  switch (p.kind) {
    case "house": {
      const [w, h, d] = p.size ?? [7, 4, 6];
      g.add(part(B, mat(col ?? "#e3c26b"), [w, h, d], [0, h / 2, 0]));
      g.add(part(B, mat("#d9cfc0"), [w + 0.1, 0.35, d + 0.1], [0, 0.17, 0]));
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.0001, 1, 1, 4, 1), mat(p.roof ?? "#a4533a"));
      roof.scale.set((w / 2) * 1.5, 1.9, (d / 2) * 1.5); roof.rotation.y = Math.PI / 4; roof.position.y = h + 0.95; roof.castShadow = true; g.add(roof);
      const wm = new THREE.MeshStandardMaterial({ color: "#2b2420", emissive: new THREE.Color("#ffb85c"), emissiveIntensity: p.litWindows === false ? 0 : 1.4, roughness: 0.4 });
      if (p.litWindows !== false) windowMats.push(wm);
      const frame = mat("#f2eadb");
      for (const x of [-w / 3, w / 3]) {
        g.add(part(B, frame, [1.15, 1.15, 0.12], [x, h * 0.58, d / 2 + 0.02]));
        g.add(part(B, wm, [0.95, 0.95, 0.14], [x, h * 0.58, d / 2 + 0.03]));
      }
      g.add(part(B, mat("#5b3a26"), [1.1, 2.1, 0.12], [0, 1.05, d / 2 + 0.03]));
      g.add(part(B, frame, [1.15, 1.15, 0.12], [-w / 2 - 0.02, h * 0.58, 0], [0, Math.PI / 2, 0]));
      g.add(part(B, wm, [0.95, 0.95, 0.14], [-w / 2 - 0.03, h * 0.58, 0], [0, Math.PI / 2, 0]));
      break;
    }
    case "tree": case "bigTree": {
      const big = p.kind === "bigTree"; const k = big ? 2.2 : 1;
      g.add(part(C, mat("#5a3b24"), [0.22 * k, 2.4 * k, 0.22 * k], [0, 1.2 * k, 0]));
      const leaf = mat(col ?? (big ? "#2f5a2c" : "#3d6b33"));
      const r = rng(Math.floor(p.at[0] * 13 + p.at[1] * 7));
      for (let i = 0; i < (big ? 9 : 4); i++) g.add(part(S, leaf, [1.3 * k * (0.7 + r() * 0.5), 1.1 * k * (0.7 + r() * 0.4), 1.3 * k * (0.7 + r() * 0.5)], [(r() - 0.5) * 1.8 * k, 2.6 * k + r() * 1.3 * k, (r() - 0.5) * 1.8 * k]));
      if (big) for (let i = 0; i < 10; i++) g.add(part(S, mat("#e0a33a"), [0.13, 0.17, 0.13], [(r() - 0.5) * 3.6, 2.2 + r() * 2, (r() - 0.5) * 3.6])); // mangoes
      break;
    }
    case "bush": {
      const leaf = mat(col ?? "#35562e"); const r = rng(Math.floor(p.at[0] * 31 + p.at[1] * 17));
      for (let i = 0; i < 4; i++) g.add(part(S, leaf, [0.7 + r() * 0.3, 0.55 + r() * 0.25, 0.7 + r() * 0.3], [(r() - 0.5) * 1.1, 0.45, (r() - 0.5) * 1.1]));
      break;
    }
    case "lamp":
      g.add(part(C, metal, [0.07, 3.6, 0.07], [0, 1.8, 0]));
      g.add(part(B, metal, [0.08, 0.08, 0.7], [0, 3.6, 0.3]));
      g.add(part(C, mat("#fff1c9", { emissive: "#ffcf8a" }), [0.18, 0.25, 0.18], [0, 3.45, 0.6]));
      break;
    case "swing":
      for (const x of [-1.2, 1.2]) { g.add(part(C, metal, [0.06, 2.6, 0.06], [x, 1.25, -0.5], [0.2, 0, 0])); g.add(part(C, metal, [0.06, 2.6, 0.06], [x, 1.25, 0.5], [-0.2, 0, 0])); }
      g.add(part(C, metal, [0.06, 2.5, 0.06], [0, 2.45, 0], [0, 0, Math.PI / 2]));
      for (const x of [-0.25, 0.25]) g.add(part(C, mat("#aaa"), [0.015, 1.6, 0.015], [x, 1.65, 0]));
      g.add(part(B, wood, [0.7, 0.06, 0.3], [0, 0.85, 0]));
      break;
    case "goal":
      g.add(part(C, mat("#e8e2d4"), [0.06, 2, 0.06], [-1.8, 1, 0], [0, 0, 0.08]));
      g.add(part(C, mat("#e8e2d4"), [0.06, 2, 0.06], [1.8, 1, 0]));
      g.add(part(C, mat("#e8e2d4"), [0.06, 3.65, 0.06], [0, 2.0, 0], [0, 0, Math.PI / 2 + 0.05]));
      break;
    case "bench":
      g.add(part(B, wood, [2, 0.1, 0.5], [0, 0.48, 0])); g.add(part(B, wood, [2, 0.5, 0.08], [0, 0.8, -0.22]));
      for (const x of [-0.85, 0.85]) g.add(part(B, dark, [0.1, 0.48, 0.45], [x, 0.24, 0]));
      break;
    case "wall": { const [w, h, d] = p.size ?? [6, 0.9, 0.4]; g.add(part(B, mat(col ?? "#cfc3ad"), [w, h, d], [0, h / 2, 0])); g.add(part(B, mat("#b5a78e"), [w + 0.1, 0.08, d + 0.1], [0, h, 0])); break; }
    case "awning": {
      const [w, h, d] = p.size ?? [8, 3.2, 3];
      g.add(part(B, mat(col ?? "#7b6f63"), [w, h + 1, 0.4], [0, (h + 1) / 2, -d / 2]));
      g.add(part(B, mat("#6c5b4a"), [w + 0.4, 0.12, d + 0.4], [0, h, 0], [0.08, 0, 0]));
      for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) g.add(part(C, metal, [0.06, h, 0.06], [x, h / 2, d / 2]));
      g.add(part(B, mat("#3a3a3a"), [w * 0.4, 1.8, 0.05], [w * 0.2, 0.9, -d / 2 + 0.23]));
      break;
    }
    case "stall": case "table": {
      const [w, , d] = p.size ?? [2.4, 1, 1.1];
      g.add(part(B, mat(col ?? "#f1e6cf"), [w, 0.08, d], [0, 0.85, 0]));
      g.add(part(B, mat(col ?? "#f1e6cf"), [w, 0.35, 0.03], [0, 0.66, d / 2]));
      for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) g.add(part(B, wood, [0.07, 0.85, 0.07], [x, 0.42, z]));
      if (p.kind === "stall") {
        for (const x of [-w / 2, w / 2]) g.add(part(C, wood, [0.04, 2.3, 0.04], [x, 1.15, -d / 2]));
        const stripes = 6; for (let i = 0; i < stripes; i++) g.add(part(B, mat(i % 2 ? "#f4efe4" : "#c8553d"), [w / stripes, 0.06, d + 0.5], [-w / 2 + (i + 0.5) * (w / stripes), 2.25, 0.1], [0.18, 0, 0]));
        const r = rng(5); for (let i = 0; i < 6; i++) g.add(part(B, mat(["#d9a441", "#4f7cac", "#c8553d", "#6a9a5b"][i % 4]), [0.22, 0.16, 0.3], [-w / 2 + 0.3 + i * (w - 0.6) / 5, 0.97, (r() - 0.5) * 0.4]));
      }
      break;
    }
    case "workbench":
      g.add(part(B, wood, [2.2, 0.12, 0.9], [0, 0.9, 0]));
      for (const x of [-1, 1]) g.add(part(B, dark, [0.1, 0.9, 0.8], [x, 0.45, 0]));
      g.add(part(B, mat("#c9b28a"), [0.5, 0.1, 0.25], [-0.5, 1.0, 0])); g.add(part(C, mat("#888"), [0.03, 0.3, 0.03], [0.4, 1.0, 0.1], [0, 0, Math.PI / 2]));
      break;
    case "stool": g.add(part(C, wood, [0.25, 0.08, 0.25], [0, 0.45, 0])); for (let i = 0; i < 3; i++) g.add(part(C, dark, [0.025, 0.45, 0.025], [Math.cos(i * 2.1) * 0.17, 0.22, Math.sin(i * 2.1) * 0.17])); break;
    case "bin": g.add(part(C, mat(col ?? "#4a6b4c", { rough: 0.6 }), [0.35, 0.9, 0.35], [0, 0.45, 0])); g.add(part(C, mat("#2f4430"), [0.38, 0.06, 0.38], [0, 0.92, 0])); break;
    case "crate": g.add(part(B, wood, [0.8, 0.7, 0.8], [0, 0.35, 0])); break;
    case "rock": g.add(part(S, mat("#8b8a85"), [0.6, 0.45, 0.55], [0, 0.2, 0])); break;
    case "fence": { const [w] = p.size ?? [4, 1, 0.1]; g.add(part(B, wood, [w, 0.08, 0.06], [0, 0.75, 0])); g.add(part(B, wood, [w, 0.08, 0.06], [0, 0.4, 0])); for (let x = -w / 2; x <= w / 2 + 0.01; x += 0.5) g.add(part(B, wood, [0.08, 1, 0.06], [x, 0.5, 0])); break; }
    case "sack": {
      const sc = mat(col ?? "#a59f92");
      g.add(part(S, sc, [0.5, 0.55, 0.42], [0, 0.5, 0])); g.add(part(K, sc, [0.14, 0.3, 0.14], [0, 1.08, 0]));
      g.add(part(B, mat("#7d7466"), [0.2, 0.18, 0.03], [-0.2, 0.55, 0.41]));
      break;
    }
    case "cardboard": g.add(part(B, mat("#b38b5a"), [1.0, 0.03, 2.0], [0, 0.02, 0])); g.add(part(B, mat("#56627a"), [0.9, 0.08, 1.4], [0, 0.07, 0.2])); break;
    case "sign": {
      g.add(part(C, wood, [0.05, 2.2, 0.05], [0, 1.1, 0]));
      const board = part(B, mat(col ?? "#efe3c4"), [1.4, 0.6, 0.06], [0, 2.1, 0]); g.add(board);
      if (p.label) { const t = labelSprite(p.label); t.position.set(0, 2.1, 0.06); g.add(t); }
      break;
    }
    case "mailbox": g.add(part(C, metal, [0.05, 1.1, 0.05], [0, 0.55, 0])); g.add(part(B, mat(col ?? "#e3b33b"), [0.5, 0.6, 0.4], [0, 1.3, 0])); break;
    case "flowers": { const r = rng(9); for (let i = 0; i < 8; i++) g.add(part(S, mat(["#e86a6a", "#f2c14e", "#f6f1e9", "#b388eb"][i % 4]), [0.1, 0.1, 0.1], [(r() - 0.5) * 1.2, 0.35, (r() - 0.5) * 1.2])); g.add(part(S, mat("#3e6b35"), [0.7, 0.25, 0.7], [0, 0.15, 0])); break; }
    case "toy":
      g.add(part(B, mat(col ?? "#c8553d"), [0.45, 0.18, 0.25], [0, 0.18, 0])); g.add(part(B, mat(col ?? "#c8553d"), [0.22, 0.14, 0.22], [-0.05, 0.33, 0]));
      for (const x of [-0.15, 0.15]) for (const z of [-0.13, 0.13]) g.add(part(C, mat("#2b2b2b"), [0.07, 0.04, 0.07], [x, 0.08, z], [Math.PI / 2, 0, 0]));
      break;
    case "letters": for (let i = 0; i < 4; i++) g.add(part(B, mat(i % 2 ? "#f3ead7" : "#e8dcc2"), [0.32, 0.02, 0.22], [0, 0.05 + i * 0.025, 0], [0, i * 0.15, 0])); g.add(part(B, mat("#a0522d"), [0.03, 0.12, 0.24], [0, 0.08, 0])); break;
    case "window": { const [w, h] = p.size ?? [1, 1, 0.1]; const wm = new THREE.MeshStandardMaterial({ color: "#2b2420", emissive: new THREE.Color("#ffb85c"), emissiveIntensity: 1.4 }); windowMats.push(wm); g.add(part(B, wm, [w, h, 0.1], [0, h / 2 + 1, 0])); break; }
    case "bed": g.add(part(B, wood, [1, 0.4, 2], [0, 0.2, 0])); g.add(part(B, mat(col ?? "#6c8ebf"), [0.95, 0.15, 1.6], [0, 0.45, 0.15])); g.add(part(B, mat("#f3efe6"), [0.7, 0.15, 0.35], [0, 0.48, -0.75])); break;
    case "door": g.add(part(B, mat(col ?? "#5b3a26"), [1.1, 2.1, 0.12], [0, 1.05, 0])); break;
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
