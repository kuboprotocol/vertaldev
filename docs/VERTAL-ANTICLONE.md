# Vertal anti-clone plan

How Vertal Dev (and Vertal App / Vertal Run) make AI-assisted cloning expensive and noisy without
changing what honest users get. Everything here is additive and off by default.

**Principle.** Nothing that runs in the browser is unbreakable. The real protection is keeping the
valuable parts (system prompts, agent orchestration, model routing, provider keys, templates) on the
server, scanning for leaked secrets, and noticing when someone tries to use what they lifted from the
client. Decoys and obfuscation are speed bumps on top of that, never a replacement.

**Ethics.** Passive and defensive only. We log and alert. We never send anything to, probe, slow
down, or attack the machine of whoever triggers a trap. Raw IP addresses are not stored (salted hash only).

---

## Step 1: keep value server-side + secret scanning (this PR set)

1. **Bundle audit** (read-only). Done on 2026-11-28 over `vertaldev`, `vertal` and `Vertal2Kubo`
   (sources, committed env files and the live `vertal.dev` bundle). The findings and the recommended
   server-side moves were delivered privately to the owner; they are intentionally not listed in this
   public repo. Rule going forward: no `VITE_*` variable may hold a paid-provider key, and prompts /
   routing tables live in `supabase/functions/**`, not in modules re-exported to `src/`.
2. **TruffleHog in CI**: `.github/workflows/secret-scan.yml` (separate draft PR). Runs on every pull
   request, on push to `main`, weekly (full history) and on demand. `--only-verified`, so it reports
   only keys that the provider confirms are live. Starts **non-blocking** (`continue-on-error: true`).
   - To make it blocking: delete the `continue-on-error: true` line and add the job
     ("Secret scan (TruffleHog)") as a required status check in the `main` branch protection.
   - Known benign hit: public OAuth client ids (e.g. the Disqus public API key in
     `supabase/functions/_shared/fluxosApps.ts`) can be "verified" because they are public by design.
     Before making the job blocking, add `// trufflehog:ignore` at the end of that line.

## Step 2: canary / tripwire (this PR)

Realistic-looking but never-issued keys are planted in the frontend bundle. Honest clients never send
them. If a request presents one, someone extracted it from the bundle and is trying it.

| Piece | File |
|---|---|
| Decoys (frontend) | `src/lib/anticlone/runtimeConfig.ts`, loaded by one guarded line in `src/main.tsx` |
| Tripwire (server, pure) | `supabase/functions/_shared/anticlone/canary.ts` |
| Deno glue | `supabase/functions/_shared/anticlone/edge.ts` |
| Hooks (2 lines each) | top of the handler in `vertal-ai-api/index.ts` and `vertal-code-ai/index.ts` |
| Tests | `src/test/anticlone-canary.test.ts` |

Behaviour when on: the request gets the function's **own ordinary 401** (the same body an unknown key
gets), the event is logged to the function log (`[anticlone] canary hit {...}`) and, best effort, to the
existing table `ai_gateway_cache` (`task_kind = 'anticlone_canary'`, one row per decoy + IP hash +
10-minute window with a hit counter, kept 90 days; no new migration). Optional e-mail alert via the
existing `RESEND_API_KEY`, at most one per (decoy, IP, window) and a global hourly cap.

Decoys use Vertal-only formats (`vtl_ai_…`, `vtl_live_…`, `vtl_admin_…`) so they never trip a
third-party provider's own secret scanning. This repo is public, so the decoys are visible here too;
that is fine, because any use of them is still a signal.

Notes:
- `vertal-ai-api` runs with `verify_jwt = false`, so the trap sees every request. `vertal-code-ai`
  may sit behind Supabase's JWT check, in which case a decoy in `Authorization` is rejected by the
  gateway before our code runs (still a 401, just not logged). The API is the primary trap.
- Off = `anticloneTrap()` returns `null` before doing any work. `VITE_VERTAL_CANARY` unset = the
  decoy module is not in the build at all (verified with a Vite build).

### Turning it on (owner's approval required)

1. Server (inside `VERTAL_GPU_CONFIG`, or as standalone secrets; the standalone secret wins):
   ```json
   { "VERTAL_CANARY_ENABLED": "true" }
   ```
   Optional keys: `VERTAL_CANARY_ALERT_EMAIL_ENABLED` (`"true"` to e-mail), `VERTAL_CANARY_ALERT_TO`
   (default `kuboprotocol@gmail.com`), `VERTAL_CANARY_ALERT_FROM` (default
   `Vertal Alerts <onboarding@resend.dev>`, which Resend only delivers to the Resend account owner's
   address; use a verified domain to send elsewhere), `VERTAL_CANARY_ALERT_MAX_PER_HOUR` (default 5),
   `VERTAL_CANARY_LOG_DB` (`"false"` = console only), `VERTAL_CANARY_SALT` (IP-hash salt).
2. Frontend: `VITE_VERTAL_CANARY=true` in `.env.production` (Workers Builds rebuilds on merge).
3. Smoke test: `curl -s -H "Authorization: Bearer <decoy-ai-public-key>" -X POST
   https://<project>.supabase.co/functions/v1/vertal-ai-api/v1/chat/completions` must return the
   normal `invalid_api_key` 401, and a row with `task_kind = 'anticlone_canary'` must appear.
4. Reading events: `select key, content, expires_at from ai_gateway_cache where task_kind =
   'anticlone_canary' order by expires_at desc;`

Rollback: set `VERTAL_CANARY_ENABLED` to `"false"` (no deploy needed) and/or unset `VITE_VERTAL_CANARY`.

## Step 3: BLA hardening of the frontend build (documented only, NOT implemented)

[BLA](https://github.com/qybaihe/bla) (MIT, npm `bla-agents`) adds poison (fake credentials, honey
source maps), exhaust and runtime layers to a build so AI reverse-engineering agents waste tokens.
Plan, when approved:
- Try `npx bla-agents harden .` (writes a mirror in `.bla-hardened/`, nothing ships) on a branch and
  run the full test suite plus e2e against the hardened build before ever using `--apply`.
- Or the Vite plugin `blaVitePlugin({ intensity: "...", honeySourceMap: true })` behind a build flag.
- Keep `--llm-directives` **off** (prompt-injection text inside decoys).
- Caveats: independent tests measured only ~1.9x to 3.6x more attacker tokens and the app was still
  rebuilt; counter-tools exist (LASIK and others); one report of BLA breaking a release. Treat it as a
  speed bump layered on steps 1 and 2.

## Step 4: audits and product

- Run the Cloudflare security-audit skill (`cloudflare/security-audit-skill`, MIT) against the repo
  before each release, and act on its findings server-side first.
- Optional product feature: a "Protect my app from cloning" button in Vertal Dev for the apps
  customers generate (server-side secrets check + TruffleHog + optional BLA), each step opt-in.
