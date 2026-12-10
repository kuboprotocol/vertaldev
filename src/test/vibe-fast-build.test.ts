// @vitest-environment node
// Vibe Code rápido (VERTAL_VIBE_FAST) — regressões da medição ao vivo de 30/11/2026:
// "cria um app de lista de tarefas com IA" pelo Vertal Chat levou 277,7 s (3 chamadas cortadas no teto de
// 18.000 tokens pelo modelo de raciocínio) e entregou só configs + main.tsx, sem src/App.tsx.
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import {
  collectGroupFiles, FAST_GROUP_BUDGET, FAST_MAX_FILES, fastBuildUsable, fastGroupInstruction, fastPlanInstruction,
  fastRepairInstruction, fastStepDetail, groupFastFiles, isFastBuildCandidate, loadVibeFastConfig, parseFastPlan,
  runVibeFastBuild, unresolvedImports, fastDelimiterProblem, fastLint, fastStubFile, importedBindings, rewriteImportSpec, sameImportTarget, FAST_IMPORT_ROUNDS, FAST_MAX_STUBS, fastStubNotice, VIBE_FAST_MARKER, VIBE_FAST_OWNER_IDS, vibeFastAllowed, vibeFastGatewayRoute, vibeFastScrubStep, type FastFile,
} from '../../supabase/functions/_shared/vibeFastBuild';
import { lintGeneratedFile } from '../../supabase/functions/_shared/vibeAgentCore';
import { checkEngine, VIBE_FAST_FLAGGED, VIBE_FAST_LINE } from '../../scripts/vertal-code-ai/engine-guard.mjs';
import { parseAgentTurn } from '../../supabase/functions/_shared/vibeAgentCore';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const OWNER = VIBE_FAST_OWNER_IDS[0];
const OTHER = '11111111-2222-3333-4444-555555555555';
const TODO_ASK = 'cria um app de lista de tarefas com IA';

const TODO_PLAN = JSON.stringify({
  thought: 'App de tarefas com IA', summary: 'Criei o app de tarefas com sugestões da Vertal AI.', title: 'Lista de tarefas',
  contract: 'type Task = { id: string; title: string; done: boolean }',
  files: [
    { path: 'package.json', purpose: 'deps', size: 's' },
    { path: 'index.html', purpose: 'html', size: 's' },
    { path: 'vite.config.ts', purpose: 'vite', size: 's' },
    { path: 'tsconfig.json', purpose: 'ts', size: 's' },
    { path: 'tailwind.config.js', purpose: 'tema', size: 's' },
    { path: 'postcss.config.js', purpose: 'postcss', size: 's' },
    { path: 'src/main.tsx', purpose: 'boot', size: 's' },
    { path: 'src/App.tsx', purpose: 'tela principal', size: 'l' },
    { path: 'src/components/TaskList.tsx', purpose: 'lista', size: 'm' },
    { path: 'src/components/AiSuggest.tsx', purpose: 'IA', size: 'm' },
    { path: 'src/lib/tasks.ts', purpose: 'storage', size: 's' },
    { path: 'src/index.css', purpose: 'css', size: 's' },
    { path: 'src/lib/vertalAi.ts', purpose: 'gerado pelo Vertal', size: 's' },
  ],
  requirements: [], memories: [],
});

describe('VERTAL_VIBE_FAST flag', () => {
  it('is off for everyone without the flag (vibe-code-agent unchanged)', () => {
    const cfg = loadVibeFastConfig({});
    expect(cfg.enabled).toBe(false);
    expect(vibeFastAllowed(cfg, OWNER)).toBe(false);
  });
  it('reads the flag from inside VERTAL_GPU_CONFIG (no new standalone secret) and defaults to the owner only', () => {
    const cfg = loadVibeFastConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FAST_ENABLED: 'true', OTHER_KEY: 'x' }) });
    expect(cfg.enabled).toBe(true);
    expect(vibeFastAllowed(cfg, OWNER)).toBe(true);
    expect(vibeFastAllowed(cfg, OTHER)).toBe(false);
    expect(cfg.model).toBe('deepseek-chat');
    expect(cfg.concurrency).toBe(5);
  });
  it('"*" opens it for all users; a standalone secret wins over the JSON', () => {
    const all = loadVibeFastConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FAST_ENABLED: 'true', VERTAL_VIBE_FAST_USER_IDS: '*' }) });
    expect(vibeFastAllowed(all, OTHER)).toBe(true);
    const off = loadVibeFastConfig({ VERTAL_VIBE_FAST_ENABLED: 'false', VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FAST_ENABLED: 'true' }) });
    expect(off.enabled).toBe(false);
  });
});

describe('fast path scope', () => {
  it('runs only for a brand-new app (empty project, no chat seed)', () => {
    expect(isFastBuildCandidate({ treeLength: 0, hasChatSeed: false, prompt: TODO_ASK })).toBe(true);
    expect(isFastBuildCandidate({ treeLength: 3, hasChatSeed: false, prompt: TODO_ASK })).toBe(false);
    expect(isFastBuildCandidate({ treeLength: 0, hasChatSeed: true, prompt: TODO_ASK })).toBe(false);
    expect(isFastBuildCandidate({ treeLength: 0, hasChatSeed: false, prompt: 'o que é useEffect?' })).toBe(false);
  });
});

describe('plan', () => {
  it('drops the files Vertal generates itself (Vertal AI helper) and keeps App.tsx', () => {
    const plan = parseFastPlan(TODO_PLAN, (p) => p === 'src/lib/vertalAi.ts')!;
    expect(plan.files.map((f) => f.path)).toContain('src/App.tsx');
    expect(plan.files.map((f) => f.path)).not.toContain('src/lib/vertalAi.ts');
    expect(plan.summary).toMatch(/tarefas/);
  });
  it('rejects a truncated plan instead of building from half of it', () => {
    expect(parseFastPlan(TODO_PLAN.slice(0, 300))).toBeNull();
  });
  it('rejects unsafe paths and caps the file count', () => {
    const many = { summary: 's', files: [{ path: '../etc/passwd' }, { path: '/abs.ts' }, ...Array.from({ length: 30 }, (_, i) => ({ path: `src/f${i}.ts` }))] };
    const plan = parseFastPlan(JSON.stringify(many))!;
    expect(plan.files.length).toBe(FAST_MAX_FILES);
    expect(plan.files.every((f) => !f.path.includes('..') && !f.path.startsWith('/'))).toBe(true);
  });
  it('the plan prompt asks for a shared contract and lists the excluded paths', () => {
    const p = fastPlanInstruction(['src/lib/vertalAi.ts']);
    expect(p).toContain(VIBE_FAST_MARKER);
    expect(p).toContain('contract');
    expect(p).toContain('src/lib/vertalAi.ts');
  });
});

describe('groups (no single response can hit the output cap again)', () => {
  it('splits the to-do app into several small parallel groups, configs together', () => {
    const plan = parseFastPlan(TODO_PLAN, (p) => p === 'src/lib/vertalAi.ts')!;
    const groups = groupFastFiles(plan.files);
    expect(groups.length).toBeGreaterThanOrEqual(3);
    expect(groups.flat().map((f) => f.path).sort()).toEqual(plan.files.map((f) => f.path).sort());
    const boot = groups.find((g) => g.some((f) => f.path === 'package.json'))!;
    expect(boot.map((f) => f.path)).toContain('src/main.tsx');
    const w = { s: 1, m: 2, l: 4 } as const;
    for (const g of groups.filter((g) => g !== boot)) {
      if (g.length > 1) expect(g.reduce((n, f) => n + w[f.size], 0)).toBeLessThanOrEqual(FAST_GROUP_BUDGET);
    }
    expect(groups.find((g) => g.some((f) => f.path === 'src/App.tsx'))!.length).toBe(1);
  });
  it('each group prompt names only its files and carries the contract', () => {
    const plan = parseFastPlan(TODO_PLAN)!;
    const g: FastFile[] = [plan.files.find((f) => f.path === 'src/App.tsx')!];
    const p = fastGroupInstruction(plan, g);
    expect(p).toContain('- src/App.tsx');
    expect(p).not.toContain('- src/main.tsx');
    expect(p).toContain('type Task');
  });
});

describe('collecting a group response', () => {
  it('a cut response keeps the complete files and reports the cut one as missing (retry only that file)', () => {
    const raw = '{"thought":"ok","actions":[{"type":"edit_file","path":"src/lib/tasks.ts","content":"export const k = 1;\\n"},{"type":"edit_file","path":"src/App.tsx","content":"import React from \'react\';\\nexport default function App(){ return <div>';
    const turn = parseAgentTurn(raw);
    const got = collectGroupFiles(turn.actions, ['src/lib/tasks.ts', 'src/App.tsx']);
    expect(got.files.map((f) => f.path)).toEqual(['src/lib/tasks.ts']);
    expect(got.missing).toEqual(['src/App.tsx']);
  });
  it('ignores files the group did not ask for', () => {
    const got = collectGroupFiles([{ type: 'edit_file', path: 'src/Other.tsx', content: 'x' }, { type: 'edit_file', path: './src/a.ts', content: 'a' }], ['src/a.ts']);
    expect(got.files.map((f) => f.path)).toEqual(['src/a.ts']);
    expect(got.missing).toEqual([]);
  });
  it('falls back to the old loop when half or more of the planned files are missing', () => {
    expect(fastBuildUsable(12, 12)).toBe(true);
    expect(fastBuildUsable(12, 6)).toBe(true);
    expect(fastBuildUsable(12, 5)).toBe(false);
    expect(fastBuildUsable(0, 0)).toBe(false);
  });
});

describe('white label', () => {
  it('step details never name the engine', () => {
    const d = fastStepDetail(12345, 3);
    expect(d).toBe('Motor Vertal · 3 arquivo(s) · 12.3 s');
    expect(d).not.toMatch(/deepseek|gpt|claude|gemini|llama|qwen|cerebras/i);
    expect(fastRepairInstruction('src/App.tsx', ['sintaxe'], 'x')).not.toMatch(/deepseek/i);
  });
  it('scrubs the engine name the live build showed ("Modelo escolhido: DeepSeek Reasoner")', () => {
    const est = vibeFastScrubStep({ kind: 'estimate', title: 'Modelo escolhido: DeepSeek Reasoner · 1 crédito(s)', detail: 'Escolhi DeepSeek Reasoner porque é a melhor qualidade', estimatedCost: 1 });
    expect(est.title).toBe('Estimativa: 1 crédito(s)');
    expect(est.detail).toBeUndefined();
    const th = vibeFastScrubStep({ kind: 'thinking', title: 'Análise concluída', detail: 'deepseek-reasoner · deepseek-reasoner (flash) · ~$0.0432' });
    expect(th.detail).toBe('Motor Vertal');
    const sw = vibeFastScrubStep({ kind: 'estimate', title: 'Troquei de modelo: DeepSeek Reasoner não respondeu, segui com deepseek-chat' });
    expect(JSON.stringify(sw)).not.toMatch(/deepseek/i);
    const plain = { kind: 'thinking', title: 'Gerado src/App.tsx', detail: 'Motor Vertal · 1 arquivo(s) · 9.0 s' };
    expect(vibeFastScrubStep({ ...plain })).toEqual(plain);
  });
  it('gateway route: non-reasoning engine first, routed models as backup', () => {
    const cfg = loadVibeFastConfig({ VERTAL_VIBE_FAST_ENABLED: 'true' });
    const routed = [{ name: 'deepseek-reasoner', url: 'https://api.deepseek.com/chat/completions', key: 'k', model: 'deepseek-reasoner' }];
    const r = vibeFastGatewayRoute(cfg, 'k', routed) as { providers: Array<{ model: string }> };
    expect(r.providers.map((p) => p.model)).toEqual(['deepseek-chat', 'deepseek-reasoner']);
    expect(vibeFastGatewayRoute(cfg, undefined, undefined)).toEqual({ deepseekOnly: true });
  });
});

// Motor falso: responde conforme a instrução (plano ou grupo), com atraso fixo, para medir paralelismo.
function fakeEngine(opts: { cutOnce?: string; delayMs?: number; planRaw?: string; planRetryRaw?: string; failGroups?: boolean; appImports?: string[]; importReply?: (path: string, n: number) => Array<{ path: string; content: string }>; appBody?: string; extraPlanFiles?: Array<{ path: string; content: string }> } = {}) {
  const importCalls: Record<string, number> = {};
  const seen: string[] = [];
  let cut = opts.cutOnce;
  let inFlight = 0;
  let maxInFlight = 0;
  const call = async (extra: Array<{ role: string; content: string }>) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, opts.delayMs ?? 5));
    inFlight--;
    const last = extra[extra.length - 1].content;
    seen.push(last.split('\n')[0]);
    if (/só o plano/.test(last)) return { content: opts.planRaw ?? TODO_PLAN };
    if (/O plano veio cortado/.test(last)) return { content: opts.planRetryRaw ?? opts.planRaw ?? TODO_PLAN };
    const missing = /importa (\S+), que ainda não existe/.exec(last);
    if (missing) {
      const n = (importCalls[missing[1]] = (importCalls[missing[1]] ?? 0) + 1);
      const files = opts.importReply ? opts.importReply(missing[1], n) : [{ path: missing[1], content: 'export default function X(){ return null; }\n' }];
      return { content: JSON.stringify({ thought: 'ok', actions: files.map((f) => ({ type: 'edit_file', path: f.path, reason: 'importado', content: f.content })), final: true }) };
    }
    if (opts.failGroups) throw new Error('gateway down');
    const paths = [...last.matchAll(/^- ([^:\s]+):/gm)].map((m) => m[1]);
    const body = (p: string) => p.endsWith('.json') ? '{"name":"app"}\n'
      : p === 'src/App.tsx' && opts.appBody ? opts.appBody
      : p === 'src/App.tsx' && opts.appImports ? `${opts.appImports.map((m, i) => `import C${i} from '${m}';`).join('\n')}\nexport const ok = 1;\n`
      : opts.extraPlanFiles?.find((f) => f.path === p)?.content ?? `export const ok = ${JSON.stringify(p)};\n`;
    const actions = paths.map((p) => ({ type: 'edit_file', path: p, reason: 'novo', content: body(p) }));
    let raw = JSON.stringify({ thought: 'ok', actions, final: true });
    if (cut && paths.includes(cut)) {
      raw = raw.slice(0, raw.indexOf(`"path":"${cut}"`) + 40); // resposta cortada no meio do arquivo
      cut = undefined;
    }
    return { content: raw };
  };
  return { call, seen, importCalls, get maxInFlight() { return maxInFlight; } };
}
const baseDeps = (call: any, logs: string[] = []) => ({
  log: (m: string) => { logs.push(m); }, call, send: () => {}, lint: lintGeneratedFile, isExcluded: (p: string) => p === 'src/lib/vertalAi.ts', excluded: ['src/lib/vertalAi.ts'], concurrency: 5,
});

describe('runVibeFastBuild (orchestration)', () => {
  it('builds the whole to-do app, App.tsx included, with groups in parallel', async () => {
    const eng = fakeEngine({ delayMs: 20 });
    const res = await runVibeFastBuild(baseDeps(eng.call));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect([...res.files.keys()]).toContain('src/App.tsx');
    expect(res.files.size).toBe(12);
    expect(res.files.has('src/lib/vertalAi.ts')).toBe(false);
    expect(eng.maxInFlight).toBeGreaterThan(1);
    expect(res.finalTurn.final).toBe(true);
    expect(res.finalTurn.summary).toMatch(/tarefas/);
  });
  it('a group cut at the output cap retries ONLY the missing file, never the whole app (was: 3 full re-generations)', async () => {
    const eng = fakeEngine({ cutOnce: 'src/App.tsx' });
    const res = await runVibeFastBuild(baseDeps(eng.call));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.has('src/App.tsx')).toBe(true);
    const groupsCalls = eng.seen.filter((l) => /gere SÓ/.test(l)).length;
    const groups = groupFastFiles(parseFastPlan(TODO_PLAN, (p) => p === 'src/lib/vertalAi.ts')!.files).length;
    expect(groupsCalls).toBe(groups + 1);
    expect(eng.seen.filter((l) => /SÓ o plano/.test(l)).length).toBe(1);
  });
  it('falls back (ok:false) when the plan is unusable or the engine is down — the old loop then runs', async () => {
    const bad = await runVibeFastBuild(baseDeps(fakeEngine({ planRaw: '{"thought":"x", "files": [' }).call));
    expect(bad.ok).toBe(false);
    const down = await runVibeFastBuild(baseDeps(fakeEngine({ failGroups: true }).call));
    expect(down.ok).toBe(false);
    const q = await runVibeFastBuild(baseDeps(fakeEngine({ planRaw: JSON.stringify({ question: 'Qual o nome?', files: [] }) }).call));
    expect(q.ok).toBe(false);
  });
  it('"Parar" (abort) propagates instead of silently falling back', async () => {
    const deps = { ...baseDeps(fakeEngine().call), abort: () => { throw new Error('aborted_by_user'); } };
    await expect(runVibeFastBuild(deps)).rejects.toThrow('aborted_by_user');
  });
  it('repairs only the file the self-review flagged', async () => {
    const eng = fakeEngine();
    let flagged = true;
    const lint = (p: string, c: string) => (p === 'src/App.tsx' && flagged && c.includes('ok') ? ((flagged = false), ['sintaxe: teste']) : []);
    const res = await runVibeFastBuild({ ...baseDeps(eng.call), lint });
    expect(res.ok && res.repaired).toBe(true);
    expect(eng.seen.filter((l) => /auto-revisão achou problemas em src\/App\.tsx/.test(l)).length).toBe(1);
  });
});

describe('live retest 30/11 regressions', () => {
  it('run 1: plan cut at its token cap gets ONE shorter retry instead of the 5-minute fallback', async () => {
    const eng = fakeEngine({ planRaw: TODO_PLAN.slice(0, 600), planRetryRaw: TODO_PLAN });
    const res = await runVibeFastBuild(baseDeps(eng.call));
    expect(res.ok).toBe(true);
    expect(eng.seen.filter((l) => /O plano veio cortado/.test(l)).length).toBe(1);
  });
  it('run 2: App.tsx importing components outside the plan gets those files generated (project compiles)', async () => {
    const eng = fakeEngine({ appImports: ['./components/AiPrompt', './components/TaskList', './lib/vertalAi', './index.css', 'react'] });
    const res = await runVibeFastBuild(baseDeps(eng.call));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.has('src/components/AiPrompt.tsx')).toBe(true);
    expect(res.files.has('src/lib/vertalAi.ts')).toBe(false); // gerado pelo conector, não pelo modelo
    expect(unresolvedImports(res.files, (p) => p === 'src/lib/vertalAi.ts')).toEqual([]);
  });
  it('unresolvedImports: relative, @/ alias, index files, css; ignores packages and assets', () => {
    const files = new Map([
      ['src/App.tsx', { content: "import a from './components/A';\nimport b from '@/lib/b';\nimport c from './ui';\nimport './styles.css';\nimport logo from './logo.svg';\nimport x from 'react';\nconst L = () => import('./pages/Lazy');" }],
      ['src/ui/index.tsx', { content: 'export default 1' }],
      ['src/lib/b.ts', { content: 'export default 1' }],
    ]);
    const got = unresolvedImports(files, () => false).map((d) => d.path).sort();
    expect(got).toEqual(['src/components/A.tsx', 'src/pages/Lazy.tsx', 'src/styles.css']);
  });
});

// Re-teste ao vivo 30/11 (2): App.tsx importava ./components/AiPanel, a rodada de imports chamou o motor,
// mas a resposta veio com outro caminho e era descartada → o app não compilava.
describe('missing imports: AiPanel regression (live 30/11)', () => {
  const AI_APP = "import AiPanel from './components/AiPanel';\nimport { TaskList } from './components/TaskList';\nexport default function App(){ return <AiPanel><TaskList /></AiPanel>; }\n";
  const PANEL = "export default function AiPanel(props: any){ return <section>{props.children}</section>; }\n";
  const run = async (importReply: (p: string, n: number) => Array<{ path: string; content: string }>, logs: string[] = []) => {
    const eng = fakeEngine({ appBody: AI_APP, importReply: (p, n) => (p.endsWith('TaskList.tsx') ? [{ path: p, content: 'export function TaskList(){ return null; }\n' }] : importReply(p, n)) });
    const res = await runVibeFastBuild(baseDeps(eng.call, logs));
    return { res, eng };
  };
  const resolves = (files: Map<string, { content: string }>) => expect(unresolvedImports(files, (p) => p === 'src/lib/vertalAi.ts')).toEqual([]);

  it.each([
    ['AiPanel.jsx (other extension)', 'src/components/AiPanel.jsx', 'src/components/AiPanel.tsx'],
    ['components/aiPanel.tsx (no src/, other case)', 'components/aiPanel.tsx', 'src/components/AiPanel.tsx'],
    ['./src/components/AiPanel.ts', './src/components/AiPanel.ts', 'src/components/AiPanel.tsx'],
    ['src/components/AiPanel/index.tsx (folder + index)', 'src/components/AiPanel/index.tsx', 'src/components/AiPanel/index.tsx'],
    ['same name in another folder (src/AiPanel.tsx)', 'src/AiPanel.tsx', 'src/components/AiPanel.tsx'],
  ])('accepts the answer when it comes back as %s', async (_label, returned, storedAt) => {
    const { res } = await run(() => [{ path: returned, content: PANEL }]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.get(storedAt)?.content).toBe(PANEL);
    resolves(res.files);
  });

  it('path matching: extension, case, src/ prefix and index files count as the same module; others do not', () => {
    expect(sameImportTarget('AiPanel.jsx', 'src/AiPanel.tsx')).toBe(true);
    expect(sameImportTarget('src/components/AiPanel/index.tsx', 'src/components/AiPanel.tsx')).toBe(true);
    expect(sameImportTarget('components/aipanel.TSX', 'src/components/AiPanel.tsx')).toBe(true);
    expect(sameImportTarget('src/components/AiPanelItem.tsx', 'src/components/AiPanel.tsx')).toBe(false);
    expect(sameImportTarget('src/lib/AiPanel.tsx', 'src/components/AiPanel.tsx')).toBe(false);
    expect(collectGroupFiles([{ type: 'edit_file', path: 'src/components/AiPanel.jsx', content: 'x' }], ['src/components/AiPanel.tsx']).missing).toEqual([]);
  });

  it(`allows a second round (${FAST_IMPORT_ROUNDS} max) when the first answer is empty`, async () => {
    const { res, eng } = await run((p, n) => (n === 1 ? [] : [{ path: p, content: PANEL }]));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(eng.importCalls['src/components/AiPanel.tsx']).toBe(2);
    expect(res.files.get('src/components/AiPanel.tsx')?.content).toBe(PANEL);
  });

  it('still missing after 2 rounds: a minimal working stub is created, logged, and the app compiles', async () => {
    const logs: string[] = [];
    const { res, eng } = await run(() => [{ path: 'src/totally/Other.tsx', content: 'export const x = 1;\n' }], logs);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(eng.importCalls['src/components/AiPanel.tsx']).toBe(FAST_IMPORT_ROUNDS);
    const stub = res.files.get('src/components/AiPanel.tsx')!.content;
    expect(stub).toContain('export default function AiPanel');
    expect(logs.some((l) => l.startsWith('[vibe-fast] stub') && l.includes('src/components/AiPanel.tsx'))).toBe(true);
    resolves(res.files);
    const out = ts.transpileModule(stub, { reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } });
    expect(out.diagnostics ?? []).toEqual([]);
  });

  it('stub carries the exports the importer uses (default, named, types, hooks)', () => {
    const importer = { path: 'src/App.tsx', content: "import Panel, { Row, useAi, type Item } from './components/Panel';\nimport type { Cfg } from './components/Panel';" };
    const b = importedBindings(importer.content, './components/Panel');
    expect(b.default).toBe('Panel');
    expect(b.named.map((n) => n.name).sort()).toEqual(['Cfg', 'Item', 'Row', 'useAi']);
    const stub = fastStubFile('src/components/Panel.tsx', importer, './components/Panel');
    for (const piece of ['export default function Panel', 'export const Row', 'export const useAi', 'export type Item = any;', 'export type Cfg = any;']) expect(stub).toContain(piece);
    expect(stub).not.toContain('export const Item');
    const out = ts.transpileModule(stub, { reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.ReactJSX } });
    expect(out.diagnostics ?? []).toEqual([]);
    expect(fastStubFile('src/styles.css', importer, './styles.css')).toMatch(/^\/\*/);
  });

  it('import whose case differs from a file that exists: the import is fixed, no engine call', async () => {
    const eng = fakeEngine({ appBody: "import AiPanel from './components/AiPanel';\nexport default function App(){ return <AiPanel />; }\n", extraPlanFiles: [] });
    const plan = JSON.parse(TODO_PLAN);
    plan.files.push({ path: 'src/components/aiPanel.tsx', purpose: 'painel', size: 's' });
    const eng2 = fakeEngine({ planRaw: JSON.stringify(plan), appBody: "import AiPanel from './components/AiPanel';\nexport default function App(){ return <AiPanel />; }\n" });
    const res = await runVibeFastBuild(baseDeps(eng2.call));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.get('src/App.tsx')!.content).toContain("from './components/aiPanel'");
    expect(eng2.importCalls['src/components/AiPanel.tsx']).toBeUndefined();
    resolves(res.files);
    void eng;
  });

  it('rewriteImportSpec keeps the style (relative or @/)', () => {
    expect(rewriteImportSpec("import A from '@/components/AiPanel';", 'src/App.tsx', '@/components/AiPanel', 'src/components/aiPanel.tsx')).toBe("import A from '@/components/aiPanel';");
    expect(rewriteImportSpec('import A from "../ui/Btn";', 'src/pages/Home.tsx', '../ui/Btn', 'src/ui/btn/index.tsx')).toBe('import A from "../ui/btn";');
  });

  it('final import check: anything still unresolved falls back to the old path (never ships an app that does not compile)', async () => {
    const many = Array.from({ length: FAST_MAX_STUBS + 2 }, (_, i) => `./components/Missing${i}`);
    const eng = fakeEngine({ appImports: many, importReply: () => [] });
    const logs: string[] = [];
    const res = await runVibeFastBuild(baseDeps(eng.call, logs));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toMatch(/^fast_imports_unresolved/);
  });
});

// Re-teste ao vivo 30/11: "src/lib/ai.ts: sintaxe: delimitador ']' sem par" era falso positivo (regex com ``` e [\[{]).
describe('syntax verifier false positive (live 30/11, src/lib/ai.ts)', () => {
  const live = read('src/test/fixtures/vibe-fast-live-ai-ts.txt');
  it('the live src/lib/ai.ts is valid TypeScript', () => {
    const out = ts.transpileModule(live, { reportDiagnostics: true, fileName: 'ai.ts' });
    expect(out.diagnostics ?? []).toEqual([]);
  });
  it('the fast path no longer flags it (old checker did)', () => {
    expect(lintGeneratedFile('src/lib/ai.ts', live).join(' ')).toMatch(/delimitador/); // documenta o falso positivo do verificador antigo
    expect(fastDelimiterProblem(live)).toBeNull();
    expect(fastLint(lintGeneratedFile, 'src/lib/ai.ts', live)).toEqual([]);
  });
  it.each([
    ['regex with brackets and backticks', "const r = /[\\[{]/; const f = s.match(/```(?:json)?([\\s\\S]*?)```/);\nconst x = [1];"],
    ['regex after return', 'function f(s){ return /\\]+/.test(s); }'],
    ['division is not a regex', 'const a = (b / c) / d; const e = [a];'],
    ['nested template', 'const t = `a ${xs.map((x) => `<${x[0]}>`).join("")} b`; const y = { t };'],
    ['JSX text apostrophe', "const C = () => (\n  <p>Don't {items.map((i) => (\n    <b key={i}>{i}</b>\n  ))}</p>\n);"],
  ])('valid code is not flagged: %s', (_l, code) => {
    expect(fastDelimiterProblem(code)).toBeNull();
  });
  it.each([
    ['extra ]', 'const a = [1, 2]];'],
    ['unclosed {', 'function f() { if (x) { return 1; }'],
    ['mismatched', 'call(a, [b);'],
  ])('real errors are still flagged: %s', (_l, code) => {
    expect(fastDelimiterProblem(code)).not.toBeNull();
    expect(fastLint(lintGeneratedFile, 'src/x.ts', code).join(' ')).toMatch(/delimitador/);
  });
});

describe('vibe-code-agent wiring', () => {
  const src = read('supabase/functions/vibe-code-agent/index.ts');
  it('fast path is behind the flag, only for a new app, and skips the old loop only when it delivered', () => {
    expect(src).toContain('const vibeFastUser = vibeFastAllowed(vibeFastCfg, userId);');
    expect(src).toContain('vibeFastUser && isFastBuildCandidate({ treeLength: tree.length, hasChatSeed: !!chatAppSeed, prompt })');
    expect(src).toMatch(/if \(vibeFastResult\?\.ok\) \{[^\n]*vibeFastDone = true;/);
    expect(src).toMatch(/if \(!vibeFastDone\) \/\/ VIBE_FAST[^\n]*\n\s*for \(let turn = 1; turn <= MAX_TURNS; turn\+\+\) \{/);
  });
  it('steps are white-label for fast users', () => {
    expect(src).toContain('if (vibeFastUser) vibeFastScrubStep(full);');
  });
});

describe('engine guard (vibe-code-agent)', () => {
  it('closed list and every new engine line is the fast mode own', () => {
    expect(VIBE_FAST_FLAGGED).toEqual(['supabase/functions/vibe-code-agent/index.ts']);
    expect(VIBE_FAST_LINE.test('let vibeFastDone = false; // VIBE_FAST')).toBe(true);
  });
  it('checkEngine: no existing engine line removed or changed', () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine('origin/main');
    } catch {
      return; // checkout raso sem origin/main: o workflow "VERTAL Code AI guard" cobre
    }
    expect(res!.violations).toEqual([]);
  });
});

// FABI_FIX (10/12/2026, teste ao vivo do app Fabi): plano sem App.tsx → App veio na rodada 2 e as 7 telas que ele
// importa viraram esqueleto vazio porque as 2 rodadas valiam para a cadeia inteira.
describe('FABI_FIX: imported files chain (main → App → screens)', () => {
  const SCREENS = ['Chat', 'Protection', 'Contacts', 'Vault', 'Privacy', 'SosButton', 'SosOverlay'].map((n) => `src/components/${n}.tsx`);
  const APP = `${SCREENS.map((p, i) => `import S${i} from './components/${p.split('/').pop()!.replace('.tsx', '')}';`).join('\n')}\nexport default function App(){ return null; }\n`;
  it('fills App.tsx and then every screen it imports, without stubs', async () => {
    const plan = { summary: 'Fabi pronta', thought: 'ok', contract: '', files: [
      { path: 'package.json', size: 's' }, { path: 'index.html', size: 's' }, { path: 'src/main.tsx', size: 's' },
    ] };
    const main = "import App from './App';\nexport const m = App;\n";
    const logs: string[] = [];
    const eng = fakeEngine({
      planRaw: JSON.stringify(plan),
      extraPlanFiles: [{ path: 'src/main.tsx', content: main }],
      importReply: (p, n) => (p === 'src/App.tsx' ? (n === 1 ? [] : [{ path: p, content: APP }]) : [{ path: p, content: 'export default function X(){ return null; }\n' }]),
    });
    const res = await runVibeFastBuild(baseDeps(eng.call, logs));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    for (const sc of SCREENS) expect(res.files.get(sc)?.content).not.toContain('data-vertal-stub');
    expect(logs.some((l) => l.startsWith('[vibe-fast] stub'))).toBe(false);
    expect(eng.importCalls['src/App.tsx']).toBe(2);
    expect(res.finalTurn.summary).not.toMatch(/versão mínima/);
  });
  it('the plan parser never drops App.tsx/main/package.json when the plan is over the cap', () => {
    const files = [...Array.from({ length: 30 }, (_, i) => ({ path: `src/components/C${i}.tsx` })), { path: 'src/App.tsx' }, { path: 'src/main.tsx' }, { path: 'package.json' }];
    const plan = parseFastPlan(JSON.stringify({ summary: 's', files }))!;
    const paths = plan.files.map((f) => f.path);
    expect(paths.length).toBe(FAST_MAX_FILES);
    for (const c of ['src/App.tsx', 'src/main.tsx', 'package.json']) expect(paths).toContain(c);
  });
  it('a stub left behind is named in the reply (no more "tudo pronto" with blank screens)', () => {
    expect(fastStubNotice([])).toBe('');
    const n = fastStubNotice(['src/components/Chat.tsx', 'src/components/Vault.tsx']);
    expect(n).toContain('2 arquivos ficaram');
    expect(n).toContain('src/components/Chat.tsx');
  });
});
