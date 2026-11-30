// Entri Sell: mints a short-lived Entri JWT for the signed-in user.
//
// The Entri client secret never leaves the server. The browser calls this
// function with its Supabase session and gets back only { token }.
//
// Secrets (set with `supabase secrets set`, never in the repo):
//   ENTRI_APPLICATION_ID  e.g. vertal_dev (production)
//   ENTRI_CLIENT_SECRET   from the Entri dashboard
//
// Docs: https://developers.entri.com/getting-started (step 3)
//       https://developers.entri.com/connect/configuration#enhancing-integration-security
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const ENTRI_TOKEN_URL = "https://api.goentri.com/token";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // 1. Require a signed-in Supabase user.
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "unauthorized" }, 401);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return json({ error: "server_misconfigured" }, 500);
  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: auth } } });
  const { data: userRes, error: userErr } = await userClient.auth.getUser();
  const user = userRes?.user;
  if (userErr || !user) return json({ error: "unauthorized" }, 401);

  // 2. Read the Entri credentials from server-side secrets.
  const applicationId = (Deno.env.get("ENTRI_APPLICATION_ID") ?? "").trim();
  const secret = (Deno.env.get("ENTRI_CLIENT_SECRET") ?? "").trim();
  if (!applicationId || !secret) return json({ error: "entri_not_configured" }, 503);

  // 3. Ask Entri for a JWT, scoped to the Sell product and to this user.
  try {
    const res = await fetch(ENTRI_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ applicationId, secret, product: "sell", userId: user.id }),
    });
    if (!res.ok) {
      console.error("entri-token: Entri answered", res.status);
      return json({ error: "entri_token_failed" }, 502);
    }
    const data = await res.json().catch(() => ({}));
    // Entri documents the field as auth_token; accept token too, just in case.
    const token = data?.auth_token ?? data?.token;
    if (typeof token !== "string" || !token) return json({ error: "entri_token_failed" }, 502);
    return json({ token });
  } catch (e) {
    console.error("entri-token: request failed", e instanceof Error ? e.name : "unknown");
    return json({ error: "entri_token_failed" }, 502);
  }
});
