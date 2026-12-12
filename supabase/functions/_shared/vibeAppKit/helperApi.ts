// Vertal Dev · VIBE_GAME_KIT fase 10 C (2026-12-11) · contratos exatos no Vibe Code rápido.
// Teste ao vivo "Parquinho da Bia" (fase 10 B): os grupos paralelos do plano rápido só recebiam uma descrição em prosa dos
// ajudantes do Vertal e chutavam a API — `new CatchGame()` sem amiga e depois `g.state.passes` (undefined), a lista de
// actionsFor() tratada como {id,label}, `colliders.solids()` (é um array) — e cada grupo inventava as props dos
// componentes dos outros (Joystick, Scene). Correção na raiz:
//   1. helperApiBlock(): cada grupo recebe a API EXATA (.d.ts gerado pelo compilador TypeScript dos runtimes, em
//      helperApi.generated.ts) + UM exemplo curto de uso de cada ajudante injetado (o teste compila os exemplos);
//   2. helperCallProblems(): depois do build, confere cada chamada aos exports dos ajudantes (export existe, número de
//      argumentos, membro existe na classe, propriedade chamada como função, item de lista de strings lido como objeto);
//   3. appContractProblems(): confere os contratos entre os arquivos do próprio app (props JSX x Props do componente,
//      import nomeado que o arquivo não exporta, desestruturação do retorno de hook) — os dois viram rodada de correção.
// Módulo PURO (sem Deno/rede): roda igual na edge function e no Vitest.
import { HELPER_API, type HelperExport } from "./helperApi.generated.ts";

/** Caminho no app → nome do runtime (os mesmos arquivos que appKit39.ts / collision3d.ts gravam). */
export const HELPER_PATHS: Readonly<Record<string, string>> = {
  "src/lib/vertalAccess.ts": "vertalAccess",
  "src/lib/vertalPhoto.ts": "vertalPhoto",
  "src/lib/vertal3dPerf.ts": "vertal3dPerf",
  "src/lib/vertalCharacters.ts": "vertalCharacters",
  "src/lib/vertalInteract.ts": "vertalInteract",
  "src/lib/vertalCollision.ts": "vertalCollision",
};

export const FAST_COLLISION_PATH = "src/lib/vertalCollision.ts";
// Interruptor da checagem de contratos (VERTAL_VIBE_FAST_CONTRACT_CHECK, padrão ligado). O vibe-code-agent liga/desliga por
// requisição (o valor vem do mesmo config para todo mundo); runVibeFastBuild usa quando deps.contractCheck não vem.
let contractCheckOn = true;
export function setFastContractCheck(on: boolean): void { contractCheckOn = on; }
export function fastContractCheckOn(): boolean { return contractCheckOn; }

/** Um exemplo curto e CORRETO de cada ajudante (src/test/vibe-helper-api.test.ts compila cada um contra o runtime). */
export const HELPER_USAGE: Readonly<Record<string, string>> = {
  vertalInteract: [
    'import * as THREE from "three";',
    'import { Interactions, stepFollowers, CatchGame, actionsFor, actLabel, ACT_ICON, type Mate, type InteractAct } from "./vertalInteract";',
    'import { VertalColliders } from "./vertalCollision";',
    'import { createCharacter, findBones } from "./vertalCharacters";',
    "declare const camera: THREE.Camera, root: HTMLElement, player: THREE.Object3D, biaModel: THREE.Object3D, ballMesh: THREE.Mesh;",
    "const solids = new VertalColliders(30); // solids.solids é um ARRAY (Solid[]), não função",
    'solids.addCircle(4, -3, 0.6, "arvore-1", "tree");',
    'const bia: Mate = { id: "bia", name: "Bia", pos: biaModel.position, kid: true, bond: "friend", character: createCharacter(findBones(biaModel)) };',
    "let game: CatchGame | null = null; // new CatchGame(bia, { assist: true }) — sem `state` próprio: use game.state.passes / game.score",
    "const ui = new Interactions({",
    '  root, lang: "pt",',
    "  toScreen: (p) => { const v = new THREE.Vector3(p.x, p.y ?? 0, p.z).project(camera); return v.z > 1 ? null : { x: ((v.x + 1) / 2) * root.clientWidth, y: ((1 - v.y) / 2) * root.clientHeight }; },",
    '  onAct: (act: InteractAct) => { if (act === "pass" || act === "ball") game ??= new CatchGame(bia, { assist: true }); },',
    "});",
    "function frame(dt: number, dx: number, dz: number) {",
    "  solids.move(player.position, dx, dz, 0.32); // o jogador desliza nas árvores",
    "  stepFollowers(dt, { pos: player.position, yaw: player.rotation.y, speed: Math.hypot(dx, dz) / dt }, [bia], solids); // Bia segue",
    "  ui.update(dt, player.position, [bia], { hasBall: !!game }); // chips: acenar / toca aqui / abraço / passar a bola",
    "  const acts: InteractAct[] = actionsFor(bia); // STRINGS (\"wave\", \"highfive\"…), não objetos",
    '  const chips = acts.map((a) => `${ACT_ICON[a]} ${actLabel(a, "Bia", "pt")}`); void chips;',
    "  if (game) {",
    "    game.update(dt, player.position, bia.pos, 0, solids); // posições servem como mãos (1 m acima)",
    "    ballMesh.position.set(game.ball.pos.x, game.ball.pos.y, game.ball.pos.z);",
    "    const placar = game.state.passes; void placar; // toque do jogador: game.press(player.position)",
    "  }",
    "}",
    "void frame;",
  ].join("\n"),
  vertalCollision: [
    'import { VertalColliders, checkOverlaps } from "./vertalCollision";',
    "const solids = new VertalColliders(40);",
    'solids.addCircle(3, 2, 0.5, "arvore", "tree"); solids.addBox(0, -6, 4, 1, 0, "banco", "bench");',
    "const p = { x: 0, z: 0 }; solids.move(p, 0.1, 0, 0.32); // mutates p",
    "const spot = solids.freeSpot(3, 2); // [x, z] | null",
    'checkOverlaps(solids, [{ id: "player", x: p.x, z: p.z }]); void spot;',
  ].join("\n"),
  vertalCharacters: [
    'import * as THREE from "three";',
    'import { createCharacter, findBones, startTalkingHead } from "./vertalCharacters";',
    "declare const model: THREE.Object3D, faceEl: HTMLElement;",
    "const c = createCharacter(findBones(model)); // a cada quadro: c.update(dt, { talking: false })",
    'c.gesture("wave"); c.emotion("joy"); c.say("Oi! Vamos brincar?");',
    "const head = startTalkingHead(faceEl); head.talking(true);",
  ].join("\n"),
  vertalAccess: [
    'import { applyAccess, openAccessibilityPanel, defineActions, onAction } from "./vertalAccess";',
    'applyAccess(); // uma vez no início — botão "Acessibilidade" chama openAccessibilityPanel({ lang: "pt" })',
    'defineActions({ pular: { label: "Pular", key: "Space", pad: 0 } });',
    'const off = onAction("pular", () => {}); off(); void openAccessibilityPanel;',
  ].join("\n"),
  vertalPhoto: [
    'import { PHOTO_FILTERS, filterCss, filteredCanvas, shareCard, sharePhoto } from "./vertalPhoto";',
    "declare const img: HTMLImageElement;",
    'img.style.filter = filterCss(PHOTO_FILTERS[1].id); const label = PHOTO_FILTERS[1].label.pt; void label;',
    'filteredCanvas(img, "warm").toBlob((b) => { if (b) void sharePhoto(b, "foto.png"); });',
    'void shareCard({ image: img, title: "Meu dia", size: "post" });',
  ].join("\n"),
  vertal3dPerf: [
    'import * as THREE from "three";',
    'import { deviceTier, withLod, mergeStatic, loadTexture } from "./vertal3dPerf";',
    "declare const renderer: THREE.WebGLRenderer, scene: THREE.Scene, staticGroup: THREE.Group, tree: THREE.Object3D;",
    "const tier = deviceTier(renderer); scene.add(mergeStatic(staticGroup)); scene.add(withLod(tree, { tier, renderer }));",
    'void loadTexture(renderer, "/grama.jpg", { tier });',
  ].join("\n"),
};

/** Nome do runtime importado por um especificador ("../lib/vertalInteract", "./vertalInteract.ts") ou null. */
export function helperOfSpec(spec: string): string | null {
  const m = /(?:^|\/)(vertal(?:Access|Photo|3dPerf|Characters|Interact|Collision))(?:\.ts)?$/.exec(spec);
  return m && HELPER_API[m[1]] ? m[1] : null;
}

/**
 * Bloco para os grupos do plano rápido: a API exata (.d.ts) e um exemplo de cada ajudante. `names` = runtimes
 * (vertalInteract…) ou caminhos (src/lib/vertalInteract.ts). Vazio → "".
 */
export function helperApiBlock(namesOrPaths: readonly string[]): string {
  const names = [...new Set(namesOrPaths.map((n) => HELPER_PATHS[n] ?? n).filter((n) => HELPER_API[n]))];
  if (!names.length) return "";
  return [
    "API EXATA DOS AJUDANTES DO VERTAL (vale mais que o contrato e que qualquer descrição; não chame nada que não esteja aqui, respeite o número de argumentos, campos ≠ métodos):",
    ...names.map((n) => [`// ===== src/lib/${n}.ts (import de "<caminho relativo>/lib/${n}") =====`, "```ts", HELPER_API[n].dts, "```", `Exemplo de uso correto (${n}):`, "```ts", HELPER_USAGE[n] ?? "", "```"].join("\n")),
  ].join("\n");
}

// ---------------------------------------------------------------------------- scanner (strings/comentários/aninhamento)

/** Index right after the bracket that closes the one at `open` (code-aware: skips strings, templates and comments). -1 = unbalanced. */
export function matchBracket(src: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">" };
  const want: string[] = [pairs[src[open]]];
  if (!want[0]) return -1;
  for (let i = open + 1; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") { const e = src.indexOf("\n", i); if (e < 0) return -1; i = e; continue; }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === '"' || c === "'") { i = skipQuote(src, i); if (i < 0) return -1; continue; }
    if (c === "`") { i = skipTemplate(src, i); if (i < 0) return -1; continue; }
    if (want[0] === ">" ) { if (c === ">") { want.shift(); if (!want.length) return i + 1; } else if (c === "{") want.unshift("}"); continue; }
    if (c === "(" || c === "[" || c === "{") want.unshift(pairs[c]);
    else if (c === ")" || c === "]" || c === "}") { if (c !== want[0]) return -1; want.shift(); if (!want.length) return i + 1; }
  }
  return -1;
}
function skipQuote(src: string, i: number): number {
  const q = src[i];
  for (let j = i + 1; j < src.length; j++) { if (src[j] === "\\") { j++; continue; } if (src[j] === q) return j; if (src[j] === "\n") return j; }
  return -1;
}
function skipTemplate(src: string, i: number): number {
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] === "\\") { j++; continue; }
    if (src[j] === "`") return j;
    if (src[j] === "$" && src[j + 1] === "{") { const e = matchBracket(src, j + 1); if (e < 0) return -1; j = e - 1; }
  }
  return -1;
}
/** Top-level comma split of the text between brackets (code-aware). */
export function splitTop(inner: string): string[] {
  const out: string[] = []; let depth = 0, cur = "";
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '"' || c === "'" || c === "`") { const e = c === "`" ? skipTemplate(inner, i) : skipQuote(inner, i); if (e < 0) { cur += inner.slice(i); break; } cur += inner.slice(i, e + 1); i = e; continue; }
    if (c === "/" && inner[i + 1] === "/") { const e = inner.indexOf("\n", i); i = e < 0 ? inner.length : e; continue; }
    if (c === "/" && inner[i + 1] === "*") { const e = inner.indexOf("*/", i + 2); i = e < 0 ? inner.length : e + 1; continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "=" && inner[i + 1] === ">") { cur += "=>"; i++; continue; }
    else if (c === "<" && /[A-Za-z]/.test(inner[i + 1] ?? "") && /[=(,:?]\s*$|^\s*$|return\s*$/.test(cur)) { const e = matchBracket(inner, i); if (e > 0) { cur += inner.slice(i, e); i = e - 1; continue; } }
    if (c === "," && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter((s, i, a) => s || i < a.length - 1);
}
/** Strip comments and string contents (keeps length/positions roughly) so regexes do not match inside them. */
export function codeOnly(src: string): string {
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") { const e = src.indexOf("\n", i); const end = e < 0 ? src.length : e; out += " ".repeat(end - i); i = end - 1; continue; }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); const end = e < 0 ? src.length : e + 2; out += src.slice(i, end).replace(/[^\n]/g, " "); i = end - 1; continue; }
    if (c === '"' || c === "'") { const e = skipQuote(src, i); const end = e < 0 ? src.length - 1 : e; out += c + " ".repeat(Math.max(0, end - i - 1)) + (src[end] ?? ""); i = end; continue; }
    out += c;
  }
  return out;
}
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const argCount = (inner: string) => (inner.trim() ? splitTop(inner).length : 0);
const rangeText = (min = 0, max = -1) => (max === -1 ? `${min}+` : min === max ? `${min}` : `${min}–${max}`);

// ---------------------------------------------------------------------------- imports

export interface ImportBinding { local: string; imported: string; typeOnly: boolean }
export interface ImportStmt { spec: string; named: ImportBinding[]; def?: string; ns?: string; typeOnly: boolean }
export function parseImports(content: string): ImportStmt[] {
  const out: ImportStmt[] = [];
  const re = /import\s+(type\s+)?([^;'"]*?)\s+from\s+["']([^"']+)["']/g;
  for (let m; (m = re.exec(content));) {
    const typeOnly = !!m[1], clause = m[2].trim(), spec = m[3];
    const st: ImportStmt = { spec, named: [], typeOnly };
    const ns = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause); if (ns) st.ns = ns[1];
    const br = /\{([^}]*)\}/.exec(clause);
    if (br) for (const part of br[1].split(",").map((s) => s.trim()).filter(Boolean)) {
      const t = /^type\s+/.test(part); const p = part.replace(/^type\s+/, "");
      const [imp, loc] = p.split(/\s+as\s+/).map((s) => s.trim());
      if (imp) st.named.push({ imported: imp, local: loc || imp, typeOnly: typeOnly || t });
    }
    const def = /^([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause); if (def && !clause.startsWith("{") && !clause.startsWith("*")) st.def = def[1];
    out.push(st);
  }
  return out;
}

// ---------------------------------------------------------------------------- checagem das chamadas aos ajudantes

const OBJECT_MEMBERS = new Set(["constructor", "toString", "valueOf", "hasOwnProperty"]);
const STRING_MEMBERS = new Set(["length", "toString", "valueOf", "startsWith", "endsWith", "includes", "indexOf", "slice", "toUpperCase", "toLowerCase", "replace", "split", "trim", "charAt", "localeCompare", "concat", "at", "padStart", "padEnd", "match"]);

/** Calls `name(` (not `.name(` / `function name(`) with their argument text. */
function callsOf(code: string, name: string, viaNew = false): Array<{ at: number; inner: string }> {
  const out: Array<{ at: number; inner: string }> = [];
  const re = viaNew ? new RegExp(`\\bnew\\s+${reEsc(name)}\\s*(?:<[^>()]*>)?\\s*\\(`, "g") : new RegExp(`(?<![\\w$.])${reEsc(name)}\\s*(?:<[^>()]*>)?\\s*\\(`, "g");
  for (let m; (m = re.exec(code));) {
    const before = code.slice(Math.max(0, m.index - 12), m.index);
    if (!viaNew && (/\b(function|new)\s+$/.test(before) || /\bnew\s*$/.test(before))) continue;
    const open = m.index + m[0].length - 1, end = matchBracket(code, open);
    if (end < 0) continue;
    // declaração de método/função com o mesmo nome (name(args) { …) não é chamada
    if (!viaNew && /^\s*(?::[^={;]*)?\{/.test(code.slice(end, end + 40)) && /(^|[;{}\n]\s*)$/.test(code.slice(Math.max(0, m.index - 40), m.index))) continue;
    out.push({ at: m.index, inner: code.slice(open + 1, end - 1) });
  }
  return out;
}

/** Expressions that hold an instance of `cls` in this file (variables, refs, this.fields, annotated params). */
function instanceExprs(code: string, cls: string): string[] {
  const C = reEsc(cls), out = new Set<string>();
  const add = (s: string | undefined) => { if (s && !/^(this|props|window|document)$/.test(s)) out.add(s); };
  const pats = [
    new RegExp(`(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*(?::[^=;]+)?=\\s*new\\s+${C}\\b`, "g"),
    new RegExp(`(?<![\\w$.])([A-Za-z_$][\\w$]*)\\s*(?:\\?\\?)?=\\s*new\\s+${C}\\b`, "g"),
    new RegExp(`this\\.([A-Za-z_$][\\w$]*)\\s*(?:\\?\\?)?=\\s*new\\s+${C}\\b`, "g"),
    new RegExp(`([A-Za-z_$][\\w$]*)\\.current\\s*(?:\\?\\?)?=\\s*new\\s+${C}\\b`, "g"),
    new RegExp(`(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*useRef\\s*(?:<\\s*${C}\\b[^>]*>)?\\s*\\(\\s*new\\s+${C}\\b`, "g"),
    new RegExp(`(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*useRef\\s*<\\s*${C}\\b`, "g"),
    new RegExp(`(?:const|let|var)\\s+\\[\\s*([A-Za-z_$][\\w$]*)[^\\]]*\\]\\s*=\\s*useState\\s*(?:<[^>]*>)?\\s*\\(\\s*(?:\\(\\)\\s*=>\\s*)?new\\s+${C}\\b`, "g"),
    new RegExp(`(?<![\\w$.])([A-Za-z_$][\\w$]*)\\s*\\??\\s*:\\s*${C}\\b(?!\\s*\\[)`, "g"),
  ];
  pats.forEach((re, i) => {
    for (let m; (m = re.exec(code));) {
      if (i === 2) add(`this.${m[1]}`);
      else if (i === 3 || i === 4 || i === 5) add(`${m[1]}.current`);
      else add(m[1]);
    }
  });
  return [...out];
}

/** Relative import specifier from an app file to src/lib/<helper>. */
export function helperSpecFrom(path: string, helper: string): string {
  const from = path.split("/").slice(0, -1), to = ["src", "lib", helper];
  let i = 0; while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
  const up = from.length - i;
  return (up ? "../".repeat(up) : "./") + to.slice(i).join("/");
}

/**
 * Helper exports CALLED in a file that never imports them (live run 11/12, run6: Scene.tsx called stepFollowers(…) and
 * imported only Ball/CatchGame → "stepFollowers is not defined" on start). Locally declared names are skipped.
 */
export function helperMissingImports(path: string, content: string): string[] {
  if (!/\.(?:tsx?|jsx?)$/.test(path) || HELPER_PATHS[path]) return [];
  const code = codeOnly(content);
  const bound = new Set<string>();
  for (const st of parseImports(content)) { for (const b of st.named) bound.add(b.local); if (st.def) bound.add(st.def); if (st.ns) bound.add(st.ns); }
  const out: string[] = [];
  for (const [helper, api] of Object.entries(HELPER_API)) {
    for (const [name, ex] of Object.entries(api.shape)) {
      if (ex.kind === "type" || ex.kind === "const" || bound.has(name)) continue;
      const used = ex.kind === "class" ? callsOf(code, name, true).length > 0 : callsOf(code, name).length > 0;
      if (!used) continue;
      const N = reEsc(name);
      if (new RegExp(`(?:function\\*?|class|const|let|var)\\s+${N}\\b`).test(code) || new RegExp(`(?:const|let|var)\\s*\\{[^}]*\\b${N}\\b[^}]*\\}\\s*=`).test(code) || new RegExp(`\\(\\s*\\{[^}]*(?<![\\w$.:])${N}\\b[^}]*\\}`).test(code) || new RegExp(`\\.\\s*${N}\\s*=`).test(code) || new RegExp(`\\(\\s*(?:[\\w$]+\\s*(?::[^,()]+)?,\\s*)*${N}\\s*[:,)=]`).test(code.replace(new RegExp(`(?<![\\w$.])${N}\\s*\\(`, "g"), "("))) continue;
      out.push(`ajudante: usa \`${name}\` de lib/${helper} sem importar (no Preview: "${name} is not defined"). Adicione \`import { ${name} } from "${helperSpecFrom(path, helper)}"\`.`);
    }
  }
  return out;
}

/** Problems in one app file's use of the Vertal helpers (empty = ok). */
export function helperCallProblems(path: string, content: string): string[] {
  if (!/\.(?:tsx?|jsx?)$/.test(path) || HELPER_PATHS[path]) return [];
  const out: string[] = [];
  const push = (m: string) => { if (!out.includes(m) && out.length < 12) out.push(m); };
  helperMissingImports(path, content).forEach(push); // fase 10 C (run6): export do ajudante chamado sem import
  const imports = parseImports(content).filter((s) => helperOfSpec(s.spec));
  if (!imports.length) return out;
  const code = codeOnly(content);
  for (const st of imports) {
    const name = helperOfSpec(st.spec)!; const shape = HELPER_API[name].shape;
    const exportsList = Object.keys(shape).filter((k) => shape[k].kind !== "type");
    if (st.def) push(`ajudante: lib/${name} não tem export default; use \`import { … } from "${st.spec}"\` (exports: ${exportsList.join(", ")}).`);
    for (const b of st.named) {
      const ex: HelperExport | undefined = shape[b.imported];
      if (!ex) { const typesList = Object.keys(shape).filter((k) => shape[k].kind === "type"); push(`ajudante: lib/${name} não exporta \`${b.imported}\` (exports: ${exportsList.join(", ")}${typesList.length ? `; tipos: ${typesList.join(", ")}` : ""}). Use a API exata do bloco do Vertal.`); continue; }
      if (ex.kind === "type") {
        if (!b.typeOnly && (callsOf(code, b.local).length || callsOf(code, b.local, true).length)) push(`ajudante: \`${b.imported}\` de lib/${name} é só um tipo (não dá para chamar nem usar new).`);
        continue;
      }
      if (ex.kind === "function") {
        for (const c of callsOf(code, b.local)) {
          const n = argCount(c.inner);
          if (n < (ex.min ?? 0) || (ex.max !== undefined && ex.max !== -1 && n > ex.max)) push(`ajudante: ${b.imported}() recebe ${rangeText(ex.min, ex.max)} argumento(s), veio com ${n}: \`${b.local}(${c.inner.replace(/\s+/g, " ").slice(0, 80)})\`.`);
        }
        if (ex.returns && /^\w+\[\]$/.test(ex.returns) && shape[ex.returns.slice(0, -2)]?.union) {
          for (const p of stringItemMisuse(code, b.local)) push(`ajudante: ${b.imported}() devolve ${ex.returns} (strings como "wave"), não objetos — \`.${p}\` não existe. Rótulo: actLabel(a, nome, "pt"); ícone: ACT_ICON[a].`);
        }
      }
      if (ex.kind === "class") {
        if (callsOf(code, b.local).some((c) => !/new\s*$/.test(code.slice(Math.max(0, c.at - 6), c.at)))) push(`ajudante: ${b.imported} é classe: use \`new ${b.imported}(…)\`.`);
        for (const c of callsOf(code, b.local, true)) {
          const n = argCount(c.inner);
          if (n < (ex.min ?? 0) || (ex.max !== undefined && ex.max !== -1 && n > ex.max)) push(`ajudante: new ${b.imported}() recebe ${rangeText(ex.min, ex.max)} argumento(s), veio com ${n}.`);
        }
        const members = ex.members ?? {};
        for (const e of instanceExprs(code, b.local)) {
          const re = new RegExp(`(?<![\\w$.])${reEsc(e)}\\s*(?:\\?|!)?\\.\\s*([A-Za-z_$][\\w$]*)`, "g");
          for (let m; (m = re.exec(code));) {
            const mem = m[1]; const info = members[mem];
            if (!info) { if (!OBJECT_MEMBERS.has(mem)) push(`ajudante: ${b.imported} não tem \`.${mem}\` (${e}.${mem}). Membros: ${Object.keys(members).join(", ")}.`); continue; }
            const after = code.slice(m.index + m[0].length);
            const call = /^\s*(?:<[^>()]*>)?\s*\(/.exec(after);
            if (call && !info.call) push(`ajudante: ${b.imported}.${mem} não é função (é ${info.type ?? "um campo"}); leia \`${e}.${mem}\` sem chamar.`);
            if (call && info.call) {
              const open = m.index + m[0].length + call[0].length - 1, end = matchBracket(code, open);
              if (end > 0) { const n = argCount(code.slice(open + 1, end - 1)); if (n < (info.min ?? 0) || (info.max !== undefined && info.max !== -1 && n > info.max)) push(`ajudante: ${b.imported}.${mem}() recebe ${rangeText(info.min, info.max)} argumento(s), veio com ${n}.`); }
              if (end > 0 && info.returnsOneOf?.length) for (const lit of literalCompares(code, content, m.index, end)) if (!info.returnsOneOf.includes(lit)) push(`ajudante: ${b.imported}.${mem}() devolve ${info.returnsOneOf.map((x) => `"${x}"`).join(" | ")} (ou null) — nunca "${lit}". Compare com um desses valores exatos.`); // fase 10 C (run10): ev === "catch"
            }
          }
        }
      }
    }
  }
  return out;
}

/** Strings a helper call's result is compared with: `x.update(…) === "a"`, or `const ev = x.update(…)` then `ev === "a"`, `"a" == ev`, `case "a":` in `switch (ev)`. */
function literalCompares(code: string, raw: string, callAt: number, callEnd: number): string[] {
  const lits: string[] = [];
  // code has string contents blanked (same offsets): match there, read the text from raw
  const OP = String.raw`(?:===|!==|==|!=)`, LIT = String.raw`(["'])( {0,40})\1`;
  const text = (m: RegExpMatchArray, g: number) => { const at = m.index! + m[0].indexOf(m[g - 1] + m[g] + m[g - 1]) + 1; return raw.slice(at, at + m[g].length).trim(); };
  const direct = new RegExp(String.raw`^\s*` + OP + String.raw`\s*` + LIT).exec(code.slice(callEnd, callEnd + 60)); if (direct) { const at = callEnd + direct[0].lastIndexOf(direct[1] + direct[2]) + 1; lits.push(raw.slice(at, at + direct[2].length).trim()); }
  const before = code.slice(Math.max(0, callAt - 160), callAt);
  const d = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]{0,60})?=\s*(?:[A-Za-z_$][\w$]*\s*[?!]?\.\s*)*$/.exec(before);
  if (d) {
    const v = reEsc(d[1]);
    for (const m of code.matchAll(new RegExp(String.raw`(?<![\w$.])` + v + String.raw`\s*` + OP + String.raw`\s*` + LIT, "g"))) lits.push(text(m, 2));
    for (const m of code.matchAll(new RegExp(LIT + String.raw`\s*` + OP + String.raw`\s*` + v + String.raw`(?![\w$])`, "g"))) lits.push(text(m, 2));
    for (const sw of code.matchAll(new RegExp(String.raw`switch\s*\(\s*` + v + String.raw`\s*\)\s*\{`, "g"))) {
      const open = sw.index! + sw[0].length - 1, close = matchBracket(code, open);
      for (const c of code.slice(open, close > open ? close : open + 2000).matchAll(new RegExp(String.raw`\bcase\s+` + LIT + String.raw`\s*:`, "g"))) { const at = open + c.index! + c[0].indexOf(c[1]) + 1; lits.push(raw.slice(at, at + c[2].length).trim()); }
    }
  }
  return [...new Set(lits.filter(Boolean))];
}

/** Props read off items of a string[] returned by `fn` (acts.map((a) => a.label), acts[0].id, for (const a of acts) a.label). */
function stringItemMisuse(code: string, fn: string): string[] {
  const bad = new Set<string>();
  const vars = new Set<string>();
  const F = reEsc(fn);
  for (const m of code.matchAll(new RegExp(`(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*(?::[^=;]+)?=\\s*(?:useMemo\\s*\\(\\s*\\(\\)\\s*=>\\s*)?${F}\\s*\\(`, "g"))) vars.add(m[1]);
  const sources = [...vars].map(reEsc);
  sources.push(`${F}\\s*\\([^()]*(?:\\([^()]*\\)[^()]*)*\\)(?:\\.slice\\([^()]*\\))?`);
  const check = (param: string, from: number) => {
    const body = code.slice(from, from + 400);
    if (new RegExp(`typeof\\s+${reEsc(param)}\\s*[!=]==?\\s*["'](?:string| {6})["']`).test(body)) return; // (strings are blanked by codeOnly) // already guards strings vs objects
    for (const mm of body.matchAll(new RegExp(`(?<![\\w$.])${reEsc(param)}\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)`, "g"))) if (!STRING_MEMBERS.has(mm[1])) bad.add(mm[1]);
  };
  for (const s of sources) {
    for (const m of code.matchAll(new RegExp(`${s}\\s*\\??\\.\\s*(?:map|forEach|filter|some|every|find|flatMap)\\s*\\(\\s*\\(?\\s*([A-Za-z_$][\\w$]*)`, "g"))) check(m[1], m.index! + m[0].length);
    for (const m of code.matchAll(new RegExp(`${s}\\s*\\[[^\\]]+\\]\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)`, "g"))) if (!STRING_MEMBERS.has(m[1])) bad.add(m[1]);
    for (const m of code.matchAll(new RegExp(`for\\s*\\(\\s*(?:const|let)\\s+([A-Za-z_$][\\w$]*)\\s+of\\s+${s}\\s*\\)`, "g"))) check(m[1], m.index! + m[0].length);
  }
  return [...bad];
}

// ---------------------------------------------------------------------------- contratos entre os arquivos do app

function resolveLocal(files: ReadonlyMap<string, unknown>, from: string, spec: string): string | null {
  if (!spec.startsWith(".")) {
    if (spec.startsWith("@/")) spec = "src/" + spec.slice(2); else return null;
  } else {
    const parts = from.split("/").slice(0, -1);
    for (const seg of spec.split("/")) { if (seg === "." || !seg) continue; if (seg === "..") parts.pop(); else parts.push(seg); }
    spec = parts.join("/");
  }
  for (const c of [spec, ...[".tsx", ".ts", ".jsx", ".js"].map((e) => spec + e), ...[".tsx", ".ts", ".jsx", ".js"].map((e) => `${spec}/index${e}`)]) if (files.has(c)) return c;
  return null;
}

/** Export names of an app file (null = has `export *`, unknown). */
export function exportNames(content: string): Set<string> | null {
  const code = codeOnly(content);
  if (/export\s*\*\s*from/.test(code)) return null;
  const out = new Set<string>();
  for (const m of code.matchAll(/export\s+(?:declare\s+)?(?:async\s+)?(?:const|let|var|function\*?|class|interface|type|enum|abstract\s+class)\s+([A-Za-z_$][\w$]*)/g)) out.add(m[1]);
  for (const m of code.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) for (const p of m[1].split(",")) { const n = p.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop()?.trim(); if (n) out.add(n); }
  for (const m of code.matchAll(/export\s+(?:const|let|var)\s*\{([^}]*)\}\s*=/g)) for (const p of m[1].split(",")) { const n = p.trim().split(":").pop()?.split("=")[0].trim(); if (n) out.add(n); }
  if (/export\s+default\b/.test(code)) out.add("default");
  return out;
}

/** Top-level keys of an object type / literal body ("a: number; b?: string" / "a, b: 1, ...c"). */
function typeKeys(body: string): { keys: Map<string, boolean>; open: boolean; types: Map<string, string> } {
  const keys = new Map<string, boolean>(), types = new Map<string, string>(); let open = false;
  for (const part of splitTop(body.replace(/;/g, ","))) {
    const p = part.trim(); if (!p) continue;
    if (p.startsWith("...") || p.startsWith("[")) { open = true; continue; }
    const m = /^(?:readonly\s+)?["']?([A-Za-z_$][\w$-]*)["']?\s*(\?)?\s*(?:[:(=]|$)/.exec(p);
    if (m) { keys.set(m[1], !m[2] && /:/.test(p) && !/\|\s*undefined\b/.test(p)); const t = /^[^:]*:\s*([\s\S]+)$/.exec(p); if (t && !/^\s*\(/.test(p.slice(m[0].length - 1))) types.set(m[1], t[1].trim()); }
  }
  return { keys, open, types };
}

interface Comp { keys: Map<string, boolean>; open: boolean; types?: Map<string, string> }
/** Components exported by a file → allowed props (when the file states them). */
function componentProps(content: string): Map<string, Comp> {
  const code = codeOnly(content);
  const types = new Map<string, { keys: Map<string, boolean>; open: boolean }>();
  for (const m of code.matchAll(/(?:interface\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+([^{]+))?\s*|type\s+([A-Za-z_$][\w$]*)\s*=\s*)\{/g)) {
    const open = m.index! + m[0].length - 1, end = matchBracket(code, open); if (end < 0) continue;
    const tk = typeKeys(code.slice(open + 1, end - 1));
    if (m[2] && !/^\s*$/.test(m[2])) tk.open = true; // extends something we do not read
    const after = code.slice(end, end + 3);
    if (m[3] && /^\s*[&|]/.test(after)) tk.open = true;
    types.set(m[1] ?? m[3], tk);
  }
  const out = new Map<string, Comp>();
  const params = (name: string, paramsText: string, generic?: string) => {
    const p = paramsText.trim();
    if (generic) { const t = types.get(generic.trim()); if (t) out.set(name, t); return; }
    if (!p) { out.set(name, { keys: new Map(), open: false }); return; }
    const first = splitTop(p)[0] ?? "";
    const ann = /^(\{[\s\S]*\}|[A-Za-z_$][\w$]*)\s*:\s*([\s\S]+)$/.exec(first);
    const typeText = ann ? ann[2].trim() : "";
    if (typeText) {
      if (typeText.startsWith("{")) { const e = matchBracket(typeText, 0); if (e === typeText.length) { out.set(name, typeKeys(typeText.slice(1, -1))); return; } }
      const t = types.get(typeText); if (t) { out.set(name, t); return; }
      return; // type we cannot read (Readonly<…>, imported…)
    }
    if (first.startsWith("{")) { const tk = typeKeys(first.slice(1, first.lastIndexOf("}"))); tk.keys.forEach((_, k) => tk.keys.set(k, false)); out.set(name, tk); }
  };
  for (const m of code.matchAll(/export\s+(?:default\s+)?function\s+([A-Z][\w$]*)\s*(?:<[^>]*>)?\s*\(/g)) {
    const open = m.index! + m[0].length - 1, end = matchBracket(code, open); if (end > 0) params(m[1], code.slice(open + 1, end - 1));
  }
  for (const m of code.matchAll(/export\s+const\s+([A-Z][\w$]*)\s*(?::\s*(?:React\.)?FC\s*<\s*([A-Za-z_$][\w$]*)\s*>)?\s*=\s*(?:React\.)?(?:memo\s*\(\s*)?(?:function\s*\w*\s*)?\(/g)) {
    if (m[2]) { params(m[1], "", m[2]); continue; }
    const open = m.index! + m[0].length - 1, end = matchBracket(code, open); if (end > 0) params(m[1], code.slice(open + 1, end - 1));
  }
  // export default Name; (declared without export)
  const dm = /export\s+default\s+([A-Z][\w$]*)\s*;/.exec(code);
  if (dm && !out.has(dm[1])) {
    const fm = new RegExp(`(?:function\\s+${dm[1]}\\s*\\(|const\\s+${dm[1]}\\s*=\\s*\\()`).exec(code);
    if (fm) { const open = fm.index + fm[0].length - 1, end = matchBracket(code, open); if (end > 0) params(dm[1], code.slice(open + 1, end - 1)); }
  }
  if (dm && out.has(dm[1])) out.set("default", out.get(dm[1])!);
  const df = /export\s+default\s+function\s+([A-Z][\w$]*)/.exec(code); if (df && out.has(df[1])) out.set("default", out.get(df[1])!);
  return out;
}

/** JSX attributes of every `<Name …>` in code. */
function jsxUses(code: string, name: string): Array<{ attrs: string[]; spread: boolean; values: Map<string, string> }> {
  const out: Array<{ attrs: string[]; spread: boolean; values: Map<string, string> }> = [];
  for (const m of code.matchAll(new RegExp(`(?<![\\w$.)\\]])<${reEsc(name)}(?=[\\s/>])`, "g"))) {
    const end = matchBracket(code, m.index!); if (end < 0) continue;
    let inner = code.slice(m.index! + 1 + name.length, end - 1).replace(/\/\s*$/, "");
    let spread = false; const attrs: string[] = [];
    // drop {…} values
    let flat = "";
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === "{") { const e = matchBracket(inner, i); if (e < 0) break; if (/^\{\s*\.\.\./.test(inner.slice(i, e))) spread = true; flat += " {} "; i = e - 1; continue; }
      if (inner[i] === '"' || inner[i] === "'") { const e = skipQuote(inner, i); flat += '""'; i = e < 0 ? inner.length : e; continue; }
      flat += inner[i];
    }
    inner = flat;
    for (const a of inner.matchAll(/(?:^|\s)([A-Za-z_$][\w$:-]*)(?=\s*=|\s|$)/g)) attrs.push(a[1]);
    const values = new Map<string, string>(); // attr={identifier}
    for (const v of code.slice(m.index!, end).matchAll(/(?:^|\s)([A-Za-z_$][\w$-]*)\s*=\s*\{\s*([A-Za-z_$][\w$]*)\s*\}/g)) values.set(v[1], v[2]);
    out.push({ attrs, spread, values });
  }
  return out;
}

/** Keys of the object a hook returns (last top-level `return {…}` in its body), or null when not an object literal. */
function hookReturnKeys(code: string, name: string): Set<string> | null {
  const m = new RegExp(`export\\s+(?:default\\s+)?(?:function\\s+${reEsc(name)}\\s*(?:<[^>]*>)?\\s*\\(|const\\s+${reEsc(name)}\\s*=\\s*(?:<[^>]*>)?\\s*\\()`).exec(code);
  if (!m) return null;
  const pOpen = m.index + m[0].length - 1, pEnd = matchBracket(code, pOpen); if (pEnd < 0) return null;
  const bOpen = code.indexOf("{", pEnd); if (bOpen < 0 || !/^\s*(?::[^{]*)?(?:=>\s*)?$/.test(code.slice(pEnd, bOpen))) return null;
  const bEnd = matchBracket(code, bOpen); if (bEnd < 0) return null;
  const body = code.slice(bOpen + 1, bEnd - 1);
  // only returns at depth 0 of the hook body
  let depth = 0, last: number | null = null;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "{" || c === "(" || c === "[") depth++; else if (c === "}" || c === ")" || c === "]") depth--;
    else if (depth === 0 && body.startsWith("return", i) && !/[\w$]/.test(body[i - 1] ?? " ") && !/[\w$]/.test(body[i + 6] ?? " ")) last = i;
  }
  if (last === null) return null;
  const r = /^return\s*(\{)/.exec(body.slice(last)); if (!r) return null;
  const o = last + r[0].length - 1, e = matchBracket(body, o); if (e < 0) return null;
  const tk = typeKeys(body.slice(o + 1, e - 1));
  return tk.open ? null : new Set(tk.keys.keys());
}

/** `elem` is string or a union of string literals (declared in the target file, or a helper's union type such as InteractAct). */
function stringish(elem: string, targetCode: string): boolean {
  if (elem === "string") return true;
  const local = new RegExp(`type\\s+${reEsc(elem)}\\s*=\\s*([^;]+);`).exec(targetCode);
  if (local) return /^\s*(?:\|\s*)?(?:(["'])[^"']*\1|\s{0,40})(?:\s*\|\s*(?:(["'])[^"']*\2|\s{0,40}))*\s*$/.test(local[1]) && !/[{(<]/.test(local[1]);
  return Object.values(HELPER_API).some((api) => api.shape[elem]?.union);
}
/** The variable is built as an array of object literals in this file (… .map((x) => ({ … }))). */
function objectArrayDef(code: string, ident: string): boolean {
  const m = new RegExp(`(?:const|let|var)\\s+${reEsc(ident)}\\s*(?::[^=]+)?=`).exec(code); if (!m) return false;
  const start = m.index + m[0].length; let depth = 0, i = start;
  for (; i < Math.min(code.length, start + 1500); i++) { // the initializer: up to the first top-level ; or line break between statements
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") depth++; else if (c === ")" || c === "]" || c === "}") { if (--depth < 0) break; }
    else if (depth === 0 && (c === ";" || (c === "\n" && i > start + 1 && /^\s*(?:const|let|var|function|return|export|if)\b/.test(code.slice(i + 1, i + 30))))) break;
  }
  return /\.map\s*\(\s*\(?[^)]*\)?\s*=>\s*\(\s*\{/.test(code.slice(start, i));
}

const JSX_ALWAYS = /^(key|ref|children|className|style|id|data-[\w-]+|aria-[\w-]+)$/;
/** Cross-file contract problems of the app's own files (props, named imports, hook returns). path → problems. */
export function appContractProblems(files: ReadonlyMap<string, { content: string }>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (p: string, m: string) => { const l = (out[p] ??= []); if (!l.includes(m) && l.length < 10) l.push(m); };
  const cache = new Map<string, { exports: Set<string> | null; comps: Map<string, Comp>; code: string }>();
  const info = (p: string) => {
    let x = cache.get(p);
    if (!x) { const c = files.get(p)!.content; x = { exports: exportNames(c), comps: componentProps(c), code: codeOnly(c) }; cache.set(p, x); }
    return x;
  };
  for (const [path, f] of files) {
    if (!/\.(?:tsx?|jsx?)$/.test(path) || HELPER_PATHS[path]) continue;
    const code = codeOnly(f.content);
    for (const st of parseImports(f.content)) {
      const target = resolveLocal(files, path, st.spec);
      if (!target || target === path || HELPER_PATHS[target] || !/\.(?:tsx?|jsx?)$/.test(target)) continue;
      const t = info(target);
      for (const b of st.named) {
        if (t.exports && !t.exports.has(b.imported)) { add(path, `contrato: ${target} não exporta \`${b.imported}\` (exporta: ${[...t.exports].filter((x) => x !== "default").join(", ") || "só default"}).`); continue; }
        checkUse(path, code, b.local, b.imported, target, t);
      }
      if (st.def) checkUse(path, code, st.def, "default", target, t);
    }
  }
  function checkUse(path: string, code: string, local: string, imported: string, target: string, t: { comps: Map<string, Comp>; code: string }) {
    const comp = t.comps.get(imported);
    if (comp && /^[A-Z]/.test(local)) {
      for (const use of jsxUses(code, local)) {
        if (!comp.open) for (const a of use.attrs) if (!JSX_ALWAYS.test(a) && !comp.keys.has(a)) add(path, `contrato: <${local} ${a}=…> mas ${local} (${target}) só aceita as props: ${[...comp.keys.keys()].join(", ") || "nenhuma"}.`);
        if (!use.spread) for (const [k, req] of comp.keys) if (req && k !== "children" && !use.attrs.includes(k)) add(path, `contrato: <${local}> sem a prop obrigatória \`${k}\` de ${target}.`);
        for (const [attr, ident] of use.values) { // fase 10 C (run6): lista de OBJETOS passada numa prop que espera lista de strings (InteractAct[])
          const want = comp.types?.get(attr); if (!want) continue;
          const el = /^(?:readonly\s+)?([A-Za-z_$][\w$]*)\[\]$|^(?:Readonly)?Array<\s*([A-Za-z_$][\w$]*)\s*>$/.exec(want); if (!el) continue;
          const elem = el[1] ?? el[2];
          if (!stringish(elem, t.code)) continue;
          if (objectArrayDef(code, ident)) add(path, `contrato: <${local} ${attr}={${ident}}> — ${local} (${target}) espera ${want} (strings, ex.: "wave"), mas \`${ident}\` é uma lista de objetos (.map(… => ({ … }))). Passe os ids (strings) e calcule rótulo/ícone dentro do componente.`);
        }
      }
    }
    if (/^use[A-Z]/.test(imported === "default" ? local : imported)) {
      const keys = hookReturnKeys(t.code, imported === "default" ? local : imported);
      if (!keys) return;
      for (const m of code.matchAll(new RegExp(`(?:const|let|var)\\s*\\{([^}]*)\\}\\s*=\\s*${reEsc(local)}\\s*\\(`, "g"))) {
        for (const part of m[1].split(",").map((s) => s.trim()).filter(Boolean)) {
          if (part.startsWith("...")) continue;
          const k = part.split(/[:=]/)[0].trim();
          if (k && !keys.has(k)) add(path, `contrato: ${local}() (${target}) devolve { ${[...keys].join(", ")} } — não tem \`${k}\`.`);
        }
      }
    }
  }
  return out;
}

// Fase 10 C (run7): eventos próprios do app entre arquivos gerados em paralelo. App.tsx disparava
// window.dispatchEvent(new CustomEvent("parquinho:act", { detail: id })) e Scene.tsx nunca ouvia → "Passar a bola" não fazia nada.
const DOM_EVENTS = new Set(("abort,animationend,animationiteration,animationstart,beforeunload,blur,canplay,change,click,close,contextmenu,copy,cut,dblclick,devicemotion,deviceorientation,drag,dragend,dragenter,dragleave,dragover,dragstart,drop,ended,error,focus,focusin,focusout,fullscreenchange,gamepadconnected,gamepaddisconnected,hashchange,input,keydown,keypress,keyup,languagechange,load,loadeddata,loadedmetadata,message,mousedown,mouseenter,mouseleave,mousemove,mouseout,mouseover,mouseup,offline,online,orientationchange,pagehide,pageshow,paste,pause,play,playing,pointercancel,pointerdown,pointerenter,pointerleave,pointerlockchange,pointermove,pointerout,pointerover,pointerup,popstate,progress,ratechange,readystatechange,resize,scroll,seeked,seeking,selectionchange,storage,submit,timeupdate,touchcancel,touchend,touchmove,touchstart,transitionend,unload,visibilitychange,volumechange,waiting,wheel").split(","));
const EV_NAME = String.raw`(["'\`])([\w:.\-]{1,60})\1`;
/** Custom events dispatched / listened by one file (names only; standard DOM events ignored). */
export function appEventsOf(content: string): { sent: Set<string>; heard: Set<string> } {
  const sent = new Set<string>(), heard = new Set<string>();
  const src = content.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
  for (const m of src.matchAll(new RegExp(String.raw`new\s+(?:CustomEvent|Event)\s*(?:<[^>]*>)?\s*\(\s*` + EV_NAME, "g"))) sent.add(m[2]);
  for (const m of src.matchAll(new RegExp(String.raw`(?:addEventListener|removeEventListener|useEventListener|on)\s*(?:<[^>]*>)?\s*\(\s*` + EV_NAME, "g"))) heard.add(m[2]);
  for (const m of src.matchAll(new RegExp(String.raw`(?:const|let|var)\s+[A-Z_][A-Z0-9_]*\s*=\s*` + EV_NAME, "g"))) { // const ACT_EVENT = "app:act"
    const name = m[2]; const ident = /(?:const|let|var)\s+([A-Z_][A-Z0-9_]*)/.exec(m[0])![1];
    if (new RegExp(String.raw`new\s+(?:CustomEvent|Event)\s*(?:<[^>]*>)?\s*\(\s*` + ident + String.raw`\b`).test(src)) sent.add(name);
    if (new RegExp(String.raw`(?:addEventListener|useEventListener)\s*\(\s*` + ident + String.raw`\b`).test(src)) heard.add(name);
  }
  const custom = (n: string) => !DOM_EVENTS.has(n);
  return { sent: new Set([...sent].filter(custom)), heard: new Set([...heard].filter(custom)) };
}
/** Custom event sent by one file and heard by no file (or heard and sent by none). path → problems. */
export function appEventProblems(files: ReadonlyMap<string, { content: string }>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (p: string, m: string) => { const l = (out[p] ??= []); if (!l.includes(m) && l.length < 6) l.push(m); };
  const ev = new Map<string, { sent: Set<string>; heard: Set<string> }>();
  for (const [p, f] of files) if (/\.(?:tsx?|jsx?)$/.test(p) && !HELPER_PATHS[p]) ev.set(p, appEventsOf(f.content));
  const heardAll = new Set([...ev.values()].flatMap((e) => [...e.heard]));
  const sentAll = new Set([...ev.values()].flatMap((e) => [...e.sent]));
  const tok = (n: string) => (n.split(/[:.\-_]/).filter(Boolean).pop() ?? n).toLowerCase();
  const hits = (code: string, t: string) => code.match(new RegExp(String.raw`(?:^|[^A-Za-z])${reEsc(t)}(?![a-z])|[a-z]${reEsc(t[0].toUpperCase() + t.slice(1))}(?![a-z])`, "g"))?.length ?? 0;
  for (const [p, e] of ev) {
    const lost = [...e.sent].filter((n) => !heardAll.has(n));
    if (lost.length) {
      // quem deve ouvir: UM componente local que este arquivo importa e que já usa addEventListener (ex.: a cena 3D) —
      // o que mais cita as palavras dos eventos (parquinho:act → onAct/act), empate → o maior arquivo
      const cands = localImportsOf(files, p, files.get(p)!.content).filter((q) => ev.has(q) && /addEventListener\s*\(/.test(files.get(q)!.content));
      const score = (q: string) => { const c = codeOnly(files.get(q)!.content); return lost.reduce((n, name) => n + hits(c, tok(name)), 0) * 1e6 + c.length; };
      const q = cands.sort((a, b) => score(b) - score(a))[0];
      for (const name of lost) {
        if (q) add(q, `contrato: ${p} dispara o evento \`${name}\` (window.dispatchEvent(new CustomEvent("${name}", { detail }))) e nenhum arquivo ouve — ouça com window.addEventListener("${name}", (e) => …(e as CustomEvent).detail) num useEffect (remova no cleanup) e faça a ação acontecer.`);
        else add(p, `contrato: dispara o evento \`${name}\` mas nenhum arquivo do app ouve — passe a ação por props/callback para o componente que a executa (ou garanta um addEventListener("${name}") nele).`);
      }
    }
    for (const name of e.heard) if (!sentAll.has(name) && /[:.-]/.test(name)) add(p, `contrato: ouve o evento \`${name}\` mas nenhum arquivo do app o dispara — confira o nome exato com quem envia (ou receba por props/callback).`);
  }
  return out;
}

// Fase 10 C (run8): App.tsx lia `(apiRef.current as GameApi & { nearBia?: boolean }).nearBia`, campo que GameApi não tem e que a
// cena (outro grupo paralelo) nunca preenchia → perto da Bia nunca ficava true e as ações não apareciam. O cast escondia do tsc.
function interfaceBody(code: string, name: string): string | null {
  const m = new RegExp(String.raw`(?:interface\s+${reEsc(name)}\b[^{]*|type\s+${reEsc(name)}\s*=\s*)\{`).exec(code);
  if (!m) return null; const open = m.index + m[0].length - 1, close = matchBracket(code, open);
  return close > open ? code.slice(open + 1, close) : null;
}
/** Fields read through `as X & { extra }` that X lacks and no other file fills → ask the file that implements X to add them. */
export function appCastFieldProblems(files: ReadonlyMap<string, { content: string }>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (p: string, m: string) => { const l = (out[p] ??= []); if (!l.includes(m) && l.length < 6) l.push(m); };
  const app = [...files].filter(([p]) => /\.(?:tsx?|jsx?)$/.test(p) && !HELPER_PATHS[p]);
  const codes = new Map(app.map(([p, f]) => [p, codeOnly(f.content)]));
  for (const [path, f] of app) {
    const code = codes.get(path)!;
    for (const m of code.matchAll(/\bas\s*\(?\s*([A-Z][\w$]*)\s*&\s*\{([^{}]*)\}/g)) {
      const X = m[1];
      // onde X está declarado: no próprio arquivo ou num arquivo local importado
      let declIn: string | null = interfaceBody(code, X) !== null ? path : null;
      if (!declIn) for (const st of parseImports(f.content)) {
        if (!st.named.some((b) => b.local === X)) continue;
        const t = resolveLocal(files, path, st.spec); if (t && codes.has(t) && interfaceBody(codes.get(t)!, X) !== null) declIn = t;
      }
      if (!declIn) continue;
      const tk = typeKeys(interfaceBody(codes.get(declIn)!, X)!); if (tk.open) continue;
      const extra = [...typeKeys(m[2]).keys.keys()].filter((k) => !tk.keys.has(k));
      if (!extra.length) continue;
      const own = [...tk.keys.keys()];
      const fills = (c: string, k: string) => new RegExp(String.raw`(?:\bget\s+${reEsc(k)}\s*\(|[{,]\s*${reEsc(k)}\s*:|\.${reEsc(k)}\s*=[^=])`).test(c);
      const missing = extra.filter((k) => ![...codes].some(([q, c]) => q !== path && fills(c, k)));
      if (!missing.length) continue;
      // quem implementa X: outro arquivo cujo código tem todas as chaves de X como `chave(` / `chave:` (o objeto da API)
      const impl = [...codes].filter(([q, c]) => q !== path && q !== declIn && own.length > 0 && own.every((k) => new RegExp(String.raw`\b${reEsc(k)}\s*[:(]`).test(c))).sort((a, b) => b[1].length - a[1].length)[0]?.[0];
      const list = missing.map((k) => `\`${k}\``).join(", ");
      if (impl) add(impl, `contrato: ${path} lê ${list} do objeto ${X} (via \`as ${X} & { … }\`), mas ${X} (${declIn}) só tem ${own.join(", ")} e este arquivo, que monta o ${X}, não preenche ${list}. Acrescente ao objeto (ex.: \`get ${missing[0]}() { return valorAtual; }\`) com o valor de verdade, sem mudar o resto.`);
      else add(path, `contrato: lê ${list} de ${X} (via \`as ${X} & { … }\`), mas ${X} (${declIn}) só tem ${own.join(", ")} e nenhum arquivo preenche ${list}. Use só o que ${X} tem (ou receba o valor por props/callback).`);
    }
  }
  return out;
}

/** Everything the post-build check finds: helper calls + app contracts. path → problems. */
export function contractProblems(files: ReadonlyMap<string, { content: string }>): Record<string, string[]> {
  const out = appContractProblems(files);
  for (const [p, list] of Object.entries(appEventProblems(files))) (out[p] ??= []).push(...list); // fase 10 C (run7): eventos entre arquivos
  for (const [p, list] of Object.entries(appCastFieldProblems(files))) (out[p] ??= []).push(...list); // fase 10 C (run8): campo lido por cast que ninguém preenche
  for (const [p, f] of files) { const h = helperCallProblems(p, f.content); if (h.length) (out[p] ??= []).push(...h); }
  return out;
}

/** Helpers a file imports (runtime names) — the repair round gets their exact API. */
export function helpersImportedBy(content: string): string[] {
  return [...new Set(parseImports(content).map((s) => helperOfSpec(s.spec)).filter((x): x is string => !!x))];
}
/** Local app files a file imports (resolved paths). */
export function localImportsOf(files: ReadonlyMap<string, unknown>, path: string, content: string): string[] {
  return [...new Set(parseImports(content).map((s) => resolveLocal(files, path, s.spec)).filter((x): x is string => !!x && !HELPER_PATHS[x]))];
}

/**
 * Deterministic repair (no engine call): a helper export called without import gets imported — into the file's existing
 * import from that helper when there is one, else a new import line after the last import. Returns "path: name" fixes.
 */
export function fixHelperMissingImports(files: Map<string, { content: string; reason?: string }>, allowed: (helperPath: string) => boolean = () => true): string[] {
  const fixes: string[] = [];
  for (const [path, f] of files) {
    const missing = helperMissingImports(path, f.content);
    if (!missing.length) continue;
    let content = f.content;
    for (const msg of missing) {
      const m = /usa `([\w$]+)` de lib\/(\w+) sem importar/.exec(msg); if (!m) continue;
      const [, name, helper] = m;
      if (!allowed(`src/lib/${helper}.ts`)) continue; // helper not in this app (flag off): the problem goes to the repair round instead
      const st = parseImports(content).find((s) => helperOfSpec(s.spec) === helper && !s.typeOnly && s.named.length > 0);
      const re = st ? new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*(["'])${reEsc(st.spec)}\\2`) : null;
      const hit = re ? re.exec(content) : null;
      if (hit) content = content.slice(0, hit.index) + `import {${hit[1].replace(/\s*,?\s*$/, "")}, ${name} } from ${hit[2]}${st!.spec}${hit[2]}` + content.slice(hit.index + hit[0].length);
      else {
        const line = `import { ${name} } from "${helperSpecFrom(path, helper)}";\n`;
        const all = [...content.matchAll(/^import[\s\S]*?from\s*["'][^"']+["'];?[^\n]*\n/gm)];
        const at = all.length ? all[all.length - 1].index! + all[all.length - 1][0].length : 0;
        content = content.slice(0, at) + line + content.slice(at);
      }
      fixes.push(`${path}: ${name}`);
    }
    files.set(path, { ...f, content });
  }
  return fixes;
}
