// @vitest-environment node
// Vertal Chat ↔ Notebook · Skills: engine guard — o creative-router só ganha linhas NOVAS marcadas NOTEBOOK_SKILLS e
// as skills entram como mensagem de DADOS, nunca no prompt de sistema.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error módulo .mjs sem tipos
import { NOTEBOOK_SKILLS_FLAGGED, NOTEBOOK_SKILLS_LINE, notebookSkillsAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

const root = path.resolve(__dirname, '../..');
const read = (f: string) => readFileSync(path.join(root, f), 'utf8');

describe('engine guard (motor só ganha linhas do Notebook Skills)', () => {
  it('lista fechada', () => {
    expect(NOTEBOOK_SKILLS_FLAGGED).toEqual(['supabase/functions/creative-router/index.ts']);
  });
  it('creative-router: import + rota + campo do contexto + 2 linhas de DADOS', () => {
    const lines = read('supabase/functions/creative-router/index.ts').split('\n').filter((l) => NOTEBOOK_SKILLS_LINE.test(l));
    expect(lines).toHaveLength(5);
    expect(lines.some((l) => l.includes('body?.tool === "notebook_skills"'))).toBe(true);
    expect(lines.some((l) => l.includes('brain.window = [notebookSkillsMsg, ...brain.window]'))).toBe(true);
    for (const l of lines) expect(/system\s*[:=+]|buildAgentSystemPrompt|withPersonaV3/.test(l.split('//')[0])).toBe(false);
  });
  it('notebookSkillsAllow só tira linhas do recurso nos arquivos da lista', () => {
    const v = [
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const notebookSkillsMsg = 1',
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const outra = 1',
      'supabase/functions/_shared/chatAgent.ts: linha nova fora do x: const notebookSkillsMsg = 1',
      'supabase/functions/creative-router/index.ts: linha existente removida/alterada: const notebookSkillsMsg = 1',
    ];
    expect(notebookSkillsAllow([...v])).toEqual([v[1], v[2], v[3]]);
  });
});
