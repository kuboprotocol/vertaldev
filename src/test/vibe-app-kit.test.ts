// Vertal Dev · Fase 7 (2026-12-10) · tecnologias do Game Kit absorvidas por qualquer app do Vibe Code / Vertal Chat:
// QA visual (app_qa), narração com as vozes do Vertal, export Android/PC para apps comuns. Ver docs/TECNOLOGIAS-ABSORVIDAS.md.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import {
  APP_QA_PROMPT, appFramePrompt, appKnownFalsePositive, appQaEnabled, dedupeAppProblems, handleAppQa, isAppAutoFix, parseAppContext, parseAppShots, parseAppVerdict,
} from '../../supabase/functions/_shared/vibeAppKit/appQa';
import {
  NARRATION_AUDIO_PATH, NARRATION_RUNTIME, NARRATION_RUNTIME_PATH, narrationEnabled, narrationPreset, narrationPromptBlock, pendingNarration, pruneNarrationAudio,
  readNarration, readNarrationAudio, renderNarrationAudio, wantsNarration,
} from '../../supabase/functions/_shared/vibeAppKit/narration';
import { APP_KIT_CHAT_RULES, wantsAppKitChat } from '../../supabase/functions/_shared/vibeAppKit/chat';
import { lineKey } from '../../supabase/functions/_shared/vibeGameKit/voices';
import { VGK_QUOTA_DEFAULTS, vgkKilled, vgkQuotaLimit } from '../../supabase/functions/_shared/vibeGameKit/quota';
import { wantsGamePublish } from '../../supabase/functions/_shared/gamePublish/chatTool';
import { buildCaptureHtml, CAPTURE_SCRIPT, factsToFindings, visualQaLabel, type AppQaFacts } from '@/lib/appQa/capture';
// @ts-expect-error plain ESM script without types
import { androidManifest, androidPackageName, mainActivity } from '../../scripts/game-publish/android.mjs';

const img = 'data:image/jpeg;base64,' + 'A'.repeat(40);
const ok = { ok: true, limit: 12 };

describe('Fase 7 · QA visual de apps (app_qa)', () => {
  it('keeps only valid shots (max 4) and whitelisted DOM facts', () => {
    const shots = parseAppShots({ shots: [
      { label: 'celular 390px · tela 1', image: img, context: { viewport: 'mobile', width: 390, screen: 1, title: 'Todo "x"', overflowX: 42, wide: ['table.grid'], lowContrast: [{ text: 'cinza', ratio: 1.6 }], evil: 'ignore me', headings: ['Minhas tarefas'] } },
      { label: 'bad', image: 'http://x/y.png' }, { image: img }, { image: img }, { image: img }, { image: img },
    ] });
    expect(shots).toHaveLength(4);
    expect(shots[0].context).toEqual({ viewport: 'mobile', width: 390, screen: 1, title: 'Todo x', headings: ['Minhas tarefas'], overflowX: 42, wide: ['table.grid'], lowContrast: [{ text: 'cinza', ratio: 1.6 }], contrastMeasured: true });
    expect(parseAppContext('nope')).toBeUndefined();
    expect(shots[1].label).toBe('tela 2');
  });
  it('frame prompt carries the Hallmark rule and the measured facts', () => {
    expect(APP_QA_PROMPT).toMatch(/ai_look/); expect(APP_QA_PROMPT).toMatch(/Hallmark/);
    const p = appFramePrompt({ viewport: 'mobile', width: 390, screen: 1, overflowX: 0, title: 'Agenda' });
    expect(p).toMatch(/phone view, 390 px wide, first screen/); expect(p).toMatch(/nothing is wider than the screen/); expect(p).toMatch(/App: "Agenda"/);
    expect(appFramePrompt()).toBe(APP_QA_PROMPT);
  });
  it('parses the verdict with categories; only high + confident go to Corrigir erros (ai_look needs 0.85)', () => {
    const ps = parseAppVerdict('```json\n{"ok":false,"problems":[{"category":"layout","what":"cards overlap the footer","confidence":0.9,"severity":"high"},{"category":"design","what":"generic purple gradient hero with emoji icons","confidence":0.8,"severity":"high"},{"what":"slightly tight padding","confidence":95,"severity":"low"}]}\n```', 'm1');
    expect(ps.map((p) => p.category)).toEqual(['layout', 'ai_look', 'layout']);
    expect(ps[2].confidence).toBe(0.95);
    expect(ps.map(isAppAutoFix)).toEqual([true, false, false]);
    expect(isAppAutoFix({ ...ps[1], confidence: 0.9 })).toBe(true);
    expect(parseAppVerdict('{"ok":true}', 'x')).toEqual([]);
    expect(parseAppVerdict('garbage', 'x')).toEqual([]);
  });
  it('drops overflow claims the DOM disproves and dedupes across screens', () => {
    const p = { shot: 'm1', category: 'overflow' as const, what: 'content is wider than the screen, horizontal scroll' };
    expect(appKnownFalsePositive(p, { overflowX: 0 })).toBe('drop');
    expect(appKnownFalsePositive(p, { overflowX: 60 })).toBe('keep');
    const d = dedupeAppProblems([{ shot: 'a', category: 'contrast', what: 'Grey text on white is hard to read' }, { shot: 'b', category: 'contrast', what: 'grey text on white hard to read', severity: 'high', confidence: 0.8 }]);
    expect(d).toHaveLength(1); expect(d[0].shots).toEqual(['a', 'b']); expect(d[0].severity).toBe('high');
  });
  it('handleAppQa: kill switch, empty, quota, own model answers', async () => {
    const vision = async () => ({ text: '{"ok":false,"problems":[{"category":"overflow","what":"page wider than the screen, horizontal scroll","confidence":0.9,"severity":"high"},{"category":"contrast","what":"light grey label unreadable","confidence":0.8,"severity":"high"}]}', source: 'own' as const, model: 'vertal-omni' });
    expect((await handleAppQa({ shots: [{ image: img }] }, { killed: true, take: async () => ok, vision }))[0]).toBe(503);
    expect((await handleAppQa({ shots: [] }, { killed: false, take: async () => ok, vision }))[0]).toBe(400);
    expect(await handleAppQa({ shots: [{ image: img }] }, { killed: false, take: async () => ({ ok: false, limit: 12 }), vision })).toEqual([429, { error: 'daily_quota', feature: 'app_qa_vision', limit: 12 }]);
    const [st, body] = await handleAppQa({ shots: [{ label: 'celular', image: img, context: { overflowX: 0 } }, { label: 'pc', image: img, context: { overflowX: 0 } }] }, { killed: false, take: async () => ok, vision });
    expect(st).toBe(200);
    expect(body.checked).toBe(2); expect(body.filtered).toBe(2);
    expect(body.models).toEqual({ own: 2, fallback: 0, none: 0, names: ['vertal-omni'] });
    const probs = body.problems as Array<{ text: string; auto: boolean; shots?: string[] }>;
    expect(probs).toHaveLength(1); expect(probs[0].auto).toBe(true); expect(probs[0].shots).toEqual(['celular', 'pc']);
    expect(probs[0].text).toMatch(/^\[visual-qa\] celular \+ pc: light grey label unreadable/);
  });
  it('quota key, kill switches and flags (open to everyone, false = off)', () => {
    expect(VGK_QUOTA_DEFAULTS.app_qa_vision).toBe(12);
    expect(vgkQuotaLimit({}, 'app_qa_vision', 'someone')).toBe(12);
    expect(vgkQuotaLimit({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VGK_QUOTAS: { app_qa_vision: 30 } }) }, 'app_qa_vision', 'x')).toBe(30);
    expect(vgkKilled({ VERTAL_VGK_KILL: 'app_qa' }, 'app_qa')).toBe(true);
    expect(vgkKilled({ VERTAL_VGK_KILL: 'qa' }, 'app_qa')).toBe(false);
    expect(vgkKilled({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VGK_KILL: 'all' }) }, 'narration')).toBe(true);
    expect(appQaEnabled({})).toBe(true); expect(appQaEnabled({ VERTAL_VIBE_APP_QA_ENABLED: 'false' })).toBe(false);
    expect(narrationEnabled({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_APP_NARRATION_ENABLED: 'off' }) })).toBe(false);
    expect(narrationEnabled({})).toBe(true);
  });
  it('the router exposes app_qa next to game_qa, with no migration', () => {
    const router = fs.readFileSync('supabase/functions/creative-router/index.ts', 'utf8');
    expect(router).toMatch(/body\?\.tool === "app_qa"/);
    const migs = fs.readdirSync('supabase/migrations').filter((f) => /app_qa|narration/i.test(f));
    expect(migs).toEqual([]);
  });
});

describe('Fase 7 · captura no Preview', () => {
  const facts: AppQaFacts = { viewport: 'mobile', width: 390, height: 844, scrollH: 2000, title: 'x', headings: [], overflowX: 120, wide: ['div.table "Nome"'], lowContrast: [{ text: 'quase branco', ratio: 1.3, solid: true }, { text: 'cinza', ratio: 2.7, solid: true }], overlaps: ['"A" over "B"'], tinyText: 4, brokenImages: 1, textChars: 300 };
  it('DOM facts become free findings; only proven ones are auto', () => {
    const f = factsToFindings(facts);
    expect(f.filter((x) => x.auto).map((x) => x.category)).toEqual(['overflow', 'contrast', 'image']);
    expect(f.find((x) => x.category === 'overflow')?.text).toMatch(/120px mais larga/);
    expect(f.filter((x) => !x.auto).map((x) => x.category)).toEqual(['contrast', 'overlap', 'text']);
    expect(factsToFindings({ ...facts, overflowX: 0, wide: [], lowContrast: [], overlaps: [], tinyText: 0, brokenImages: 0 })).toEqual([]);
  });
  it('injects renderer + script before the last </body> and escapes </script> in the library', () => {
    const out = buildCaptureHtml('<html><body><p>oi</p></body></html>', 'var x="</script>";', { id: 'desktop', ratio: 0.5 });
    expect(out).toMatch(/window\.__VQA_VP=\{"id":"desktop","ratio":0\.5\}/);
    expect(out).toMatch(/var x="<\\\/script>"/);
    expect(out.endsWith('</script></body></html>')).toBe(true);
    expect(CAPTURE_SCRIPT).toMatch(/vibe-visualqa/); expect(CAPTURE_SCRIPT).not.toMatch(/\$\{/);
  });
  it('measures a real DOM and posts shots (jsdom + fake renderer)', async () => {
    document.body.innerHTML = '<h1>Tarefas</h1><p style="color:#fefefe;background:#ffffff">quase invisível</p><img src="x.png">';
    const posted: unknown[] = [];
    const w = window as unknown as Record<string, unknown>;
    w.__VQA_VP = { id: 'mobile', ratio: 1 }; w.__VQA_DELAY = 0;
    w.htmlToImage = { toJpeg: async () => 'data:image/jpeg;base64,AAAA' };
    w.__VQA_POST = (m: unknown) => posted.push(m);
    Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
    new Function(CAPTURE_SCRIPT)();
    for (let i = 0; i < 40 && !posted.length; i++) await new Promise((r) => setTimeout(r, 25));
    const m = posted[0] as { type: string; ok: boolean; facts: AppQaFacts; shots: Array<{ context: { viewport: string } }> };
    expect(m.type).toBe('vibe-visualqa'); expect(m.ok).toBe(true);
    expect(m.facts.headings).toEqual(['Tarefas']);
    expect(m.shots[0].context.viewport).toBe('mobile');
  });
  it('badge text', () => {
    expect(visualQaLabel({ phase: 'done', auto: 2, notes: 1, checked: 4 })).toBe('QA visual: 2 problema(s) → Corrigir erros · 1 nota(s)');
    expect(visualQaLabel({ phase: 'error', auto: 0, notes: 0, checked: 0, error: 'daily_quota' })).toMatch(/limite de hoje/);
  });
});

describe('Fase 7 · narração com as vozes do Vertal', () => {
  const src = `export const narration = {
    "pt-BR": { label: "Português (BR)", voice: "male", lines: { welcome: "Olá! Vamos começar.", "step-1": 'Toque em "Nova tarefa".' } },
    en: { label: "English", lines: { welcome: "Hi! Let's start.", "step-1": "Tap \\"New task\\"." } },
    fr: { lines: { welcome: "Bonjour" } },
  };`;
  it('reads languages, voices and lines without running the file', () => {
    const n = readNarration(src);
    expect(n.map((l) => [l.lang, l.voice])).toEqual([['pt-BR', 'male'], ['en', 'female']]);
    expect(n[0].lines).toEqual({ welcome: 'Olá! Vamos começar.', 'step-1': 'Toque em "Nova tarefa".' });
    expect(n[1].lines['step-1']).toBe('Tap "New task".');
    expect(narrationPreset(n[0])).toBe('pt-br-masculina'); expect(narrationPreset(n[1])).toBe('en-female');
  });
  it('plans only missing / changed lines and prunes removed ones; audio file round-trips', () => {
    const n = readNarration(src);
    const audio = { 'pt-BR': { welcome: { url: 'https://a/1.mp3', k: lineKey('pt-BR', 'Olá! Vamos começar.') }, old: { url: 'https://a/2.mp3', k: 'x' } }, en: { welcome: { url: 'https://a/3.mp3', k: 'stale' } } };
    const pend = pendingNarration(n, audio);
    expect(pend.map((p) => [p.lang.lang, p.lines.map((l) => l.id)])).toEqual([['pt-BR', ['step-1']], ['en', ['welcome', 'step-1']]]);
    const pruned = pruneNarrationAudio(n, audio);
    expect(pruned).toEqual({ 'pt-BR': { welcome: audio['pt-BR'].welcome } });
    expect(readNarrationAudio(renderNarrationAudio(pruned))).toEqual(pruned);
    expect(readNarrationAudio('nothing')).toEqual({});
  });
  it('runtime + prompt: managed files, device-voice fallback, no autoplay', () => {
    expect(NARRATION_RUNTIME).toMatch(/import \* as narrationModule from "\.\.\/narration"/); expect(NARRATION_RUNTIME).toMatch(/from "\.\.\/narration\.audio"/);
    expect(NARRATION_RUNTIME).toMatch(/speechSynthesis/); expect(NARRATION_RUNTIME).toMatch(/export function narrate\(/);
    const b = narrationPromptBlock();
    expect(b).toContain(NARRATION_AUDIO_PATH); expect(b).toContain(NARRATION_RUNTIME_PATH); expect(b).toMatch(/nunca toque áudio sozinho/i);
  });
  it('detects narration asks (Vibe Code + Chat) and app export asks', () => {
    expect(wantsNarration('crie um app de receitas com narração do passo a passo em pt-BR e inglês')).toBe(true);
    expect(wantsNarration('add read-aloud for accessibility')).toBe(true);
    expect(wantsNarration('um app de tarefas simples')).toBe(false);
    expect(wantsNarration('mude a cor', ['src/narration.ts'])).toBe(true);
    expect(wantsAppKitChat(['quero um onboarding com narração'])).toBe(true);
    expect(wantsAppKitChat(['oi, tudo bem?'])).toBe(false);
    expect(APP_KIT_CHAT_RULES).toMatch(/Checar visual/);
    expect(wantsGamePublish(['quero meu app no celular android'])).toBe(true);
    expect(wantsGamePublish(['exportar o app para windows'])).toBe(true);
  });
  it('vibe-code-agent runs the narration step only for non-kit projects', () => {
    const agent = fs.readFileSync('supabase/functions/vibe-code-agent/index.ts', 'utf8');
    expect(agent).toMatch(/if \(!gameKitOn\) \{ const nr = await appNarrationStep\(/);
    expect(agent).toMatch(/narrationOn \? narrationPromptBlock\(\) : ""/);
  });
});

describe('Fase 7 · export Android/PC para apps comuns', () => {
  it('app kind: portrait-capable, status bar, system back, apps package; games unchanged', () => {
    expect(androidPackageName('Minhas Tarefas', 'ab12cd34-0000', 'app')).toBe('dev.vertal.apps.minhastarefas.gab12cd34');
    const app = androidManifest({ pkg: 'dev.vertal.apps.x', title: 'X', versionCode: 1, versionName: '1', kind: 'app' });
    expect(app).toMatch(/screenOrientation="unspecified"/); expect(app).toMatch(/Theme\.DeviceDefault\.Light\.NoActionBar/);
    const game = androidManifest({ pkg: 'dev.vertal.games.x', title: 'X', versionCode: 1, versionName: '1' });
    expect(game).toMatch(/sensorLandscape/); expect(game).toMatch(/Theme\.Black\.NoTitleBar\.Fullscreen/);
    const ja = mainActivity('dev.vertal.apps.x', 'app');
    expect(ja).toMatch(/web\.canGoBack\(\)\) web\.goBack\(\); else super\.onBackPressed\(\)/); expect(ja).not.toMatch(/FLAG_KEEP_SCREEN_ON/);
    expect(ja).toMatch(/loadUrl\(HOST \+ "index\.html"\)/);
    const jg = mainActivity('dev.vertal.games.x');
    expect(jg).toMatch(/FLAG_KEEP_SCREEN_ON/); expect(jg).toMatch(/index\.html\?mobile=1/); expect(jg).toMatch(/key:'Escape'/);
  });
  it('server stores kind=app for android/desktop; runner and page pass it through', () => {
    const edge = fs.readFileSync('supabase/functions/_shared/gamePublish/edge.ts', 'utf8');
    expect((edge.match(/b\.app_kind === "app" \? \{ kind: "app" \}/g) ?? []).length).toBe(2);
    const runner = fs.readFileSync('scripts/game-publish/runner.mjs', 'utf8');
    expect(runner).toMatch(/kind: t\.kind === 'app' \? 'app' : 'game'/); expect(runner).toMatch(/desktopMainJs\(kind\)/);
    const page = fs.readFileSync('src/pages/GamePublishPage.tsx', 'utf8');
    expect(page).toMatch(/pkg\.isGame \? \{\} : \{ app_kind: 'app' \}/);
  });
});

describe('Fase 7 · plano rápido com narração', () => {
  it('the fast plan must bring src/narration.ts and use the Vertal runtime when narration is on', async () => {
    const { fastPlanInstruction, FAST_NARRATION_RUNTIME } = await import('../../supabase/functions/_shared/vibeFastBuild');
    expect(FAST_NARRATION_RUNTIME).toBe(NARRATION_RUNTIME_PATH);
    expect(fastPlanInstruction([NARRATION_AUDIO_PATH, NARRATION_RUNTIME_PATH])).toMatch(/inclua src\/narration\.ts/);
    expect(fastPlanInstruction([])).not.toMatch(/NARRAÇÃO/);
    const agent = fs.readFileSync('supabase/functions/vibe-code-agent/index.ts', 'utf8');
    expect(agent).toMatch(/if \(narrationOn\) vibeFastExcluded\.push\(\.\.\.NARRATION_MANAGED_PATHS\)/);
  });
});

describe('Fase 7 · contrato da narração no plano rápido', () => {
  it('group rule + lint catch the shape the live test produced (NARRATION[lang].step1, narrate(text), readAloud callback)', async () => {
    const { fastGroupInstruction, fastNarrationProblems, fastLint } = await import('../../supabase/functions/_shared/vibeFastBuild');
    const plan = { thought: '', summary: '', contract: '', files: [{ path: 'src/narration.ts', purpose: '', size: 's' as const }, { path: 'src/App.tsx', purpose: '', size: 'm' as const }] };
    expect(fastGroupInstruction(plan as never, [plan.files[1]] as never)).toMatch(/NARRAÇÃO DO VERTAL[\s\S]*lines: \{ welcome/);
    expect(fastGroupInstruction({ ...plan, files: [plan.files[1]] } as never, [plan.files[1]] as never)).not.toMatch(/NARRAÇÃO DO VERTAL/);
    const bad = `export const NARRATION: Record<Lang, { step1: string; listIntro: (n: number) => string }> = { pt: { step1: "Oi", listIntro: (n: number) => \`\${n}\` }, en: { step1: "Hi", listIntro: (n: number) => \`\${n}\` } };`;
    expect(fastNarrationProblems('src/narration.ts', bad).join()).toMatch(/fora do formato/);
    const good = `export const narration = { "pt-BR": { label: "Português (BR)", voice: "female", lines: { "step-1": "Oi, Gabi." } }, "en": { label: "English", voice: "female", lines: { "step-1": "Hi, Gabi." } } };`;
    expect(fastNarrationProblems('src/narration.ts', good)).toEqual([]);
    const comp = `import { NARRATION } from '../narration';\nimport { narrate, stopNarration, readAloud } from '../lib/vertalNarration';\nconst narrationText = NARRATION[lang].step1;\nvoid narrate(narrationText, lang);\nreadAloud(spokenList, lang, () => setSpeaking(false));`;
    const probs = fastNarrationProblems('src/components/Onboarding.tsx', comp).join('\n');
    expect(probs).toMatch(/exporta só `narration`/); expect(probs).toMatch(/não recebe callback/); expect(probs).toMatch(/recebe o ID/);
    const ok = `import { narration } from '../narration';\nimport { narrate, readAloud, narrationLangs } from '../lib/vertalNarration';\nnarrate("step-1"); readAloud(list.join(", ")).then(() => setSpeaking(false));`;
    expect(fastNarrationProblems('src/components/Onboarding.tsx', ok)).toEqual([]);
    expect(fastLint(() => [], 'src/narration.ts', bad).join()).toMatch(/fora do formato/);
  });
});
