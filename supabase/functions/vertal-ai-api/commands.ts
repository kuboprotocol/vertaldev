// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Comandos "/" do Vertal Chat e do Vibe Code — quem pode usar (sem nada sensível).
//
//   POST …/vertal-ai-api/commands   (JWT do Dev)  {action:"status"} → {allowed, guide, lessons, redact}
//
// Desligado por padrão: VERTAL_COMMANDS_ENABLED (+ _USER_IDS) no VERTAL_GPU_CONFIG. Desligado ou fora
// da lista → {allowed:false} e o navegador segue exatamente como antes (nenhum comando novo aparece).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "../_shared/cors.ts";
import { loadVertalCommandsConfig, vertalCommandsStatus } from "../_shared/vertalCommands.ts";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export async function handleVertalCommands(req: Request, path: string): Promise<Response | null> {
  if (!path.endsWith("/commands")) return null;
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const cfg = loadVertalCommandsConfig(Deno.env.toObject());
  if (!cfg.enabled) return json(200, { allowed: false, guide: false, lessons: false, redact: false });
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(401, { error: "unauthorized" });
  const userClient: any = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  });
  const { data: u } = await userClient.auth.getUser(jwt);
  if (!u?.user?.id) return json(401, { error: "unauthorized" });
  return json(200, vertalCommandsStatus(cfg, u.user.id));
}
