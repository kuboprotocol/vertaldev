# Vertal Karpathy Rules: coding rules for the Vibe Code and Vertal Chat agents

A short coding-behaviour guide for the agents that write code for Vertal's users. Condensed from
**andrej-karpathy-skills** by forrestchang (https://github.com/forrestchang/andrej-karpathy-skills, MIT,
reference commit `2c60614`), which is derived from Andrej Karpathy's observations on LLM coding pitfalls.
Credit in `THIRD_PARTY_NOTICES.md`.

**Purely additive.** The Vibe Code engine, its prompts, defaults, templates and model routing do not change.
The guide goes in as a **separate message** (role `user`, right before the request), never inside the system
prompt, exactly like the Hallmark design guide (`docs/VERTAL-HALLMARK-DESIGN.md`). Flag off (default) → the
messages sent to the model are **byte-for-byte identical** to today (proven in
`src/test/vertal-karpathy-rules.test.ts`, including with Hallmark on for everyone, which is production today).

## What the guide says

1. **Think before coding.** State assumptions in `thought`/`summary`. Ask one `ask_user` question only when the
   request has several reasonable readings and a wrong guess is costly; otherwise take the most likely reading,
   say which, and proceed. (Softened on purpose: most Vibe Code users are not developers, and system rule 6
   already says "ambiguous and costly → ask, clear → execute".)
2. **Simplicity first.** Minimum code for what was asked. No speculative features, abstractions, options or
   error handling for impossible cases.
3. **Surgical changes.** Edit only the files the request needs; inside a rewritten file keep every unrelated line
   as it was. Remove only what *this* change left unused; mention other dead code instead of deleting it.
4. **Goal-driven.** Turn the request into a checkable goal; for multi-step work give a short plan with how each
   step is verified.
5. **Bug fix = regression test** (Vertal rule). When the agent fixes a bug in a user's app and the project
   already has a test runner (`test` script or vitest/jest in `package.json`, or existing `*.test.*`/`*.spec.*`
   files), it also adds or updates a test that reproduces the bug. No test runner → it does not install one; it
   describes the manual check in `message`.

The guide states that it never changes the JSON response format and that the system prompt and the user's
explicit request win over it. Trivial edits need judgment, not the full process.

| Path | Who uses it | What changes with the flag on |
|---|---|---|
| `supabase/functions/vibe-code-agent/index.ts` | Vibe Code (editor) and Vertal Chat → "Open in Vibe Code" | +1 message (~2,000 chars, ~500 tokens) after the history and the Hallmark guide, before the web docs and the request; +1 chat step "Regras de código Vertal (Karpathy)" |
| `supabase/functions/generate-code/index.ts` | Vertal Chat `app` tool and the Builder server fallback | +1 compact message (≤900 chars) right before the last user message (after the Hallmark guide when both are on) |

Unlike Hallmark, the rules apply to every non-empty request (backend and bug fixes included), not only visual ones.

New engine lines (only these, all tagged `VERTAL_KARPATHY_RULES` / `vertalKarpathyRules`):

- `vibe-code-agent/index.ts`: 1 import + 1 line in the `messages` array.
- `generate-code/index.ts`: 1 import + 1 line after the Hallmark line.

The engine guard (`scripts/vertal-code-ai/engine-guard.mjs`) gained, with added lines only (no existing line
changed, to avoid conflicting with open PRs that edit `checkEngine`), the closed list
`VERTAL_KARPATHY_RULES_FLAGGED`, the regex `VERTAL_KARPATHY_RULES_LINE` and `vertalKarpathyRulesAllow()`, called
at the end of `checkEngine`: it only drops "new line" violations in those two files whose text is a rules line.

## Flags

Standalone secret or key inside `VERTAL_GPU_CONFIG` (the standalone secret wins):

| Key | Default | Meaning |
|---|---|---|
| `VERTAL_KARPATHY_RULES_ENABLED` | off | master switch |
| `VERTAL_KARPATHY_RULES_USER_IDS` | Laércio's account only | comma-separated user ids; `"*"` = everyone |

- Only Laércio's account: add `"VERTAL_KARPATHY_RULES_ENABLED": true` to `VERTAL_GPU_CONFIG`.
- Everyone: also add `"VERTAL_KARPATHY_RULES_USER_IDS": "*"`.
- Rollback: set `VERTAL_KARPATHY_RULES_ENABLED` to `false` (no deploy needed; edge functions read env per request).

Independent from the Hallmark flags: either can be on without the other.
