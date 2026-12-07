import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@^2";
import Stripe from "npm:stripe@^14";
import { failedTopupOrder, passExpiry } from "../_shared/planCheckout.ts";
import { trackServer } from "../_shared/vertalPixel.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  // Versão de API usada em produção; os tipos do stripe@14 só listam 2023-10-16.
  apiVersion: "2024-06-20" as Stripe.LatestApiVersion,
});
const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET")!;
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, stripe-signature" };
const BUSINESS_PLANS = ["business_1","business_2","business_3","business_4","business_5","business_6","business_7","enterprise"];

// Afiliação: 5% do valor pago vai para quem indicou o pagador (se houver).
// Nunca derruba o webhook: o pagamento já foi aplicado antes disto.
async function recordAffiliateCommission(
  // deno-lint-ignore no-explicit-any
  supabase: SupabaseClient<any, any, any>,
  referredId: string,
  source: "subscription" | "renewal" | "credit_topup",
  sourceRef: string,
  amountCents: number | null | undefined,
  currency: string | null | undefined,
) {
  if (!amountCents || amountCents <= 0) return;
  try {
    const { data, error } = await supabase.rpc("record_affiliate_commission", {
      _referred_id: referredId,
      _source: source,
      _source_ref: sourceRef,
      _amount_cents: amountCents,
      _currency: currency ?? "usd",
    });
    if (error) console.warn("affiliate commission failed:", error.message);
    else if (Number(data) > 0) console.log(`💸 Affiliate commission ${data} cents (${source} ${sourceRef})`);
  } catch (e) {
    console.warn("affiliate commission failed:", e);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  let event: Stripe.Event;
  try {
    const body = await req.text();
    event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
  } catch (err: any) {
    return new Response(`Webhook error: ${err.message}`, { status: 400 });
  }

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  try {
    // Pix: "completed" chega com payment_status "unpaid" (código gerado, ainda
    // não pago). O plano só ativa no "async_payment_succeeded".
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === "unpaid") {
        console.log(`stripe-webhook: ${session.id} waiting for async payment (Pix)`);
        return new Response(JSON.stringify({ received: true, pending: true }), { headers: { "Content-Type": "application/json" } });
      }
      const userId = session.metadata?.supabase_user_id;
      const plan = session.metadata?.plan;
      const period = session.metadata?.period;

      // Prepaid credit top-up: add balance to the buyer's ledger, exactly once.
      if (session.metadata?.kind === "credit_topup") {
        const orderId = session.metadata?.order_id;
        const credits = Number(session.metadata?.credits ?? 0);
        if (!userId || !orderId || !Number.isInteger(credits) || credits <= 0) {
          return new Response("Missing topup metadata", { status: 400 });
        }
        const { error: topupError } = await supabase.rpc("execute_atomic_credit_topup", {
          _user_id: userId,
          _amount: credits,
          _reason: "credit_purchase",
          _category: "billing",
          _metadata: { order_id: orderId, stripe_session_id: session.id },
          _idempotency_key: `credit_order:${orderId}`,
        });
        await supabase.from("credit_orders").update({
          status: topupError ? "failed" : "paid",
          credited_at: topupError ? null : new Date().toISOString(),
          metadata: topupError ? { error: topupError.message } : {},
        }).eq("id", orderId);
        if (topupError) {
          console.error("credit topup failed:", topupError);
          return new Response("Topup failed", { status: 500 });
        }
        console.log(`✅ Credit top-up: ${credits} credits for user ${userId}`);
        await recordAffiliateCommission(supabase, userId, "credit_topup", session.id, session.amount_total, session.currency);
        // Pixel do Vertal DePIN (desligado por padrão): só valor e moeda; id do usuário em sha256.
        if (event.livemode) await trackServer("Purchase", { userId, eventId: `topup_${session.id}`, amountMinor: session.amount_total, currency: session.currency, contentType: "credits", consent: session.metadata?.vertal_consent === "granted" });
        return new Response(JSON.stringify({ received: true }), { headers: { "Content-Type": "application/json" } });
      }

      // Sessões que não são de plano (p.ex. stripe-connect-checkout, destination
      // charges) chegam aqui também: confirma o recebimento sem processar, para o
      // Stripe não reenviar nem desativar o endpoint.
      if (!userId || !plan) {
        console.log(`stripe-webhook: ignoring checkout.session.completed ${session.id} (no plan metadata)`);
        return new Response(JSON.stringify({ received: true, ignored: true }), { headers: { "Content-Type": "application/json" } });
      }


      const now = new Date().toISOString();
      const { data: existingSub } = await supabase.from("subscriptions").select("*").eq("user_id", userId).maybeSingle();
      // Mesmo evento reenviado (ou completed + async do mesmo Pix): aplica uma vez só.
      if ((existingSub as any)?.stripe_session_id === session.id) {
        return new Response(JSON.stringify({ received: true, duplicate: true }), { headers: { "Content-Type": "application/json" } });
      }
      const isPixPass = session.metadata?.kind === "plan_pass_pix";
      const subPayload: any = { plan, is_active: true, paid_at: now, stripe_session_id: session.id, stripe_subscription_id: (session.subscription as string) || null, updated_at: now };
      if (isPixPass) {
        // Passe Pix: 30/365 dias somados ao que resta, ou "lifetime" (sem prazo).
        const raw = session.metadata?.pass_days;
        const days = raw === "lifetime" ? null : (Number(raw) > 0 ? Number(raw) : 30);
        subPayload.plan_expires_at = passExpiry(days, (existingSub as any)?.plan_expires_at, new Date());
        subPayload.stripe_subscription_id = (existingSub as any)?.stripe_subscription_id ?? null;
      } else if ((existingSub as any)?.plan_expires_at) {
        // Assinou com cartão (ou vitalício) depois de um passe: tira o prazo.
        subPayload.plan_expires_at = null;
      }

      if (existingSub) {
        await supabase.from("subscriptions").update(subPayload).eq("id", existingSub.id);
      } else {
        await supabase.from("subscriptions").insert({ user_id: userId, edits_used: 0, edits_limit: 0, ...subPayload });
      }

      if (BUSINESS_PLANS.includes(plan)) {
        try {
          await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-partnership-email`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "x-user-id": userId },
          });
        } catch (e) { console.warn("partnership email failed:", e); }
      }
      console.log(`✅ Plan activated: ${plan} (${period}) for user ${userId}`);
      await recordAffiliateCommission(supabase, userId, "subscription", session.id, session.amount_total, session.currency);
      if (event.livemode) await trackServer("Subscribe", { userId, eventId: `plan_${session.id}`, amountMinor: session.amount_total, currency: session.currency, contentType: "plan" });
    }

    // Pix de recarga não pago (expirou/falhou): fecha o pedido pendente.
    if (event.type === "checkout.session.async_payment_failed") {
      const failed = failedTopupOrder(event.data.object as Stripe.Checkout.Session);
      if (failed) {
        await supabase.from("credit_orders").update(failed.patch).eq("id", failed.orderId).eq("status", "pending");
        console.log(`stripe-webhook: top-up ${failed.orderId} marked failed (async payment failed)`);
      }
    }

    if (event.type === "customer.subscription.deleted") {
      const subscription = event.data.object as Stripe.Subscription;
      const userId = subscription.metadata?.supabase_user_id;
      if (userId) {
        // Passe Pix ainda válido: só solta a assinatura; a varredura expire_plan_passes() rebaixa no fim do passe.
        const { data: cur } = await supabase.from("subscriptions").select("*").eq("user_id", userId).maybeSingle();
        const passLeft = (cur as any)?.plan_expires_at && new Date((cur as any).plan_expires_at).getTime() > Date.now();
        await supabase.from("subscriptions").update((passLeft
          ? { stripe_subscription_id: null, updated_at: new Date().toISOString() }
          : { plan: "free", is_active: false, stripe_subscription_id: null, updated_at: new Date().toISOString() }) as any).eq("user_id", userId);
      }
    }

    if (event.type === "invoice.payment_succeeded") {
      const invoice = event.data.object as Stripe.Invoice;
      const subId = (invoice as any).subscription as string;
      if (subId) {
        const stripeSub = await stripe.subscriptions.retrieve(subId);
        const userId = stripeSub.metadata?.supabase_user_id;
        if (userId) {
          await supabase.from("subscriptions").update({ is_active: true, paid_at: new Date().toISOString(), updated_at: new Date().toISOString() } as any).eq("user_id", userId);
          // A primeira fatura já gerou comissão no checkout.session.completed.
          if (invoice.billing_reason !== "subscription_create") {
            await recordAffiliateCommission(supabase, userId, "renewal", invoice.id, invoice.amount_paid, invoice.currency);
          }
        }
      }
    }
  } catch (err: any) {
    console.error("Webhook error:", err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { "Content-Type": "application/json" } });
});
