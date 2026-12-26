// Vertal Game Kit 3D · v3.6 atmosphere (engine file, do not edit).
//   Soft map edge: a low hedge line along the walkable border (instanced, one draw call) and a haze wall beyond it
//   that melts the horizon into the fog colour, so the world no longer ends at a hard tree line.
//   Light shafts: a few soft, slowly drifting beams along the sun direction at morning and dusk (additive, no extra
//   render pass — cheap enough for medium and up). Low preset: no shafts, the hedge stays.
import * as THREE from "three";
import type { WorldDef } from "./types";

type Time = "morning" | "noon" | "dusk" | "night" | "moonless";
const SHAFT: Partial<Record<Time, { color: string; opacity: number }>> = {
  morning: { color: "#ffe2b0", opacity: 0.075 },
  dusk: { color: "#ffb27a", opacity: 0.07 },
  noon: { color: "#fff6e0", opacity: 0.03 },
};

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export class Atmosphere {
  readonly group = new THREE.Group();
  private veil: THREE.Mesh;
  private veilMat: THREE.ShaderMaterial;
  private shafts: THREE.Mesh[] = [];
  private shaftMat: THREE.ShaderMaterial | null = null;
  private center = new THREE.Vector3();
  private t = 0;
  private sunDir = new THREE.Vector3(-0.8, 0.35, -0.3).normalize();

  constructor(scene: THREE.Scene, def: WorldDef, quality: string, height: (x: number, z: number) => number) {
    this.group.name = "vgk-atmosphere";
    const S = def.size;
    // ---- hedge line along the border ----
    if (def.dressing !== false) {
      const r = rng(41), pts: Array<[number, number]> = [];
      const step = quality === "low" ? 3.2 : 2.2, e = S + 1.5;
      for (let v = -e; v <= e; v += step) pts.push([v, -e], [v, e], [-e, v], [e, v]);
      const geo = new THREE.IcosahedronGeometry(1, 1);
      const mat = new THREE.MeshStandardMaterial({ color: "#4f6b34", roughness: 0.95, flatShading: false });
      const inst = new THREE.InstancedMesh(geo, mat, pts.length * 2);
      const d = new THREE.Object3D(), c = new THREE.Color(); let k = 0;
      for (const [x, z] of pts) for (let j = 0; j < 2; j++) {
        const jx = x + (r() - 0.5) * 1.2, jz = z + (r() - 0.5) * 1.2, s = 0.9 + r() * 0.8;
        d.position.set(jx, height(jx, jz) + s * 0.45, jz); d.scale.set(s * 1.25, s * (0.75 + r() * 0.35), s * 1.25); d.rotation.set(0, r() * 6.28, 0);
        d.updateMatrix(); inst.setMatrixAt(k, d.matrix); inst.setColorAt(k, c.set("#4f6b34").offsetHSL((r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.12)); k++;
      }
      inst.count = k; inst.castShadow = quality !== "low"; inst.receiveShadow = true;
      this.group.add(inst);
    }
    // ---- haze wall: an open cylinder past the border, opaque fog colour at the ground fading out upwards ----
    this.veilMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color("#888") }, uStrength: { value: 0.85 } },
      vertexShader: "varying float vH; void main(){ vH = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 uColor; uniform float uStrength; varying float vH; void main(){ float a = (1.0 - smoothstep(0.0, 1.0, vH)) * uStrength; gl_FragColor = vec4(uColor, a);\n#include <colorspace_fragment>\n}",
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    const R = S * 1.42 + 8;
    const cyl = new THREE.CylinderGeometry(R, R, 26, 64, 1, true); cyl.translate(0, 13 - 4, 0);
    this.veil = new THREE.Mesh(cyl, this.veilMat); this.veil.renderOrder = -1; this.veil.frustumCulled = false;
    this.group.add(this.veil);
    // ---- light shafts (medium and up) ----
    if (quality !== "low") {
      this.shaftMat = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color("#ffe2b0") }, uOpacity: { value: 0 }, uTime: { value: 0 } },
        vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
        fragmentShader: "uniform vec3 uColor; uniform float uOpacity; uniform float uTime; varying vec2 vUv; void main(){ float edge = sin(vUv.x * 3.14159); float len = smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y)); float flick = 0.8 + 0.2 * sin(uTime * 0.4 + vUv.x * 6.0); gl_FragColor = vec4(uColor, edge * edge * len * flick * uOpacity);\n#include <colorspace_fragment>\n}",
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      });
      const r = rng(77);
      for (let i = 0; i < 7; i++) {
        const w = 1.6 + r() * 2.2, g = new THREE.CylinderGeometry(w * 0.55, w, 34, 10, 1, true);
        g.translate(0, 17, 0); // base at the origin, the beam goes "up" toward the sun
        const m = new THREE.Mesh(g, this.shaftMat); m.userData.off = new THREE.Vector3((r() - 0.5) * 34, 0, (r() - 0.5) * 34); m.frustumCulled = false; m.renderOrder = 2;
        this.shafts.push(m); this.group.add(m);
      }
    }
    scene.add(this.group);
  }

  /** Time of day / weather / fog colour (call after the world's setTime + setWeather). */
  set(time: Time, weather: string, fog: THREE.Color, sunPos: [number, number, number]) {
    this.veilMat.uniforms.uColor.value.copy(fog);
    this.veilMat.uniforms.uStrength.value = weather === "mist" || weather === "rain" ? 0.95 : time === "night" || time === "moonless" ? 0.9 : 0.8;
    this.sunDir.set(...sunPos).normalize();
    // beams fall from high up even when the sun is low (a low beam would cut through the scene at head height)
    this.sunDir.set(this.sunDir.x, Math.max(this.sunDir.y, 0.75), this.sunDir.z).normalize();
    const sh = SHAFT[time];
    if (this.shaftMat) {
      this.shaftMat.uniforms.uOpacity.value = sh && weather !== "rain" ? sh.opacity * (weather === "mist" ? 1.5 : 1) : 0;
      if (sh) this.shaftMat.uniforms.uColor.value.set(sh.color);
    }
    for (const m of this.shafts) m.visible = !!sh && weather !== "rain";
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.sunDir);
    for (const m of this.shafts) m.quaternion.copy(q);
  }

  /** Beams follow the camera area (re-centred in steps so they don't slide with every step). */
  tick(dt: number, cam: THREE.Vector3, height: (x: number, z: number) => number) {
    this.t += dt;
    if (this.shaftMat) this.shaftMat.uniforms.uTime.value = this.t;
    if (cam.distanceToSquared(this.center) > 18 * 18 || this.t < 0.1) {
      this.center.set(Math.round(cam.x / 12) * 12, 0, Math.round(cam.z / 12) * 12);
      for (const m of this.shafts) { const o = m.userData.off as THREE.Vector3; const x = this.center.x + o.x, z = this.center.z + o.z; m.position.set(x, height(x, z) - 1, z); }
    }
  }
}
