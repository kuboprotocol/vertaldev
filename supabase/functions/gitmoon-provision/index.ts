// Garante a conta gratuita do GitMoon para o usuário logado no Vertal.
// Chamada no primeiro acesso ao Vertal Code / Vertal Chat. Não exige nada do dev:
// sem OAuth, sem token, sem cadastro extra. Idempotente.
import { corsHeaders } from "../_shared/cors.ts";
import { getUser, sanitizeError } from "../_shared/creative.ts";
import { ensureTenant, GitMoonError, GITMOON_FREE_TOKENS } from "../_shared/gitmoonService.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const user = await getUser(req.headers.get("Authorization"));
    if (!user) return json({ error: "unauthorized" }, 401);

    const name = String(user.user_metadata?.full_name ?? user.email ?? "Usuário Vertal");
    const tenant = await ensureTenant(user.id, name);

    return json({
      ok: true,
      gitmoon: {
        tenantId: tenant.id,
        tokensRemaining: tenant.tokensRemaining,
        repositoryCount: tenant.repositoryCount,
        freeTokens: GITMOON_FREE_TOKENS,
      },
    });
  } catch (err) {
    if (err instanceof GitMoonError && err.status === 503) {
      return json({ error: "gitmoon_not_configured" }, 503);
    }
    console.error("gitmoon-provision", err);
    return json({ error: sanitizeError(err) }, 500);
  }
});
