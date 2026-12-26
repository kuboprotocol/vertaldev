import { createClient } from "npm:@supabase/supabase-js@^2";
import Stripe from "npm:stripe@^14";
import { buildCheckoutPlan, buildTopup } from "../_shared/planCheckout.ts";
import { siteUrlFromEnv } from "../_shared/siteUrl.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  // Versão de API usada em produção; os tipos do stripe@14 só listam 2023-10-16.
  apiVersion: "2024-06-20" as Stripe.LatestApiVersion,
});

// Somente planos até US$ 49,99/mês estão à venda (tabela em _shared/planCheckout.ts).
// Premium 2 e Business 1–7 saíram da venda: pedidos desses planos caem em
// "Unknown plan" (400). Assinaturas já existentes continuam valendo.
// Brasil: cartão em BRL ou Pix (passe de 30/365 dias ou vitalício) — a conta
// Stripe BR não cobra cartão brasileiro em USD.
const PIX_EXPIRES_AFTER_S = Number(Deno.env.get("PIX_EXPIRES_AFTER_S") ?? "3600");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const supabaseUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: authErr } = await supabaseUser.auth.getUser();
    if (authErr || !user) return new Response(JSON.stringify({ error: "Invalid token" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const body = await req.json().catch(() => ({})) as { plan?: string; period?: string; currency?: string; method?: string };
    if (!body.plan || !body.period) return new Response(JSON.stringify({ error: "Missing plan or period" }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    // Volta do Stripe sempre em vertal.dev (kubovibe.dev saiu do ar).
    const SITE_URL = siteUrlFromEnv();

    // Recarga avulsa de créditos (botões da página de preços): pedido em
    // credit_orders + metadata.kind = "credit_topup"; o stripe-webhook credita
    // uma vez só quando o pagamento (cartão ou Pix) é confirmado.
    const topup = buildTopup(body);
    if (topup) {
      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: order, error: orderError } = await admin.from("credit_orders").insert({
        user_id: user.id, package_id: null, credits: topup.credits, amount_cents: topup.amount,
        currency: topup.currency, status: "pending", metadata: { label: topup.label, method: topup.method },
      }).select().single();
      if (orderError || !order) throw orderError ?? new Error("order_failed");
      const tmeta = { kind: "credit_topup", product: "vertal_dev", vertal_user_id: user.id, supabase_user_id: user.id, order_id: String(order.id), credits: String(topup.credits), currency: topup.currency, method: topup.method };
      const tsession = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: user.email ?? undefined,
        payment_method_types: topup.paymentMethodTypes as Stripe.Checkout.SessionCreateParams.PaymentMethodType[],
        line_items: [{ quantity: 1, price_data: { currency: topup.currency, unit_amount: topup.amount, product_data: { name: topup.label } } }],
        locale: topup.currency === "brl" ? "pt-BR" : "auto",
        metadata: tmeta,
        payment_intent_data: { metadata: tmeta },
        ...(topup.method === "pix" ? { payment_method_options: { pix: { expires_after_seconds: PIX_EXPIRES_AFTER_S } } } : {}),
        success_url: `${SITE_URL}/pricing?topup=success&order=${order.id}`,
        cancel_url: `${SITE_URL}/pricing?topup=cancelled`,
      });
      await admin.from("credit_orders").update({ stripe_session_id: tsession.id }).eq("id", order.id);
      return new Response(JSON.stringify({ url: tsession.url, session_id: tsession.id, currency: topup.currency, method: topup.method }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const co = buildCheckoutPlan(body, user.id);
    if ("error" in co) {
      const msg = co.error === "unknown_plan" ? `Unknown plan: ${body.plan}` : co.error;
      return new Response(JSON.stringify({ error: msg }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const { plan, period } = co;

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: profile } = await supabase.from("profiles").select("stripe_customer_id, display_name").eq("id", user.id).maybeSingle();

    // Pix compra passe; quem já tem assinatura de cartão ativa não precisa (evita pagar duas vezes).
    if (co.method === "pix") {
      const { data: sub } = await supabase.from("subscriptions").select("stripe_subscription_id, is_active").eq("user_id", user.id).maybeSingle();
      if ((sub as any)?.stripe_subscription_id && (sub as any)?.is_active) {
        return new Response(JSON.stringify({ error: "already_subscribed" }), { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    // Um cliente Stripe fica preso à moeda da 1ª assinatura. Se o cliente
    // salvo já é USD e agora a compra é em BRL (ou o contrário), usa um cliente novo.
    let customerId: string | null = (profile as any)?.stripe_customer_id || null;
    if (customerId) {
      try {
        const existing = await stripe.customers.retrieve(customerId) as Stripe.Customer;
        if ((existing as any).deleted || (existing.currency && existing.currency !== co.currency)) customerId = null;
      } catch {
        customerId = null;
      }
    }
    if (!customerId) {
      const customer = await stripe.customers.create({ email: user.email!, name: (profile as any)?.display_name || user.email, metadata: { supabase_user_id: user.id, plan } });
      customerId = customer.id;
      await supabase.from("profiles").update({ stripe_customer_id: customerId } as any).eq("id", user.id);
    }

    const price = await stripe.prices.create({
      unit_amount: co.amount,
      currency: co.currency,
      ...(co.recurringInterval ? { recurring: { interval: co.recurringInterval } } : {}),
      product_data: { name: co.productName, metadata: { plan, period, currency: co.currency, method: co.method } },
    });

    const isPix = co.method === "pix";
    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      payment_method_types: co.paymentMethodTypes as Stripe.Checkout.SessionCreateParams.PaymentMethodType[],
      line_items: [{ price: price.id, quantity: 1 }],
      mode: co.mode,
      locale: co.currency === "brl" ? "pt-BR" : "auto",
      allow_promotion_codes: true,
      metadata: co.metadata,
      ...(co.mode === "subscription" ? { subscription_data: { metadata: co.metadata } } : {}),
      ...(co.mode === "payment" ? { payment_intent_data: { metadata: co.metadata } } : {}),
      ...(isPix ? { payment_method_options: { pix: { expires_after_seconds: PIX_EXPIRES_AFTER_S } } } : {}),
      success_url: `${SITE_URL}/dashboard?checkout=${isPix ? "pix" : "success"}&plan=${plan}&period=${period}`,
      cancel_url: `${SITE_URL}/pricing?checkout=cancelled`,
    });

    return new Response(JSON.stringify({ url: session.url, session_id: session.id, currency: co.currency, method: co.method }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err: any) {
    console.error("create-checkout error:", err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
