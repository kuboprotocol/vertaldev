// Vertal Dev · Fase 7 follow-up (2026-12-10): app_qa sem falsos positivos que o DOM desmente, fontes da web embutidas
// antes do html-to-image, e rótulo do marcador para daltônicos que cabia cortado nas Configurações do jogo.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { appContradictedByFacts, appFramePrompt, handleAppQa, parseAppContext, type AppQaProblem } from '../../supabase/functions/_shared/vibeAppKit/appQa';
import { CAPTURE_SCRIPT, type AppQaFacts } from '@/lib/appQa/capture';

const JPG = 'data:image/jpeg;base64,' + 'A'.repeat(200);
const p = (o: Partial<AppQaProblem>): AppQaProblem => ({ shot: 's', category: 'layout', what: 'x', confidence: 0.9, severity: 'high', ...o });

describe('app_qa: vision findings contradicted by DOM facts', () => {
  it('parseAppContext keeps "contrast measured" even when the list is empty', () => {
    expect(parseAppContext({ lowContrast: [] })).toEqual({ contrastMeasured: true });
    expect(parseAppContext({ overflowX: 0 })?.contrastMeasured).toBeUndefined();
    expect(appFramePrompt({ contrastMeasured: true })).toMatch(/enough contrast/);
  });
  it('low contrast when DOM measured none → contradicted; measured low contrast → kept', () => {
    expect(appContradictedByFacts(p({ category: 'contrast', what: 'Low contrast between text and background' }), { contrastMeasured: true })).toBe('dom_contrast_ok');
    expect(appContradictedByFacts(p({ category: 'text', what: 'Placeholder is hard to read' }), { contrastMeasured: true })).toBe('dom_contrast_ok');
    expect(appContradictedByFacts(p({ category: 'contrast', what: 'Low contrast' }), { contrastMeasured: true, lowContrast: [{ text: 'a', ratio: 1.5 }] })).toBeNull();
    expect(appContradictedByFacts(p({ category: 'contrast', what: 'Low contrast' }), {})).toBeNull();
    expect(appContradictedByFacts(p({ category: 'contrast', what: 'Low contrast' }), undefined)).toBeNull();
  });
  it('focus ring read as overflow → contradicted; page wider than screen with overflowX 0 → contradicted', () => {
    expect(appContradictedByFacts(p({ category: 'text', what: 'Text overflowing its box', where: 'Input field focus ring' }), { overflowX: 0 })).toBe('focus_ring');
    expect(appContradictedByFacts(p({ category: 'overflow', what: 'Blue outline extends past the input' }), {})).toBe('focus_ring');
    expect(appContradictedByFacts(p({ category: 'overflow', what: 'The card is cut off at the screen edge' }), { overflowX: 0 })).toBe('dom_no_overflow');
    expect(appContradictedByFacts(p({ category: 'overflow', what: 'The card is cut off at the screen edge' }), { overflowX: 40 })).toBeNull();
    expect(appContradictedByFacts(p({ category: 'ai_look', what: 'Generic gradient hero' }), { overflowX: 0, contrastMeasured: true })).toBeNull();
  });
  it('handleAppQa: contradicted findings stay as low notes, never auto', async () => {
    const verdict = JSON.stringify({ ok: false, problems: [
      { category: 'contrast', what: 'Low contrast between text and background', confidence: 0.8, severity: 'high' },
      { category: 'text', what: 'Text overflowing its box', where: 'input focus ring', confidence: 0.9, severity: 'high' },
      { category: 'layout', what: 'Add button misaligned with the input', confidence: 0.9, severity: 'high' },
    ] });
    const [code, body] = await handleAppQa({ shots: [{ label: 'celular', image: JPG, context: { viewport: 'mobile', overflowX: 0, lowContrast: [] } }] }, {
      killed: false, take: async () => ({ ok: true, limit: 12 }), vision: async () => ({ text: verdict, source: 'own', model: 'vertal-omni' }),
    });
    expect(code).toBe(200);
    const list = (body as { problems: Array<{ category: string; auto: boolean; severity: string }> }).problems;
    expect(list.map((x) => [x.category, x.auto, x.severity])).toEqual([['contrast', false, 'low'], ['text', false, 'low'], ['layout', true, 'high']]);
    expect((body as { auto: number; downgraded: number }).auto).toBe(1);
    expect((body as { downgraded: number }).downgraded).toBe(2);
  });
});

describe('app_qa capture: web fonts embedded before html-to-image', () => {
  it('waits for fonts, fetches the latin @font-face, inlines it as data: and passes fontEmbedCSS', async () => {
    document.head.innerHTML = '<link rel="stylesheet" href="https://fonts.example.com/css2?family=Geist">';
    document.body.innerHTML = '<h1>Lista</h1>';
    const css = [
      '/* cyrillic */ @font-face { font-family: "Geist"; src: url(https://fonts.example.com/cyr.woff2) format("woff2"); unicode-range: U+0301, U+0400-045F; }',
      '/* latin */ @font-face { font-family: "Geist"; src: url(https://fonts.example.com/latin.woff2) format("woff2"); unicode-range: U+0000-00FF, U+0131; }',
    ].join('\n');
    const fetched: string[] = [];
    const w = window as unknown as Record<string, unknown>;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (u: string) => {
      fetched.push(String(u));
      if (String(u).includes('css2')) return new Response(css, { status: 200 });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'font/woff2' } });
    }) as typeof fetch;
    let ready = false;
    Object.defineProperty(document, 'fonts', { value: { ready: new Promise((r) => setTimeout(() => { ready = true; r(undefined); }, 10)) }, configurable: true });
    const opts: Array<Record<string, unknown>> = [];
    const posted: unknown[] = [];
    w.__VQA_VP = { id: 'mobile', ratio: 1 }; w.__VQA_DELAY = 0;
    w.htmlToImage = { toJpeg: async (_n: unknown, o: Record<string, unknown>) => { opts.push(o); return 'data:image/jpeg;base64,AAAA'; } };
    w.__VQA_POST = (m: unknown) => posted.push(m);
    Object.defineProperty(document, 'readyState', { value: 'complete', configurable: true });
    try {
      new Function(CAPTURE_SCRIPT)();
      for (let i = 0; i < 80 && !posted.length; i++) await new Promise((r) => setTimeout(r, 25));
    } finally { globalThis.fetch = realFetch; }
    const m = posted[0] as { ok: boolean; facts: AppQaFacts };
    expect(m.ok).toBe(true);
    expect(ready).toBe(true);
    expect(fetched.some((u) => u.includes('latin.woff2'))).toBe(true);
    expect(fetched.some((u) => u.includes('cyr.woff2'))).toBe(false);
    const embed = String(opts[0].fontEmbedCSS ?? '');
    expect(embed).toMatch(/@font-face/);
    expect(embed).toMatch(/url\(data:font\/woff2;base64,/);
    expect(embed).not.toMatch(/cyr\.woff2|U\+0400/);
  });
});

describe('game Settings: colour-blind marker label fits', () => {
  const root = 'templates/vibe-game-3d/src/engine/';
  it('short label in en/pt-BR/es and the select fills a wider column', () => {
    const ui = fs.readFileSync(root + 'ui.ts', 'utf8'); const i18n = fs.readFileSync(root + 'i18n.ts', 'utf8'); const st = fs.readFileSync(root + 'styles.ts', 'utf8');
    expect(ui).toContain('tr("Colour-blind safe")'); expect(ui).not.toContain('High-visibility (colour-blind safe)');
    expect(i18n).toContain('"Colour-blind safe": "Para daltônicos"'); expect(i18n).toContain('"Colour-blind safe": "Para daltónicos"');
    for (const l of ['Colour-blind safe', 'Para daltônicos', 'Para daltónicos']) expect(l.length).toBeLessThanOrEqual(18);
    expect(st).toMatch(/\.vgk-row select \{ width: 100%; min-width: 0;/);
    expect(st).toMatch(/\.vgk-settings \.vgk-row \{ grid-template-columns: minmax\(0, 1fr\) minmax\(200px, 240px\); \}/);
  });
});
