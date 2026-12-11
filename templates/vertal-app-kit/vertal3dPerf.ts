// Vertal 3D Perf · LOD, impostors, texture compression and a draw-call budget for any three.js app (Vertal Dev; the same
// ideas as the Vertal Game Kit 3.9 engine). Vertal-owned file: the Vibe Code agent imports it and never edits it.
//   deviceTier(renderer)          "low" | "medium" | "high" from the GPU, cores, memory and phone/desktop
//   withLod(object, opts)         THREE.LOD: full mesh near, a simplified copy further, an impostor sprite far away
//   makeImpostor(renderer, obj)   a flat camera-facing picture of an object (for crowds of trees/props far away)
//   loadTexture(renderer, url)    KTX2/Basis (GPU-compressed) when the file is .ktx2 and the device supports it, else the
//                                 normal image, downscaled for the tier (low 1024 px, medium 2048 px); never fails the app
//   mergeStatic(group)            merges meshes that share a material (hundreds of draw calls → a few)
//   perfReport(renderer, tier)    draw calls / triangles of the last frame against the tier's budget
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SimplifyModifier } from "three/examples/jsm/modifiers/SimplifyModifier.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";

export type Tier = "low" | "medium" | "high";
export const PERF_BUDGET: Record<Tier, { calls: number; tris: number }> = { low: { calls: 220, tris: 350_000 }, medium: { calls: 380, tris: 800_000 }, high: { calls: 560, tris: 1_600_000 } };
export function deviceTier(renderer?: THREE.WebGLRenderer): Tier {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  let gpu = "";
  try { const gl = renderer?.getContext(); const ext = gl?.getExtension("WEBGL_debug_renderer_info"); gpu = ext && gl ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ""; } catch { /* no info */ }
  const weak = /SwiftShader|llvmpipe|Mali-[GT][0-7]\d|Adreno \(TM\) [3-5]\d\d|PowerVR|Intel\(R\) (HD|UHD) Graphics [1-6]\d\d/i.test(gpu);
  const cores = navigator.hardwareConcurrency ?? 4, mem = nav.deviceMemory ?? 4;
  if (weak || cores <= 4 || mem <= 3) return "low";
  if (mobile || cores <= 6 || mem <= 6) return "medium";
  return "high";
}
/** LOD distances by tier (metres): full detail until the first, simplified until the second, impostor after. */
export function lodDistances(tier: Tier): [number, number] { return tier === "low" ? [25, 60] : tier === "medium" ? [40, 90] : [60, 140]; }
/** A simplified copy (fewer triangles, same materials). ratio = share of vertices removed (0.6 = 60 % fewer). */
export function simplified(obj: THREE.Object3D, ratio = 0.6): THREE.Object3D {
  const copy = obj.clone(true); const mod = new SimplifyModifier();
  copy.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh) return; const n = m.geometry.attributes.position?.count ?? 0; if (n < 60 || n > 60_000) return; try { m.geometry = mod.modify(m.geometry, Math.floor(n * ratio)); } catch { /* keep the full mesh */ } });
  return copy;
}
/** A camera-facing picture of the object (rendered once). */
export function makeImpostor(renderer: THREE.WebGLRenderer, obj: THREE.Object3D, size = 128): THREE.Sprite {
  const box = new THREE.Box3().setFromObject(obj), s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const rt = new THREE.WebGLRenderTarget(size, size); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight("#ffffff", "#667", 2.2)); const sun = new THREE.DirectionalLight("#fff", 1.6); sun.position.set(2, 4, 3); scene.add(sun);
  const clone = obj.clone(true); clone.position.sub(c); scene.add(clone);
  const h = Math.max(s.x, s.y, s.z) * 0.55; const cam = new THREE.OrthographicCamera(-h, h, h, -h, 0.01, h * 10); cam.position.set(0, 0, h * 4); cam.lookAt(0, 0, 0);
  const prev = renderer.getRenderTarget(), clear = renderer.getClearAlpha(); renderer.setRenderTarget(rt); renderer.setClearAlpha(0); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(prev); renderer.setClearAlpha(clear);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: rt.texture, transparent: true, alphaTest: 0.2, depthWrite: true }));
  sp.scale.set(h * 2, h * 2, 1); sp.position.copy(c); return sp;
}
/** Wraps an object in a THREE.LOD (near: full · mid: simplified · far: impostor when a renderer is given). Add the returned LOD to the scene instead of the object. */
export function withLod(obj: THREE.Object3D, o: { tier?: Tier; distances?: [number, number]; renderer?: THREE.WebGLRenderer; low?: THREE.Object3D } = {}): THREE.LOD {
  const [d1, d2] = o.distances ?? lodDistances(o.tier ?? "medium");
  const lod = new THREE.LOD(); lod.position.copy(obj.position); lod.rotation.copy(obj.rotation); lod.scale.copy(obj.scale);
  const base = obj.clone(true); base.position.set(0, 0, 0); base.rotation.set(0, 0, 0); base.scale.set(1, 1, 1);
  lod.addLevel(base, 0);
  const mid = o.low ?? simplified(base); lod.addLevel(mid, d1);
  if (o.renderer) lod.addLevel(makeImpostor(o.renderer, base), d2);
  return lod;
}
let ktx2: KTX2Loader | null = null;
/** Texture that never breaks the app: KTX2 when possible, else the plain image (downscaled for the tier). */
export async function loadTexture(renderer: THREE.WebGLRenderer, url: string, o: { tier?: Tier; srgb?: boolean; fallbackUrl?: string } = {}): Promise<THREE.Texture> {
  const tier = o.tier ?? deviceTier(renderer), max = tier === "low" ? 1024 : tier === "medium" ? 2048 : 4096;
  const finish = (t: THREE.Texture) => { if (o.srgb !== false) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(tier === "low" ? 2 : 8, renderer.capabilities.getMaxAnisotropy()); return t; };
  if (/\.ktx2(\?|$)/i.test(url)) {
    try {
      if (!ktx2) { ktx2 = new KTX2Loader().setTranscoderPath(`https://cdn.jsdelivr.net/npm/three@0.${THREE.REVISION}.0/examples/jsm/libs/basis/`).detectSupport(renderer); }
      return finish(await ktx2.loadAsync(url));
    } catch { url = o.fallbackUrl ?? url.replace(/\.ktx2(\?|$)/i, ".jpg$1"); }
  }
  const img = await new THREE.ImageLoader().setCrossOrigin("anonymous").loadAsync(url);
  let src: HTMLImageElement | HTMLCanvasElement = img;
  if (Math.max(img.width, img.height) > max) { const k = max / Math.max(img.width, img.height); const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); src = c; }
  const t = new THREE.Texture(src); t.needsUpdate = true; return finish(t);
}
/** Merges the static meshes of a group that share a material into one mesh each (fewer draw calls). The group is emptied of them. */
export function mergeStatic(group: THREE.Object3D): THREE.Group {
  group.updateMatrixWorld(true);
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>(); const drop: THREE.Mesh[] = [];
  group.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material) || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh) return; const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld); for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); if (!by.has(m.material)) by.set(m.material, []); by.get(m.material)!.push(g); drop.push(m); });
  const out = new THREE.Group();
  for (const [mt, list] of by) { const g = list.length === 1 ? list[0] : mergeGeometries(list, false); if (!g) continue; const mesh = new THREE.Mesh(g, mt); mesh.castShadow = mesh.receiveShadow = true; out.add(mesh); }
  for (const m of drop) m.parent?.remove(m);
  return out;
}
/** Last frame's draw calls / triangles against the tier's budget (call right after renderer.render). */
export function perfReport(renderer: THREE.WebGLRenderer, tier: Tier = deviceTier(renderer)) {
  const r = renderer.info.render, b = PERF_BUDGET[tier];
  const over = Math.max(r.calls / b.calls, r.triangles / b.tris);
  if (over > 1.25) console.warn(`[perf] ${r.calls} draw calls / ${Math.round(r.triangles / 1000)}k triangles — over the ${tier} budget (${b.calls} / ${Math.round(b.tris / 1000)}k). Use mergeStatic() and withLod().`);
  return { tier, calls: r.calls, triangles: r.triangles, budget: b, over: over > 1 };
}
