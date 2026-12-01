// Deno glue for the anti-clone canary (see canary.ts and docs/VERTAL-ANTICLONE.md).
// One call at the very top of an edge function's handler:
//
//   const trap = await anticloneTrap(req, "vertal-ai-api", () => json(401, ...the function's own 401...));
//   if (trap) return trap;
//
// With VERTAL_CANARY_ENABLED off (the default) this returns null before doing any work, and the
// function continues exactly as before. It only reads headers, never the body.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { aiGatewayCacheStore, checkCanary, loadCanaryConfig, resendSender } from "./canary.ts";

export async function anticloneTrap(req: Request, fn: string, unauthorized: () => Response): Promise<Response | null> {
  try {
    const env = Deno.env.toObject();
    if (!loadCanaryConfig(env).enabled) return null;
    const url = env.SUPABASE_URL;
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    const store = url && key ? aiGatewayCacheStore(createClient(url, key, { auth: { persistSession: false } })) : null;
    return await checkCanary(req, fn, unauthorized, { env, store, sendEmail: resendSender(env.RESEND_API_KEY) });
  } catch {
    return null;
  }
}
