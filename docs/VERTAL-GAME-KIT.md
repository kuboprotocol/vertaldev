# Vertal Game Kit 3D · v3 (2026-12-09)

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
