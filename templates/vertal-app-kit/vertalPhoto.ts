// Vertal Photo · gentle photo filters and share cards for any app (Vertal Dev; the same filters as the Vertal Game Kit 3.9
// photo mode). Vertal-owned file: the Vibe Code agent imports it and never edits it. No server, no cost: runs in the browser.
//   PHOTO_FILTERS                 Natural · Warm afternoon · Storybook · Black and white · Soft dream (kid-safe, no face edits)
//   filterCss(id)                 CSS filter string for a live preview (<img style={{ filter: filterCss(id) }}>)
//   filteredCanvas(src, id)       the image / video frame / canvas with the filter + soft vignette baked in
//   shareCard({ image, title, … }) a 1080×1350 (post), 1080×1920 (story) or 1080×1080 card as a PNG Blob
//   sharePhoto(blob, name, text)  Web Share (phone share sheet) when available, else download
export const PHOTO_FILTERS: Array<{ id: string; label: { en: string; pt: string; es: string }; css: string; vignette: number }> = [
  { id: "none", label: { en: "Natural", pt: "Natural", es: "Natural" }, css: "none", vignette: 0 },
  { id: "warm", label: { en: "Warm afternoon", pt: "Tarde quentinha", es: "Tarde cálida" }, css: "sepia(0.22) saturate(1.12) brightness(1.04)", vignette: 0.18 },
  { id: "storybook", label: { en: "Storybook", pt: "Livro ilustrado", es: "Libro ilustrado" }, css: "saturate(1.22) contrast(1.06) brightness(1.03)", vignette: 0.32 },
  { id: "mono", label: { en: "Black and white", pt: "Preto e branco", es: "Blanco y negro" }, css: "grayscale(1) contrast(1.08) brightness(1.04)", vignette: 0.22 },
  { id: "soft", label: { en: "Soft dream", pt: "Sonho suave", es: "Sueño suave" }, css: "brightness(1.07) saturate(0.88) contrast(0.93)", vignette: 0.12 },
];
type Src = HTMLCanvasElement | HTMLImageElement | HTMLVideoElement | ImageBitmap;
const find = (id?: string) => PHOTO_FILTERS.find((f) => f.id === id) ?? PHOTO_FILTERS[0];
export function filterCss(id?: string) { return find(id).css; }
const dims = (s: Src) => s instanceof HTMLVideoElement ? [s.videoWidth, s.videoHeight] : s instanceof HTMLImageElement ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height];
function vignette(x: CanvasRenderingContext2D, w: number, h: number, v: number, cx = w / 2, cy = h / 2) {
  if (v <= 0) return;
  const g = x.createRadialGradient(cx, cy, Math.min(w, h) * 0.35, cx, cy, Math.hypot(w, h) / 2);
  g.addColorStop(0, "rgba(20,14,8,0)"); g.addColorStop(1, `rgba(20,14,8,${v})`); x.fillStyle = g; x.fillRect(0, 0, w, h);
}
/** The source with the filter baked in (images from another site need crossOrigin="anonymous" or the canvas is blocked). */
export function filteredCanvas(src: Src, id = "none", maxSide = 2048): HTMLCanvasElement {
  const [w0, h0] = dims(src); const k = Math.min(1, maxSide / Math.max(w0, h0, 1));
  const c = document.createElement("canvas"); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  const x = c.getContext("2d")!; const f = find(id);
  x.filter = f.css; x.drawImage(src as CanvasImageSource, 0, 0, c.width, c.height); x.filter = "none";
  vignette(x, c.width, c.height, f.vignette);
  return c;
}
/** A share card: the photo (cover-cropped, rounded) + title + subtitle + a small brand line, as a PNG Blob. */
export async function shareCard(o: { image: Src; title: string; subtitle?: string; filter?: string; brand?: string; size?: "post" | "story" | "square"; background?: string; ink?: string; accent?: string; font?: string }): Promise<Blob> {
  const [W, H] = o.size === "story" ? [1080, 1920] : o.size === "square" ? [1080, 1080] : [1080, 1350];
  const c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d")!;
  const bg = o.background ?? "#f6efe2", ink = o.ink ?? "#2b2438", accent = o.accent ?? "#e8a33d", font = o.font ?? "system-ui, -apple-system, Segoe UI, sans-serif";
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  const pad = 64, ph = Math.round(H * (o.size === "square" ? 0.66 : 0.68)), pw = W - pad * 2;
  const img = filteredCanvas(o.image, o.filter);
  const r = Math.max(pw / img.width, ph / img.height), sw = pw / r, sh = ph / r, sx = (img.width - sw) / 2, sy = (img.height - sh) / 2;
  x.save(); x.beginPath();
  const rr = (x as unknown as { roundRect?: (x: number, y: number, w: number, h: number, r: number) => void }).roundRect;
  if (rr) rr.call(x, pad, pad, pw, ph, 36); else x.rect(pad, pad, pw, ph);
  x.clip();
  x.drawImage(img, sx, sy, sw, sh, pad, pad, pw, ph); x.restore();
  const wrap = (text: string, size: number, weight: number, y: number, color: string, maxLines: number) => {
    x.font = `${weight} ${size}px ${font}`; x.fillStyle = color; x.textBaseline = "top";
    const words = text.split(/\s+/); let line = "", n = 0;
    for (const w of words) { const test = line ? `${line} ${w}` : w; if (x.measureText(test).width > pw && line) { x.fillText(line, pad, y); y += size * 1.25; line = w; if (++n >= maxLines - 1) break; } else line = test; }
    if (line) { x.fillText(line, pad, y); y += size * 1.25; }
    return y;
  };
  let y = pad + ph + 48;
  y = wrap(o.title, 64, 800, y, ink, 2);
  if (o.subtitle) y = wrap(o.subtitle, 38, 500, y + 8, ink + "cc", 2);
  x.fillStyle = accent; x.fillRect(pad, H - pad - 10, 72, 6);
  if (o.brand) { x.font = `600 30px ${font}`; x.fillStyle = ink + "99"; x.textBaseline = "alphabetic"; x.fillText(o.brand, pad + 92, H - pad); }
  return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("toBlob failed"))), "image/png"));
}
/** Opens the phone's share sheet with the image (Web Share Level 2), or downloads it. Resolves to how it went. */
export async function sharePhoto(blob: Blob, filename = "photo.png", text?: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([blob], filename, { type: blob.type || "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) { try { await nav.share({ files: [file], text }); return "shared"; } catch { return "cancelled"; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return "downloaded";
}
