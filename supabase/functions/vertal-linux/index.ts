// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Vertal Linux · agente de código dentro de um projeto + terminal Linux (Nuvem ou Local, a pessoa escolhe por projeto).
// Função própria (não toca o vibe-code-agent nem o creative-router). POST {op, ...} com o JWT da pessoa.
// Fora da flag/allowlist (VERTAL_LINUX_AGENT_* no VERTAL_GPU_CONFIG) responde 404. Ver docs/VERTAL-LINUX.md.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "../_shared/cors.ts";
import { linuxAllowed, linuxConfig } from "../_shared/vertalLinux/core.ts";
import { handleLinux } from "../_shared/vertalLinux/server.ts";
import { makeDeps } from "../_shared/vertalLinux/edge.ts";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" });
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(401, { ok: false, error: "unauthorized" });
  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: u } = await userClient.auth.getUser(jwt);
  if (!u?.user) return json(401, { ok: false, error: "unauthorized" });
  const cfg = linuxConfig(Deno.env.toObject());
  if (!linuxAllowed(cfg, u.user.id)) return json(404, { ok: false, error: "not_found" });
  const body = await req.json().catch(() => ({}));
  const admin: any = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    const out = await handleLinux(makeDeps(admin, cfg), { id: u.user.id }, body);
    return json(out.status, out.body);
  } catch (e) {
    console.error(`[vertal-linux] ${e instanceof Error ? e.message.slice(0, 160) : "erro"}`);
    return json(500, { ok: false, error: "internal_error" });
  }
});
