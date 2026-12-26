// @vitest-environment node
// Layout novo do Vertal Dev (VERTAL_APP_SHELL): guarda do motor aceita só as linhas novas marcadas.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VERTAL_APP_SHELL_FLAGGED, VERTAL_APP_SHELL_LINE, vertalAppShellAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

describe('engine guard (só linhas novas marcadas VERTAL_APP_SHELL)', () => {
  const root = path.resolve(__dirname, '../..');
  it('lista fechada e as linhas marcadas', () => {
    expect(VERTAL_APP_SHELL_FLAGGED).toEqual(['src/App.tsx', 'src/components/vertal-chat/VertalChat.tsx']);
    const count = (f: string) => readFileSync(path.join(root, f), 'utf8').split('\n').filter((l) => /VERTAL_APP_SHELL/.test(l)).length;
    expect(count('src/App.tsx')).toBe(5);
    expect(count('src/components/vertal-chat/VertalChat.tsx')).toBe(1);
  });
  it('vertalAppShellAllow só tira linhas novas do recurso nesses arquivos', () => {
    const v = [
      'src/App.tsx: linha nova fora do x: {vertalShellEnabled() && <Route path={SHELL_ROUTES.chat}',
      'src/App.tsx: linha nova fora do x: const outra = 1',
      'src/components/vibe-code/VibeCodeBox.tsx: linha nova fora do x: VERTAL_APP_SHELL',
      'src/components/vertal-chat/VertalChat.tsx: linha existente removida/alterada: VERTAL_APP_SHELL',
    ];
    expect(vertalAppShellAllow([...v])).toEqual([v[1], v[2], v[3]]);
    expect(VERTAL_APP_SHELL_LINE.test('VertalHomePage')).toBe(true);
  });
});
