// @vitest-environment node
// Input Universal (UNIVERSAL_INPUT): engine guard — o App.tsx só ganha as duas linhas novas marcadas (import da área
// administrativa e a rota /admin/conectores, só para admin).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error módulo .mjs sem tipos
import { UNIVERSAL_INPUT_FLAGGED, UNIVERSAL_INPUT_LINE, universalInputAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

describe('engine guard (App.tsx só ganha as linhas do Input Universal)', () => {
  const root = path.resolve(__dirname, '../..');
  it('lista fechada e duas linhas marcadas no App.tsx', () => {
    expect(UNIVERSAL_INPUT_FLAGGED).toEqual(['src/App.tsx']);
    const lines = readFileSync(path.join(root, 'src/App.tsx'), 'utf8').split('\n').filter((l) => UNIVERSAL_INPUT_LINE.test(l));
    expect(lines).toHaveLength(2);
    expect(lines.some((l) => l.includes('path="/admin/conectores"') && l.includes('requireRoles={["admin"]}'))).toBe(true);
  });
  it('universalInputAllow só tira linhas do recurso no App.tsx', () => {
    const v = [
      'src/App.tsx: linha nova fora do x: const UniversalInputAdminPage = lazy(...)',
      'src/App.tsx: linha nova fora do x: const Outra = 1',
      'src/components/vertal-chat/VertalChat.tsx: linha nova fora do x: UniversalInput',
      'src/App.tsx: linha existente removida/alterada: UniversalInput',
    ];
    expect(universalInputAllow([...v])).toEqual([v[1], v[2], v[3]]);
  });
});
