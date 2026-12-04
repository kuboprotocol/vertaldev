// Entri Sell: mints a short-lived Entri JWT for the signed-in user.
//
// The Entri client secret never leaves the server. The browser calls this
// function with its Supabase session and gets back only { token }.
//
// Credentials (never in the repo):
//   ENTRI_APPLICATION_ID  optional env; defaults to "vertal_dev" (production)
//   ENTRI_CLIENT_SECRET   optional env; when unset, read from Supabase Vault
//                         (name 'entri_client_secret') through the service-role-only
//                         RPC public.get_entri_client_secret(). See credentials.ts.
//
// Body { action: "sync" } instead reads the user's Entri purchases
// (GET /sell/domains?userId=…) and saves the missing ones in kubo_domains, so a
// purchase whose browser event was lost still shows under Mine. It lives here, not in a
// new function, because the Supabase plan is at its function limit (see deploy.yml).
//
// Docs: https://developers.entri.com/getting-started (step 3)
//       https://developers.entri.com/sell/sdk#list-purchased-domains
//       https://developers.entri.com/connect/configuration#enhancing-integration-security
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { resolveEntriCredentials } from "./credentials.ts";
import { type EntriSellDomain, planSync, sellDomainsUrl } from "./sync.ts";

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

  const body = await req.json().catch(() => ({}));
  const action = typeof body?.action === "string" ? body.action : "token";

  // 2. Resolve the Entri credentials server-side (env first, then Supabase Vault).
  const creds = await resolveEntriCredentials(
    (name) => Deno.env.get(name),
    async () => {
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!serviceKey) return null;
      const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
      const { data, error } = await admin.rpc("get_entri_client_secret");
      if (error) {
        console.error("entri-token: vault read failed", error.code ?? "unknown");
        return null;
      }
      return typeof data === "string" ? data : null;
    },
  );
  if (!creds) return json({ error: "entri_not_configured" }, 503);
  const { applicationId, secret } = creds;

  // 3. Ask Entri for a JWT, scoped to the Sell product and to this user.
  let token: string;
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
    const t = data?.auth_token ?? data?.token;
    if (typeof t !== "string" || !t) return json({ error: "entri_token_failed" }, 502);
    token = t;
  } catch (e) {
    console.error("entri-token: request failed", e instanceof Error ? e.name : "unknown");
    return json({ error: "entri_token_failed" }, 502);
  }

  if (action !== "sync") return json({ token });

  // 4. sync: read this user's purchases from Entri and save the missing ones.
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) return json({ error: "server_misconfigured" }, 500);
  try {
    const res = await fetch(sellDomainsUrl(user.id), {
      headers: { Authorization: `Bearer ${token}`, applicationId, Accept: "application/json" },
    });
    if (!res.ok) {
      console.error("entri-token sync: Entri answered", res.status);
      return json({ error: "entri_sync_failed" }, 502);
    }
    const data = await res.json().catch(() => ({}));
    const items: EntriSellDomain[] = Array.isArray(data?.items) ? data.items : [];

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const { data: existing, error: readErr } = await admin
      .from("kubo_domains")
      .select("id, domain_name, metadata")
      .eq("user_id", user.id);
    if (readErr) {
      console.error("entri-token sync: read failed", readErr.code ?? "unknown");
      return json({ error: "entri_sync_failed" }, 500);
    }

    const plan = planSync(user.id, items, existing ?? []);
    if (plan.inserts.length) {
      const { error } = await admin
        .from("kubo_domains")
        .upsert(plan.inserts, { onConflict: "user_id,domain_name", ignoreDuplicates: true });
      if (error) console.error("entri-token sync: insert failed", error.code ?? "unknown");
    }
    for (const c of plan.confirms) {
      const { error } = await admin.from("kubo_domains").update({ metadata: c.metadata }).eq("id", c.id).eq("user_id", user.id);
      if (error) console.error("entri-token sync: confirm failed", error.code ?? "unknown");
    }
    return json({ domains: plan.domains, added: plan.inserts.map((r) => r.domain_name) });
  } catch (e) {
    console.error("entri-token sync: request failed", e instanceof Error ? e.name : "unknown");
    return json({ error: "entri_sync_failed" }, 502);
  }
});
