// @vitest-environment node
// GAME_OFFLINE (2026-12-09): jogo publicado (web, PC, itch) leva as bibliotecas, as fontes e (no zip) as imagens dentro do pacote.
import { describe, expect, it, vi } from 'vitest';
// O cliente Supabase abre WebSocket ao importar; no ambiente node do CI (Node 20) não existe. O teste não usa a rede.
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/lib/vibePreview/loadProject', () => ({ loadProjectSnapshot: async () => [] }));
import path from 'node:path';
import { createRequire } from 'node:module';
import { bundleProject } from '@/lib/vibePreview/bundle';
import { gameZip, inlineFonts, localizeMedia } from '@/lib/gamePublish/buildGame';

const CDN: Record<string, string> = {
  'https://esm.sh/three@0.170.0': 'export * from "/three@0.170.0/es2022/three.mjs";',
  'https://esm.sh/three@0.170.0/es2022/three.mjs': 'export const REVISION = "170"; export class Scene {}',
  'https://esm.sh/three@0.170.0/examples/jsm/postprocessing/OutputPass.js': 'import { Scene } from "/three@0.170.0/es2022/three.mjs"; export class OutputPass { s = new Scene() }',
};
const ROOT = path.resolve(__dirname, '../..');
const rootRequire = createRequire(path.join(ROOT, 'package.json'));
function loadEsbuild() { try { return rootRequire('esbuild'); } catch { return createRequire(rootRequire.resolve('vite'))('esbuild'); } }
const esbuild = loadEsbuild();
const fakeFetch = (async (u: string) => (CDN[u] !== undefined ? new Response(CDN[u]) : new Response('nope', { status: 404 }))) as unknown as typeof fetch;

describe('GAME_OFFLINE: pacote do jogo sem internet', () => {
  const files = [
    { path: 'package.json', content: JSON.stringify({ dependencies: { three: '^0.170.0' } }) },
    { path: 'src/main.ts', content: 'import * as THREE from "three";\nimport { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";\nconsole.log(THREE.REVISION, new OutputPass());' },
  ];
  it('sem a opção: imports continuam no esm.sh (Preview igual a antes)', async () => {
    const r = await bundleProject(files, ['src/main.ts'], esbuild as never);
    expect(r.js).toContain('https://esm.sh/three@0.170.0');
  });
  it('inlineCdn: three.js e addons entram no bundle, nenhum import externo sobra', async () => {
    const r = await bundleProject(files, ['src/main.ts'], esbuild as never, { inlineCdn: { fetch: fakeFetch } });
    expect(r.js).not.toMatch(/from\s*["']https:\/\/esm\.sh/);
    expect(r.js).toContain('170');
  });
  it('fontes do Google viram data: URLs (só latin) e as imagens vão para assets/ do zip', async () => {
    const css = '/* cyrillic */\n@font-face { src: url(https://fonts.gstatic.com/c.woff2) }\n/* latin */\n@font-face { font-family: X; src: url(https://fonts.gstatic.com/l.woff2) format("woff2") }\n';
    const f = (async (u: string) => (u.startsWith('https://fonts.googleapis.com') ? new Response(css) : u.endsWith('l.woff2') ? new Response(new Uint8Array([1, 2, 3])) : u.endsWith('.jpg') ? new Response(new Uint8Array([9, 9])) : new Response('', { status: 404 }))) as unknown as typeof fetch;
    const html = '<html><head></head><body><script>const f="https://fonts.googleapis.com/css2?family=Fraunces&display=swap";const c="https://x.supabase.co/storage/v1/object/public/a/cover.jpg";</script></body></html>';
    const withFonts = await inlineFonts(html, f);
    expect(withFonts).toContain('<style data-vgk-fonts>');
    expect(withFonts).toContain('data:font/woff2;base64,AQID');
    expect(withFonts).not.toContain('c.woff2');
    const loc = await localizeMedia(withFonts, f);
    expect(loc.html).toContain('"assets/m001.jpg"');
    expect(loc.files[0].data).toEqual(new Uint8Array([9, 9]));
    const zip = gameZip({ title: 'T', html: loc.html, isGame: true, assets: [], binary: loc.files });
    expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(['index.html', 'assets/m001.jpg']));
  });
});

describe('VIBE_GAME_KIT v2: selo do self-test no Preview', () => {
  it('reconhece jogo do kit e escreve o resultado', async () => {
    const { isKitGameHtml, selfTestLabel } = await import('@/components/vibe-preview/GameSelfTest');
    expect(isKitGameHtml('<script>const c="vgk-canvas"; if (window.name === "vgk-selftest") {}</script>')).toBe(true);
    expect(isKitGameHtml('<div>app</div>')).toBe(false);
    expect(selfTestLabel({ type: 'vgk-selftest', ok: true, finished: true, chapters: 12, reached: 12, seconds: 38, errors: [] }, false)).toBe('Self-test: 12/12 capítulos ✓ (38 s)');
    expect(selfTestLabel({ type: 'vgk-selftest', ok: false, finished: false, chapters: 12, reached: 9, seconds: 20, errors: [] }, false)).toMatch(/parou no capítulo 9/);
    expect(selfTestLabel(null, true)).toMatch(/jogando sozinho/);
  });
});
