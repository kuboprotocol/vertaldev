// Gera supabase/functions/_shared/vertalHallmarkThemes.generated.ts a partir de um checkout do Hallmark
// (https://github.com/Nutlope/hallmark, MIT). Só lê o cabeçalho, o bloco :root e os links de fonte de cada
// tema em skills/hallmark/references/themes/<slug>.md. Não copia scripts nem imagens.
//
//   git clone https://github.com/Nutlope/hallmark.git /caminho/hallmark && git -C /caminho/hallmark checkout 04977e1
//   node scripts/vertal-hallmark-design/build-themes.mjs /caminho/hallmark
//
// O arquivo gerado é versionado; rodar de novo só quando subir o commit de referência do Hallmark
// (atualize HALLMARK_COMMIT abaixo e o THIRD_PARTY_NOTICES.md juntos).
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HALLMARK_COMMIT = '04977e15f3dfd6ee4b74c887dac3eb52665d6c92';
const HALLMARK_VERSION = '2.0.0';
/** Só os tokens que o guia usa (o resto do tema fica de fora para caber no teto de tokens). */
const KEEP = [
  'color-paper', 'color-paper-2', 'color-ink', 'color-ink-2', 'color-muted', 'color-rule',
  'color-accent', 'color-accent-ink', 'color-focus',
  'font-display', 'font-body', 'font-outlier',
  'radius-card', 'radius-pill', 'tracking-display', 'display-weight',
];

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const OUT = path.join(ROOT, 'supabase/functions/_shared/vertalHallmarkThemes.generated.ts');

const src = process.argv[2];
if (!src) {
  console.error('uso: node scripts/vertal-hallmark-design/build-themes.mjs <checkout do hallmark>');
  process.exit(1);
}
const head = execFileSync('git', ['-C', src, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (head !== HALLMARK_COMMIT) {
  console.error(`checkout do Hallmark em ${head}, esperado ${HALLMARK_COMMIT}`);
  process.exit(1);
}

const dir = path.join(src, 'skills/hallmark/references/themes');
const themes = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort()) {
  const text = readFileSync(path.join(dir, file), 'utf8');
  const header = text.split(/^---$/m)[1] ?? '';
  const field = (k) => (header.match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1] ?? '').trim();
  const root = text.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  const tokens = {};
  for (const m of root.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    if (KEEP.includes(m[1]) && !(m[1] in tokens)) tokens[m[1]] = m[2].replace(/\s+/g, ' ').trim();
  }
  const fonts = [...new Set(text.match(/https:\/\/(?:fonts\.googleapis\.com|api\.fontshare\.com)[^\s)"'`<>]+/g) ?? [])];
  const [band] = field('paper').split(/\s+/);
  const display = field('display').split(/\s+/).slice(1).join(' ');
  themes.push({
    slug: field('slug'),
    name: field('name'),
    genre: field('genre'),
    band,
    display,
    material: field('material'),
    keywords: field('keywords').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    tokens,
    fonts,
  });
}
if (themes.length < 40) throw new Error(`só ${themes.length} temas lidos`);
for (const t of themes) {
  for (const k of ['color-paper', 'color-ink', 'color-accent', 'font-display']) {
    if (!t.tokens[k]) throw new Error(`${t.slug}: token ${k} ausente`);
  }
}

const body = `// GERADO por scripts/vertal-hallmark-design/build-themes.mjs. NÃO EDITE À MÃO.
// Catálogo de temas do Hallmark (https://github.com/Nutlope/hallmark), MIT, Copyright (c) 2026 Hallmark contributors.
// Commit ${HALLMARK_COMMIT}, skill v${HALLMARK_VERSION}. Ver THIRD_PARTY_NOTICES.md.

export interface VertalHallmarkTheme {
  slug: string;
  name: string;
  genre: "editorial" | "modern-minimal" | "playful" | "atmospheric" | string;
  /** Faixa do papel: light / mid / dark. */
  band: string;
  display: string;
  material: string;
  keywords: string[];
  tokens: Record<string, string>;
  fonts: string[];
}

export const VERTAL_HALLMARK_SOURCE = {
  repo: "https://github.com/Nutlope/hallmark",
  commit: "${HALLMARK_COMMIT}",
  version: "${HALLMARK_VERSION}",
  license: "MIT",
} as const;

export const VERTAL_HALLMARK_THEMES: VertalHallmarkTheme[] = [
${themes.map((t) => `  ${JSON.stringify(t)}`).join(',\n')},
];
`;
writeFileSync(OUT, body);
console.log(`${themes.length} temas → ${path.relative(ROOT, OUT)}`);
