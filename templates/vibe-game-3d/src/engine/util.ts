// Vertal Game Kit 3D · small helpers (engine file, do not edit).
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export function angleLerp(a: number, b: number, t: number) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
/** Deterministic pseudo random (same world every run). */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
/** Smooth value noise for gentle hills. */
export function hills(x: number, z: number, amp: number) {
  if (!amp) return 0;
  const a = Math.sin(x * 0.045) * Math.cos(z * 0.038) * 2.2;
  const b = Math.sin((x + z) * 0.021 + 1.3) * 3.1;
  const c = Math.cos(x * 0.11 - z * 0.07) * 0.35;
  return (a + b + c) * amp;
}
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/**
 * v3.1 voiced dialogue: the key of a spoken line ("who|text", spaces collapsed) → FNV-1a 32-bit, base 36.
 * Vertal's Asset Studio computes the same key on the server, so assets.voices[key] is the recording of that line.
 */
export function lineKey(who: string, text: string): string {
  const s = `${who}|${text.replace(/\s+/g, " ").trim()}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
