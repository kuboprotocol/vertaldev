// Vertal Game Kit 3D · v3.8.1 collision (engine file, do not edit).
//
// Every solid prop keeps a simple collider (trunk circle for trees, box for houses/walls/fences/stalls, circles for
// bushes, rocks and posts) even when its meshes are merged into world cells. This module holds the pure geometry:
//   SpatialGrid   colliders bucketed in 4 m cells, so a lookup touches a handful instead of all of them (phones)
//   penetration   how deep a circle (a person's footprint) sits inside a collider, and the way out
//   NavGrid       small on-demand A* on a 0.7 m grid around the walk, for people whose straight path is blocked
// The world (world.ts) uses it for the player's capsule slide, every NPC's walk, free-spot snapping for spawns,
// markers and objectives, and the self-test's "nobody stands inside a prop" check (director.ts).

export interface Shape { x: number; z: number; r?: number; hw?: number; hd?: number; rot?: number }
export type V2 = [number, number];

/** Depth (> 0 = overlap) of a circle (x, z, r) inside a collider, with the unit direction that pushes it out. */
export function penetration(c: Shape, x: number, z: number, r: number): { d: number; nx: number; nz: number } {
  if (c.r !== undefined) {
    const dx = x - c.x, dz = z - c.z, l = Math.hypot(dx, dz);
    if (l < 1e-5) return { d: c.r + r, nx: 1, nz: 0 };
    return { d: c.r + r - l, nx: dx / l, nz: dz / l };
  }
  if (c.hw === undefined || c.hd === undefined) return { d: -1, nx: 0, nz: 0 };
  const rot = c.rot ?? 0, cos = Math.cos(-rot), sin = Math.sin(-rot);
  const lx = (x - c.x) * cos - (z - c.z) * sin, lz = (x - c.x) * sin + (z - c.z) * cos;
  const ox = Math.abs(lx) - c.hw, oz = Math.abs(lz) - c.hd;
  let nlx: number, nlz: number, d: number;
  if (ox < 0 && oz < 0) { // centre inside the box: leave by the nearest face
    if (ox > oz) { nlx = Math.sign(lx || 1); nlz = 0; d = r - ox; } else { nlx = 0; nlz = Math.sign(lz || 1); d = r - oz; }
  } else {
    const ex = Math.max(ox, 0) * Math.sign(lx || 1), ez = Math.max(oz, 0) * Math.sign(lz || 1), l = Math.hypot(ex, ez) || 1;
    nlx = ex / l; nlz = ez / l; d = r - Math.hypot(Math.max(ox, 0), Math.max(oz, 0));
  }
  const c2 = Math.cos(rot), s2 = Math.sin(rot);
  return { d, nx: nlx * c2 - nlz * s2, nz: nlx * s2 + nlz * c2 };
}

/** Radius of the circle that holds the collider (for grid bucketing). */
export function extent(c: Shape): number { return c.r !== undefined ? c.r : Math.hypot(c.hw ?? 0, c.hd ?? 0); }

/** Colliders bucketed by 4 m cells. `near` returns each candidate once. Rebuild when the list changes. */
export class SpatialGrid<T extends Shape> {
  private cells = new Map<number, T[]>();
  private stamp = new Map<T, number>();
  private tick = 0;
  count = -1;
  constructor(readonly cell = 4) {}
  private key(ix: number, iz: number) { return (ix + 4096) * 8192 + (iz + 4096); }
  rebuild(list: T[]) {
    this.cells.clear(); this.stamp.clear(); this.count = list.length;
    for (const c of list) {
      const e = extent(c), x0 = Math.floor((c.x - e) / this.cell), x1 = Math.floor((c.x + e) / this.cell), z0 = Math.floor((c.z - e) / this.cell), z1 = Math.floor((c.z + e) / this.cell);
      for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) { const k = this.key(ix, iz); const b = this.cells.get(k); if (b) b.push(c); else this.cells.set(k, [c]); }
    }
  }
  near(x: number, z: number, r: number, out: T[] = []): T[] {
    out.length = 0; const t = ++this.tick;
    const x0 = Math.floor((x - r) / this.cell), x1 = Math.floor((x + r) / this.cell), z0 = Math.floor((z - r) / this.cell), z1 = Math.floor((z + r) / this.cell);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const b = this.cells.get(this.key(ix, iz)); if (!b) continue;
      for (const c of b) if (this.stamp.get(c) !== t) { this.stamp.set(c, t); out.push(c); }
    }
    return out;
  }
}

/**
 * Small A* on a 0.7 m grid in the box around the walk (plus a margin), 8 neighbours, no corner cutting, then the path is
 * pulled tight (string pulling) so people walk smooth lines. `free(x, z)` = can a person stand there. Returns null when
 * there is no way (the caller falls back to the straight walk + slide).
 */
export function findPath(from: V2, to: V2, free: (x: number, z: number) => boolean, opts: { size: number; cell?: number; margin?: number; maxNodes?: number } ): V2[] | null {
  const cell = opts.cell ?? 0.7, margin = opts.margin ?? 8, S = opts.size + 2;
  const minX = Math.max(-S, Math.min(from[0], to[0]) - margin), maxX = Math.min(S, Math.max(from[0], to[0]) + margin);
  const minZ = Math.max(-S, Math.min(from[1], to[1]) - margin), maxZ = Math.min(S, Math.max(from[1], to[1]) + margin);
  const W = Math.max(2, Math.ceil((maxX - minX) / cell) + 1), H = Math.max(2, Math.ceil((maxZ - minZ) / cell) + 1);
  if (W * H > (opts.maxNodes ?? 9000)) return null;
  const idx = (ix: number, iz: number) => iz * W + ix;
  const cx = (ix: number) => minX + ix * cell, cz = (iz: number) => minZ + iz * cell;
  const cache = new Int8Array(W * H); // 0 unknown, 1 free, 2 blocked
  const ok = (ix: number, iz: number) => { if (ix < 0 || iz < 0 || ix >= W || iz >= H) return false; const i = idx(ix, iz); if (!cache[i]) cache[i] = free(cx(ix), cz(iz)) ? 1 : 2; return cache[i] === 1; };
  const snap = (p: V2): [number, number] | null => {
    const ix = Math.round((p[0] - minX) / cell), iz = Math.round((p[1] - minZ) / cell);
    if (ok(ix, iz)) return [ix, iz];
    for (let r = 1; r <= 4; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) if (Math.max(Math.abs(dx), Math.abs(dz)) === r && ok(ix + dx, iz + dz)) return [ix + dx, iz + dz];
    return null;
  };
  const s = snap(from), g = snap(to); if (!s || !g) return null;
  const N = W * H, gScore = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap: number[] = [], f = new Float32Array(N);
  const push = (i: number) => { heap.push(i); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (f[heap[p]] <= f[heap[k]]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l; if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  const hx = (ix: number, iz: number) => { const dx = Math.abs(ix - g[0]), dz = Math.abs(iz - g[1]); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
  const si = idx(s[0], s[1]), gi = idx(g[0], g[1]); gScore[si] = 0; f[si] = hx(s[0], s[1]); push(si);
  let found = false, guard = 0;
  while (heap.length && guard++ < N * 2) {
    const i = pop(); if (closed[i]) continue; closed[i] = 1;
    if (i === gi) { found = true; break; }
    const ix = i % W, iz = (i - ix) / W;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue; const nx = ix + dx, nz = iz + dz;
      if (!ok(nx, nz) || (dx && dz && (!ok(ix + dx, iz) || !ok(ix, iz + dz)))) continue;
      const j = idx(nx, nz); if (closed[j]) continue;
      const gs = gScore[i] + (dx && dz ? 1.414 : 1);
      if (gs < gScore[j]) { gScore[j] = gs; came[j] = i; f[j] = gs + hx(nx, nz); push(j); }
    }
  }
  if (!found) return null;
  const cellsPath: V2[] = []; for (let i = gi; i !== -1; i = came[i]) { const ix = i % W, iz = (i - ix) / W; cellsPath.push([cx(ix), cz(iz)]); }
  cellsPath.reverse(); cellsPath[cellsPath.length - 1] = [to[0], to[1]];
  // string pulling: keep only the corners a straight walk cannot cut
  const clear = (a: V2, b: V2) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(l / (cell * 0.5)); for (let k = 1; k < n; k++) { const t = k / n; if (!free(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false; } return true; };
  const out: V2[] = []; let a: V2 = [from[0], from[1]], k = 0;
  while (k < cellsPath.length - 1) { let j = cellsPath.length - 1; while (j > k + 1 && !clear(a, cellsPath[j])) j--; out.push(cellsPath[j]); a = cellsPath[j]; k = j; }
  if (!out.length) out.push([to[0], to[1]]);
  return out;
}
