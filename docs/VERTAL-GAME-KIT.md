# Vertal Game Kit 3D · v2 (2026-12-09)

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
