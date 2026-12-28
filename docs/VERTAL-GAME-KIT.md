# Vertal Game Kit 3D · v4.1 (2026-12-11; was v3.8.1 2026-12-10) · liberado para todos (2026-12-10)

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

## Engine v3.5 · environment, shot director, child bodies, character voices, connection (2026-12-09, phase 4)

Laércio's ask: improve the environment, the connection, the technology, the area, the angles, realism, voice and audio,
then replicate it in Vibe Code and Vertal Chat. Same flags as before (kit default: only his account).

| Area | What changed |
| --- | --- |
| Environment (`engine/environment.ts`) | Street dressing from the world data, nothing downloaded: kerb stones along cobble/asphalt roads (none across crossings), pebbles on road edges, clustered wildflowers in the grass (instanced), flower pots by every front door, flower boxes under front windows, a laundry line with swaying clothes beside about a third of the houses. Decor never collides and keeps clear of story spots (playtest unchanged); static pieces are merged with the other props (few draw calls). `world.dressing: false` turns it off. |
| Particles + weather | Dust motes in sunlight, falling leaves by day, blinking fireflies at night (all follow the camera). `ChapterDef.weather = "rain" \| "mist"`: rain streaks, wet (shinier) ground, overcast sky, closer fog, rain sound; mist = low fog. |
| Contact shadows | A soft dark blob under every character's feet (also on the low preset, where real shadows are off). |
| Camera / angles | Shot director per line: two-shot on the first line, then shot/reverse-shot **over the shoulder** of the listener, **close-ups** of the speaker (front 3/4, long lens 30°) when the same person keeps talking or the line is emotional, a two-shot every 5th line. New shots are cuts; re-framings glide. People who are not in the conversation and stand near the lens (or between lens and speaker) step out of frame. Chapters open with a 3.4 s **establishing shot** (wide and high, then settles; any input skips). Fixes the ch4 Seu Bento close-up (face clear, sack behind him) and the bystander near the lens. Test API: `__game.shotInfo`. |
| Characters | Library kids get **real child proportions**: every body vertex is pulled toward its bones in the bind pose (arms ×0.66–0.7, legs ×0.74–0.76, chest/waist ×0.8–0.84, neck ×0.82), blended by skin weights, body and garment shell alike. **Per-character body**: `CharacterDef.model = "library" \| "storybook"` overrides `config.characterModels` (e.g. storybook kids with library adults). |
| Audio | Voices play from the speaker's head through an HRTF panner (decoded ahead: the next two lines are prefetched; plain `<audio>` fallback). Per-character pitch/speed `CharacterDef.voicePitch`. Ambience beds per zone (`zone.ambience` = street / park / market / quiet, guessed from the zone name otherwise), rain bed, small-room echo indoors (`zone.indoor`), footsteps by surface (paved = stone, dirt road = earth, grass = soft swish). Music still ducks to 35 % under voices. |
| Voices (Asset Studio) | Casting per character: kids, elders and the narrator get their own voices; friends rotate through different boy voices; `CharacterDef.voicePreset` wins. New game-only presets (not in the chat picker): `en-boy`, `en-boy-bold`, `en-boy-small`, `en-girl`, `en-elder-male`, `en-elder-female`, `en-narrator`, `pt-br-menino`, `pt-br-menina`, `pt-br-idoso`, `pt-br-idosa` (`public/voices/presets/game-*.mp3`, Kokoro-82M Apache-2.0 + pitch shift; see LICENSE.md there). |
| Connection | Online calls that fail (offline, server busy) wait in a small on-device queue (unlocks, the newest save, stats) and are re-sent with back-off and on the browser's `online` event. A thin progress bar shows while the character library streams in (the game is playable meanwhile). |
| Vibe Code / Chat | Agent prompt: writes `weather`, zone `ambience`/`indoor`, `voice` + `voicePreset` per character (no shared voice between friends), optional `voicePitch`, and `model` per character. Chat brief confirms time of day/weather and voice casting with defaults; GAME SPEC has cast age + voice, place ambience/indoor, chapter weather. |

Not done in 3.5 (honest list): compressed GPU textures (KTX2) — textures are still procedural or 1024 px JPEG; true volumetric light shafts; a soft walkable boundary (the edge is still the tree line); music stems.

Rollback: `world.dressing: false`, `weather` off, `model`/`voicePreset` removed from a game; engine: revert the template + `node scripts/game-kit/build-template.mjs`.

## Engine v3.6.2 · Auto-QA that knows the scene (2026-12-10)

Laércio's yes (2026-12-10 09:46 BRT): teach the vision check what the objective light beam is and install it for everyone.
Generic for every kit game (no game-specific names in the engine or the prompt).

| Area | What changed |
| --- | --- |
| Scene facts per frame | `engine/director.ts` `frameContext()`: each self-test shot carries `context` = the player (name, in frame, seen from behind, distance), the speaker (name, distance, in frame) or narrator, the people in the frame (role, left/center/right, distance, pose), the objective marker (in frame, side, who stands in it), time of day, shot kind. |
| game_qa prompt | `_shared/vibeGameKit/qa.ts`: `QA_KIT_FACTS` (objective marker = faint see-through golden light beam with a glowing diamond; player usually seen from behind; glows, haze, night are art) + `framePrompt(context)` adds "Scene facts from the game engine for THIS frame". `parseContext` keeps only known short fields. |
| False-positive filter | `knownFalsePositive`: a "bubble/beam/ghost/transparent" finding is dropped when the frame's facts say the beam is in frame; "player hidden / face not visible" is dropped when the facts say the player is seen from behind. Dropped ones are counted in the reply (`filtered`). Older engines (no context): beam-like findings stay listed but low (never auto). |
| Director | The player as speaker is "hidden" only when head, chest and hips are all blocked; seen from behind that is a low note. A far speaker (> 14 m) framed with a long lens (face in frame and readable) is judged like anyone else instead of "offscreen". |
| Objective beam | The light column fades out when it stands within ~1.5 m of the lens (an objective right behind the camera filled the whole view with a translucent slab) and is fully back from ~4 m; a faded beam is not reported to the vision check. |
| Camera | Exploring: a bystander (not the player) within 2.2 m in front of the lens and nearer than the player steps out of shot (no dark head at the frame edge). Scene lines from someone visible 7–45 m away (no two-shot): over-the-shoulder shot from behind the player with a longer lens (body ≈ 40 % of the frame), both shoulders tried, clear view required; falls back to the follow camera. Camera only, story data untouched. |

Who gets it: everyone with the kit (already `all`, PR #578). Same model (own Vertal Omni; paid reserve stays opt-in), same `qa_vision` quota, no new prices.

Existing games: the engine files are Vertal-owned. On a game's next Vibe Code run `applyGameKit` sees that `src/engine/version.ts` carries an older `VGK_TEMPLATE` hash and rewrites `src/engine/*` with this template (the user's `src/game/*` is untouched). The Vertal Preview's self-test then sends the new `context` with each frame. A game that is not opened again keeps its old engine; its frames have no context and game_qa uses the base prompt (still generic, still with the beam explanation).

Rollback: revert `director.ts`/`game.ts`/`qa.ts` and run `node scripts/game-kit/build-template.mjs`; or `VERTAL_VGK_KILL` with `qa` to pause the vision check.

## Engine v3.7 · faster on phones, softer faces and cloth, mood colour, walk-in dialogue (2026-12-10, phase 6)

Laércio's ask (2026-12-10 10:28 BRT): "Bora pra próxima fase e já espalha a tecnologia no Vertal Dev" — a more premium, faster,
more realistic look for kids 7–12 (not horror, not AI-looking), for every Vertal Dev user (kit already open with quotas; no new prices).
Generic for every kit game (no game names in the engine or the prompts).

| Area | What changed |
| --- | --- |
| Device tier (`engine/quality.ts`) | The first graphics preset comes from the device: weak GPUs (old Mali/Adreno, PowerVR, software renderers) and phones with ≤ 3 GB / ≤ 4 cores start on **low**, recent phones on **medium**, computers on **high**, realistic games on fast computers on **cinematic**. Phones never render past 1.5× pixels. `config.quality` (`"auto"` default \| low \| medium \| high \| cinematic) pins one for every player; the player's own Settings choice always wins. Tests/self-test keep "high" unless `?tier=1`. Test API: `__game.device`. |
| Dynamic resolution | When the frame rate sags the engine first renders fewer pixels (100 % → 60 % in steps, checked every second) and gives them back with headroom; only at 60 % and still under ~26 fps does it drop a preset (as before). |
| World draw calls | Static props are merged per material **per 40 m cell** (frustum culling works; cells past the fog are hidden; cells farther than 45–70 m stop casting shadows). Props the story moves/shows (with an `id`) keep their group but their meshes are merged per material. All lit windows share one material. Characters: static pieces merged per joint and material (`compactRig`). Measured on "The Old Man with the Big Sack" ch3, low preset: **807 → 536 draw calls (−34 %)**. |
| Skin, cloth, hair (`engine/shading.ts`, medium and up) | Skin: light peach-fuzz sheen + subsurface-lite (shadowed skin stays warm instead of grey). Cloth sheen (fabric / wool / burlap) and the hair strand normal map + anisotropic highlight are **opt-in** (`config.materialShine: true`) — off by default because on storybook characters they washed coats out and streaked hair. A soft rim light on every character, tinted by the time of day (warm dusk, cool night). The low preset keeps the plain materials. |
| Faces + life (storybook rig) | Kids: smaller button nose, slightly larger irises, smaller ears, soft see-through blush instead of sticker cheeks; "spiky" hair = soft tufts swept back (no horn-like cones); rounder, less puffed shoulders. Eyes and head turn to whoever speaks (listeners look at the speaker, the speaker at their listener; people near the player glance at them while exploring), small eye darts (saccades), small nods that follow the recorded voice, a slow breath in the neck. |
| Colour grading | Every game from medium up gets a grade = time of day nudged by the chapter `mood` (warm, joy brighter; sad, tense cooler/desaturated). `config.grading`: `"storybook"` (default stylized, gentle vignette) \| `"film"` (default cinematic) \| `"vivid"` \| `"soft"` \| `"none"`; `ChapterDef.grade` overrides the mood's colour for one chapter. Letterbox bars stay cinematic-only. |
| Depth of field | High preset: gentle blur behind dialogue **close-ups and over-the-shoulder shots**, focused on the speaker's face (cinematic: the whole conversation, as before). |
| Walk-in dialogue | Someone who talks to the player from **7–30 m** away (standing, not a follower, clear straight path) walks up to ~2.3 m first — the far over-the-shoulder shot follows them — then the talk gets a real two-shot / close-ups, and afterwards they walk back to their spot. Someone who talks from a **doorway or flat against a wall** (half hidden by the frame) first steps ~1 m out onto clear ground on the player's side. Camera grammar only: story data untouched; a chapter start or `place` step cancels it. Test API: `__game.approaching`. |

Not done in 3.7 (honest list): **compressed GPU textures (KTX2/Basis)** — the engine's surfaces are painted procedurally at load (nothing to pre-compress) and the library JPEGs are only used by cinematic games; KTX2 would also need the Basis transcoder (wasm) inlined into offline/Android builds. **WebGPU** — three r170's `WebGPURenderer` needs node materials; the kit's sky, grass, grading and the 3.7 skin/rim shader patches are WebGL `ShaderMaterial`/`onBeforeCompile`, so a clean WebGPU path with WebGL fallback is a port, not a switch. **Tree/house impostors** — distance cells + shadow cut-off instead. **Atlas / vertex-colour houses** (most remaining draw calls are one unique material per house colour).

Vibe Code / Vertal Chat: the agent prompt lists the 3.7 look and decides only `mood` per chapter (it now drives colour), optional `grade`, and `config.grading` / `config.quality` when asked (`gameLook()` reads "Graphics:" / "Color grading:" from a GAME SPEC or plain words → a hard hint line). The chat brief confirms graphics (default: automatic by device) and colour (default: storybook) in the same extras line, and the GAME SPEC has `Graphics` and `Color grading` plus `mood` per chapter.

Who gets it: everyone with the kit (already `all`, PR #578). No new prices, no new quotas, no new flags.

Existing games: on a game's next Vibe Code run `applyGameKit` sees the older `VGK_TEMPLATE` hash in `src/engine/version.ts` and rewrites `src/engine/*` with 3.7 (the user's `src/game/*` is untouched); a game that is not opened again keeps its engine.

Rollback: `config.grading: "none"` / `config.quality` per game; engine: revert the template and run `node scripts/game-kit/build-template.mjs`.

## Engine v3.8 · kids' accessibility, gentle hints, look-around, recap, photo mode (2026-12-10, phase 7)

Laércio's ask (2026-12-10 12:16 BRT): "Bora pra próxima fase" — kids 7–12, not horror, premium, not AI-looking; what is visible first.
Generic for every kit game (no game names in the engine or the prompts). No new prices, no new quotas, no new flags; open to all (kit open since #578).

| Area | What changed |
| --- | --- |
| Skin under dusk light | The grade has a **skin keeper**: skin-like tones (r > g > b, hue ~6–40°, mid saturation) get less extra saturation and ~80 % less of the warm shift. Dusk warmth 0.06 → 0.045 (saturation 1.10 → 1.08), the "warm" mood +0.03 → +0.02, dusk rim light softer and less orange (`#ffd9bc`, 0.18). |
| Doorway listeners | At the start of a conversation, anyone within 6 m who stands flat in a doorway / against a wall (not sitting, not following) steps ~1 m out onto clear ground on the player's side (not onto someone else), faces the talk, and walks back afterwards. The speaker step-out of 3.7 shares the same spot finder. |
| Settings (grouped) | Sound · Controls · Text and accessibility · Graphics. **Graphics quality** (low/medium/high/cinematic) and **Cloth and hair shine** (default = `config.materialShine`; switching re-shades the characters at once, low restores the plain materials). |
| Accessibility | **Subtitle and text size** up to Extra large (×1.5); **Easy-read font** (Verdana-style sans, wider letter/word spacing, no italics — dyslexia-friendly); Bold, high-contrast text (as before); **Objective marker**: Golden light or **High-visibility** (white gem ×1.35, sky-blue beam/glow, dark-blue ground ring: shape + colour, safe for red/green colour blindness); **Reduce motion** (no depth of field, no establishing fly-over, dialogue shots cut instead of gliding, still marker, no CSS animations; on by default when the device asks for reduced motion); **Hints when stuck** (Off / 30 / 45 / 90 s, default 45 or `config.hints`). |
| Touch (Android) | **Touch controls: Two thumbs / One hand (left) / One hand (right)**: stick and buttons on one half, bigger action button, and the camera swings gently behind the player while walking (no second thumb needed). Bigger tap targets in menus on touch screens. |
| Hints | No progress for N seconds → a soft caption ("💡 Hint: look for Mom. To your left, about 12 m." / "follow the light…" / "You're close! Press E.") and the marker pulses for 6 s. Never in the self-test; tests only with `?hints=1`. |
| Look-around | A gentle **Look** / **Pick up** prompt near benches, swings, signs (reads the label), mailboxes, flowers, lamps, goals, ponds, stalls (neutral lines, pt/es translated) and any prop with the game's own `PropDef.look`; `look: ""` turns one off, `config.lookAround: false` keeps only the game's lines; `pickup: true` (prop with id) hides it and counts it. Props a story step uses are never touched. |
| Chapter recap | After the last step: "Chapter N complete" card with what happened (`ChapterDef.recap` or the chapter's objectives), the choices made, the little things noticed and the minutes played; then the reflection questions as before. `config.recap: false` turns it off. |
| Photo mode | Pause → **Photo mode**: free camera (WASD/stick, drag to look, Q/E down/up, within 25 m of the player), HUD hidden, **Save photo** = PNG download (`<title>-photo-N.png`), Esc/Exit returns. `config.photoMode: false` hides it. |
| Test API | `__game.comfort`, `hint()`, `setSettings(patch)`, `openSettings()`, `photo(on)`, `savePhoto()`, `nearLook()`. |

Vibe Code / Vertal Chat: the agent prompt lists the 3.8 comfort features (engine does them) and asks the agent to write `look` lines on 3–8 props, `pickup` only for small things the story does not use, and `recap` per chapter; `config.hints` / `markerStyle` / `photoMode` / `recap` only when asked (`gameComfort()` reads "Hints: / Marker: / Photo mode: / Recap:" from a GAME SPEC, or "daltônico / colour-blind" → contrast marker → `comfortLine()` hard hint). The chat brief says accessibility comes on by default (no extra question); the GAME SPEC gains Hints / Marker / Photo mode / Recap, "things to look at" per place and "recap" per chapter.

Existing games: on a game's next Vibe Code run `applyGameKit` sees the older `VGK_TEMPLATE` hash and rewrites `src/engine/*` with 3.8 (the user's `src/game/*` is untouched): Settings, accessibility, hints, recap, photo mode and the default look-around lines work without any data change; saved player settings keep their values and get the new defaults for the new keys.

Not done in 3.8 (honest list): no pick-up inventory screen (picked things only count in the recap); photo mode has no filters/frames; one-handed mode keeps the same buttons (no remapping); the easy-read font is a system font (no OpenDyslexic file shipped offline).

Rollback: `config.recap/photoMode/lookAround: false`, `config.hints: 0` per game; engine: revert the template and run `node scripts/game-kit/build-template.mjs`.

## Engine v3.8.1 · nobody walks through trees, houses or fences (2026-12-10, phase 7b)

Laércio (2026-12-10 17:41 BRT): "O menino passa por meio da árvore e isso não pode acontecer, melhore a tecnologia e o jogo
espalhando ao Vertal Dev". Generic for every kit game; no new prices, quotas or flags; open to all (kit open since #578).

What clipped before (measured on The Old Man with the Big Sack, engine 3.8): bushes and goal posts had no collider (walk
straight through: 0.7 m deep into a bush), the square map's corners reached 88 m out, past the border tree line (67 m),
two solids side by side (stall + table) pushed the player 0.1 m into one, NPCs walked into the mango tree and stalls and
stayed stuck (77 of 104 test walks), and five story spots sat inside a house/stall/workbench/swing — "Go home" (goto the
house's own centre, radius 3) and "Look at the wooden horse" (a prop inside the house) could not be done by walking; the
old self-test only passed them because it teleported the player inside the house.

| Area | What changed |
| --- | --- |
| Colliders (`engine/collision.ts`, `world.ts`) | Every solid prop keeps a collider whatever the mesh merging does: trunk circles (tree 0.4 m, big tree 1.0 m), **bushes 0.6 m** (new), **goal posts** (new, two posts), boxes for houses, walls, fences, stalls, tables, benches, swings; the **border trees** get "edge" colliders (block walking; the camera and spot checks ignore them) and people stay inside the tree line (`world.bound`, never cutting off a story spot). `PropDef.solid`: `false` = walk-through, a number = round solid of that radius. |
| Lookup | `SpatialGrid` (4 m cells): resolve/insideAny/overlap touch only nearby colliders (cheap on phones). |
| Player | Capsule slide (`world.move`): 0.2 m sub-steps, push out of every solid (4 passes), a step that would still end inside something is retried along x / z or dropped; the push off other people never pushes into a solid. |
| NPCs | `steer()` for every walk (wander, patrol, follow, walk-in, step-out, cutscene moves): straight when the line is clear, else a small **A\*** on a 0.7 m grid around the walk (string-pulled), re-planned when the target moves or they are stuck for 0.8 s. Followers that fall behind re-appear on free ground; wander targets are free ground. |
| Spots & objectives | At boot every `world.spots` entry inside a solid is moved to the nearest free ground (door side for houses) and logged `[collision] spot … the engine uses [x, z]`; a prop to look at / pick up that sits inside a house/stall is used from the nearest free ground (`reachAt`). Everyone placed (`place`) ends on free ground. The engine playtest turns those cases into `[playtest] note: …` (fixed by the engine, still worth fixing in data). |
| Auto-QA | Self-test: every frame, anyone standing (not sitting/sleeping) inside a solid → **`clipping`** issue (high, data fix) + once per chapter a **walk-into sweep** (the player walks into the 6 nearest solids from 4 sides with the real movement; every person walks past the solid next to them). Result `collision: { colliders, checks, sweepWalks, sweepStuck, clips }`. The self-test now stands where a walking player could (no teleports into walls). |
| game_qa | Frame facts add `clipping` (who is inside what, `[]` = measured nobody) and each person's measured line of sight (`view: partly/blocked`, `sight: true`). "X inside/through a tree" is dropped when the engine measured no clipping; "X hidden behind a tree" is dropped when the engine measured a clear line of sight to face and chest; real clips stay high. |
| Debug | `?colliders=1` or `config.debugColliders: true`: every collider drawn as a red outline. Test API: `__game.clipping()`, `collisionSweep()`, `colliders`, `free(x, z)`, `showColliders()`. |
| Vibe Code / Chat | Prompt: trees, bushes, houses, walls, fences, stalls, tables, rocks, goals are solid; people spots 1–2 m from trees/bushes; `solid: false` for walk-through props. Static playtest knows trees, bushes, fences, benches, tables, swings, rocks. Chat rule: the engine already stops clipping; reopen the game in Vibe Code to get it. |

Existing games: on their next Vibe Code run `applyGameKit` sees the older template hash and rewrites `src/engine/*`
(`src/game/*` untouched). `VGK_VERSION` stays "3.8.0" (patch in `VGK_PATCH = "3.8.1"`).

Absorbed for every 3D Vibe Code app: `src/lib/vertalCollision.ts` (same geometry, see docs/TECNOLOGIAS-ABSORVIDAS.md).

Rollback: `solid: false` per prop; engine: revert the template and run `node scripts/game-kit/build-template.mjs`.

## Engine v3.9 · staging, tree LOD, story in the player's language, bag, photo filters (2026-12-10, phase 8)

Generic for every kit game; no new prices or quotas; open to all (kit open since #578). Existing games get it on their
next Vibe Code run (template hash).

| Area | What changed |
| --- | --- |
| Dialogue staging | A standing speaker 30–80 m away (e.g. after a `place` step) is brought into the scene walking; a chapter opens with the player turned toward the first objective (0.6–40 m); a `place` newcomer is moved to the nearest point around the spot the player can see (nobody right in front of them) and checked again when their talk starts; two speakers standing inside each other (< 0.75 m) are spread; two-shots of people 3+ m apart are wider and keep both faces in frame; close / two / over-the-shoulder shots also need the **lips** clear (not only the eyes). |
| Faces | The beard parts at the lips (front of the beard pressed behind the mouth), moustache a touch higher: lip-sync visible in close-ups. |
| Performance | Tree LOD: full trees within 34 / 46 / 60 / 80 m (low / medium / high / cinematic) in 16 m cells, a light version further out (trunk + 3–5 leaf balls, ~8× fewer triangles, one draw call per cell); leaf shades snap to 4 tones per tree colour (each shade was a material); props with an id the story never shows / hides / moves are merged like scenery. Tree LOD is opt-in (`world.lod: true`): at 1080p the light trees looked flatter and paler than the full ones, so it is off by default; the leaf-tone snap and scenery merging stay on. |
| Language | Dubs (`src/game/dubs.ts`) may carry `ui: { "<original>": "<translation>" }` for every story text outside the spoken lines (chapter titles/intros, objectives, verbs, choices, endings, prop labels, achievements); Settings → Language switches menus + story. Text only, no recording, no credits. |
| Accessibility | OpenDyslexic embedded (offline, SIL OFL 1.1, unmodified) in Settings → Reading font; remap keys and gamepad buttons (saved per player). |
| Bag & photo | "Your bag" (I / gamepad X / pause) lists the little things picked up (`pickup: true` + a short kind label); photo mode has 4 gentle filters. |
| Auto-QA | `mouth-hidden` (shot facing the speaker within ~45°, centre and both lip corners blocked; 3/4 views that only graze the cheek are not judged), `speaker-missing` (a standing speaker > 30 m the engine could not bring in), `perf-budget` per tier: low 400 calls / 450k tris, medium 600 / 900k, high 900 / 1.8M, cinematic 1200 / 3M. Over budget without a baseline = low note (high beyond 1.5×); with the last self-test of this game on this tier (kept in the browser, `vgk-perf:<game>:<tier>`) only growth > 15 % is reported (high). Frames with a high mouth / face-cut finding are always kept as shots for game_qa. Self-test result adds `perf.baseline` and `mouth` (what covered each flagged mouth). |

Measured on The Old Man with the Big Sack (SwiftShader, 960×540, ch3 / ch8 / ch10, median of 5 samples, 7b → 3.9): see
work/game/final/phase8/perf9-*.jsonl in the project workspace (numbers in the phase 8 report).

Rollback: tree LOD is already off unless a game sets `world.lod: true`; engine: revert the template and run `node scripts/game-kit/build-template.mjs`.

## Engine v4.0 · living characters (2026-12-11, phase 9)
Laércio (2026-12-10 23:49): "O velho não se mexe… personagens possam se mexer, relacionar, brincar, brigar, conversar…". Cause found: standing people had only a 0.025 rad sway, seated people had no idle at all, everyone froze during every conversation (even the old man walking his route far away), and talkers only had a mouth + a random wave.
- New engine file `src/engine/life.ts`: 30 body gestures (nod, shake, tilt, point, shrug, hands on hips, crossed arms, laugh, sad slump, surprised, think, clap, wave, hug, high-five, gentle "leave me be" palm, turn away, jump, cheer, scratch head, look around, stretch, hoist the sack, talking beats, cover eyes, kick, throw, catch, jump rope, bow), blended in/out smoothly over the storybook rig; the hand holding the sack rope never lets go (one-hand gestures use the free hand).
- 14 emotion faces (calm, curious, tense, warm, sad, joy, surprised, cross, shy, laugh, proud, sulky, thinking, scared) with brows, smile/frown, mouth open/width and now eye openness (wide when surprised, squint when laughing).
- Each line: optional `emotion` and `gesture` in the data; without them the engine reads them from the words + mood (haha → laugh, "No…" → head shake, "Maybe/I don't know" → shrug, "Look!" → point, a question → head tilt, sad → slump…). Listeners within 7 m react a beat later (nod, smile, surprise, think).
- Idle life: real weight shift (knee softens, hips drop, chest counters), visible breathing, seated life (breathing, lean, look around, kids swing their feet), idle fidgets every 5–12 s fitting the person (elders hoist the sack / look around), talking hands while a line plays, a wave (elders nod) and turning to face the player when they walk up.
- People who are not in the conversation and are > 6 m away keep walking their route / wandering during it (the old man no longer freezes mid-street).
- Motion meter per character (`__game.motion()`: energy, seconds still, gesture, face); `__game.gesture(id, name)` for tests. Reduced motion skips idle fidgets.
- Library (skinned) bodies: the gestures act on the procedural rig only (storybook games); library bodies keep their clips.

### Engine v4.0.1 · people together, more angles, Auto-QA for frozen / missing / overlapping people (phase 9 B)
- New NPC behaviours in story data (cast or `place`): `{ type: "play", game: "ball" | "tag" | "jumprope" | "hideseek" | "clap", with: [...] }`, `{ type: "chat", with: [...] }`, `{ type: "argue", with, makeUp: "highfive" | "hug" }`. The engine forms the group, stands everyone in a natural ring on free ground (never on a bystander), and runs it: ball passing (throws and kicks, a real ball in a soft arc, catches, cheers), "tag" as running round in a ring and laughing (no chasing anyone down), jump rope (one jumps, the others clap), hide-and-seek (cover eyes and count, hide crouched, look around, find, laugh, swap), clapping game, ambient chats with turn-taking (silent talking mouths, gestures, nods, shared laughs).
- Friendly argument for kids 7–12 (fixed timeline): words with hands on hips / pointing / head shakes → sulking back to back with crossed arms → one says sorry (bow, scratch head) while the other holds up a palm "leave me be" from an arm's length (no contact) → making up (high-five or hug) → friends again (they chat and laugh). No hitting, pushing or chase/capture gesture exists in the kit.
- A group pauses (everyone just lives in place) while one of them is in the conversation on screen or the player stands among them during a talk; away from the talk they keep playing.
- People never stand inside each other: standing people ease apart to ~0.55 m on free ground (fixed the two friends on one spot whose hat brim covered the other's mouth).
- Shot director: three-shot when three or more people stand around the speaker (every face must be in frame), over-the-shoulder alternates shoulders line by line and rejects a shoulder that would cover the lips (same test as Auto-QA), close-ups between a grown-up and a kid sit at the kid's eye level (looking up) or look down at the kid, and when every angle has the mouth behind someone the camera looks again from higher up. A speaker only hidden because they stood near the lens is framed, not dropped (fixed the "face cut" on a newly placed speaker).
- Auto-QA (self-test): `frozen` (someone on screen without any motion for 4+ s), `friend-missing` (speaks in the chapter but never seen: in the cast → high, voice only → low), `overlap` (two people inside each other; the player is not judged since the self-test teleports it). The self-test result has `life: { frozen, overlaps, missing, groups }`.

## Engine v4.1 · the player plays with the characters (2026-12-11, phase 10 A)

Laércio's ask (2026-12-11 16:58): "Próxima fase e implantação no Vertal Dev vibe code e chat". New file `engine/play.ts`.

| Area | What changed |
| --- | --- |
| Context actions | Next to someone (≤ 2.3 m) chips show every action, best first: wave (everyone), high-five (kid friends), hug (family + friends), play ball / pass / kick (ball game), join the jump rope, clapping game and hide-and-seek (kid friends, only in calm daytime chapters), sit together (someone seated), stand up. E / A / tapping the prompt does the highlighted one (then the next), 1–4 or a tap on a chip picks one. The player takes the last steps to the right distance (hug 0.62 m, high-five 0.85 m) before both play their part. Story prompts always win the E key. |
| Answers | The other person turns, plays a gesture, changes face (`REACTIONS`) and says a short bubble (en/pt/es interjections only — never story words, nothing that changes the plot); a game they are in waits ~2 s while they answer. |
| Bond | `CharacterDef.bond: "family" \| "friend" \| "other"`; guessed from id/name/role (mom, dad, grandma, mãe, avó…) and from being a companion / a kid next to a kid player. |
| Companions | Follow to a slot behind and beside the player (two friends never in one line), at the leader's speed plus a catch-up (kid run cap 5.4 m/s, elders walk), turn to the player when stopped, point at each new goal ("That way!"), cheer when a step is done, cover their eyes and look scared when a sneak gets loud. New step `{ type: "team", join?: [ids], leave?: [ids] }` for friends who join mid-chapter. |
| Ball | `BallBody`: gravity, bounces that lose energy, rolling friction, slides off solids, caught by the nearest hand (or trapped at the feet); a missed ball is fetched by the nearest friend. Throws are aimed by flight time, kicks hop once then roll. The player joins, catches, and passes/kicks to whoever they face. |
| Jump rope | `Rope`: a real 20-segment rope between two hands turning round the line between them. Two holders (`turnrope` gesture) + a jumper in the middle; with only two kids each turns their own rope in turn (hands by the hips, over the head, under the feet). The rope never goes under the ground and the jumper's hop is timed by the rope (up when it sweeps the floor). The engine picks a rope line with open ground around it (no swing post / trunk in the sweep). The player joins in the middle. |
| Kid-safe | No push, grab, chase or capture action exists; hide-and-seek is walking, counting with eyes covered, a laugh when found. |
| Auto-QA | Self-test `play` block once per chapter (everyone put back afterwards): every wave/high-five/hug next to up to three people must get gesture + face + bubble (`play-silent`, high), ball caught + inside solids (`prop-clip`), rope sweeps / clips / jumper in the air, companions' gap during a 6.5 s walk+run (`companion-lag`, low > 6 m, high > 9 m) and overlaps. Test API: `act(act, who?, now?)`, `actionsNear()`, `playFacts`, `standBy(who, dist)`, `playCheck()`. |
| Fix | The phase-9 "life missing 1" was ch3 of the Old Man: Dad speaks at dinner but was never placed (now a `place` step in the game's data). |

### Patch 4.1.1 (phase 10 B)
| Area | What changed |
| --- | --- |
| Gestures on library bodies | `humanoid.ts retargetGesture()`: while a gesture plays (life.ts `g`), each upper/lower arm bone of the rigged library body is turned in world space to point where the storybook arm points, blended by the gesture weight; one-handed gestures move one arm; nod/bow/shake go to the head and spine bones. The clip (idle/talk/walk) stays underneath; weight 0 = clip only. |
| Eye contact | `gazeOf` in play: someone answering the player looks at the player; in a ball game everyone but the holder follows the ball; in other games they look at the friend they face; the player looks at whoever they are about to play with. |
| Camera blockers | `world.sight` + `sightFor()`: a signpost's board (1.75–2.45 m up, 1.48 m wide) is a sight-only box — `rayHit` (camera spots, `faceClear`) sees it, walking/colliders do not (collider count unchanged). Fixes the ch1 old man behind the signpost. |
| game_qa | `knownFalsePositive`: "X is missing / not in the frame" is dropped when the engine measured X in the frame with a clear or partial view; an off-screen bystander (not speaker, not player) becomes low; a missing speaker stays a problem. |

Rollback: revert `templates/vibe-game-3d` (engine 4.0.1) and `node scripts/game-kit/build-template.mjs`; games pick it up on their next Vibe Code run.

### Absorção 4.0 (phase 9 C)
Any Vibe Code / Vertal Chat app with a character, NPC, mascot or talking avatar gets `src/lib/vertalCharacters.ts` (idle life, gestures, 14 emotions, `readLine`, 2D talking head by CSS variables) — see docs/TECNOLOGIAS-ABSORVIDAS.md "Fase 9". Device-side, no credits; kill switch `characters`.

### Absorção 4.1 (phase 10 B)
Any Vibe Code / Vertal Chat 3D app where the player plays with characters gets `src/lib/vertalInteract.ts` (context actions with chips / E / tap, face + gesture + bubble reactions through `vertalCharacters`, companions that follow and slide along `vertalCollision` solids, ball physics, a real jump rope, short catch / jump-rope / clapping mini-games; kid-safe: no push, grab or chase) — see docs/TECNOLOGIAS-ABSORVIDAS.md "Fase 10". The Chat game interview now asks "Como o jogador deve interagir com os personagens?" (default: all actions + companions). Device-side, no credits; kill switch `interact`. Live test 2026-12-11 (throwaway user, "park, play ball with a friend"): builds and runs, app_qa 0 DOM findings; fixes #633–#635. Known gap: fast-plan files sometimes guess the helper API (CatchGame/actionsFor/VertalColliders) → app stops and goes to "Corrigir erros"; next step: give each fast-plan group the helpers' exact signatures.

## Engine v4.2 · upright heads + real swings (2026-12-12, phase 11)
- **Upright heads (bug fix).** `animate()` never reset the head's roll (`rotation.z`), and `live()` adds a gesture's head roll every frame (`rotation.z += v·w`). One `tilt` / `shrug` / `think` / `scratch` (talk lines with "?" pick `tilt`; kids fidget with `scratch`) left the head rolled ~57–60° for good — the "crooked heads". 4.2 resets the roll every frame and adds `uprightHead(rig, pose)` (characters.ts) after every layer (clip, gesture, gaze, talk nods, library-rig retarget): the head's turn relative to the body is read in yaw→pitch→roll and clamped — roll ±4° (`HEAD_LIMITS.roll` 0.07 rad), pitch −29°/+34°, yaw ±63°. It also counters the body's roll (idle weight shift, seated sway) so eyes stay level. Works on library bodies too (Head bone, upright rest taken from the bind pose).
- **Auto-QA `head-tilt`.** The self-test records each character's largest head roll per chapter, before (`raw`) and after (`roll`) the clamp: result `head { limit 6, maxRoll, maxRaw, fails, clamped, worst[] }`; roll > 6° = high issue. Test API `__game.heads()`.
- **Swings (swing.ts).** A `swing` prop now has a pivot (seat + 2 chains) on the top bar, seat at a child's height (0.5 m); `SwingBody` is a real pendulum (θ'' = −g/L·sin θ − damping·θ′, period ≈ 2.8 s), capped at 34°. Riders (pose `swing`) sit on the seat (tilted with the chains), both hands up on the chains, legs pump (stretched forward / tucked back), lean back; gestures on a rider move only face, head and chest. Collider = the seat's whole path (nobody stands where it swings).
- **Taking turns.** Behaviour `{ type: "play", game: "swing", with: [...] }`: the nearest swing; one rides 10–14 s (pumping), the next stands behind and gives the SEAT a gentle push when it comes back (only at the back, only while low: max ~29°), the others wait beside the frame and cheer; then the seat slows, the rider steps off, the next climbs on. When the player stands close at the change the kids leave the seat free ("Sua vez!"). In a conversation the rider brakes and steps off.
- **Player actions.** "Balançar" (ride a free swing: pumps by itself; the stick or E = "Descer do balanço", the seat brakes first), "Empurrar o balanço de {n}" (stand behind, one gentle push of the seat; the rider laughs). Bubbles pt/en/es.
- **Auto-QA `swing`.** Per rider and chapter: hips on the seat (attachment ≤ 0.12 m), feet clear of the ground, angle ≤ 34°, clips; self-test result `swing { groups, rides, pushes, autoPushes, playerRide, playerPush, getOff, turns, maxAngleDeg, maxAttach, minFoot, clips }`. Test API `__game.swings`, `__game.rides`.
- Old Man ch1 (data only): Lia, Pedrinho and Tico take turns on the creaky swing (was a ball game between Pedrinho and Tico; Lia now waits at the swing instead of the mango tree). A jump-rope group whose spot is on a swing's path moves to open ground (ch4 Tico + Lia: 2.3 m clearance).
- Tests: `src/test/vibe-game-kit-v42.test.ts`.
- **4.2.1 (2026-12-28) objective light column.** The 6 m column over the objective is a far guide only: narrower (0.28 m foot), a soft alpha ramp (no hard ring on the ground), and it fades out while the player is within ~2.5–7 m of the objective and for 6 s after any play action / while riding or pushing a swing or sitting together. The gem and its glow stay. Before, a 0.8 m translucent pillar stood inside play moments and close-ups. QA reads the faded value (`playFacts.beam`). Test: `vibe-game-kit-v421.test.ts`.

### Absorção 4.2 (phase 11)
`vertalCharacters.ts`: `HEAD_ROLL_MAX`, `uprightOffsets()` — `createCharacter()` keeps heads upright (option `headRoll`). `vertalInteract.ts`: `SwingSeat` (the same pendulum, gentle push, brake), `SWING_LIMITS`, `swingLabel()` for any 3D app with a playground.

## Engine v4.3 · planted feet + hands that meet (2026-12-28, phase 12)
- **Planted feet.** One step per half cycle and the step is exactly as long as the body travels in it, so the foot on the ground stays put (before: the legs swept ~0.3 m per ~0.9 m walked and the feet skated). Cadence rises with speed (kids 1.7–4 steps/s, elders 1.3–2.4); the stance foot moves back linearly at the body's speed, the hips drop as the legs spread, the knee lifts on the forward swing. Kid at 1.4 m/s: foot slide 0.74 → 0.09 m per metre walked.
- **Hands that meet (high-five).** Both palms go to one point between the two raised shoulders, at the height both arms reach (two-bone arm: shoulder aim + elbow bend, eased in with the gesture). The pair walks up to the distance their arms allow (≥ 0.58 m, outside the 0.55 m personal space; before: 0.85 m and each child raised a straight arm over its own head, palms ~0.3–0.45 m apart). Works for the argue → make-up high-five and the player's "High-five" action; storybook bodies (library bodies keep the retargeted gesture).
- **Auto-QA `hand-meet`.** Closest palm gap per high-five pair and chapter at full reach; > 8 cm = issue (> 20 cm high). Self-test result `handMeet { limit, fives, pairs, met, worstGap }`.
- Test API `orbit(side, dist, pitch)` turns the follow camera round the player for screenshots.
- Tests: `src/test/vibe-game-kit-v43.test.ts`, `src/test/vibe-game-kit-v43-handmeet.test.ts`.

### Absorção 4.3 (phase 12)
`vertalCharacters.ts`: `plantedGait(speed, leg, { elder })` (cadence, step length, per-leg thigh/knee/planted/hip drop for any rig). `vertalInteract.ts`: `handMeetPoint(a, b)` (where two palms meet) and `twoBoneArm(dist, upper, fore)` (elbow bend + lean); `ACT_DIST.highfive` 0.85 → 0.6.

## Rollout para todos (2026-12-10)

Pedido do Laércio (2026-12-10 07:12): "espalhe essa tecnologia para a base do Vertal Dev". Todos os usuários recebem o kit
(template de jogo no Vibe Code, Asset Studio com imagens, tema e falas gravadas, serviços online, publicar web/itch.io/Steam/PC/Android
e o `game_publish` do Vertal Chat). **Nenhum preço novo**: imagens, música e falas cobram os créditos de sempre; builds rodam no
executor do GitHub e não cobram crédito.

**Cotas diárias por usuário** (UTC, tabela `vgk_daily_usage` + função `vgk_quota_take`, migration aditiva
`20261210120000_vgk_quotas.sql`, RLS ligado sem policies, função só para o service role). Reserva antes de gastar e devolve o
que falhou. A conta do Laércio tem 10× o teto. Sem a função no banco, nega para os outros (o custo nunca dispara sem teto).

| Recurso | Chave | Padrão/dia | Onde |
| --- | --- | --- | --- |
| Falas gravadas | `voice_lines` | 300 | Asset Studio (`assetsStep.ts`) |
| Imagens (retratos, capa, texturas) | `images` | 24 | Asset Studio |
| Tema musical | `music` | 3 | Asset Studio |
| Build PC (Windows/Linux/macOS) | `build_desktop` | 3 | `game_publish` publish |
| Build Android (APK + AAB) | `build_android` | 3 | `game_publish` publish |
| Envio Steam | `build_steam` | 5 | `game_publish` publish |
| Envio itch.io | `push_itch` | 10 | `game_publish` publish |
| Publicar no link web | `web_publish` | 20 | `cloudflare-publish` (projeto do cofre) |
| Teste online ao vivo | `online_check` | 20 | `game_publish` online_check |
| Escritas de um jogo publicado (save, conquista, placar, estatística) | `online_writes` | 20.000 **por jogo** | `get-games?vgk=1` |

Ajustar sem deploy: `VERTAL_VGK_QUOTAS = {"voice_lines": 500, "build_android": 5}` (segredo avulso ou chave no `VERTAL_GPU_CONFIG`).
Quem passa do teto: o Asset Studio avisa "Limite diário de … atingido" e o jogo usa os recursos do motor (retrato 3D, textura
procedural, legenda); a tela Publicar jogo mostra "Você chegou ao limite de hoje…" (erro `daily_quota`, HTTP 429).

**Interruptores do admin** (sem deploy): `VERTAL_VGK_KILL = "voices,images,music,desktop,android,steam,itch,web,online"` (qualquer
subconjunto; `all` = todos) no `VERTAL_GPU_CONFIG`. Recurso desligado → Asset Studio pula, publicar devolve `feature_paused` (503),
jogo publicado roda offline. Os flags antigos continuam: `VERTAL_VIBE_GAME_KIT_ENABLED=false` (kit inteiro),
`VERTAL_VIBE_GAME_VOICES_ENABLED=false`, `VERTAL_VIBE_GAME_ASSETS_ENABLED=false`, `VERTAL_VGK_ONLINE_ENABLED=false`,
`VERTAL_GAME_PUBLISH_ENABLED=false`, `VERTAL_PUBLISH_WEB_VAULT_ENABLED=false`; cliente `VITE_GAME_PUBLISH=false`.

Ligado com (VERTAL_GPU_CONFIG): `VERTAL_VIBE_GAME_KIT_ENABLED`, `VERTAL_VIBE_GAME_ASSETS_ENABLED`, `VERTAL_VIBE_GAME_VOICES_ENABLED`,
`VERTAL_VGK_ONLINE_ENABLED`, `VERTAL_GAME_PUBLISH_ENABLED`, `VERTAL_PUBLISH_WEB_VAULT_ENABLED` = `all`; cliente
`VITE_GAME_PUBLISH_USER_IDS=*`.

Continua do criador: Steam exige a conta Steamworks dele (taxa Steam Direct paga por ele à Valve) e itch.io a chave de API dele;
a Google Play, a conta e a chave de upload dele (o Vertal nunca envia para a Play).

## Tecnologias absorvidas pelo Vertal Dev (fase 7, 2026-12-10)

QA visual por visão própria (`app_qa`), vozes + dublagem (narração de apps) e export Android/PC agora servem para qualquer app
do Vibe Code e do Vertal Chat. Lista, cotas, interruptores e o checklist para promover a próxima: docs/TECNOLOGIAS-ABSORVIDAS.md.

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
