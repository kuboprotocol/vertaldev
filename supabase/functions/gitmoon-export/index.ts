// Envia um app do Vertal (Vibe Code ou Vertal Chat) para o GitMoon do próprio usuário.
// POST { projectId, name? } → cria/atualiza o repositório e grava um commit com os arquivos.
// Sem OAuth: a conta é a do próprio Vertal (externalId = user.id). Chave só no servidor.
import { corsHeaders } from "../_shared/cors.ts";
import { getUser, sanitizeError, supaAdmin } from "../_shared/creative.ts";
import { exportProjectToGitMoon, GitMoonError } from "../_shared/gitmoonService.ts";
import { loadProjectFiles } from "../_shared/projectFiles.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed" }, 405);

  try {
    const user = await getUser(req.headers.get("Authorization"));
    if (!user) return json({ ok: false, code: "unauthorized" }, 401);

    const body = (await req.json().catch(() => null)) as { projectId?: unknown; name?: unknown } | null;
    const projectId = typeof body?.projectId === "string" ? body.projectId : "";
    if (!/^[0-9a-f-]{36}$/i.test(projectId)) return json({ ok: false, code: "bad_request" }, 400);

    const project = await loadProjectFiles(supaAdmin(), user.id, projectId);
    if (!project) return json({ ok: false, code: "project_not_found" }, 404);

    const userName = String(user.user_metadata?.full_name ?? user.email ?? "Usuário Vertal");
    const appName = typeof body?.name === "string" && body.name.trim() ? body.name : project.title || "vertal-app";

    const out = await exportProjectToGitMoon({
      userId: user.id,
      userName,
      appName,
      title: project.title,
      files: project.files,
    });
    console.log("gitmoon-export ok", user.id, out.repository.slug, out.files);
    return json({
      ok: true,
      repository: { id: out.repository.id, name: out.repository.name, slug: out.repository.slug },
      commitSha: out.commitSha,
      files: out.files,
    });
  } catch (err) {
    if (err instanceof GitMoonError && err.status === 503) return json({ ok: false, code: "gitmoon_not_configured" }, 503);
    if (err instanceof GitMoonError && err.status === 400) return json({ ok: false, code: err.code }, 400);
    console.error("gitmoon-export", err);
    return json({ ok: false, code: "gitmoon_error", detail: sanitizeError(err) }, 500);
  }
});
