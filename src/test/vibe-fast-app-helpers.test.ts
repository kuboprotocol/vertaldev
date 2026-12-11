// @vitest-environment node
// Fase 8 (10/12/2026, teste ao vivo "Estante da Gabi"): com os ajudantes do Vertal no excluded, o plano rápido escrevia
// src/lib/photo.ts / A11yBar.tsx próprios. O plano e os grupos agora citam os ajudantes e os exports deles.
import { describe, expect, it } from 'vitest';
import { APP_HELPERS } from '../../supabase/functions/_shared/vibeAppKit/appKit39';
import { FAST_APP_HELPERS, fastGroupInstruction, fastHelpersGroupRule, fastHelpersPlanRule, fastPlanInstruction, type FastPlan } from '../../supabase/functions/_shared/vibeFastBuild';

const plan: FastPlan = { summary: 'app', contract: '', files: [{ path: 'src/App.tsx', purpose: 'app' }] } as unknown as FastPlan;

describe('FAST_APP_HELPERS', () => {
  it('has exactly the APP_HELPERS paths, modules and exports', () => {
    const fromKit = Object.fromEntries(Object.values(APP_HELPERS).map((h) => [h.path, { module: h.module, exports: h.exports }]));
    // fase 10 C: vertalCollision também é ajudante do plano rápido (runtime de collision3d.ts, não de APP_HELPERS)
    const fromFast = Object.fromEntries(Object.entries(FAST_APP_HELPERS).filter(([p]) => p !== 'src/lib/vertalCollision.ts').map(([p, h]) => [p, { module: h.module, exports: h.exports }]));
    expect(fromFast).toEqual(fromKit);
  });
  it('plan rule only for helpers in excluded', () => {
    expect(fastHelpersPlanRule([])).toBe('');
    expect(fastHelpersPlanRule(['src/narration.audio.ts'])).toBe('');
    const r = fastHelpersPlanRule(['src/lib/vertalPhoto.ts']);
    expect(r).toContain('src/lib/vertalPhoto.ts');
    expect(r).not.toContain('vertalAccess');
    expect(fastPlanInstruction(['src/lib/vertalAccess.ts'])).toContain('AJUDANTES DO VERTAL');
    expect(fastPlanInstruction([])).not.toContain('AJUDANTES DO VERTAL');
  });
  it('group rule lists module and exports; group instruction stays the same without helpers', () => {
    const g = fastHelpersGroupRule(['src/lib/vertalAccess.ts', 'src/lib/vertal3dPerf.ts']);
    expect(g).toContain('lib/vertalAccess');
    expect(g).toContain('openAccessibilityPanel');
    expect(g).toContain('withLod');
    expect(g).not.toContain('vertalPhoto');
    expect(fastGroupInstruction(plan, plan.files)).toBe(fastGroupInstruction(plan, plan.files, []));
    expect(fastGroupInstruction(plan, plan.files, [])).not.toContain('AJUDANTES DO VERTAL');
    expect(fastGroupInstruction(plan, plan.files, ['src/lib/vertalPhoto.ts'])).toContain('filterCss');
  });
});
