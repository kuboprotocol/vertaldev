// Vertal Dev · Fase 7b (absorção do Game Kit v3.8.1) · colisão para qualquer app 3D do Vibe Code (three.js, React Three
// Fiber, Babylon, canvas). O motor de jogo ganhou sólidos de verdade (ninguém atravessa árvore, casa, muro, cerca) e a
// checagem "alguém dentro de um sólido" no self-test; aqui a MESMA geometria (templates/vibe-game-3d/src/engine/collision.ts,
// lida do template gerado, sem cópia) vira o runtime src/lib/vertalCollision.ts para apps comuns:
//   VertalColliders  sólidos (círculo/caixa, de um Box3 do three também), grade espacial, deslize da cápsula, ponto livre,
//                    caminho A* em volta dos sólidos
//   checkOverlaps    quem está dentro de um sólido → console.error("[collision] …") → "Corrigir erros" do Preview
// Sem preço, sem cota (roda no aparelho), sem flag nova: entra só quando o pedido é 3D com movimento ou o app já importa.
import { GAME_KIT_FILES } from "../vibeGameKit/template.generated.ts";

export const COLLISION3D_RUNTIME_PATH = "src/lib/vertalCollision.ts";
export const COLLISION3D_EXPORTS = ["VertalColliders", "checkOverlaps", "penetration", "SpatialGrid", "findPath"];

const ENGINE_COLLISION = GAME_KIT_FILES.find((f) => f.path === "src/engine/collision.ts")?.content ?? "";

const APP_PART = `
// ---------------- Vertal Dev apps (Vibe Code) ----------------
export interface Solid extends Shape { id?: string; kind?: string }
/** Solid things people must not walk through (trees, walls, furniture). Positions in the ground plane (x, z), metres. */
export class VertalColliders {
  solids: Solid[] = [];
  private grid = new SpatialGrid<Solid>(4);
  /** Optional square play area (±size). */
  constructor(readonly size = 1000) {}
  add(s: Solid): Solid { this.solids.push(s); this.grid.count = -1; return s; }
  addCircle(x: number, z: number, r: number, id?: string, kind?: string) { return this.add({ x, z, r, id, kind }); }
  /** Box of width w (x) and depth d (z), turned by rotY radians (three.js rotation.y). */
  addBox(x: number, z: number, w: number, d: number, rotY = 0, id?: string, kind?: string) { return this.add({ x, z, hw: w / 2, hd: d / 2, rot: -rotY, id, kind }); }
  /** From a three.js Box3 (e.g. new Box3().setFromObject(mesh)): its footprint on the ground. */
  addBox3(b: { min: { x: number; z: number }; max: { x: number; z: number } }, id?: string, kind?: string) { return this.add({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, hw: (b.max.x - b.min.x) / 2, hd: (b.max.z - b.min.z) / 2, id, kind }); }
  remove(s: Solid) { this.solids = this.solids.filter((x) => x !== s); this.grid.count = -1; }
  clear() { this.solids = []; this.grid.count = -1; }
  near(x: number, z: number, r: number): Solid[] { if (this.grid.count !== this.solids.length) this.grid.rebuild(this.solids); return this.grid.near(x, z, r).slice(); }
  /** Deepest overlap of a circle (a person's footprint) with any solid; d = 0 when clear. */
  overlap(x: number, z: number, r: number): { d: number; solid: Solid | null } { let d = 0, solid: Solid | null = null; for (const s of this.near(x, z, r + 0.5)) { const p = penetration(s, x, z, r).d; if (p > d) { d = p; solid = s; } } return { d, solid }; }
  free(x: number, z: number, r = 0.35) { return Math.abs(x) <= this.size && Math.abs(z) <= this.size && this.overlap(x, z, r).d <= 0.01; }
  /** Push a person out of every solid (several passes, so two solids side by side never wedge them inside one). */
  resolve(p: { x: number; z: number }, r: number) {
    for (let pass = 0; pass < 4; pass++) { let moved = false; for (const s of this.near(p.x, p.z, r + 0.5)) { const q = penetration(s, p.x, p.z, r); if (q.d > 1e-4) { p.x += q.nx * (q.d + 1e-3); p.z += q.nz * (q.d + 1e-3); moved = true; } } if (!moved) break; }
    p.x = Math.max(-this.size, Math.min(this.size, p.x)); p.z = Math.max(-this.size, Math.min(this.size, p.z));
  }
  /** Move by (dx, dz) and slide along solids (small sub-steps; a step that would end inside something is dropped). */
  move(p: { x: number; z: number }, dx: number, dz: number, r = 0.32) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2)), sx = dx / n, sz = dz / n;
    for (let i = 0; i < n; i++) { const ox = p.x, oz = p.z; for (const [ax, az] of [[sx, sz], [sx, 0], [0, sz]]) { if (!ax && !az) continue; p.x = ox + ax; p.z = oz + az; this.resolve(p, r); if (this.overlap(p.x, p.z, r).d <= 0.02) break; p.x = ox; p.z = oz; } }
  }
  /** Nearest free spot (rings out to maxR) — snap spawns, markers and targets out of solids. */
  freeSpot(x: number, z: number, r = 0.35, maxR = 8): [number, number] | null {
    if (this.free(x, z, r)) return [x, z];
    for (let k = 0.35; k <= maxR; k += 0.35) { const n = Math.max(8, Math.round((k * Math.PI * 2) / 0.5)); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, qx = x + Math.cos(a) * k, qz = z + Math.sin(a) * k; if (this.free(qx, qz, r)) return [qx, qz]; } }
    return null;
  }
  /** Corner points of a walk around the solids (last = target), or null when there is no way nearby. */
  path(from: [number, number], to: [number, number], r = 0.35): [number, number][] | null { return findPath(from, to, (x, z) => this.free(x, z, r), { size: this.size }); }
}
/**
 * Self-check for a 3D app: who stands inside a solid? Logs each one as "[collision] …" (console.error → the Vertal
 * Preview's "Fix errors") and returns them. Call it after placing characters and from a dev/test loop.
 */
export function checkOverlaps(c: VertalColliders, people: { id: string; x: number; z: number; r?: number; seated?: boolean }[], label = "app"): { id: string; inside: string; depth: number }[] {
  const out: { id: string; inside: string; depth: number }[] = [];
  for (const p of people) {
    if (p.seated) continue;
    const o = c.overlap(p.x, p.z, p.r ?? 0.15); if (o.d <= 0.03 || !o.solid) continue;
    const inside = \`\${o.solid.kind ?? "solid"}\${o.solid.id ? \` "\${o.solid.id}"\` : ""}\`;
    out.push({ id: p.id, inside, depth: Math.round(o.d * 100) / 100 });
    console.error(\`[collision] \${label}: "\${p.id}" is inside \${inside} (\${o.d.toFixed(2)} m). Move it to free ground (VertalColliders.freeSpot) or walk it with move()/path().\`);
  }
  return out;
}
`;

/** The Vertal-owned runtime written into the app (engine geometry + the app API). */
export const COLLISION3D_RUNTIME =
  "// Vertal Collision · solid props people never walk through (Vertal Dev; same geometry as the Vertal Game Kit engine).\n" +
  "// Vertal-owned file: the Vibe Code agent imports it and never edits it. Exports: " + COLLISION3D_EXPORTS.join(", ") + ".\n" +
  ENGINE_COLLISION.replace(/^\/\/ Vertal Game Kit 3D[^\n]*\n/, "") + APP_PART;

const WORDS_3D = /\b(3d|three\.?js|r3f|react[- ]three|@react-three|babylon|webgl|first[- ]person|third[- ]person|terceira pessoa|primeira pessoa|mundo 3d|cena 3d)\b/i;
const WORDS_MOVE = /\b(andar|anda|caminh|personagem|avatar|jogador|player|character|walk|npc|colis|collision|atravess|passa por|through (the )?(wall|tree)|parede|árvore|arvore|wall|tree|obst[áa]culo|obstacle|move|mover)/i;
/** A 3D app with people/things moving around (or an app that already uses the runtime). */
export function wantsCollision3d(text: string, tree: string[] = []): boolean {
  if (tree.some((t) => t.replace(/^\.?\//, "") === COLLISION3D_RUNTIME_PATH)) return true;
  return WORDS_3D.test(text) && WORDS_MOVE.test(text);
}

export function collisionPromptBlock(): string {
  return [
    "",
    "COLISÃO 3D (Vertal, VIBE_GAME_KIT fase 7b): este app tem gente/coisas andando num mundo 3D. Ninguém atravessa árvore, parede, casa, móvel:",
    `- importe de \"<caminho relativo>/lib/vertalCollision\" (arquivo do Vertal, NÃO escreva): { ${COLLISION3D_EXPORTS.join(", ")} }.`,
    "- Crie `const solids = new VertalColliders(tamanhoDoMapa)`; para cada sólido: addCircle(x, z, raio) (tronco, poste, pedra), addBox(x, z, largura, profundidade, rotation.y) (casa, muro, mesa) ou addBox3(new THREE.Box3().setFromObject(mesh)).",
    "- Movimento do jogador e de cada NPC: solids.move(pos, dx, dz, 0.32) (desliza, nunca atravessa); NPC com obstáculo no caminho: solids.path([x,z],[alvoX,alvoZ]) e siga os pontos.",
    "- Pontos de nascimento/alvos: solids.freeSpot(x, z). Depois de posicionar todo mundo, chame checkOverlaps(solids, pessoas) (acusa \"[collision] …\" no Corrigir erros).",
    "",
  ].join("\n");
}

/** After the agent's files: the runtime is Vertal's — added when the app imports it, and never the agent's version. */
export function applyCollision3d(proposed: Map<string, { content: string; reason?: string }>, tree: string[]): { added: boolean; replaced: boolean } {
  const has = tree.some((t) => t.replace(/^\.?\//, "") === COLLISION3D_RUNTIME_PATH);
  const replaced = proposed.has(COLLISION3D_RUNTIME_PATH);
  const imports = [...proposed.entries()].some(([p, f]) => p !== COLLISION3D_RUNTIME_PATH && /lib\/vertalCollision["']/.test(f.content));
  if (replaced || (imports && !has)) { proposed.set(COLLISION3D_RUNTIME_PATH, { content: COLLISION3D_RUNTIME, reason: "Vertal: colisão 3D (ninguém atravessa sólidos)" }); return { added: !replaced, replaced }; }
  return { added: false, replaced: false };
}
