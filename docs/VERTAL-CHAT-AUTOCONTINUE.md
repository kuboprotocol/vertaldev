# Vertal Chat / Vibe Code: auto-continuation (no more "say continue")

## The case (SunKAI, 2026-11-29)

In Vertal Chat, Laércio asked "Integre a SunKAI ao GitHub". The chat answered
"Ainda não executei isso: nenhuma ferramenta rodou nesta resposta. Diga **continue** que eu faço agora."
He said "Continue" and got the same answer again. The logs show one `creative-router` call per message
and no call to `github-repos`, `git` or `vibe-code-agent`: no tool ever ran.

## Root causes

1. `supabase/functions/_shared/vertalAiChat.ts` (`sanitizeVertalAiReply`, from #335): a reply that is only
   a fake `[artefato …]` line is replaced by the canned "Diga **continue**" text. Nothing retries, so
   "continue" repeats the same failure.
2. The model imitates the `[artefato aN: …]` notes it sees in the history (written by
   `src/lib/chatAgent/artifacts.ts`) and writes an artifact as text instead of an action.
3. The chat `github` tool had no way to send an existing app/project to a repo (only an empty
   `create_repo`), so "link X to GitHub" had no real tool path.
4. `buildBudgetedPrompt` (`chatAgent.ts`) drops the `github` tool first when memory, recall, summary and
   the Vertal AI connectors block fill the prompt budget.
5. Last round of the client tool loop (`useVertalChat.ts`, 6 rounds / 14 calls): the prompt said
   "Se faltou algo, diga o quê", which models turn into "peça para continuar".
6. Vibe Code (`vibe-code-agent`, `MAX_TURNS = 5`): when the agent is still reading files at the last
   turn, the run ends with no edits.

## What changes (only for accounts allowed by the flag)

| Where | Change |
| --- | --- |
| `creative-router` (server) | A round that claims work but ran nothing gets ONE re-ask in the same request; if it still runs nothing and the request is "link/integrate <app> to GitHub", a deterministic `github export_project` action for the app of the conversation (still confirmed by the user on the card); otherwise an honest reply. "Say continue" sentences and fake `[artefato …]` lines are removed. |
| History sent to the model | Old canned "diga continue" replies and fake artifacts become a neutral note; a bare "continue" points at the pending request. |
| Prompt | Rule "never ask the user to say continue", the `export_project` tool line, and the `github` tool is kept when the pending request is about GitHub (optional context is trimmed instead). |
| Client loop (`useVertalChat.ts`) | At the end of a tool-loop segment the server returns the next actions and the chat opens a new segment by itself ("Continuando sozinho (1/3)"), up to `MAX_SEGMENTS`. Old clients and other accounts keep today's behaviour. |
| `github-repos` | New op `export_project`: loads the project files (Vibe Code `vibe_project_files`, newest version per path, or the single-HTML `projects.generated_code`), creates the private repo (or reuses the one with that name) and writes every file in one commit (Git Data API, no force push). Write op: needs `confirmed: true` from the confirmation card. |
| `vibe-code-agent` | When the read budget runs out while the agent is still reading, ONE extra turn with "deliver now with final: true". |

Nothing changes in billing or credits. The extra model call (re-ask, extra Vibe Code turn) is not charged
to the user; it costs one more gateway call on our side.

## Flags (inside `VERTAL_GPU_CONFIG`, or a standalone secret that wins)

| Key | Default | Meaning |
| --- | --- | --- |
| `VERTAL_CHAT_AUTOCONTINUE_ENABLED` | unset = on for the allowlist | `off` / `false` turns everything off for everyone |
| `VERTAL_CHAT_AUTOCONTINUE_USER_IDS` | unset = only Laércio's account | comma-separated user ids; `*` = everyone (his call) |
| `VERTAL_CHAT_AUTOCONTINUE_MAX_SEGMENTS` | 3 | extra automatic segments per chat turn (max 5; `0` = no extra segment) |

## Engine guard

The engine files (`creative-router/index.ts`, `_shared/chatAgent.ts`, `vibe-code-agent/index.ts`) only
get NEW lines, each tagged `AUTO_CONTINUE` / `autoContinue` (`scripts/vertal-code-ai/engine-guard.mjs`,
`AUTO_CONTINUE_FLAGGED`). The logic lives in `_shared/vertalChatAutoContinue.ts`,
`_shared/vertalChatAutoContinueTurn.ts` and `_shared/githubExportProject.ts`.

Tests: `src/test/vertal-chat-autocontinue.test.ts`.
