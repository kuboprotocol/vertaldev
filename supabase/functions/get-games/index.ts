import { createClient } from "npm:@supabase/supabase-js@2";
import { handleVgk } from "../_shared/vibeGameKit/online.ts"; // VGK_ONLINE v3.2: serviços dos jogos publicados (?vgk=1)
import { gameKitAllowed, gameKitConfig } from "../_shared/vibeGameKit/core.ts"; // VGK_ONLINE: flag (dono do projeto na lista; vazio = só o Laércio)
import { vgkKilled, vgkQuotaTake } from "../_shared/vibeGameKit/quota.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method === "POST" && new URL(req.url).searchParams.get("vgk") === "1") { /* VGK_ONLINE: jogo publicado, sem login (chave aleatória do aparelho); só service role nas tabelas vgk_* */ const cfg = gameKitConfig(Deno.env.toObject(), "VERTAL_VGK_ONLINE"); if (!cfg.enabled) return json({ error: "not_enabled" }, 404); const body = await req.json().catch(() => null); const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } }); try { const env = Deno.env.toObject(); if (vgkKilled(env, "online")) return json({ error: "not_enabled" }, 404); const [st, out] = await handleVgk(body, { db: admin, ownerAllowed: (id) => gameKitAllowed(cfg, id), writeAllowed: async (pid, owner) => (await vgkQuotaTake(admin, env, pid, "online_writes", 1, owner)).ok }); return json(out, st); } catch { return json({ error: "unavailable" }, 503); } }

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "unauthorized" }, 401);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userRes, error: userErr } = await db.auth.getUser(token);
  if (userErr || !userRes?.user) return json({ error: "invalid_token" }, 401);

  const userId = userRes.user.id;

  try {
    const url = new URL(req.url);
    const gameId = url.searchParams.get("game_id");

    const query = db
      .from("games")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    const { data, error } = gameId ? await query.eq("id", gameId).single() : await query;

    if (error) throw error;

    return json({ games: gameId ? [data] : data });
  } catch (e: any) {
    return json({ error: e.message }, 400);
  }
});
