# Vertal Game Kit 3D · v3.4 (2026-12-09)

Laércio's ask (2026-12-09): make "The Old Man with the Big Sack" look much more realistic, and make game creation in
Vertal Chat and Vibe Code significantly better. Everything here is behind the existing kit flag
(`VERTAL_VIBE_GAME_KIT_*`, default: only his account) plus one new flag for generated art.

## Engine v2 (`templates/vibe-game-3d`, every kit game gets it on its next Vibe Code run)

| Area | What changed |
| --- | --- |
| Surfaces | `engine/textures.ts`: procedural PBR sets painted at load (albedo + normal + roughness): grass, dirt, cobble, asphalt, plaster, clay roof tiles, wood, bark, leaves, fabric, wool, burlap, skin, metal. No downloaded art → nothing to license, works offline. |
| World | Gable roofs with eaves and ridge, framed windows with sills and shutters, panelled doors and steps, chimneys, tapered textured trees with branches, tufted grass that sways, textured roads with proper UVs, cloud sky shader with sun/moon glow that also lights the scene (PMREM environment). |
| Characters | Jointed rig (hips/knees/ankles, shoulders/elbows, neck), lathe-shaped torso, faces with eyes that blink, brows and a talking mouth, hair caps, felt fedora / straw hat / cap, long ragged coat, cane, burlap sack slung over the shoulder with a rope to the hand. New walk/idle/talk/cane animation. |
| Rendering | AgX tone mapping, PCF soft shadows (1024/2048), post-processing: bloom (medium/high) and GTAO ambient occlusion (high), MSAA render targets. Presets low / medium / high; drops one preset by itself if the machine stays under ~26 fps. |
| Camera | Ray test against houses, walls, stalls, trunks and terrain (third-person and dialogue cameras); actors right in front of the lens are hidden. |
| UI | Controls hint, action prompt and noise meter hide while a dialogue or choice is on screen. Characters without portrait art get a 3D head-and-shoulders portrait rendered by the engine (no more letter placeholders). |
| Music | `config.art.music` (or generated `assets.music`) plays on the title and ending screens. |
| Playtest | `engine/playtest.ts` checks at boot that every objective, start spot and NPC is reachable (not inside a building, inside the map) and logs `[playtest] …` → Fix errors. |
| Self-test | `?autoplay=1` or a frame named `vgk-selftest` plays the whole story by itself and posts `{ type: "vgk-selftest", ok, finished, reached, errors }` to the parent; a stuck step is logged as `[selftest] …`. |

Performance: the low preset has no shadows/post and fewer grass tufts; textures are 256 px on low, 512 px otherwise.

## Engine v3 · realism tier "cinematic" (2026-12-09, phase 2)

`config.realism = "cinematic"` (the agent writes it when the request or the GAME SPEC asks for realism; `gameRealism()` /
`gameRealismBlock()` add a hard hint). Without it the game stays **stylized** (storybook look, default for kids and book games).

| Area | What the cinematic tier adds |
| --- | --- |
| People | `engine/humanoid.ts`: rigged human bodies (65-bone skeleton) from Vertal's CC0 library, dressed from `CharacterLook`: a smoothed garment shell for shirt/coat, trousers/skirt (no body relief under fabric), skin tinted to `look.skin`, shoes, hair/beard/brows meshes tinted to `look.hair`, hats, glasses, cane and sack attached to bones. Kids keep child proportions (bigger head, narrower chest). AnimationMixer clips: idle, talking, walk (elders: slower formal walk + stoop), jog, crouch, sit, sit-talking. The storybook rig stays underneath as the fallback (loading, offline, `low` preset) and for sleeping. |
| Light | Real HDR skies (Poly Haven, CC0) as image-based light per time of day; the painted sky stays as the background. |
| Camera | Colour grading + vignette per time of day; conversations get depth of field (BokehPass focused on the speakers) and a light letterbox. |
| World | Water (`world.water` or prop `"pond"`, rippling clear-coat surface, solid for walking), denser grass, generated surface photos (`assets.textures`) with derived normal + roughness maps. |
| Preset | New graphics preset **Cinematic** (Settings), default for cinematic games until the player picks one; steps down by itself cinematic → high → medium → low under ~26 fps. |
| Fixes (all games) | A character told to sit where there is nothing to sit on gets a wooden stool (no more sitting in mid-air). A spot inside a stall/table/wall moves people to the nearest free ground (no more hidden behind a stall). The self-test pauses drawing while it plays (fast, no false "stuck" on slow GPUs). |

**Asset library** (`engine/library.ts`, `LIB_BASE` = Supabase public bucket `vgk-library/v1`, mirrored unchanged except
textures downscaled to 1024 px JPEG): Quaternius Universal Base Characters + Universal Animation Library, Poly Haven HDRIs —
all CC0 1.0; list and sources in `vgk-library/v1/LICENSES.md`; Credits show the licence lines automatically.
Offline zips (PC/Steam/itch) copy the library into `assets/vgk-library/v1/` (`VGK_LIBRARY_FILES` in `buildGame.ts`; a test keeps both lists in sync).

Rollback: remove `realism` from a game's config (or pick High in Settings); engine: revert the template + `node scripts/game-kit/build-template.mjs`.

## Engine v3.1 · voiced dialogue + Asset Studio (2026-12-09, phase 2 · PR 2)

| Area | What changed |
| --- | --- |
| Voices (engine) | `config.art.voices` / `assets.voices` map `lineKey(who, text)` (FNV-1a, `engine/util.ts`) → an mp3. The engine plays the recording under the subtitle (music ducked to 35%), stops it on the next line, and plays kids' lines a touch brighter (1.07×) and elders' a touch deeper (0.94×). No recording → the old soft murmur. The self-test never loads voices. |
| Asset Studio (Vibe Code) | `assetsStep.ts` after the kit is applied: portraits + cover (as before), **surface textures** for cinematic games (grass, plaster, cobble), a **theme** (instrumental, Vertal Music Generator) when the game has none, and **voiced lines** (`voices.ts`): every `{ who, text }` in `src/game/**` is cast to a Vertal preset voice (female/male × en/pt/es; narrator and children = the female preset; `CharacterDef.voice` overrides), recorded through `creative-music` `voice_chat_*` as the user (chat-voice price: 1 credit per 1,500 characters; lines grouped in replies of ≤ 60 lines), copied to the public audio bucket `kubo-music/game-voices/<user>/<game>/<key>.mp3` (`public-assets` only takes images/video). At most 120 lines / 150 s per run; the next run continues. |
| Camera | Dialogue shots also need a clear view of the speakers' bodies (no more shot from behind a low wall) and prefer the speaker's front. |
| Offline zips | Up to 600 media files / 400 MB are copied into `assets/` (one mp3 per line). |

Flags: `VERTAL_VIBE_GAME_VOICES_ENABLED` / `VERTAL_VIBE_GAME_VOICES_USER_IDS` (empty = only Laércio; `false` = off). Textures/theme ride on `VERTAL_VIBE_GAME_ASSETS_*`.
Rollback: flag off (nothing is recorded; games keep the voices they have) or remove `voices` from `src/game/assets.ts`.

## Engine v3.2 · online services, interface languages, Steam achievements (2026-12-09, phase 2 · PR 3)

| Area | What changed |
| --- | --- |
| Languages | `engine/i18n.ts`: every menu, prompt, toast and minigame string in English, Portuguese (BR) and Spanish; `config.lang` (the story's language) picks it. |
| Achievements | `config.achievements` ([{ id, title, description, on, hidden? }], `on` = `chapter:<id>` · `ending` · `flag:<name>` · `minigame:<chapterId>`): toast + 🏆 list in the title menu, kept on the device, synced when online; window event `vgk:achievement` {id, steam} for desktop/Steam wrappers. |
| Online (published games) | `config.online = { project, leaderboard?: { title, score: "time" \| "choices" }, analytics? }` → `engine/online.ts` talks to `get-games?vgk=1`: cloud save (per device key, restores Continue when local storage was cleared), unlock sync, one leaderboard (best score per player, top 10) with generated names only ("Kind Otter 42" — no typed names, kids safe), anonymous play stats **only after the player says yes** (asked once; Settings toggle). Quiet in `?test=1` / self-test; offline → nothing breaks. |
| Server | `get-games` answers `POST ?vgk=1` before its login check (`_shared/vibeGameKit/online.ts`; `verify_jwt = false` for get-games in config.toml — the user path still checks the token itself). Tables `vgk_saves`, `vgk_unlocks`, `vgk_scores`, `vgk_events` (migration `20261209170000_vgk_online.sql`, additive, RLS on, no policies → service role only). Flag `VERTAL_VGK_ONLINE_ENABLED` / `_USER_IDS`: the project's owner must be listed (empty = only Laércio). |
| Steam | PC/Steam zips carry `steam/achievements.json` + `.csv` (API names `ACH_<ID>`) to create the same achievements in Steamworks. |
| Agent | The Vibe Code prompt asks for `config.lang` and 5–10 gentle achievements tied to the story. `config.online.project` is filled by Vertal (opt-in per game for now). |

Rollback: flag off (`VERTAL_VGK_ONLINE_ENABLED=false` → 404 and games play offline); remove `online`/`achievements` from a game's config.

## Engine v3.3 · dialogue camera + stylized library characters (2026-12-09, phase 3 · PR 1)

| Area | What changed |
| --- | --- |
| Dialogue camera | Starts from the speaker's **front 3/4** (≈35° off their nose, on the listener's side), scores every candidate on how frontal it is, and rejects any angle where a **carried prop** (sack, cane — `Rig.props`, kept even after the cinematic body moves them onto bones) or **another person** sits between the lens and the speaker's face. Re-frames when the speaker changes. Checked on "The Old Man with the Big Sack" ch4 (Seu Bento on the bakery wall): face in view, sack behind him. |
| Characters (stylized tier) | Stylized games now also use the CC0 rigged bodies (Quaternius Universal Base Characters + Universal Animation Library, same library and licence lines as the cinematic tier) dressed from `CharacterLook`, with **storybook proportions** (head ×1.22 adults / ×1.12 extra on kids, who already have child proportions) and **soft painted skin** (no pore/muscle maps). Real walk/idle/talk/sit clips instead of the puppet rig. `config.characterModels = "storybook"` keeps the procedural rig; the low preset, offline-without-library and sleeping poses still use it as the fallback. `?chars=storybook|library` compares both. |
| Test API | `__game.speaker`, `__game.actors`; `toObjective()` no longer drops the player onto someone sitting on the goal spot. |

Rollback: `characterModels: "storybook"` in a game's config, or revert the template + `node scripts/game-kit/build-template.mjs`.

## Engine v3.4 · Android export, online by default, live online check (2026-12-09, phase 3 · PR 2)

| Area | What changed |
| --- | --- |
| Android export | New store **Android** in "Publicar jogo" (tab + **Exportar Android** button next to "Publicar jogo" in Vibe Code). The GitHub runner (`scripts/game-publish/android.mjs`, no Gradle, no Maven) wraps the offline zip in a minimal WebView app that serves the game from the APK's assets under `https://appassets.androidplatform.net/` (so modules, fetch and the online services work), immersive landscape, keep-screen-on, back = pause menu. Output: **APK** signed with a throwaway debug key (installs directly) + **unsigned AAB** for the creator to sign with their own Play upload key. Nothing is sent to Google Play. Migration `20261209210000_game_publish_android.sql` only widens the provider check. |
| Mobile | `?mobile=1` (the Android app) or a phone/tablet user agent → touch controls on from the start. |
| Online by default | The Asset Studio step writes `assets.online = { project, leaderboard: "Fastest Finish" (time) }` when `config.ts` has no `online` (flag `VERTAL_VGK_ONLINE_*`, project owner listed; default only Laércio); `withAssets` uses it, `config.online` always wins. The agent prompt says not to write `config.online`. |
| Live check | Engine: `?test=1&online=1` keeps the test API online; `__game.onlineCheck()` runs unlock → cloud save → load (round trip) → score. Server: `game_publish` op **`online_check`** (owner's project) calls the public endpoint like a published game, with a fresh probe player that is deleted afterwards (leaderboard stays clean). |
| Vertal Chat | `game_publish` gets `store: "android" \| "web"` and `op: "online_check"`; the brief interview confirms achievements / voiced dialogue / Android with defaults; GAME SPEC has `Achievements` and `Mobile Android`. |

Rollback: remove the Android tab/button (frontend) and the `android` branch in the runner; `VERTAL_VGK_ONLINE_ENABLED=false` turns the online default off.

## Creation system

- **Vertal Chat · brief + GAME SPEC** (`GAME_KIT_CHAT_RULES` v2, `gameBriefBlock`): the chat reads what the conversation
  already says (story, language, audience, characters, art, length). If two or more essentials are missing it asks one
  short message with suggested defaults; then it turns the story into a GAME SPEC (cast with looks, places, chapters with
  goals and choices, ending, art URLs) and sends it to Vibe Code.
- **Vibe Code · prompt v2**: follows the GAME SPEC, writes `config.artStyle`, and puts playable spots in the open.
- **Static playtest in the agent's self-review** (`_shared/vibeGameKit/playtest.ts` via `gameKitProblems`): unreachable
  targets become correction requests in the agent's existing fix loop, before the user sees the game.
- **Generated art (VIBE_GAME_ASSETS)** (`assets.ts`, `assetsStep.ts`): after the kit is applied, missing portraits and the
  cover are generated with the Vertal image generator (as the user, normal credits, max 8 per run) in the game's
  `artStyle`, and written to `src/game/assets.ts` (Vertal-owned; `config.art` always wins).
  Flag: `VERTAL_VIBE_GAME_ASSETS_ENABLED` / `VERTAL_VIBE_GAME_ASSETS_USER_IDS` (empty = only Laércio; `false` = off).
- **Offline packages (GAME_OFFLINE)**: `bundleProject(..., { inlineCdn })` downloads the esm.sh modules into the bundle;
  `buildGamePackage(id, { offline: 'web' | 'zip' })` also inlines the Google Fonts (latin) and, for zips (PC/Steam/itch),
  downloads the game's images/music into `assets/`. Falls back to the online package if anything fails.

## Rollback

- Engine: revert the template and run `node scripts/game-kit/build-template.mjs` (projects pick the previous engine on the next run).
- Generated art: `VERTAL_VIBE_GAME_ASSETS_ENABLED=false`.
- Whole kit: `VERTAL_VIBE_GAME_KIT_ENABLED=false`.
