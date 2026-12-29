// @vitest-environment node
// Vertal Game Kit 3D v4.2.1 (fase 11, 2026-12-28): the objective light column is a far guide only — it no longer stands as a
// big translucent pillar inside play moments and close-ups.
import { describe, expect, it } from 'vitest';
import { VGK_PATCH } from '../../templates/vibe-game-3d/src/engine/version';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('v4.2.1 objective light column', () => {
  it('patch 4.2.1 is in the generated template', () => {
    expect(VGK_PATCH).toMatch(/^4\.(2\.[1-9]|[3-9]\.\d+)$/);
    expect(file('src/engine/version.ts')).toMatch(/4\.2\.1/);
  });
  it('narrower column with a soft alpha ramp (no hard ring at its foot)', () => {
    const g = file('src/engine/game.ts'), w = file('src/engine/world.ts');
    expect(g).toMatch(/CylinderGeometry\(0\.04, 0\.28, 6, 12, 1, true\)/);
    expect(g).toMatch(/alphaMap: beamAlpha\(\)/);
    expect(w).toMatch(/export function beamAlpha\(\)/);
  });
  it('fades near the objective and during play (actions, swings, sitting), keeps the gem; QA reads the faded beam', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/smoothstep\(dp, 2\.5, 7\)/);
    expect(g).toMatch(/this\.beamQuiet = 6/);
    expect(g).toMatch(/!!this\.playRide \|\| !!this\.playSit \|\| !!this\.playerPush/);
    expect(g).toMatch(/this\.beamFade > 0\.3/);
    expect(g).toMatch(/beam: \+g\.beamFade\.toFixed\(2\)/);
  });
  it('see-through effects are left out of the ambient-occlusion pass (no dark AO bands along the column / shafts)', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/this\.aoSkipFx\(ao\); c\.addPass\(ao\)/);
    expect(g).toMatch(/m\.transparent && !m\.depthWrite\) o\.visible = false/);
    expect(g).toMatch(/isSprite/); // the marker's glow is a sprite
  });
});
