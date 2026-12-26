# Game Agents · the Vertal Game Kit as a capability every Vertal agent can use

Laércio's ask (2026-12-11 23:22 BRT): "melhore a tecnologia de game em Vertal Dev e espalhe a outros agentes nossos".
Rule: one shared server capability ("agente de jogos"), reused by every agent; nothing new to pay for, same quotas, same kill switches.

## What it is

`creative-router` tool **`gamekit`** (`supabase/functions/_shared/gameAgent/core.ts` + `edge.ts`; no new edge function — the
project is at the edge-function ceiling). It drives the pieces that already exist:

| Op | What it does | Reuses | Cost |
| --- | --- | --- | --- |
| `capabilities` | ops, stores (queue / paused), today's quota limits for this account | `vibeGameKit/quota.ts` | free |
| `create` | brief → Vibe Code prompt with a **GAME SPEC** (always triggers the Vertal Game Kit 3D template) → `vibe-code-agent` as the user, `origin: "vertal_chat"`, `mode: "apply"` (files are committed, a fresh project per create). Waits up to `wait_ms` (default 25 s, max 120 s); the build keeps running on the server after that (`EdgeRuntime.waitUntil`, Persona v2 robust chat is on for everyone). Returns `conversationId`, `projectId`, files, reply, link. | `vibe-code-agent`, `vibeGameKit` (template 4.1.1, Asset Studio, voices) | **Vibe Code credits as usual** |
| `status` | last assistant message of that Vibe Code conversation → `running` / `done` / `failed`, files, project | `vibe_messages` | free |
| `fix` | "Corrigir erros" in the **same** conversation with the check/QA problems and/or a note (only `src/game/*`, never the engine) | `vibe-code-agent` | Vibe Code credits as usual |
| `check` | server self-test: engine marker + version (`src/engine/version.ts`), required files, chapter imports, **static playtest** of every spot/NPC/start (inside a house, outside the map) | `vibeGameKit/playtest.ts` | free |
| `qa` | vision QA of the Preview self-test frames (`shots[]`); without frames → `needs_frames` (the Preview runs it) | `game_qa` | quota `qa_vision` |
| `export` | `android` (APK + AAB), `desktop` (Windows/Linux/macOS, Steam-ready with `steam/achievements.*`), `itch` (account already connected): queues a `game_publish` job with the package (`source_path` from `upload_url`, or the latest package of that project). `steam` / `web` → `open_url` of `/publicar-jogo` (Steam password + Steam Guard only on that screen). | `game_publish` + GitHub runner | quotas `build_android` / `build_desktop` / `push_itch` |
| `job` | job status + 1-hour download links | `game_publish op job` | free |
| `online_check` | live check of cloud save / achievement / leaderboard | `game_publish op online_check` | quota `online_check` |

No new prices, no new tables (additive only: nothing in the database changed), no new secrets required.

## Who uses it

| Agent | How | Gate |
| --- | --- | --- |
| **Vertal Chat** (every mode/persona — they share `buildAgentSystemPrompt`) | new chat tool **`game_agent`** (`op` create/status/fix/check/qa/export/job/online_check/capabilities), run in the browser by `src/lib/gameAgent/runGameAgent.ts` (`runAction.ts` case). `create` waits for the build and runs `check` by itself; `export` builds the package in the browser (same code as the Publish screen), uploads it and queues. The tool line enters the prompt only when the conversation is about a game (or the Game Kit is on for it). | `VERTAL_GAME_AGENT_*`, agent `chat` |
| **LOUCA** (`vertal.dev/louca`) | a build request that is a game (`looksGameRequest`: "jogo/game/juego", not 2D trivia/tic-tac-toe) gets `handoff.game`; the page calls the agent with `agent: "louca"` (`src/lib/louca/game.ts`), waits, runs `check`, shows the same Vibe Code card with the self-test line. Not allowed → falls back to the usual LOUCA → Vibe Code handoff. Credits: the Vibe Code's usual ones (LOUCA's rules unchanged; his admin accounts are not charged, as today). | LOUCA allowlist (`VERTAL_LOUCA_VIBECODE_*`, his accounts) **and** `VERTAL_GAME_AGENT_*` |
| **Esquadrão de Marketing** | `copy_anuncios`, `designer`, `editor_video` may suggest a **playable ad** handoff `{"tool":"game_agent","args":{"op":"create","size":"tiny","brief":…}}` (only `create`; the chat offers it, nothing runs by itself). `cleanBrief` accepts `playableAd: { brand, cta, url (https only) }`. | agent `squad` |
| **External agents** (MABUX, Picucho, any Vertal app) | `POST https://vertal.dev/api/gamekit/<op>` with the user's Supabase session JWT (Worker → creative-router, `worker/gamekitRoutes.ts`). `agent` = `api` (default), `mabux`, `picucho`. See `work/game/PICUCHO-MABUX-GAMEKIT-NOTE.md` in the Hark project. | agent `api` (default on); `mabux` / `picucho` need `VERTAL_GAME_AGENT_AGENTS` |

MABUX does not run from this repo (GitMoon `kuboprotocol/mabux`, its own Worker) and Picucho is managed elsewhere — they get the HTTP API, nothing was deployed there.

## Flags and kill switch (no deploy needed)

First value wins: standalone secret → key inside `VERTAL_GPU_CONFIG` → default. (The Supabase project is at its 100-secret cap, so in practice use keys inside `VERTAL_GPU_CONFIG`.)

| Key | Values |
| --- | --- |
| `VERTAL_GAME_AGENT_ENABLED` | empty (and no USER_IDS) = **follows the Game Kit** (`VERTAL_VIBE_GAME_KIT_*`, today `all`: whoever has the kit has the agent) · `true` = only the list below · `all` = everyone · `false` = nobody. Always also needs the Game Kit. |
| `VERTAL_GAME_AGENT_USER_IDS` | uuids (empty = only Laércio when ENABLED has a value; `*` = all) |
| `VERTAL_GAME_AGENT_AGENTS` | which agents may call it; default `chat,squad,louca,api` (add `mabux`, `picucho` when their workers call it) |
| `VERTAL_VGK_KILL` | `agent` (all agents) or `agent_chat`, `agent_louca`, `agent_squad`, `agent_api`, `agent_mabux`, `agent_picucho`; the existing `android` / `desktop` / `itch` / `steam` / `web` / `qa` / `online` keys still pause those parts |

Limits: 240 calls / 10 min per user (`game_agent`), 12 builds (create + fix) per hour (`game_agent_build`), plus the Vibe Code's own 20/min.

## Rollback

`VERTAL_GAME_AGENT_ENABLED=false` (or `VERTAL_VGK_KILL` += `agent`): every agent loses the tool (chat prompt byte-identical to before, LOUCA falls back to the plain Vibe Code handoff, Squad never suggests it, `/api/gamekit/*` answers 404). Code: revert the PR (no migration to undo).

## Not done (honest list)

- The vision QA still needs the Preview self-test frames (WebGL in a browser): server-only agents get `needs_frames`. A headless renderer on the GPU box would close this.
- `export` without a browser needs a package already built once for that project (`needs_package` + Publish-screen link otherwise); the package build (esbuild-wasm) runs in the browser.
- Steam upload stays on the Publish screen (password + Steam Guard are never sent through an agent).
