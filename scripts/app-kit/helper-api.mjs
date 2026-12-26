// Vertal Dev · VIBE_GAME_KIT fase 10 C (2026-12-11): exact API of every Vertal helper injected into generated apps.
// Live test "Parquinho da Bia": the fast build's parallel groups only got a prose description of the helpers and guessed
// (new CatchGame() with no friend, g.state.passes, actionsFor() items as {id,label}, colliders.solids()). This script runs
// the TypeScript compiler over the helper runtimes and writes, per helper:
//   dts    a compact .d.ts (exported signatures and types, no bodies) that every fast-build group gets in its prompt
//   shape  exports with kind, parameter counts and class members — what the post-build check validates calls against
// Called by build-runtimes.mjs (same --check in CI). Output: supabase/functions/_shared/vibeAppKit/helperApi.generated.ts
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
export const API_OUT = path.join(root, "supabase/functions/_shared/vibeAppKit/helperApi.generated.ts");

/** vertalCollision.ts as the edge function writes it (engine geometry + the app part of collision3d.ts). */
export function collisionSource() {
  const engine = fs.readFileSync(path.join(root, "templates/vibe-game-3d/src/engine/collision.ts"), "utf8");
  const host = fs.readFileSync(path.join(root, "supabase/functions/_shared/vibeAppKit/collision3d.ts"), "utf8");
  const m = /const APP_PART = `([\s\S]*?)(?<!\\)`;\n/.exec(host);
  if (!m) throw new Error("APP_PART not found in collision3d.ts");
  const appPart = m[1].replace(/\\`/g, "`").replace(/\\\$/g, "$");
  return engine.replace(/^\/\/ Vertal Game Kit 3D[^\n]*\n/, "") + appPart;
}

/** name → source of every helper runtime (templates/vertal-app-kit/*.ts + vertalCollision). */
export function helperSources() {
  const dir = path.join(root, "templates/vertal-app-kit");
  const out = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".ts")).sort()) out[f.replace(/\.ts$/, "")] = fs.readFileSync(path.join(dir, f), "utf8");
  out.vertalCollision = collisionSource();
  return out;
}

const VIRTUAL = (name) => path.join(root, "__helper_api__", `${name}.ts`);

function compile(sources) {
  const files = Object.fromEntries(Object.entries(sources).map(([n, c]) => [VIRTUAL(n), c]));
  const options = {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2020.d.ts", "lib.dom.d.ts"], declaration: true, emitDeclarationOnly: true, removeComments: true,
    skipLibCheck: true, strict: false, noEmitOnError: false, types: [], baseUrl: root,
  };
  const host = ts.createCompilerHost(options, true);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (f, lv, onErr, create) => (files[f] !== undefined ? ts.createSourceFile(f, files[f], lv, true) : getSourceFile(f, lv, onErr, create));
  const fileExists = host.fileExists.bind(host);
  host.fileExists = (f) => files[f] !== undefined || fileExists(f);
  const readFile = host.readFile.bind(host);
  host.readFile = (f) => files[f] ?? readFile(f);
  host.getCurrentDirectory = () => root;
  const dirExists = host.directoryExists?.bind(host);
  host.directoryExists = (d) => d === path.join(root, "__helper_api__") || (dirExists ? dirExists(d) : true);
  const dts = {};
  host.writeFile = (f, text) => { const n = path.basename(f).replace(/\.d\.ts$/, ""); dts[n] = text; };
  const program = ts.createProgram(Object.keys(files), options, host);
  program.emit(undefined, undefined, undefined, true);
  return { program, dts };
}

/** Compact .d.ts: no blank lines, no `export {}`, private members dropped, long literal types trimmed. */
function compact(text) {
  return text.split("\n")
    .filter((l) => l.trim() && l.trim() !== "export {};" && !/^\s*private\b/.test(l) && !/^\s*import\s/.test(l) && !/^\s*#private;/.test(l))
    .map((l) => l.replace(/^ {4}/, "  ").replace(/\bdeclare\s+/g, "").replace(/^(export const \w+) = (["'`]).{60,}\2;$/, "$1: string;"))
    .join("\n").trim();
}

function paramRange(sig) {
  let min = 0, max = 0, rest = false;
  for (const p of sig.parameters) {
    const d = p.valueDeclaration;
    if (d && ts.isParameter(d) && d.dotDotDotToken) { rest = true; continue; }
    max++;
    if (!(d && ts.isParameter(d) && (d.questionToken || d.initializer))) min = max;
  }
  return { min, max: rest ? -1 : max };
}
/** Fase 10 C (run10): string-literal union a method returns ("throw" | "caught" | …) → the call check flags comparisons with other strings. */
function literalReturns(checker, sigs) {
  if (!sigs.length) return {};
  const t = sigs[0].getReturnType();
  const parts = t.isUnion() ? t.types : [t];
  const lits = parts.filter((x) => x.isStringLiteral()).map((x) => x.value);
  const others = parts.filter((x) => !x.isStringLiteral() && !(x.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)));
  return lits.length && !others.length ? { returnsOneOf: lits } : {};
}
function rangeOf(sigs) {
  if (!sigs.length) return { min: 0, max: -1 };
  const rs = sigs.map(paramRange);
  return { min: Math.min(...rs.map((r) => r.min)), max: rs.some((r) => r.max === -1) ? -1 : Math.max(...rs.map((r) => r.max)) };
}

function shapeOf(program, name) {
  const checker = program.getTypeChecker();
  const sf = program.getSourceFile(VIRTUAL(name));
  const mod = checker.getSymbolAtLocation(sf);
  const out = {};
  for (const sym0 of checker.getExportsOfModule(mod)) {
    const sym = sym0.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym0) : sym0;
    const n = sym0.getName();
    if (sym.flags & ts.SymbolFlags.Class) {
      const decl = sym.valueDeclaration;
      const ctorType = checker.getTypeOfSymbolAtLocation(sym, decl);
      const ctor = rangeOf(ctorType.getConstructSignatures());
      const inst = checker.getDeclaredTypeOfSymbol(sym);
      const members = {};
      for (const m of checker.getPropertiesOfType(inst)) {
        const md = m.valueDeclaration ?? m.declarations?.[0];
        const mods = md && ts.canHaveModifiers(md) ? ts.getModifiers(md) ?? [] : [];
        if (mods.some((x) => x.kind === ts.SyntaxKind.PrivateKeyword)) continue;
        const isMethod = !!(m.flags & ts.SymbolFlags.Method);
        const t = checker.getTypeOfSymbolAtLocation(m, decl);
        const callable = t.getCallSignatures().length > 0;
        members[m.getName()] = isMethod || callable ? { call: true, ...rangeOf(t.getCallSignatures()), ...literalReturns(checker, t.getCallSignatures()) } : { call: false, type: checker.typeToString(t).slice(0, 80) };
      }
      out[n] = { kind: "class", ...ctor, members };
    } else if (sym.flags & ts.SymbolFlags.Function) {
      const t = checker.getTypeOfSymbolAtLocation(sym, sym.valueDeclaration);
      const sigs = t.getCallSignatures();
      out[n] = { kind: "function", ...rangeOf(sigs), returns: checker.typeToString(sigs[0].getReturnType()).slice(0, 120) };
    } else if (sym.flags & ts.SymbolFlags.Variable) {
      const t = checker.getTypeOfSymbolAtLocation(sym, sym.valueDeclaration);
      const sigs = t.getCallSignatures();
      out[n] = sigs.length ? { kind: "function", ...rangeOf(sigs), returns: checker.typeToString(sigs[0].getReturnType()).slice(0, 120) } : { kind: "const" };
    } else if (sym.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias)) {
      const t = checker.getDeclaredTypeOfSymbol(sym);
      const lit = (x) => !!(x.flags & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral | ts.TypeFlags.BooleanLiteral | ts.TypeFlags.String | ts.TypeFlags.Number));
      if (lit(t) || (t.isUnion() && t.types.every(lit))) { out[n] = { kind: "type", union: true }; continue; }
      const props = t.flags & ts.TypeFlags.Object ? t.getProperties().map((p) => p.getName()) : [];
      out[n] = { kind: "type", ...(props.length ? { props } : {}) };
    }
  }
  return out;
}

export function renderApi() {
  const sources = helperSources();
  const { program, dts } = compile(sources);
  const api = {};
  for (const name of Object.keys(sources).sort()) {
    if (!dts[name]) throw new Error(`no declarations for ${name}`);
    api[name] = { dts: compact(dts[name]), shape: shapeOf(program, name) };
  }
  return `// GENERATED by scripts/app-kit/helper-api.mjs (via build-runtimes.mjs) from the helper runtimes — do not edit by hand.\n` +
    `// Exact exported API of each Vertal helper written into apps (src/lib/<name>.ts): .d.ts text for prompts + shapes for the call check.\n` +
    `export interface HelperMember { call: boolean; min?: number; max?: number; type?: string; returnsOneOf?: string[] }\n` +
    `export interface HelperExport { kind: "class" | "function" | "const" | "type"; min?: number; max?: number; returns?: string; members?: Record<string, HelperMember>; props?: string[]; union?: boolean }\n` +
    `export const HELPER_API: Readonly<Record<string, { dts: string; shape: Record<string, HelperExport> }>> = ${JSON.stringify(api)};\n`;
}

/** Type-check snippets (name → code importing "./vertalX") against the real helper runtimes. Returns error texts. */
export function typecheckSnippets(snippets) {
  const sources = helperSources();
  const all = { ...sources, ...Object.fromEntries(Object.entries(snippets).map(([n, c]) => [`__example_${n}`, c])) };
  const { program } = compile(all);
  const errs = [];
  for (const n of Object.keys(snippets)) {
    const sf = program.getSourceFile(VIRTUAL(`__example_${n}`));
    for (const d of [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf)]) errs.push(`${n}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`);
  }
  return errs;
}
