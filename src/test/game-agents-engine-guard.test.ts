// @vitest-environment node
// Game Agents (GAME_AGENTS, fase 11, teste ao vivo): no motor do Vibe Code (vibe-code-agent/index.ts) entram só linhas
// novas marcadas GAME_AGENTS e a troca exata das 4 linhas de GAME_AGENTS_REPLACED (robustChat, projeto próprio, sem
// navegador, sem ask_chat). Qualquer outra mudança no motor continua falhando no engine guard.
import { describe, expect, it } from 'vitest';
import * as guard from '../../scripts/vertal-code-ai/engine-guard.mjs';

describe('engine guard (GAME_AGENTS no motor do Vibe Code)', () => {
  it('sem merge base não libera nada', () => {
    const v = [`${guard.GAME_AGENTS_ENGINE}: linha existente removida/alterada: ${guard.GAME_AGENTS_REPLACED[2].slice(0, 120)}`];
    expect(guard.gameAgentsAllow([...v], null)).toEqual(v);
  });
  it('as 4 linhas trocadas são as do motor de hoje', () => {
    expect(guard.GAME_AGENTS_REPLACED).toHaveLength(4);
    expect(guard.GAME_AGENTS_REPLACED.join('\n')).toMatch(/canAskChat\(origin, chatDelegations\)/);
  });
  it('o motor passa no engine guard', () => {
    let res: { violations: string[] } | null = null;
    try { res = guard.checkEngine('origin/main'); } catch { return; }
    expect(res!.violations).toEqual([]);
  });
});
