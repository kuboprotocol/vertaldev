// @vitest-environment jsdom
// Vertal Dev · fase 9 (absorção do motor 4.0 "personagens vivos"): vertalCharacters para qualquer app (3D e talking head 2D).
import { describe, expect, it } from 'vitest';
import { createCharacter, findBones, readLine, startTalkingHead, EMOTIONS, GESTURES } from '../../templates/vertal-app-kit/vertalCharacters';
import { APP_HELPERS, applyHelpers, helperEnabled, helperRuntime, helpersPromptBlock, wantedHelpers } from '../../supabase/functions/_shared/vibeAppKit/appKit39';
import { FAST_APP_HELPERS } from '../../supabase/functions/_shared/vibeFastBuild';
import { APP_KIT_CHAT_RULES } from '../../supabase/functions/_shared/vibeAppKit/chat';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';

const bone = (name: string, x = 0, y = 0, z = 0) => ({ name, rotation: { x, y, z } });
const model = () => { const bs = [bone('mixamorig:Hips'), bone('mixamorig:Spine2'), bone('mixamorig:Neck'), bone('mixamorig:Head'), bone('mixamorig:LeftArm', 0, 0, 1.2), bone('mixamorig:RightArm', 0, 0, -1.2), bone('mixamorig:LeftForeArm'), bone('mixamorig:RightForeArm')]; return { bs, traverse: (f: (o: ReturnType<typeof bone>) => void) => bs.forEach(f) }; };

describe('vertalCharacters (any app)', () => {
  it('finds Mixamo bones and keeps a character alive (never frozen), around its own pose', () => {
    const m = model(); const b = findBones(m);
    expect(Object.keys(b).sort()).toEqual(['armL', 'armR', 'foreL', 'foreR', 'head', 'hips', 'neck', 'torso']);
    const c = createCharacter(b);
    for (let i = 0; i < 300; i++) c.update(1 / 30);
    expect(c.energy()).toBeGreaterThan(0.02);
    expect(Math.abs(m.bs[4].rotation.z - 1.2)).toBeLessThan(0.6); // the T-pose arm stays near its own rest
  });
  it('lines drive face + gesture; faces ease toward the emotion', () => {
    expect(readLine('Hahaha!')).toMatchObject({ emotion: 'laugh', gesture: 'laugh' });
    expect(readLine('Não sei, talvez.').gesture).toBe('shrug');
    expect(readLine('Gracias por todo.').gesture).toBe('nod');
    const c = createCharacter({}); c.emotion('surprised'); for (let i = 0; i < 40; i++) c.update(1 / 30);
    expect(c.face().eye).toBeGreaterThan(1.2); expect(Object.keys(EMOTIONS)).toHaveLength(14);
    for (const k of ['hit', 'punch', 'slap', 'shove']) expect(GESTURES).not.toHaveProperty(k);
  });
  it('talking head writes the CSS variables', async () => {
    const el = document.createElement('div'); const h = startTalkingHead(el); h.talking(true); h.say('Olha!');
    await new Promise((r) => setTimeout(r, 80));
    expect(el.style.getPropertyValue('--vc-mouth-open')).not.toBe(''); expect(el.style.getPropertyValue('--vc-eye')).not.toBe('');
    h.stop();
  });
  it('wired into Vibe Code (asks → helper, runtime, prompt, fast plan) and Vertal Chat; kill switches', () => {
    expect(APP_HELPERS.characters.path).toBe('src/lib/vertalCharacters.ts');
    expect(wantedHelpers('um app com avatar que fala e expressões faciais')).toContain('characters');
    expect(wantedHelpers('jogo 3D com NPCs andando pela vila')).toContain('characters');
    expect(wantedHelpers('lista de compras')).not.toContain('characters');
    expect(helperEnabled({ VERTAL_VIBE_APP_CHARACTERS_ENABLED: 'false' }, 'characters')).toBe(false);
    expect(helperEnabled({ VERTAL_VGK_KILL: 'characters' }, 'characters')).toBe(false);
    expect(helperRuntime('characters')).toMatch(/export function startTalkingHead/);
    expect(helpersPromptBlock(['characters'])).toMatch(/Personagens vivos/);
    const prop = new Map([['src/App.tsx', { content: 'import { createCharacter } from "./lib/vertalCharacters";' }]]);
    expect(applyHelpers(prop, [])).toContain('characters'); expect(prop.get('src/lib/vertalCharacters.ts')?.content).toMatch(/createCharacter/);
    expect(FAST_APP_HELPERS['src/lib/vertalCharacters.ts'].exports).toEqual(APP_HELPERS.characters.exports);
    expect(APP_KIT_CHAT_RULES).toMatch(/personagens vivos do Vertal/);
  });
  it('engine test API: watch(id) frames someone for screenshots / tests', () => {
    expect(GAME_KIT_FILES.find((f) => f.path === 'src/engine/game.ts')?.content).toMatch(/watch: \(id: string, dist = 4\.5, ang = 0\.6\) =>/);
  });
});
