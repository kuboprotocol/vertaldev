// Regressão (ao vivo, 2026-12-08): pedido em português gerava arte com "APP LAUNCH" / "COMING SOON".
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const src = readFileSync(resolve(__dirname, '../../supabase/functions/creative-design/index.ts'), 'utf8');

describe('creative-design: idioma do texto na arte', () => {
  it('o prompt pede os textos no idioma do pedido', () => {
    expect(src).toMatch(/const TEXT_LANGUAGE_DIRECTIVE =[\s\S]*mesmo idioma do pedido do cliente/);
    const build = src.slice(src.indexOf('function buildPrompt('), src.indexOf('async function generateVariant('));
    expect(build).toContain('TEXT_LANGUAGE_DIRECTIVE');
    // Texto longo saía com grafia trocada ("LANLAMENTO", "BAIXE AGOVA"): pede pouco texto e grafia correta.
    expect(src).toMatch(/Use pouco texto[\s\S]*grafia correta/);
  });
});
