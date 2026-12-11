// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { GAME_KIT_FILES, gameKitPromptBlock } from '../../supabase/functions/_shared/vibeGameKit/index';
import { GAME_KIT_CHAT_RULES, gameBrief } from '../../supabase/functions/_shared/vibeGameKit/core';
import { defaultOnline } from '../../supabase/functions/_shared/vibeGameKit/assets';
import { vgkOnlineCheck } from '../../supabase/functions/_shared/vibeGameKit/online';
import { GAME_PUBLISH_TOOL_PROMPT, parseGamePublishAction, wantsGamePublish } from '../../supabase/functions/_shared/gamePublish/chatTool';
// @ts-expect-error plain ESM script without types
import { androidManifest, androidPackageName, androidVersionCode, mainActivity } from '../../scripts/game-publish/android.mjs';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const P = '2314bead-a8ae-4343-90c5-badaa40d4eab';

describe('Game Kit 3.4 · Android export', () => {
  it('package name, versionCode and manifest are valid', () => {
    expect(androidPackageName('The Old Man with the Big Sack', P)).toBe('dev.vertal.games.theoldmanwiththebigsack.g2314bead');
    expect(androidPackageName('3D Ação!', '')).toBe('dev.vertal.games.g3dacao');
    const v = androidVersionCode('202612091800');
    expect(v).toBeGreaterThan(3_000_000); expect(v).toBeLessThan(2 ** 31);
    expect(androidVersionCode('202612091801')).toBe(v + 1);
    const m = androidManifest({ pkg: 'dev.vertal.games.x', title: 'A & B', versionCode: 5, versionName: '1' });
    expect(m).toMatch(/android.permission.INTERNET/); expect(m).toMatch(/A &amp; B/); expect(m).toMatch(/sensorLandscape/);
  });
  it('the app serves the game from assets under an https origin with touch on', () => {
    const j = mainActivity('dev.vertal.games.x');
    expect(j).toMatch(/https:\/\/appassets\.androidplatform\.net\//); expect(j).toMatch(/index\.html\?mobile=1/);
    expect(j).toMatch(/getAssets\(\)\.open\("game" \+ p\)/);
  });
  it('runner builds android jobs; server accepts android and .apk/.aab uploads; migration widens the provider check', () => {
    expect(fs.readFileSync('scripts/game-publish/runner.mjs', 'utf8')).toMatch(/job\.provider === 'android'\) outcome = await publishAndroid/);
    const e = fs.readFileSync('supabase/functions/_shared/gamePublish/edge.ts', 'utf8');
    expect(e).toMatch(/"desktop", "android"\]/); expect(e).toMatch(/\\\.\(zip\|apk\|aab\)\$/); expect(e).toMatch(/op === "online_check"/);
    expect(fs.readFileSync('supabase/migrations/20261209210000_game_publish_android.sql', 'utf8')).toMatch(/'desktop', 'android'/);
    expect(fs.readFileSync('src/components/game-publish/PublishGameButton.tsx', 'utf8')).toMatch(/store: 'android'/);
  });
});

describe('Game Kit 3.4 · Vertal Chat + Vibe Code integration', () => {
  it('chat tool can open Android export and run the live online check', () => {
    expect(parseGamePublishAction({ op: 'open', store: 'android' })).toEqual({ tool: 'game_publish', op: 'open', store: 'android' });
    expect(parseGamePublishAction({ op: 'online_check', project: P })).toEqual({ tool: 'game_publish', op: 'online_check', project: P });
    expect(parseGamePublishAction({ op: 'online_check' })).toBeNull();
    expect(GAME_PUBLISH_TOOL_PROMPT).toMatch(/online_check/);
    expect(wantsGamePublish(['quero o APK do meu jogo'])).toBe(true);
    expect(wantsGamePublish(['exportar android'])).toBe(true);
  });
  it('the brief interview asks about achievements, voices and mobile', () => {
    expect(GAME_KIT_CHAT_RULES).toMatch(/conquistas \(sim/); expect(GAME_KIT_CHAT_RULES).toMatch(/Mobile Android/);
    expect(gameBrief(['um jogo com conquistas, vozes e para android']).have).toMatchObject({ achievements: expect.any(String), voices: expect.any(String), mobile: expect.any(String) });
  });
  it('Vibe Code prompt + engine: online by default, touch on mobile, live check API', () => {
    expect(gameKitPromptBlock({ existing: false })).toMatch(/não escreva config\.online/);
    expect(defaultOnline('export const config = { title: "X", lang: "pt" }', P)).toEqual({ project: P, leaderboard: { title: 'Mais rápidos', score: 'time' } });
    expect(defaultOnline('export const config = { online: { project: "x" } }', P)).toBeNull();
    expect(file('src/engine/game.ts')).toMatch(/config\.online \|\| !a\.online/);
    expect(file('src/engine/game.ts')).toMatch(/onlineCheck: \(achievement\?: string\) => g\.online\.selfCheck/);
    expect(file('src/engine/input.ts')).toMatch(/mobile=1/);
    expect(file('src/engine/version.ts')).toMatch(/"(3\.([4-9]|[1-9][0-9])|4\.[0-9]+)\.[0-9]+"/);
  });
  it('vgkOnlineCheck does unlock → save → load → score', async () => {
    let saved: unknown = null; const ops: string[] = [];
    const fake = (async (_u: string, init: { body: string }) => {
      const b = JSON.parse(init.body); ops.push(b.op);
      if (b.op === 'save_put') saved = b.data;
      const body = b.op === 'save_get' ? { ok: true, data: saved } : b.op === 'score' ? { ok: true, top: [] } : { ok: true };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await vgkOnlineCheck('https://x/get-games?vgk=1', P, { fetchImpl: fake });
    expect(r.ok).toBe(true); expect(ops).toEqual(['unlock', 'save_put', 'save_get', 'score']);
  });
});
