// Vertal Game Kit 3D · cinematic tier helpers (engine file, do not edit).
// HDRI image-based lighting, colour grading + vignette, depth of field for conversations, and water.
import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { LIBRARY } from "./library";
import type { TimeOfDay, Vec2, WorldDef } from "./types";

// ---------- HDRI lighting ----------
const hdr = new Map<string, Promise<THREE.Texture | null>>();
const envs = new Map<string, THREE.Texture>();
/** Image-based light from a real sky for this time of day (the painted sky stays as the background). */
export async function hdriEnvironment(time: TimeOfDay, renderer: THREE.WebGLRenderer): Promise<THREE.Texture | null> {
  const key = time === "moonless" ? "moonless" : time;
  if (envs.has(key)) return envs.get(key)!;
  const url = LIBRARY.hdri[key]; if (!url) return null;
  if (!hdr.has(url)) hdr.set(url, new RGBELoader().setCrossOrigin("anonymous").loadAsync(url).then((t) => t, (e) => { console.warn("[vgk] HDRI unavailable:", e?.message ?? e); return null; }));
  const t = await hdr.get(url)!; if (!t) return null;
  t.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromEquirectangular(t).texture; pm.dispose();
  envs.set(key, env); return env;
}
/** How strong the HDRI light is per time of day (tuned to sit under the engine's sun/moon lights). */
export const HDRI_INTENSITY: Record<TimeOfDay, number> = { morning: 0.55, noon: 0.6, dusk: 0.42, night: 0.55, moonless: 0.4 };

// ---------- colour grading ----------
export interface Grade { saturation: number; contrast: number; warmth: number; vignette: number; lift: number }
export const GRADES: Record<TimeOfDay, Grade> = {
  morning: { saturation: 1.06, contrast: 1.05, warmth: 0.03, vignette: 0.28, lift: 0.01 },
  noon: { saturation: 1.05, contrast: 1.06, warmth: 0.01, vignette: 0.22, lift: 0.0 },
  dusk: { saturation: 1.08, contrast: 1.08, warmth: 0.045, vignette: 0.34, lift: 0.012 }, // v3.8: a touch less orange
  night: { saturation: 0.95, contrast: 1.1, warmth: -0.03, vignette: 0.42, lift: 0.018 },
  moonless: { saturation: 0.9, contrast: 1.12, warmth: -0.04, vignette: 0.46, lift: 0.02 },
};
export function gradePass(): ShaderPass {
  return new ShaderPass({
    uniforms: { tDiffuse: { value: null }, sat: { value: 1 }, con: { value: 1 }, warm: { value: 0 }, vig: { value: 0.3 }, lift: { value: 0 }, bars: { value: 0 }, skin: { value: 0.8 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform sampler2D tDiffuse; uniform float sat, con, warm, vig, lift, bars, skin; varying vec2 vUv;
      void main(){
        vec4 c = texture2D(tDiffuse, vUv);
        // v3.8 skin keeper: skin-like tones (r > g > b, hue ~6-40 deg, mid saturation) get less extra saturation and warmth
        float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
        float sv = (mx - mn) / max(mx, 1e-3), hu = (c.g - c.b) / max(c.r - c.b, 1e-3);
        float sk = step(c.b, c.g) * step(c.g, c.r) * smoothstep(0.1, 0.22, sv) * (1.0 - smoothstep(0.62, 0.8, sv)) * smoothstep(0.15, 0.3, mx)
                 * smoothstep(0.08, 0.22, hu) * (1.0 - smoothstep(0.62, 0.85, hu)) * skin;
        float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        c.rgb = mix(vec3(l), c.rgb, mix(sat, min(sat, 0.97), sk));
        c.rgb = (c.rgb - 0.5) * con + 0.5 + lift;
        float w = warm * (1.0 - 0.8 * sk);
        c.rgb += vec3(w, w * 0.35, -w);
        vec2 d = vUv - 0.5; c.rgb *= 1.0 - vig * smoothstep(0.25, 0.8, dot(d, d) * 2.2);
        float b = bars * 0.11; if (vUv.y < b || vUv.y > 1.0 - b) c.rgb *= 0.0;
        gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), c.a);
      }`,
  });
}
/** Eases the grade toward the time of day; conversations get a slightly stronger, letterboxed look. */
export function tickGrade(p: ShaderPass, g: Grade, talking: boolean, dt: number, letterbox = true) {
  const k = 1 - Math.exp(-3 * dt), u = p.uniforms;
  const e = (n: string, v: number) => { u[n].value += (v - u[n].value) * k; };
  e("sat", g.saturation * (talking ? 1.04 : 1)); e("con", g.contrast * (talking ? 1.03 : 1)); e("warm", g.warmth + (talking ? 0.01 : 0));
  e("vig", g.vignette * (talking ? 1.35 : 1)); e("lift", g.lift); e("bars", talking && letterbox ? 1 : 0);
}

// ---------- water ----------
function rippleNormal(): THREE.CanvasTexture {
  const S = 256, c = document.createElement("canvas"); c.width = c.height = S; const x = c.getContext("2d")!;
  const img = x.createImageData(S, S); const h = (u: number, v: number) => Math.sin(u * 0.15 + Math.sin(v * 0.11) * 2) * 0.5 + Math.sin(v * 0.21 + u * 0.07) * 0.35 + Math.sin((u + v) * 0.31) * 0.15;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const dx = h(i + 1, j) - h(i - 1, j), dy = h(i, j + 1) - h(i, j - 1); const n = new THREE.Vector3(-dx, -dy, 1).normalize();
    const o = (j * S + i) * 4; img.data[o] = (n.x * 0.5 + 0.5) * 255; img.data[o + 1] = (n.y * 0.5 + 0.5) * 255; img.data[o + 2] = (n.z * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
export interface Water { meshes: THREE.Mesh[]; tick: (t: number) => void; spots: Array<{ at: Vec2; size: [number, number] }> }
/** Ponds, rivers and lakes: world.water entries and props of kind "pond". Reflects the sky light, ripples gently. */
export function buildWater(scene: THREE.Scene, def: WorldDef, height: (x: number, z: number) => number): Water | null {
  const spots: Array<{ at: Vec2; size: [number, number]; rot?: number }> = [...(def.water ?? []).map((w) => ({ at: w.at, size: w.size, rot: w.rotation }))];
  for (const p of def.props) if (p.kind === "pond") spots.push({ at: p.at, size: [p.size?.[0] ?? 6, p.size?.[2] ?? p.size?.[0] ?? 6], rot: p.rotation });
  if (!spots.length) return null;
  const n1 = rippleNormal(), n2 = n1.clone(); n2.needsUpdate = true;
  const mat = new THREE.MeshPhysicalMaterial({ color: "#21424a", roughness: 0.06, metalness: 0, normalMap: n1, clearcoat: 1, clearcoatRoughness: 0.08, clearcoatNormalMap: n2, transparent: true, opacity: 0.9 });
  mat.normalScale.setScalar(0.35); mat.clearcoatNormalScale.setScalar(0.25);
  const meshes: THREE.Mesh[] = [];
  for (const s of spots) {
    const [w, d] = s.size; const y = Math.min(height(s.at[0], s.at[1]), height(s.at[0] + w / 2, s.at[1]), height(s.at[0] - w / 2, s.at[1]), height(s.at[0], s.at[1] + d / 2), height(s.at[0], s.at[1] - d / 2));
    const geo = new THREE.CircleGeometry(0.5, 48); geo.scale(w, d, 1);
    const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.rotation.z = THREE.MathUtils.degToRad(s.rot ?? 0); m.position.set(s.at[0], y + 0.06, s.at[1]); m.receiveShadow = true;
    const bank = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.56, 48).scale(w, d, 1), new THREE.MeshStandardMaterial({ color: "#5d5240", roughness: 1 }));
    bank.rotation.copy(m.rotation); bank.position.set(s.at[0], y + 0.05, s.at[1]); bank.receiveShadow = true;
    scene.add(m); scene.add(bank); meshes.push(m);
  }
  n1.repeat.set(3, 3); n2.repeat.set(5, 5);
  return { meshes, spots, tick: (t) => { n1.offset.set(t * 0.012, t * 0.008); n2.offset.set(-t * 0.009, t * 0.014); } };
}
