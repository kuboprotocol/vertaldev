// Vertal Game Kit 3D · v3.7 character shading + mood grading (engine file, do not edit).
//
// Storybook characters keep their shapes; their materials get a softer, more "real" read:
//   skin   peach-fuzz sheen + subsurface-lite (shadowed skin stays warm instead of going grey)
//   cloth  fabric / wool / burlap sheen (velvet-like edge light) — opt-in: GameConfig.materialShine = true
//   hair   anisotropic highlight along painted strands — opt-in: GameConfig.materialShine = true
//          (off by default since 3.7: on storybook characters it washed coats out and streaked hair)
//   all    a soft rim light tinted by the time of day, so people separate from the background
// Colour grading: one gentle look per time of day, nudged by the chapter's mood (warm, sad, tense, joy…).
import * as THREE from "three";
import type { Mood, TimeOfDay } from "./types";

/** Shared rim uniforms (one update per time of day reaches every character). */
export const RIM = { color: { value: new THREE.Color("#ffd2a0") }, strength: { value: 0.32 } };
const RIM_BY_TIME: Record<TimeOfDay, [string, number]> = {
  morning: ["#fff0d8", 0.14], noon: ["#fff7ea", 0.1], dusk: ["#ffd9bc", 0.18], night: ["#9fb8ff", 0.24], moonless: ["#8ea4e8", 0.2],
};
export function setRimTime(t: TimeOfDay) { const [c, s] = RIM_BY_TIME[t] ?? RIM_BY_TIME.dusk; RIM.color.value.set(c); RIM.strength.value = s; }

let strands: THREE.CanvasTexture | null = null;
/** Hair strands as a normal map: fine streaks running from the crown down (v of the cap). */
function strandNormal(): THREE.CanvasTexture {
  if (strands) return strands;
  const W = 128, H = 128, c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d")!;
  const img = x.createImageData(W, H); const hgt = new Float32Array(W);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < W; i++) hgt[i] = rnd();
  for (let k = 0; k < 2; k++) for (let i = 0; i < W; i++) hgt[i] = (hgt[(i + W - 1) % W] + hgt[i] * 2 + hgt[(i + 1) % W]) / 4;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const w = Math.sin(j * 0.09 + i * 0.02) * 1.5; const ii = (i + Math.round(w) + W) % W;
    const dx = (hgt[(ii + 1) % W] - hgt[(ii + W - 1) % W]) * 6;
    const n = new THREE.Vector3(-dx, 0, 1).normalize(); const o = (j * W + i) * 4;
    img.data[o] = (n.x * 0.5 + 0.5) * 255; img.data[o + 1] = (n.y * 0.5 + 0.5) * 255; img.data[o + 2] = (n.z * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  strands = new THREE.CanvasTexture(c); strands.wrapS = strands.wrapT = THREE.RepeatWrapping; strands.repeat.set(7, 2);
  return strands;
}

type Kind = "skin" | "fabric" | "wool" | "burlap" | "hair";
function patch(m: THREE.MeshPhysicalMaterial, kind: Kind) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.vgkRimColor = RIM.color; sh.uniforms.vgkRim = RIM.strength;
    sh.fragmentShader = "uniform vec3 vgkRimColor;\nuniform float vgkRim;\n" + sh.fragmentShader;
    if (kind === "skin") {
      // subsurface-lite: light that went into the skin comes back warm in the shadowed parts
      sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_end>",
        "#include <lights_fragment_end>\n  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.42, 0.13, 0.08) * 0.14;\n  reflectedLight.directDiffuse *= vec3(0.98, 0.95, 0.93);");
    }
    const rimK = kind === "skin" ? "0.9" : kind === "hair" ? "1.0" : "0.75";
    sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>",
      `{ float vgkF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 4.0);\n  outgoingLight += vgkRimColor * vgkRim * ${rimK} * vgkF * (0.35 + 0.65 * diffuseColor.rgb); }\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `vgk37-${kind}`;
}

const upgraded = new Map<THREE.Material, THREE.Material>();
function upgrade(src: THREE.MeshStandardMaterial, kind: Kind, shine: boolean): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: src.color.clone(), map: src.map, normalMap: src.normalMap, roughnessMap: src.roughnessMap, roughness: src.roughness, metalness: src.metalness,
    side: src.side, emissive: src.emissive.clone(), emissiveIntensity: src.emissiveIntensity,
  });
  m.normalScale.copy(src.normalScale);
  const tint = (k: number, to = "#ffffff") => src.color.clone().lerp(new THREE.Color(to), k);
  if (kind === "skin") { m.sheen = 0.18; m.sheenColor = tint(0.4, "#ffe2d2"); m.sheenRoughness = 0.6; m.roughness = Math.max(0.55, src.roughness); }
  else if (!shine) { /* default: cloth and hair keep their painted look (only the soft rim is added) */ }
  else if (kind === "fabric") { m.sheen = 0.35; m.sheenColor = tint(0.18); m.sheenRoughness = 0.55; }
  else if (kind === "wool") { m.sheen = 0.3; m.sheenColor = tint(0.12); m.sheenRoughness = 0.6; }
  else if (kind === "burlap") { m.sheen = 0.2; m.sheenColor = tint(0.12, "#f3e6c8"); m.sheenRoughness = 0.7; }
  else if (kind === "hair") {
    m.normalMap = strandNormal(); m.normalScale.setScalar(0.22); m.roughness = 0.66;
    m.anisotropy = 0.35; m.anisotropyRotation = Math.PI / 2; m.sheen = 0.12; m.sheenColor = tint(0.25); m.sheenRoughness = 0.6;
  }
  m.userData = { ...src.userData, vgk37: kind, vgkShine: shine, vgkSrc: src };
  patch(m, kind);
  return m;
}
function kindOf(m: THREE.Material): Kind | null {
  const k = (m.userData?.vgkKind as string | undefined) ?? "";
  if (k === "skin" || k === "fabric" || k === "wool" || k === "burlap" || k === "hair") return k;
  return null;
}
/**
 * v3.7: upgrades a character's materials (medium and up; the low preset keeps the plain ones). Materials are shared,
 * so each one is upgraded once for every character that uses it. `shine` (GameConfig.materialShine) adds cloth sheen
 * and the hair strand highlight; off by default.
 */
export function shadeCharacter(root: THREE.Object3D, quality: string, shine = false) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh; if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    let src = mesh.material as THREE.MeshStandardMaterial;
    // v3.8: the shine can change at runtime (Settings) and low drops the upgrade: start from the original material
    if (src.userData?.vgk37) {
      if (quality !== "low" && src.userData.vgkShine === shine) return;
      const orig = src.userData.vgkSrc as THREE.MeshStandardMaterial | undefined; if (!orig) return;
      src = orig; mesh.material = orig;
    }
    if (quality === "low" || !(src as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
    const kind = kindOf(src); if (!kind) return;
    const cache = shine ? upgradedShine : upgraded;
    let up = cache.get(src); if (!up) { up = upgrade(src, kind, shine); cache.set(src, up); }
    mesh.material = up;
  });
}
const upgradedShine = new Map<THREE.Material, THREE.Material>();

// ---------- colour grading per time of day + chapter mood ----------
export interface GradeLook { saturation: number; contrast: number; warmth: number; vignette: number; lift: number }
export type GradingStyle = "storybook" | "film" | "vivid" | "soft" | "none";
const MOOD_SHIFT: Record<Mood, Partial<GradeLook>> = {
  calm: {},
  curious: { saturation: 0.02, vignette: 0.03 },
  warm: { warmth: 0.02, saturation: 0.03, lift: 0.004 }, // v3.8: less orange on faces
  joy: { saturation: 0.07, warmth: 0.02, contrast: 0.02, lift: 0.006 },
  sad: { saturation: -0.12, warmth: -0.03, contrast: -0.03, lift: 0.012, vignette: 0.06 },
  tense: { saturation: -0.06, contrast: 0.06, warmth: -0.025, vignette: 0.1 },
};
/** The grade for a time of day, nudged by the chapter mood, scaled by the game's grading style. */
export function gradeFor(base: GradeLook, mood: Mood | undefined, style: GradingStyle): GradeLook {
  const s = MOOD_SHIFT[mood ?? "calm"] ?? {};
  const k = style === "vivid" ? 1.4 : style === "soft" ? 0.6 : 1;
  const g: GradeLook = {
    saturation: 1 + (base.saturation - 1 + (s.saturation ?? 0)) * k,
    contrast: 1 + (base.contrast - 1 + (s.contrast ?? 0)) * k,
    warmth: (base.warmth + (s.warmth ?? 0)) * k,
    vignette: (base.vignette + (s.vignette ?? 0)) * (style === "storybook" ? 0.7 : style === "soft" ? 0.55 : 1),
    lift: (base.lift + (s.lift ?? 0)) * (style === "storybook" ? 0.3 : 1), // storybook keeps its blacks (no milky haze)
  };
  return g;
}
