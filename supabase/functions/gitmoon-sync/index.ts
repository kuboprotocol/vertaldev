// gitmoon-sync: commits a Vertal Dev app (public.projects) to GitMoon, never to GitHub.
//   POST { project_id }
//   Auth: header x-gitmoon-sync-secret (from the projects_gitmoon_sync trigger via pg_net),
//         or the project owner's Supabase session (manual "sync now").
// GitMoon Service API (client app "vertal-dev"): tenant "vd_<user_id>" (3,000 free tokens once),
// repository "<app-name>-<id8>", one snapshot commit per saved version (unchanged code = no commit).
// Secrets live in Supabase Vault: gitmoon_service_key_vertal_dev, gitmoon_sync_secret
// (read through the service-role-only RPC public.get_gitmoon_sync_config()).
import { createClient } from "npm:@supabase/supabase-js@2";

const GITMOON_API = Deno.env.get("GITMOON_API_URL") ?? "https://gitmoon.dev/api/service/v1";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-gitmoon-sync-secret",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function safeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function slugify(s: string) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
}

/** App name: the HTML <title> up to the first " — ", " | ", " - " or ":"; else the project title. */
export function appName(html: string, title: string | null) {
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
  const first = t.split(/\s+[—–|-]\s+|:/)[0]?.trim() ?? "";
  return slugify(first) || slugify(title ?? "") || "app";
}

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: cfgRows, error: cfgErr } = await admin.rpc("get_gitmoon_sync_config");
  const cfg = Array.isArray(cfgRows) ? cfgRows[0] : cfgRows;
  if (cfgErr || !cfg?.service_key) return json({ error: "gitmoon_not_configured" }, 503);

  const body = await req.json().catch(() => ({}));
  const projectId = body?.project_id;
  if (typeof projectId !== "string" || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return json({ error: "project_id_required" }, 400);
  }

  // Auth: trigger secret, or the owner's session.
  let callerUserId: string | null = null;
  const provided = req.headers.get("x-gitmoon-sync-secret") ?? "";
  const viaTrigger = !!cfg.sync_secret && safeEqual(provided, cfg.sync_secret);
  if (!viaTrigger) {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    callerUserId = data?.user?.id ?? null;
    if (!callerUserId) return json({ error: "unauthorized" }, 401);
  }

  const { data: project } = await admin
    .from("projects")
    .select("id, user_id, title, generated_code, updated_at")
    .eq("id", projectId)
    .maybeSingle();
  if (!project || (callerUserId && project.user_id !== callerUserId)) return json({ error: "not_found" }, 404);
  const html: string = project.generated_code ?? "";
  if (!html.trim()) return json({ ok: true, skipped: "no_code" });

  // Files: multi-file projects (vibe_project_files, latest version per path) + generated_code as index.html.
  const files = new Map<string, string>();
  const { data: vfiles } = await admin
    .from("vibe_project_files")
    .select("path, content, version")
    .eq("project_id", project.id)
    .order("version", { ascending: true });
  for (const f of vfiles ?? []) {
    const p = String(f.path ?? "").replace(/^\/+/, "");
    if (p && typeof f.content === "string") files.set(p, f.content);
  }
  if (!files.has("index.html")) files.set("index.html", html);
  const payload = [...files.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([path, content]) => ({ path, content }));
  const codeSha = await sha256(JSON.stringify(payload));

  const { data: state } = await admin.from("gitmoon_sync").select("*").eq("project_id", project.id).maybeSingle();
  if (state?.code_sha256 === codeSha && state?.head_sha) {
    return json({ ok: true, skipped: "unchanged", repository: state.repository_full_name, headSha: state.head_sha });
  }

  const gm = async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${GITMOON_API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${cfg.service_key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`gitmoon ${init.method ?? "GET"} ${path} -> ${r.status} ${j?.error?.code ?? ""}`);
    return j;
  };

  const externalId = `vd_${project.user_id}`;
  const saveState = (patch: Record<string, unknown>) =>
    admin.from("gitmoon_sync").upsert(
      { project_id: project.id, user_id: project.user_id, tenant_external_id: externalId, updated_at: new Date().toISOString(), ...patch },
      { onConflict: "project_id" },
    );

  try {
    let repoId: string | null = state?.repository_id ?? null;
    let fullName: string | null = state?.repository_full_name ?? null;
    let slug: string | null = state?.repository_slug ?? null;
    if (!repoId) {
      const { data: u } = await admin.auth.admin.getUserById(project.user_id);
      const email = u?.user?.email ?? undefined;
      const name = (u?.user?.user_metadata?.full_name as string | undefined) ?? email ?? "Vertal Dev user";
      await gm("/tenants", {
        method: "POST",
        body: JSON.stringify({ externalId, name, email, metadata: { source: "vertal-dev" } }),
      });
      const repoName = `${appName(html, project.title)}-${project.id.replace(/-/g, "").slice(0, 8)}`;
      const r = await gm(`/tenants/${encodeURIComponent(externalId)}/repositories`, {
        method: "POST",
        body: JSON.stringify({
          name: repoName,
          description: `Vertal Dev app: ${String(project.title ?? "").slice(0, 200)}`,
          visibility: "PRIVATE",
        }),
      });
      repoId = r.repository.id;
      slug = r.repository.slug;
      fullName = r.repository.fullName ?? `${externalId}/${slug}`;
    }

    const c = await gm(`/repositories/${repoId}/commits`, {
      method: "POST",
      body: JSON.stringify({
        message: `Vertal Dev: ${String(project.title ?? "app").slice(0, 120)} (${project.updated_at})`,
        branch: "main",
        replace: true,
        authorName: "Vertal Dev",
        files: payload,
      }),
    });
    const headSha = c.headSha ?? c.commit?.sha ?? null;
    await saveState({
      repository_id: repoId, repository_slug: slug, repository_full_name: fullName, head_sha: headSha,
      code_sha256: codeSha, file_count: payload.length, last_synced_at: new Date().toISOString(), last_error: null,
    });
    return json({ ok: true, repository: fullName, repositoryId: repoId, headSha, created: !!c.created, files: payload.length });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[gitmoon-sync]", project.id, msg);
    await saveState({ last_error: msg.slice(0, 500) });
    return json({ error: "gitmoon_sync_failed", detail: msg.slice(0, 200) }, 502);
  }
});
