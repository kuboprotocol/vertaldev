// @vitest-environment node
// PROVISIONING · engine guard: no motor (chatAgent, creative-router, runAction) só entram linhas NOVAS marcadas PROVISIONING.
import { describe, expect, it } from 'vitest';

describe('PROVISIONING · engine guard', () => {
  it('só libera linhas novas marcadas, nos arquivos da lista', async () => {
    const { provisioningAllow, PROVISIONING_LINE } = await import('../../scripts/vertal-code-ai/engine-guard.mjs');
    expect(PROVISIONING_LINE.test('// PROVISIONING')).toBe(true);
    const v = [
      "src/lib/chatAgent/runAction.ts: linha nova fora do Vertal Chat · Arquivos: case 'provision': return await runProvision(action, ctx); // PROVISIONING",
      'src/lib/chatAgent/runAction.ts: linha nova fora do Vertal Chat · Arquivos: const x = 1;',
      'supabase/functions/vibe-code-agent/index.ts: linha nova fora do VERTAL Code AI: foo // PROVISIONING',
    ];
    expect(provisioningAllow([...v])).toEqual(v.slice(1));
  });
  it('motor intacto neste branch', async () => {
    const { checkEngine } = await import('../../scripts/vertal-code-ai/engine-guard.mjs');
    let res: { violations: string[] } | null = null;
    try { res = checkEngine('origin/main'); } catch { res = null; } // sem origin/main (clone raso) o CI do guard cobre
    if (res) expect(res.violations).toEqual([]);
  });
});
