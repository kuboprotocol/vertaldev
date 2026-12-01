// Envia um app recém-criado no Vertal para o GitMoon do próprio dono (tenant, repositório e commit).
// Chamada só pelo banco (trigger em public.projects via pg_net, ou pelo pg_cron de retentativa),
// com a service role. Nunca bloqueia a criação do app: cada tentativa fica registrada em gitmoon_sync_jobs.
// Depois do envio, lê o saldo de tokens e grava o aviso de cota esgotada em gitmoon_accounts.
import { corsHeaders } from "../_shared/cors.ts";
import { sanitizeError, supaAdmin } from "../_shared/creative.ts";
import { exportProjectToGitMoon, getTenant, GitMoonError } from "../_shared/gitmoonService.ts";
import { loadProjectFiles } from "../_shared/projectFiles.ts";

const MAX_ATTEMPTS = 5;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Grava o saldo e o aviso de cota. Best-effort: falha aqui não derruba o envio. */
async function recordQuota(admin: any, userId: string, tokensRemaining: number | null) {
  const now = new Date().toISOString();
  const empty = tokensRemaining !== null && tokensRemaining <= 0;
  const { data: current } = await admin
    .from("gitmoon_accounts").select("quota_empty_at").eq("user_id", userId).maybeSingle();
  await admin.from("gitmoon_accounts").upsert({
    user_id: userId,
    tokens_remaining: tokensRemaining,
    // Mantém a data da primeira vez que a cota zerou; limpa quando o saldo volta.
    quota_empty_at: empty ? (current?.quota_empty_at ?? now) : null,
    checked_at: now,
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, code: "method_not_allowed" }, 405);

  // Só a service role (o trigger do banco) pode chamar. O gateway já exige um JWT; aqui exigimos
  // que seja exatamente a service role, para que a anon key não sirva.
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!serviceKey || bearer !== serviceKey) return json({ ok: false, code: "unauthorized" }, 401);

  const body = (await req.json().catch(() => null)) as { jobId?: unknown } | null;
  const jobId = typeof body?.jobId === "string" ? body.jobId : "";
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return json({ ok: false, code: "bad_request" }, 400);

  const admin = supaAdmin();
  const { data: job } = await admin
    .from("gitmoon_sync_jobs")
    .select("id, project_id, user_id, status, attempts")
    .eq("id", jobId)
    .maybeSingle();
  if (!job) return json({ ok: false, code: "job_not_found" }, 404);
  if (job.status !== "pending") return json({ ok: true, code: "already_" + job.status });

  const userId = String(job.user_id);
  const attempts = Number(job.attempts ?? 0) + 1;

  try {
    const project = await loadProjectFiles(admin, userId, String(job.project_id));
    // Sem arquivos ainda (ex.: app criado sem código): conta como tentativa e o cron tenta depois.
    if (!project || !project.files.length) throw new GitMoonError(400, "project_empty", "projeto sem arquivos ainda");

    const { data: profile } = await admin
      .from("profiles").select("display_name").eq("id", userId).maybeSingle();
    const userName = String(profile?.display_name ?? "Usuário Vertal");

    const out = await exportProjectToGitMoon({
      userId,
      userName,
      appName: project.title || "vertal-app",
      title: project.title,
      files: project.files,
    });

    await admin.from("gitmoon_sync_jobs")
      .update({ status: "done", attempts, last_error: null, updated_at: new Date().toISOString() })
      .eq("id", jobId);

    // Saldo e aviso de cota (best-effort, depois do envio).
    try {
      const tenant = await getTenant(userId);
      await recordQuota(admin, userId, tenant?.tokensRemaining ?? null);
    } catch (err) {
      console.error("gitmoon-sync quota", sanitizeError(err));
    }

    console.log("gitmoon-sync ok", jobId, out.repository.slug, out.files);
    return json({ ok: true, repository: { slug: out.repository.slug }, commitSha: out.commitSha, files: out.files });
  } catch (err) {
    const code = err instanceof GitMoonError ? err.code : "gitmoon_error";
    const failed = attempts >= MAX_ATTEMPTS;
    await admin.from("gitmoon_sync_jobs")
      .update({
        status: failed ? "failed" : "pending",
        attempts,
        last_error: `${code}: ${sanitizeError(err)}`.slice(0, 500),
        updated_at: new Date().toISOString(),
      })
      .eq("id", jobId);
    console.error("gitmoon-sync", jobId, code, sanitizeError(err));
    if (err instanceof GitMoonError && err.status === 503) return json({ ok: false, code: "gitmoon_not_configured" }, 503);
    return json({ ok: false, code }, 500);
  }
});
