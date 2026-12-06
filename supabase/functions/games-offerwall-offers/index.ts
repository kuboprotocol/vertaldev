// Games (offerwall): the game list for Vertal's own "Games" card on /recompensas (white label).
//
// The browser never talks to the network and never sees its name: this function reads the
// network's JSON API server-side (secret key in the X-Api-Key header), keeps only game offers and
// strips provider names, network links and network wording before answering.
//
// Actions (POST body "action" or ?action=):
//   list            -> { offers: GameOffer[] } for the signed-in user (targeted by their IP / device).
//                      Pictures are https://vertal.dev/api/games/img/<opaque id>: the id -> image URL
//                      map is stored in public.games_offer_images and served by the vertal.dev Worker
//                      (worker/gamesImageRoutes.ts), so the browser never loads the network's host.
//   click {offerId} -> { url } the network's click tracker for this user (it must record the click
//                      before the store, or the conversion cannot be attributed). Also records a
//                      "pending" row for the customer's history. A click never gives a boost.
//
// Env:
//   GAMES_OFFERWALL_ENABLED     "true" to serve (default off: 503)
//   GAMES_OFFERWALL_PUBLIC_KEY  32-char public key of the vertal.dev placement (not MusKAI's)
//   GAMES_OFFERWALL_SECRET      placement secret key
//   GAMES_OFFERWALL_CATEGORY    category key for games (default "game"; the network's keys come from GET /api/v1/categories)
// ENABLED, PUBLIC_KEY and SECRET fall back to Supabase Vault (see _shared/gamesOfferwallConfig.ts).
import {
  buildClickUrl,
  clientIp,
  flagOn,
  type GameOffer,
  GAMES_NETWORK,
  isNetworkClickUrl,
  type NetworkOffer,
  sanitizeOffer,
  sanitizeOffers,
} from "../_shared/gamesOfferwallCore.ts";
import { gamesOfferwallConfig } from "../_shared/gamesOfferwallConfig.ts";
import { gamesImageRefs } from "../_shared/gamesImageProxy.ts";
import { adminClient, authUserId, json, readJson, rewardsCors } from "../_shared/rewardsHttp.ts";

const API = "https://offerwall.gg/api/v1";

async function networkGet(path: string, query: Record<string, string>, secret: string): Promise<unknown> {
  const url = new URL(`${API}${path}`);
  for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { "X-Api-Key": secret, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`upstream_${res.status}`);
  return await res.json();
}

/**
 * Stores the opaque id -> image URL map and attaches the vertal.dev picture address. If the map
 * cannot be stored, the offers go out without pictures (never with the network's own URL).
 */
async function withPictures(raw: NetworkOffer[], offers: GameOffer[]): Promise<GameOffer[]> {
  try {
    const shown = new Set(offers.map((o) => o.id));
    const { rows, byOffer } = await gamesImageRefs(raw.filter((o) => shown.has(String(o.id ?? "").trim())));
    if (rows.length === 0) return offers;
    const now = new Date().toISOString();
    const { error } = await adminClient()
      .from("games_offer_images")
      .upsert(rows.map((r) => ({ ...r, last_seen_at: now })), { onConflict: "id" });
    if (error) {
      console.error("games_offer_images upsert failed", error.message);
      return offers;
    }
    return offers.map((o) => ({ ...o, image: byOffer.get(o.id) ?? null }));
  } catch (e) {
    console.error("games pictures", e instanceof Error ? e.message : String(e));
    return offers;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: rewardsCors });
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "method_not_allowed" }, 405);

  const cfg = await gamesOfferwallConfig();
  if (!flagOn(cfg.enabled)) return json({ error: "disabled" }, 503);
  const publicKey = cfg.publicKey;
  const secret = cfg.secret;
  if (!/^[a-f0-9]{32}$/.test(publicKey) || !secret) return json({ error: "not_configured" }, 503);
  const category = Deno.env.get("GAMES_OFFERWALL_CATEGORY") || "game";

  const userId = await authUserId(req);
  if (!userId) return json({ error: "unauthorized" }, 401);

  const body = await readJson(req);
  const action = String(body.action ?? new URL(req.url).searchParams.get("action") ?? "list");
  const ip = clientIp(req.headers) ?? "";
  const userAgent = (req.headers.get("user-agent") ?? "").slice(0, 512);

  try {
    if (action === "list") {
      const data = (await networkGet("/offers", {
        appId: publicKey,
        userId,
        category,
        ip,
        userAgent,
        sort: "recommended",
        limit: "50",
      }, secret)) as { data?: { offers?: NetworkOffer[] } };
      const raw = data?.data?.offers ?? [];
      const offers = sanitizeOffers(raw, category);
      return json({ offers: await withPictures(raw, offers) });
    }

    if (action === "click") {
      const offerId = String(body.offerId ?? "");
      if (!/^[0-9A-Za-z_-]{1,64}$/.test(offerId)) return json({ error: "bad_offer" }, 400);

      const detail = (await networkGet(`/offers/${encodeURIComponent(offerId)}`, {
        appId: publicKey,
        userId,
        ip,
        userAgent,
      }, secret)) as { data?: NetworkOffer & { offer?: NetworkOffer } };
      const offer: NetworkOffer | undefined = detail?.data?.offer ?? detail?.data;
      const safe = offer ? sanitizeOffer(offer) : null;
      if (!offer || !safe) return json({ error: "offer_unavailable" }, 404);

      const url = isNetworkClickUrl(offer.clickUrl, publicKey) ? offer.clickUrl! : buildClickUrl(publicKey, offerId, userId);

      const { error } = await adminClient().rpc("games_offerwall_record_click", {
        _user_id: userId,
        _offer_id: offerId,
        _external_id: String(offer.externalId ?? ""),
        _offer_name: safe.name,
        _network: GAMES_NETWORK,
      });
      if (error) console.error("games_offerwall_record_click failed", error.message);
      return json({ url });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    console.error("games-offerwall-offers", e instanceof Error ? e.message : String(e));
    return json({ error: "unavailable" }, 502);
  }
});
