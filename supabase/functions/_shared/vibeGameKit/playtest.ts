// Vertal Game Kit 3D · static playtest of the proposed game data (VIBE_GAME_KIT v2, 2026-12-09).
// Reads world.ts + chapter files as text (never runs them) and finds what would block a real player: a goto/talk/sneak
// target, player start or NPC standing inside a house/wall/stall, or outside the map. Problems go into gameKitProblems,
// so the agent's existing self-review loop fixes them before the user sees the game. The engine repeats a fuller check
// at boot (src/engine/playtest.ts) and the self-test playthrough plays the whole story.

type V2 = [number, number];
interface Solid { id?: string; kind: string; x: number; z: number; hw: number; hd: number; rot: number }

function num(s: string | undefined) { const n = Number(s); return Number.isFinite(n) ? n : undefined; }
function objects(src: string, key: string): string[] {
  const at = src.search(new RegExp(`\\b${key}\\s*:\\s*\\[`)); if (at < 0) return [];
  const out: string[] = []; let d = 0, start = -1, i = src.indexOf("[", at) + 1, depthArr = 1;
  for (; i < src.length && depthArr > 0; i++) {
    const c = src[i];
    if (c === '"' || c === "'" || c === "`") { const q = c; i++; while (i < src.length && src[i] !== q) { if (src[i] === "\\") i++; i++; } continue; }
    if (c === "[") { if (d === 0) depthArr++; }
    else if (c === "]") { if (d === 0) depthArr--; }
    else if (c === "{") { if (d === 0) start = i; d++; }
    else if (c === "}") { d--; if (d === 0 && start >= 0) { out.push(src.slice(start, i + 1)); start = -1; } }
  }
  return out;
}
const sv = (o: string, k: string) => o.match(new RegExp(`\\b${k}\\s*:\\s*["'\`]([^"'\`]+)["'\`]`))?.[1];
const vec = (o: string, k: string): number[] | undefined => { const m = o.match(new RegExp(`\\b${k}\\s*:\\s*\\[([^\\]]+)\\]`)); return m ? m[1].split(",").map((x) => Number(x.trim())) : undefined; };

export function readSolids(world: string): { solids: Solid[]; props: Map<string, V2>; size?: number } {
  const solids: Solid[] = []; const props = new Map<string, V2>();
  for (const o of objects(world, "props")) {
    const kind = sv(o, "kind"); const at = vec(o, "at"); if (!kind || !at || at.length < 2) continue;
    const id = sv(o, "id"); if (id) props.set(id, [at[0], at[1]]);
    const size = vec(o, "size") ?? []; const rot = ((num(o.match(/\brotation\s*:\s*(-?[\d.]+)/)?.[1]) ?? 0) * Math.PI) / 180;
    const box = (w: number, d: number) => solids.push({ id, kind, x: at[0], z: at[1], hw: w / 2, hd: d / 2, rot });
    if (/\bsolid\s*:\s*false\b/.test(o)) continue; // v3.8.1: walk-through on purpose
    if (kind === "house") box(size[0] || 7, size[2] || 6);
    else if (kind === "wall") box(size[0] || 6, size[2] || 0.4);
    else if (kind === "stall") box(size[0] || 2.4, (size[2] || 1.1) + 0.4);
    // v3.8.1: the engine's other solids (same sizes as its colliders; circles as squares, good enough for "inside?")
    else if (kind === "table" || kind === "workbench") box(size[0] || 2.2, size[2] || 1);
    else if (kind === "fence") box(size[0] || 4, 0.2);
    else if (kind === "bench") box(2, 0.6);
    else if (kind === "swing") box(2.4, 0.7);
    else if (kind === "bigTree") box(2, 2);
    else if (kind === "bush") box(1.2, 1.2);
    else if (kind === "tree" || kind === "bin" || kind === "crate" || kind === "rock") box(kind === "tree" ? 0.8 : 0.9, kind === "tree" ? 0.8 : 0.9);
  }
  return { solids, props, size: num(world.match(/\bsize\s*:\s*([\d.]+)/)?.[1]) };
}
function spotsOf(world: string): Map<string, V2> {
  const m = new Map<string, V2>(); const at = world.search(/\bspots\s*:\s*\{/); if (at < 0) return m;
  let d = 0, i = world.indexOf("{", at), end = i;
  for (; end < world.length; end++) { if (world[end] === "{") d++; else if (world[end] === "}") { d--; if (d === 0) break; } }
  for (const x of world.slice(i, end).matchAll(/["'`]?([\w-]+)["'`]?\s*:\s*\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/g)) m.set(x[1], [Number(x[2]), Number(x[3])]);
  return m;
}
function inside(p: V2, s: Solid, margin: number) {
  const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
  const lx = (p[0] - s.x) * c - (p[1] - s.z) * sn, lz = (p[0] - s.x) * sn + (p[1] - s.z) * c;
  return Math.abs(lx) < s.hw + margin && Math.abs(lz) < s.hd + margin;
}

/** Problems keyed by file path, in the format gameKitProblems uses. */
export function staticPlaytest(files: Map<string, { content: string }>): Record<string, string[]> {
  const world = files.get("src/game/world.ts")?.content; if (!world) return {};
  const { solids, props, size } = readSolids(world); const spots = spotsOf(world);
  const where = (n: string): V2 | undefined => spots.get(n) ?? props.get(n);
  const out: Record<string, string[]> = {};
  const add = (p: string, m: string) => { const l = (out[p] ??= []); if (!l.includes(m) && l.length < 8) l.push(m); };
  const blockedBy = (p: V2, reach: number) => {
    const hit = solids.find((s) => inside(p, s, 0.25)); if (!hit) return null;
    // can the player stand anywhere within `reach`?
    for (let k = 1; k <= 3; k++) for (let a = 0; a < 16; a++) { const r = (reach * k) / 3.2, t = (a / 16) * Math.PI * 2; const q: V2 = [p[0] + Math.cos(t) * r, p[1] + Math.sin(t) * r]; if (!solids.some((s) => inside(q, s, 0.3))) return null; }
    return hit;
  };
  for (const [path, f] of files) {
    if (!/^src\/game\/chapters\/part\d+\.ts$/.test(path) && path !== "src/game/story.ts") continue;
    const c = f.content;
    const check = (what: string, name: string, reach: number) => {
      const p = where(name); if (!p) return;
      if (size && (Math.abs(p[0]) > size || Math.abs(p[1]) > size)) { add(path, `playtest: ${what} "${name}" [${p}] está fora do mapa (±${size})`); return; }
      const s = blockedBy(p, reach);
      if (s) add(path, `playtest: ${what} "${name}" [${p}] fica dentro de ${s.kind}${s.id ? ` "${s.id}"` : ""}; o jogador não chega a ${reach} m. Use um spot 2–3 m na frente da porta (crie em world.spots)`);
    };
    for (const m of c.matchAll(/\bplayerAt\s*:\s*["'`]([\w-]+)["'`]/g)) check("playerAt", m[1], 0.5);
    for (const m of c.matchAll(/type\s*:\s*["'`]goto["'`][^}]*?\bat\s*:\s*["'`]([\w-]+)["'`]/g)) check("goto", m[1], 2.2);
    for (const m of c.matchAll(/\bat\s*:\s*["'`]([\w-]+)["'`][^}]*?type\s*:\s*["'`]goto["'`]/g)) check("goto", m[1], 2.2);
    for (const m of c.matchAll(/type\s*:\s*["'`]sneak["'`][^}]*?\bto\s*:\s*["'`]([\w-]+)["'`]/g)) check("sneak", m[1], 1.6);
    for (const m of c.matchAll(/type\s*:\s*["'`]interact["'`][^}]*?\bprop\s*:\s*["'`]([\w-]+)["'`]/g)) check("interact", m[1], 2.2);
    for (const m of c.matchAll(/\{\s*who\s*:\s*["'`]([\w-]+)["'`]\s*,\s*at\s*:\s*["'`]([\w-]+)["'`]([^}]*)\}/g)) {
      if (/sit|sleep/.test(m[3])) continue;
      const p = where(m[2]); if (!p) continue;
      const s = solids.find((x) => inside(p, x, 0.2));
      if (s) add(path, `playtest: "${m[1]}" começa em "${m[2]}" [${p}], dentro de ${s.kind}${s.id ? ` "${s.id}"` : ""} (fica preso na parede). Afaste o spot 1–2 m`);
    }
  }
  return out;
}
