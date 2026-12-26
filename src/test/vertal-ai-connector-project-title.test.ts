// Regressão (07/12/2026): o /connector do vertal-ai-api fazia select("id, name") em public.projects, que não tem "name".
// O PostgREST devolvia erro, o projeto vinha null e status/activate com projectId respondiam 404 "Projeto não encontrado":
// a linha "Vertal AI" sumia do painel CONNECTORS do Vibe Code e o cartão "Ativar Vertal AI" não ativava num projeto.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROJECT_COLUMNS, projectLabelOf } from '../../supabase/functions/_shared/vertalAiConnector';

const root = resolve(__dirname, '../..');

describe('vertal-ai-api /connector lê o projeto com colunas que existem', () => {
  it('não pede a coluna inexistente "name"', () => {
    const cols = PROJECT_COLUMNS.split(',').map((c) => c.trim());
    expect(cols).toContain('id');
    expect(cols).toContain('title');
    expect(cols).not.toContain('name');
  });

  it('connector.ts usa PROJECT_COLUMNS (sem select literal com name)', () => {
    const src = readFileSync(resolve(root, 'supabase/functions/vertal-ai-api/connector.ts'), 'utf8');
    expect(src).toContain('.select(PROJECT_COLUMNS)');
    expect(src).not.toMatch(/from\("projects"\)\.select\("[^"]*\bname\b/);
  });

  it('rótulo vem do title', () => {
    expect(projectLabelOf({ title: '  Pizzaria Bot  ' })).toBe('Pizzaria Bot');
    expect(projectLabelOf({ title: null })).toBe('');
    expect(projectLabelOf(null)).toBe('');
    expect(projectLabelOf({ title: 'x'.repeat(200) })).toHaveLength(80);
  });
});
