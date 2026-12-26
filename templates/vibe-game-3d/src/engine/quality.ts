// Vertal Game Kit 3D · v3.7 device quality tier + dynamic resolution (engine file, do not edit).
//
// deviceTier(): picks the first graphics preset from what the device says about itself (CPU cores, memory, phone/tablet,
// GPU name). The player's own choice in Settings always wins; config.quality can pin a preset for every player.
// DynamicResolution: keeps the frame rate steady by rendering fewer pixels (down to 60 %) before the engine ever drops a
// preset; it slowly gives the pixels back when there is headroom.
import type * as THREE from "three";

export type Quality = "low" | "medium" | "high" | "cinematic";
export interface DeviceInfo { cores: number; memory: number; mobile: boolean; gpu: string; tier: Quality; reason: string }

/** GPUs that cannot hold 30 fps with shadows + post on a full-screen canvas (old Android, software renderers). */
const WEAK_GPU = /(mali-[24]\d\d|mali-t[678]\d\d|mali-g(31|51|52|57|68)\b|adreno\D{0,6}(3\d\d|4\d\d|50\d|51\d|60\d|61\d)|powervr|sgx|videocore|swiftshader|llvmpipe|softpipe|microsoft basic render|intel.{0,20}(hd graphics [234]\d{3}|gma))/i;
const STRONG_GPU = /(apple (m\d|gpu)|geforce (rtx|gtx 1[0-9]{3})|radeon (rx|pro)|adreno\D{0,6}(7\d\d|8\d\d)|mali-g(7[1-9]|71\d|72\d)|immortalis|arc )/i;

export function gpuName(gl?: WebGLRenderingContext | WebGL2RenderingContext | null): string {
  try {
    const g = gl ?? document.createElement("canvas").getContext("webgl2") ?? document.createElement("canvas").getContext("webgl");
    if (!g) return "";
    const ext = g.getExtension("WEBGL_debug_renderer_info");
    return String(ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)) || "";
  } catch { return ""; }
}

/** The preset a device should start on (pure, so it can be unit-tested). */
export function tierFor(d: { cores: number; memory: number; mobile: boolean; gpu: string }, cinematic = false): { tier: Quality; reason: string } {
  const gpu = d.gpu || "";
  if (WEAK_GPU.test(gpu)) return { tier: "low", reason: `weak GPU (${gpu.slice(0, 40)})` };
  if (d.mobile) {
    if (d.memory > 0 && d.memory <= 3) return { tier: "low", reason: "phone with ≤3 GB" };
    if (d.cores > 0 && d.cores <= 4) return { tier: "low", reason: "phone with ≤4 cores" };
    if (STRONG_GPU.test(gpu) && (d.memory === 0 || d.memory >= 6)) return { tier: "medium", reason: "recent phone" };
    return { tier: "low", reason: "phone" };
  }
  if (d.memory > 0 && d.memory <= 4) return { tier: "medium", reason: "≤4 GB" };
  if (d.cores > 0 && d.cores <= 2) return { tier: "medium", reason: "≤2 cores" };
  if (cinematic && (STRONG_GPU.test(gpu) || (d.cores >= 8 && (d.memory === 0 || d.memory >= 8)))) return { tier: "cinematic", reason: "fast computer" };
  return { tier: "high", reason: "computer" };
}

export function deviceInfo(cinematic = false, gl?: WebGLRenderingContext | WebGL2RenderingContext | null): DeviceInfo {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const mobile = /[?&]mobile=1/.test(location.search) || !!nav.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
  const d = { cores: nav.hardwareConcurrency ?? 0, memory: nav.deviceMemory ?? 0, mobile, gpu: gpuName(gl) };
  return { ...d, ...tierFor(d, cinematic) };
}

/** Highest pixel ratio per preset (phones never go past 1.5: the screen is small and the GPU shares the battery). */
export function basePixelRatio(q: Quality, mobile: boolean, dpr = globalThis.devicePixelRatio || 1): number {
  const cap = q === "high" || q === "cinematic" ? 2 : q === "medium" ? 1.25 : 1;
  return Math.min(dpr, mobile ? Math.min(cap, 1.5) : cap);
}

/**
 * Renders fewer pixels when the frame rate sags (scale 1 → 0.6 in steps), and gives them back slowly with headroom.
 * `apply(scale)` sets renderer + composer pixel ratio. Returns "floor" when already at the lowest scale and still slow,
 * so the caller can drop a preset.
 */
export class DynamicResolution {
  scale = 1;
  private t = 0;
  private slow = 0;
  constructor(private apply: (scale: number) => void, public target = 45, public min = 0.6) {}
  reset() { this.scale = 1; this.t = 0; this.slow = 0; this.apply(1); }
  tick(dt: number, fps: number): "ok" | "floor" {
    this.t += dt; if (this.t < 1) return "ok"; this.t = 0;
    if (fps < this.target - 4) {
      if (this.scale > this.min + 1e-3) { this.scale = Math.max(this.min, +(this.scale - (fps < 26 ? 0.15 : 0.1)).toFixed(2)); this.apply(this.scale); this.slow = 0; return "ok"; }
      return ++this.slow >= 4 ? "floor" : "ok";
    }
    this.slow = 0;
    if (fps > this.target + 12 && this.scale < 1) { this.scale = Math.min(1, +(this.scale + 0.05).toFixed(2)); this.apply(this.scale); }
    return "ok";
  }
}

/** Distance culling for merged world chunks: hide what is past the fog, drop far shadows (cheap, no shader rebuild). */
export function cullChunks(chunks: THREE.Mesh[], cam: THREE.Vector3, hideBeyond: number, shadowBeyond: number) {
  for (const m of chunks) {
    const s = m.geometry.boundingSphere; if (!s) continue;
    const d = Math.hypot(s.center.x - cam.x, s.center.z - cam.z) - s.radius;
    m.visible = d < hideBeyond;
    m.castShadow = d < shadowBeyond;
  }
}
