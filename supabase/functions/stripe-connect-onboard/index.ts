// ============================================================
// Edge Function: stripe-connect-onboard
// Purpose: Create Stripe Account Links for onboarding (V1 API)
// ============================================================

import Stripe from "npm:stripe@^18";
import { createClient } from "npm:@supabase/supabase-js@^2";
import { safeReturnUrl } from "../_shared/siteUrl.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
if (!stripeKey) {
  throw new Error("Missing STRIPE_SECRET_KEY.");
}
const stripeClient = new Stripe(stripeKey);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Require authenticated caller and verify ownership of the connected account
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { account_id, return_url, refresh_url } = await req.json();

    if (!account_id) {
      return new Response(
        JSON.stringify({ error: "account_id is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Confirm the caller owns this Stripe connected account
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: owned } = await admin
      .from("connected_accounts")
      .select("id")
      .eq("user_id", user.id)
      .eq("stripe_account_id", account_id)
      .maybeSingle();
    if (!owned) {
      return new Response(
        JSON.stringify({ error: "Forbidden: account does not belong to caller" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Create an Account Link using V1 API for onboarding
    const accountLink = await stripeClient.accountLinks.create({
      account: account_id,
      type: "account_onboarding",
      // Só volta para vertal.dev (kubovibe.dev saiu do ar; URLs de fora caem no padrão).
      refresh_url: safeReturnUrl(refresh_url, "/connect"),
      return_url: safeReturnUrl(return_url, `/connect?accountId=${encodeURIComponent(account_id)}`),
    });

    return new Response(JSON.stringify({ url: accountLink.url }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("stripe-connect-onboard error:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
