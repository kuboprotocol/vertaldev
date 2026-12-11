// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/index';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('Vertal Game Kit 3.3 · dialogue camera + stylized library characters', () => {
  it('rigs keep their carried props so the camera can keep them out of the face', () => {
    expect(file('src/engine/characters.ts')).toMatch(/props: \[sack, cane\]/);
    expect(file('src/engine/humanoid.ts')).not.toMatch(/rig\.props\s*=\s*\[\]/);
  });
  it('dialogue shot prefers the speaker front 3/4 and rejects shots blocked by props or people', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/base = sp\.yaw \+ side \* 0\.6/);
    expect(g).toMatch(/blockers\.push\(\.\.\.a\.rig\.props\)/);
    expect(g).toMatch(/hidden \? -5 : 0/);
    expect(g).toMatch(/this\.shot\.key !== key/); // v3.5: the shot director re-frames on a new shot (kind/speaker/listener)
  });
  it('stylized games use the CC0 library bodies by default, storybook rig stays as opt-out and fallback', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/characterModels !== "storybook"/);
    expect(g).toMatch(/dressRig\(a\.rig, a\.def, \{ stylized \}\)/);
    expect(file('src/engine/types.ts')).toMatch(/characterModels\?: "library" \| "storybook"/);
    expect(file('src/engine/version.ts')).toMatch(/"(3\.([4-9]|[1-9][0-9])|4\.[0-9]+)\.[0-9]+"/);
  });
});

describe('Game Kit 3.4 · test API', () => {
  it('only a goto step avoids people on the spot (interact/talk keep their exact target, the self-test needs it)', () => {
    expect(file('src/engine/game.ts')).toMatch(/if \(at && s\.type === "goto"\) for \(const a of g\.actors\.values\(\)\)/);
  });
});
