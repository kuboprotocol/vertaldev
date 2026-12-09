// Vertal Game Kit 3D · procedural PBR textures (engine file, do not edit).
// Every surface texture is painted at load time from deterministic noise: albedo + normal (+ roughness) maps.
// No downloaded art, so there is nothing to license and the game runs offline.
import * as THREE from "three";

export interface PbrSet { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap?: THREE.Texture }

let SIZE = 512;
/** Lower texture resolution on the "low" preset. */
export function setTextureQuality(q: string) { SIZE = q === "low" ? 256 : 512; cache.clear(); }

const cache = new Map<string, PbrSet>();

// ---------- noise ----------
function hash(x: number, y: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Tileable value noise in [0,1]; period p cells. */
function vnoise(x: number, y: number, p: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (a: number) => ((a % p) + p) % p;
  const a = hash(m(xi), m(yi), s), b = hash(m(xi + 1), m(yi), s), c = hash(m(xi), m(yi + 1), s), d = hash(m(xi + 1), m(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, p: number, s: number, oct = 4) {
  let t = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { t += vnoise(x * f, y * f, p * f, s + i * 17) * amp; n += amp; amp *= 0.5; f *= 2; }
  return t / n;
}
/** Tileable cellular noise: distance to nearest feature point (cells per side = p). */
function cells(x: number, y: number, p: number, s: number): [number, number, number] {
  const xi = Math.floor(x), yi = Math.floor(y); let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, mx = ((cx % p) + p) % p, my = ((cy % p) + p) % p;
    const px = cx + hash(mx, my, s), py = cy + hash(mx, my, s + 1);
    const d = Math.hypot(x - px, y - py);
    if (d < d1) { d2 = d1; d1 = d; id = hash(mx, my, s + 2); } else if (d < d2) d2 = d;
  }
  return [d1, d2, id];
}

// ---------- canvas helpers ----------
type Painter = (u: number, v: number) => { c: [number, number, number]; h: number; r?: number };
function paint(key: string, painter: Painter, opts: { strength?: number; repeat?: number; rough?: boolean; size?: number } = {}): PbrSet {
  const hit = cache.get(key); if (hit) return hit;
  const N = opts.size ?? SIZE;
  const col = new Uint8ClampedArray(N * N * 4), hgt = new Float32Array(N * N), rgh = opts.rough ? new Uint8ClampedArray(N * N * 4) : null;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = painter(x / N, y / N), i = y * N + x;
    col[i * 4] = o.c[0]; col[i * 4 + 1] = o.c[1]; col[i * 4 + 2] = o.c[2]; col[i * 4 + 3] = 255; hgt[i] = o.h;
    if (rgh) { const r = Math.round((o.r ?? 0.85) * 255); rgh[i * 4] = r; rgh[i * 4 + 1] = r; rgh[i * 4 + 2] = r; rgh[i * 4 + 3] = 255; }
  }
  const nrm = new Uint8ClampedArray(N * N * 4); const k = (opts.strength ?? 2) * N / 256;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const h = (xx: number, yy: number) => hgt[((yy + N) % N) * N + ((xx + N) % N)];
    const dx = (h(x + 1, y) - h(x - 1, y)) * k, dy = (h(x, y + 1) - h(x, y - 1)) * k;
    const l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    nrm[i] = (-dx / l * 0.5 + 0.5) * 255; nrm[i + 1] = (dy / l * 0.5 + 0.5) * 255; nrm[i + 2] = (1 / l * 0.5 + 0.5) * 255; nrm[i + 3] = 255;
  }
  const tex = (data: Uint8ClampedArray, srgb: boolean) => {
    const c = document.createElement("canvas"); c.width = c.height = N;
    c.getContext("2d")!.putImageData(new ImageData(data, N, N), 0, 0);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const set: PbrSet = { map: tex(col, true), normalMap: tex(nrm, false), ...(rgh ? { roughnessMap: tex(rgh, false) } : {}) };
  cache.set(key, set); return set;
}
const mix = (a: number[], b: number[], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c: number[], k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];

// ---------- surfaces (albedo is light/neutral; the material colour tints it) ----------
export const tex = {
  /** Woven cloth for shirts, trousers, dresses. */
  fabric: () => paint("fabric", (u, v) => {
    const w = Math.sin(u * Math.PI * 2 * 96) * Math.sin(v * Math.PI * 2 * 96);
    const n = fbm(u * 16, v * 16, 16, 3);
    const g = 228 + w * 10 + (n - 0.5) * 30;
    return { c: [g, g, g], h: w * 0.5 + n * 0.6 };
  }, { strength: 1.2, size: 256 }),
  /** Heavy, worn wool for coats (darker seams, faded patches). */
  wool: () => paint("wool", (u, v) => {
    const n = fbm(u * 8, v * 8, 8, 5), f = fbm(u * 64, v * 64, 64, 6, 2);
    const w = Math.sin((u + v) * Math.PI * 2 * 70) * 0.5;
    const g = 205 + (n - 0.5) * 70 + f * 25 + w * 6;
    return { c: [g, g * 0.98, g * 0.95], h: f * 0.8 + w * 0.3, r: 0.95 };
  }, { strength: 1.6, size: 256, rough: true }),
  /** Coarse burlap with darker patches and stitches (sacks). */
  burlap: () => paint("burlap", (u, v) => {
    const a = Math.sin(u * Math.PI * 2 * 64), b = Math.sin(v * Math.PI * 2 * 64);
    const weave = (a * b) * 0.5 + 0.5;
    const n = fbm(u * 6, v * 6, 6, 9), d = fbm(u * 32, v * 32, 32, 10, 3);
    let g = 205 + weave * 4 + (n - 0.5) * 55 + (d - 0.5) * 26;
    // two sewn-on patches
    const patch = (cx: number, cy: number, r: number) => Math.max(Math.abs(u - cx), Math.abs(v - cy)) < r;
    const pr = patch(0.28, 0.32, 0.12) || patch(0.7, 0.68, 0.09);
    if (pr) g *= 0.72;
    const edge = (cx: number, cy: number, r: number) => Math.abs(Math.max(Math.abs(u - cx), Math.abs(v - cy)) - r) < 0.006 && Math.sin((u + v) * 900) > 0;
    const stitch = edge(0.28, 0.32, 0.11) || edge(0.7, 0.68, 0.08);
    if (stitch) g = 245;
    return { c: [g * 1.02, g, g * 0.92], h: weave * 0.08 + d * 0.5 + (pr ? 0.3 : 0) + (stitch ? 0.6 : 0), r: 0.97 };
  }, { strength: 2.2, size: 512, rough: true }),
  skin: () => paint("skin", (u, v) => {
    const n = fbm(u * 24, v * 24, 24, 21, 3);
    const g = 236 + (n - 0.5) * 16;
    return { c: [g, g * 0.985, g * 0.975], h: n * 0.4 };
  }, { strength: 0.6, size: 256 }),
  grass: () => paint("grass", (u, v) => {
    const n = fbm(u * 8, v * 8, 8, 31), f = fbm(u * 64, v * 64, 64, 32, 2);
    const blade = hash(Math.floor(u * 256), Math.floor(v * 256), 33);
    const base = mix([92, 120, 58], [128, 146, 74], n);
    const dirt = fbm(u * 4, v * 4, 4, 34) > 0.68 ? 0.55 : 0;
    const c = mix(shade(base, 0.85 + blade * 0.3), [126, 104, 72], dirt);
    return { c: c.map((x) => Math.min(255, x * 1.7)) as [number, number, number], h: blade * 0.6 + f * 0.4, r: 0.95 };
  }, { strength: 1.6, rough: true }),
  dirt: () => paint("dirt", (u, v) => {
    const n = fbm(u * 6, v * 6, 6, 41), f = fbm(u * 48, v * 48, 48, 42, 3);
    const [d1, , id] = cells(u * 24, v * 24, 24, 43);
    const pebble = d1 < 0.22 && id > 0.6 ? 1 : 0;
    const c = mix([150, 128, 100], [186, 164, 130], n * 0.7 + f * 0.3);
    const cc = pebble ? mix(c, [168, 160, 148], 0.35) : c;
    return { c: cc.map((x) => Math.min(255, x * 1.3)) as [number, number, number], h: f * 0.6 + pebble * (0.22 - d1) * 4, r: 0.98 };
  }, { strength: 2.2, rough: true }),
  cobble: () => paint("cobble", (u, v) => {
    const [d1, d2, id] = cells(u * 10, v * 10, 10, 51);
    const edge = d2 - d1; const stone = Math.min(1, edge * 4);
    const n = fbm(u * 40, v * 40, 40, 52, 3);
    const c = mix([96, 90, 84], [160, 152, 140], id * 0.7 + n * 0.3);
    const cc = stone < 0.35 ? mix([70, 62, 52], c, stone / 0.35) : c;
    return { c: cc.map((x) => Math.min(255, x * 1.35)) as [number, number, number], h: Math.sqrt(stone) * 0.9 + n * 0.15, r: 0.85 + (1 - stone) * 0.1 };
  }, { strength: 3, rough: true }),
  asphalt: () => paint("asphalt", (u, v) => {
    const n = fbm(u * 10, v * 10, 10, 61), g = hash(Math.floor(u * 512), Math.floor(v * 512), 62);
    const crack = Math.abs(fbm(u * 5, v * 5, 5, 63) - 0.5) < 0.008 ? 0.6 : 1;
    const c = (70 + n * 30 + g * 22) * crack;
    return { c: [c * 1.6, c * 1.6, c * 1.65], h: g * 0.5 + n * 0.3 - (crack < 1 ? 0.4 : 0), r: 0.9 };
  }, { strength: 1.4, rough: true }),
  plaster: () => paint("plaster", (u, v) => {
    const n = fbm(u * 6, v * 6, 6, 71), f = fbm(u * 50, v * 50, 50, 72, 3);
    const stain = Math.max(0, fbm(u * 3, v * 1.5, 3, 73) - 0.55) * 1.6 * (v > 0.6 ? 1 : 0.4);
    const g = 238 - stain * 70 + (f - 0.5) * 22 + (n - 0.5) * 14;
    return { c: [g, g * 0.985, g * 0.96], h: f * 0.7 + n * 0.3, r: 0.92 };
  }, { strength: 1.4, rough: true }),
  /** Clay roof tiles (curved rows). */
  roof: () => paint("roof", (u, v) => {
    const rows = 12, cols = 10;
    const ry = v * rows, row = Math.floor(ry), fy = ry - row;
    const cx = u * cols + (row % 2) * 0.5, fx = cx - Math.floor(cx);
    const curve = Math.sin(fx * Math.PI);
    const id = hash(Math.floor(cx), row, 81);
    const n = fbm(u * 30, v * 30, 30, 82, 3);
    const lip = fy > 0.86 ? (1 - fy) / 0.14 : 1;
    const g = (0.75 + id * 0.35) * (0.55 + curve * 0.45) * (0.7 + lip * 0.3);
    return { c: [235 * g + n * 15, 205 * g + n * 12, 190 * g + n * 10], h: curve * 0.7 + (1 - fy) * 0.5 + n * 0.1, r: 0.8 };
  }, { strength: 3, rough: true }),
  wood: () => paint("wood", (u, v) => {
    const plank = Math.floor(u * 4), fx = u * 4 - plank;
    const id = hash(plank, 0, 91);
    const grain = Math.sin((v * 30 + fbm(u * 4, v * 2, 4, 92) * 6 + id * 10) * Math.PI) * 0.5 + 0.5;
    const gap = fx < 0.03 || fx > 0.97 ? 0.45 : 1;
    const g = (200 + grain * 35 + id * 20) * gap;
    return { c: [g, g * 0.9, g * 0.78], h: grain * 0.3 + (gap < 1 ? -0.5 : 0), r: 0.75 };
  }, { strength: 2, size: 256, rough: true }),
  bark: () => paint("bark", (u, v) => {
    const n = fbm(u * 8, v * 2, 8, 101), ridge = Math.abs(Math.sin((u * 14 + n * 3) * Math.PI));
    const g = 160 + ridge * 60 + (n - 0.5) * 40;
    return { c: [g, g * 0.88, g * 0.74], h: ridge, r: 0.95 };
  }, { strength: 3, size: 256, rough: true }),
  leaves: () => paint("leaves", (u, v) => {
    const [d1, , id] = cells(u * 14, v * 14, 14, 111);
    const n = fbm(u * 6, v * 6, 6, 112);
    const g = 0.65 + id * 0.45 - d1 * 0.4 + (n - 0.5) * 0.2;
    return { c: [210 * g, 235 * g, 190 * g], h: 1 - d1, r: 0.7 };
  }, { strength: 2.4, size: 256, rough: true }),
  metal: () => paint("metal", (u, v) => {
    const n = fbm(u * 12, v * 12, 12, 121), rust = Math.max(0, n - 0.62) * 2.5;
    const g = 190 + (n - 0.5) * 30;
    return { c: mix([g, g, g * 1.02], [170, 110, 70], rust), h: n * 0.3, r: 0.45 + rust * 0.5 };
  }, { strength: 0.8, size: 256, rough: true }),
};

/** PBR material from a texture set, tinted by colour. Texture scale = metres per tile. */
const mcache = new Map<string, THREE.MeshStandardMaterial>();
export function pbr(kind: keyof typeof tex, color: string, o: { rough?: number; repeat?: number; metal?: number; normal?: number; emissive?: string; side?: THREE.Side } = {}) {
  const key = `${kind}|${color}|${o.rough ?? ""}|${o.repeat ?? 1}|${o.metal ?? 0}|${o.normal ?? 1}|${o.emissive ?? ""}|${o.side ?? 0}`;
  let m = mcache.get(key); if (m) return m;
  const t = tex[kind]();
  const rep = o.repeat ?? 1;
  const clone = (x: THREE.Texture | undefined) => { if (!x) return null; if (rep === 1) return x; const c = x.clone(); c.repeat.set(rep, rep); c.needsUpdate = true; return c; };
  m = new THREE.MeshStandardMaterial({ color, map: clone(t.map), normalMap: clone(t.normalMap), roughnessMap: clone(t.roughnessMap), roughness: o.rough ?? 0.9, metalness: o.metal ?? 0, side: o.side ?? THREE.FrontSide });
  m.normalScale.setScalar(o.normal ?? 1);
  if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = 1; }
  m.userData.vgkKind = kind; m.userData.vgkRepeat = rep;
  mcache.set(key, m);
  const g = generated.get(kind); if (g) useSet(m, g);
  return m;
}

// ---------- generated surface photos (cinematic tier, src/game/assets.ts textures) ----------
// Vertal's image generator paints a tileable albedo per surface; here we derive the normal map (from the image's
// brightness, as a height field) and the roughness map, then swap them onto every material of that surface.
const generated = new Map<string, PbrSet>();
function useSet(m: THREE.MeshStandardMaterial, g: PbrSet) {
  const rep = (m.userData.vgkRepeat as number) ?? 1;
  const c = (t: THREE.Texture | undefined) => { if (!t) return null; if (rep === 1) return t; const x = t.clone(); x.repeat.set(rep, rep); x.needsUpdate = true; return x; };
  m.map = c(g.map); m.normalMap = c(g.normalMap); m.roughnessMap = c(g.roughnessMap); m.roughness = 1;
  m.color.lerp(new THREE.Color("#ffffff"), 0.7); m.needsUpdate = true;
}
export function applyGeneratedTextures(urls: Partial<Record<string, string>> | undefined) {
  for (const [kind, url] of Object.entries(urls ?? {})) {
    if (!url || !(kind in tex)) continue;
    const img = new Image(); img.crossOrigin = "anonymous";
    img.onload = () => {
      const N = SIZE, c = document.createElement("canvas"); c.width = c.height = N; const x = c.getContext("2d")!; x.drawImage(img, 0, 0, N, N);
      const d = x.getImageData(0, 0, N, N).data;
      const set = paint(`gen:${kind}`, (u, v) => {
        const i = (Math.floor(v * N) * N + Math.floor(u * N)) * 4, r = d[i], g = d[i + 1], b = d[i + 2], l = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
        return { c: [r, g, b], h: l, r: 0.55 + (1 - l) * 0.4 };
      }, { strength: 2.2, rough: true, size: N });
      generated.set(kind, set);
      for (const m of mcache.values()) if (m.userData.vgkKind === kind) useSet(m, set);
    };
    img.onerror = () => console.warn(`[vgk] generated texture "${kind}" did not load; keeping the painted one`);
    img.src = url;
  }
}
