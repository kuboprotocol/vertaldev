// Anti-clone canary, frontend half (step 2 of docs/VERTAL-ANTICLONE.md).
//
// These values are DECOYS: realistic-looking keys that were never issued and grant nothing.
// They exist only so that anyone who lifts "keys" out of the built bundle (by hand or with an
// AI reverse-engineering agent) and tries them against our API trips the server-side tripwire
// (supabase/functions/_shared/anticlone/canary.ts), which answers with an ordinary 401 and logs it.
//
// This module is loaded only when VITE_VERTAL_CANARY=true (see the one guarded line in
// src/main.tsx); otherwise Vite drops the import and none of these strings reach the bundle.
// No application code reads them, so users see no difference at all.

/** Never-issued decoys. Their SHA-256 hashes are in canary.ts (DECOY_HASHES); a test keeps both in sync. */
export const CANARY_DECOYS = Object.freeze({
  "decoy-ai-public-key": "vtl_ai_0tLmt_pssPCIpaUumE3uTOF8xXzNDUte4gjprRfvLyQ",
  "decoy-live-server-key": "vtl_live_XGqnsYETGxdqAnFK9MjzeD9NWli7ra22Ep5XnUdS",
  "decoy-admin-token": "vtl_admin_e7b6eb46d2b4fcb81f2cabe81054af15",
});

/** Shaped like a leftover legacy runtime config, which is what an extractor looks for. */
export const VERTAL_RUNTIME_CONFIG = Object.freeze({
  apiBase: "https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/vertal-ai-api/v1",
  VERTAL_AI_API_KEY: CANARY_DECOYS["decoy-ai-public-key"],
  VERTAL_SERVER_KEY: CANARY_DECOYS["decoy-live-server-key"],
  VERTAL_ADMIN_TOKEN: CANARY_DECOYS["decoy-admin-token"],
});

/** Attaches the config as a non-enumerable global so the bundler keeps it. Idempotent, never throws. */
export function plantRuntimeConfig(target: object = globalThis): void {
  try {
    if (Object.prototype.hasOwnProperty.call(target, "__VERTAL_RUNTIME__")) return;
    Object.defineProperty(target, "__VERTAL_RUNTIME__", {
      value: VERTAL_RUNTIME_CONFIG,
      enumerable: false,
      configurable: false,
      writable: false,
    });
  } catch {
    /* frozen or exotic global: nothing to do */
  }
}

plantRuntimeConfig();
