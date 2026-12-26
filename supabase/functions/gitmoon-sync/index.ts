// gitmoon-sync: commits a Vertal Dev app (public.projects) to GitMoon, never to GitHub,
// and serves the GitMoon connector page (Conectores > GitMoon).
//
//   POST { project_id }                       sync one app
//        Auth: header x-gitmoon-sync-secret (projects_gitmoon_sync trigger via pg_net),
//              or the project owner's Supabase session.
//   POST { action: "status" }                 connector status (owner session; gated)
//   POST { action: "set_auto_sync", enabled } pause/resume automatic sync (owner session; gated)
//   POST { action: "sync_all" }               "Sync now": every app with code, up to sync_now_limit (gated)
//
// Gate for the connector actions: vertal_ecosystem_config 'gitmoon_connector' (emails list, "*" = all).
// GitMoon Service API (client app "vertal-dev"): tenant "vd_<user_id>" (2,500 free tokens once),
// repository "<app-name>-<id8>", one snapshot commit per saved version (unchanged code = no commit).
// Secrets live in Supabase Vault: gitmoon_service_key_vertal_dev, gitmoon_sync_secret
// (read through the service-role-only RPC public.get_gitmoon_sync_config()).
// Docs: docs/GITMOON-CONECTOR.md
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  GITMOON_DEFAULT_URL,
  GITMOON_FREE_TOKENS,
  buildRepoViews,
} from "../_shared/gitmoonConnector.ts";
import { gitmoonNameSource, gitmoonPayload, mergeSyncCandidates, vibeProjectIds } from "../_shared/gitmoonVibeFiles.ts"; // VIBE_GITMOON: apps do Vibe Code (só cofre) também vão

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

type Cfg = { service_key: string; sync_secret: string | null };
type Project = { id: string; user_id: string; title: string | null; generated_code: string | null; updated_at: string };

function gmClient(cfg: Cfg) {
  return async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${GITMOON_API}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${cfg.service_key}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(`gitmoon ${init.method ?? "GET"} ${path} -> ${r.status} ${j?.error?.code ?? ""}`);
      (err as Error & { status?: number }).status = r.status;
      throw err;
    }
    return j;
  };
}

async function ensureTenant(admin: SupabaseClient, cfg: Cfg, userId: string) {
  const gm = gmClient(cfg);
  const externalId = `vd_${userId}`;
  const { data: u } = await admin.auth.admin.getUserById(userId);
  const email = u?.user?.email ?? undefined;
  const name = (u?.user?.user_metadata?.full_name as string | undefined) ?? email ?? "Vertal Dev user";
  const r = await gm("/tenants", {
    method: "POST",
    body: JSON.stringify({ externalId, name, email, metadata: { source: "vertal-dev" } }),
  });
  return r?.tenant ?? null;
}

/** Commits one app. Returns the JSON body for the response. */
async function syncProject(admin: SupabaseClient, cfg: Cfg, project: Project) {
  const html: string = project.generated_code ?? "";

  // Files: multi-file projects (vibe_project_files, latest version per path) + generated_code as index.html.
  // VIBE_GITMOON: a Vibe Code app has only vault files (no generated_code) and is synced too.
  // Newest versions first, so the row cap never drops the current version of a file.
  const { data: vfiles } = await admin
    .from("vibe_project_files")
    .select("path, content, version")
    .eq("project_id", project.id)
    .eq("user_id", project.user_id)
    .order("version", { ascending: false })
    .limit(1000);
  const payload = gitmoonPayload(html, vfiles ?? []);
  if (!payload.length) return { ok: true, skipped: "no_code" };
  const codeSha = await sha256(JSON.stringify(payload));

  const { data: state } = await admin.from("gitmoon_sync").select("*").eq("project_id", project.id).maybeSingle();
  if (state?.code_sha256 === codeSha && state?.head_sha) {
    return { ok: true, skipped: "unchanged", repository: state.repository_full_name, headSha: state.head_sha };
  }

  const gm = gmClient(cfg);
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
      await ensureTenant(admin, cfg, project.user_id);
      const repoName = `${appName(gitmoonNameSource(html, payload), project.title)}-${project.id.replace(/-/g, "").slice(0, 8)}`;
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
    return { ok: true, repository: fullName, repositoryId: repoId, headSha, created: !!c.created, files: payload.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[gitmoon-sync]", project.id, msg);
    await saveState({ last_error: msg.slice(0, 500) });
    return { error: "gitmoon_sync_failed", detail: msg.slice(0, 200) };
  }
}

/** VIBE_GITMOON_COUNT: apps que contam no status e no "Sync now": generated_code + apps do Vibe Code (checkpoint do cofre). */
async function syncCandidates(admin: SupabaseClient, userId: string, limit: number): Promise<Project[]> {
  const [{ data: withHtml }, { data: cps }] = await Promise.all([
    admin.from("projects").select("id, user_id, title, generated_code, updated_at").eq("user_id", userId)
      .not("generated_code", "is", null).order("updated_at", { ascending: false }).limit(limit),
    admin.from("vibe_checkpoints").select("project_repo").eq("user_id", userId).like("project_repo", "cofre:%")
      .order("created_at", { ascending: false }).limit(2000),
  ]);
  const have = new Set((withHtml ?? []).map((p) => p.id as string));
  const vibeIds = vibeProjectIds(cps ?? []).filter((id) => !have.has(id));
  const { data: vibe } = vibeIds.length
    ? await admin.from("projects").select("id, user_id, title, generated_code, updated_at").eq("user_id", userId).in("id", vibeIds)
    : { data: [] };
  return mergeSyncCandidates((withHtml ?? []) as Project[], (vibe ?? []) as Project[], vibeIds, limit);
}

async function connectorConfig(admin: SupabaseClient) {
  const { data } = await admin.from("vertal_ecosystem_config").select("value").eq("key", "gitmoon_connector").maybeSingle();
  return (data?.value ?? {}) as Record<string, unknown>;
}

async function isPaused(admin: SupabaseClient, userId: string) {
  const { data } = await admin.from("gitmoon_sync_prefs").select("auto_sync").eq("user_id", userId).maybeSingle();
  return data?.auto_sync === false;
}

async function connectorStatus(admin: SupabaseClient, cfg: Cfg, userId: string, conf: Record<string, unknown>) {
  const baseUrl = typeof conf.gitmoon_url === "string" ? conf.gitmoon_url : GITMOON_DEFAULT_URL;
  const grant = typeof conf.free_tokens === "number" ? conf.free_tokens : GITMOON_FREE_TOKENS;

  // Automatic setup: the GitMoon space exists as soon as the card is opened (idempotent; tokens granted once).
  let tenant: Record<string, unknown> | null = null;
  try {
    tenant = await ensureTenant(admin, cfg, userId);
  } catch (e) {
    console.error("[gitmoon-sync] status tenant", userId, e instanceof Error ? e.message : String(e));
  }

  const [{ data: rows }, projects, paused] = await Promise.all([
    admin.from("gitmoon_sync")
      .select("project_id, repository_id, repository_slug, repository_full_name, head_sha, file_count, last_synced_at, last_error")
      .eq("user_id", userId),
    syncCandidates(admin, userId, 500), // VIBE_GITMOON_COUNT: apps do Vibe Code contam também
    isPaused(admin, userId),
  ]);
  const withCode = projects;
  const titles = new Map<string, string>((projects ?? []).map((p) => [p.id as string, String(p.title ?? "")]));
  const synced = new Set((rows ?? []).filter((r) => r.head_sha).map((r) => r.project_id));
  const linked = tenant?.linkedAccount && typeof tenant.linkedAccount === "object"
    ? tenant.linkedAccount as Record<string, unknown>
    : null;

  return {
    enabled: true,
    connected: !!tenant,
    mode: "automatic",
    autoSync: !paused,
    account: linked
      ? { email: (linked.email as string) ?? null, name: (linked.name as string) ?? null, plan: (linked.plan as string) ?? null }
      : null,
    tokens: { remaining: typeof tenant?.tokensRemaining === "number" ? tenant.tokensRemaining : null, grant },
    repos: buildRepoViews(rows ?? [], titles, baseUrl),
    appsWithCode: withCode.length,
    notSynced: withCode.filter((p) => !synced.has(p.id)).length,
    gitmoonUrl: baseUrl,
    syncNowLimit: typeof conf.sync_now_limit === "number" ? conf.sync_now_limit : 25,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: cfgRows, error: cfgErr } = await admin.rpc("get_gitmoon_sync_config");
  const cfg = (Array.isArray(cfgRows) ? cfgRows[0] : cfgRows) as Cfg | null;
  if (cfgErr || !cfg?.service_key) return json({ error: "gitmoon_not_configured" }, 503);

  const body = await req.json().catch(() => ({}));
  const action = typeof body?.action === "string" ? body.action : null;

  // Auth: trigger secret (sync of one app only), or the signed-in person.
  const provided = req.headers.get("x-gitmoon-sync-secret") ?? "";
  const viaTrigger = !!cfg.sync_secret && safeEqual(provided, cfg.sync_secret);
  let callerUserId: string | null = null;
  let callerEmail: string | null = null;
  if (!viaTrigger) {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    callerUserId = data?.user?.id ?? null;
    callerEmail = data?.user?.email?.toLowerCase() ?? null;
    if (!callerUserId) return json({ error: "unauthorized" }, 401);
  }

  // ---- Connector actions (Conectores > GitMoon): signed-in person + gate.
  if (action) {
    if (viaTrigger || !callerUserId) return json({ error: "unauthorized" }, 401);
    const { data: allowed } = await admin.rpc("vertal_config_allows", { p_key: "gitmoon_connector", p_email: callerEmail ?? "" });
    if (allowed !== true) return json({ enabled: false });
    const conf = await connectorConfig(admin);

    if (action === "status") {
      return json(await connectorStatus(admin, cfg, callerUserId, conf));
    }
    if (action === "set_auto_sync") {
      if (typeof body?.enabled !== "boolean") return json({ error: "enabled_required" }, 400);
      const { error } = await admin.from("gitmoon_sync_prefs").upsert(
        { user_id: callerUserId, auto_sync: body.enabled, updated_at: new Date().toISOString() },
        { onConflict: "user_id" },
      );
      if (error) return json({ error: "save_failed" }, 500);
      return json({ ok: true, autoSync: body.enabled });
    }
    if (action === "sync_all") {
      const limit = Math.max(1, Math.min(50, typeof conf.sync_now_limit === "number" ? conf.sync_now_limit : 25));
      const projects = await syncCandidates(admin, callerUserId, limit); // VIBE_GITMOON_COUNT: apps do Vibe Code entram no "Sync now"
      let committed = 0, unchanged = 0, failed = 0;
      for (const p of projects) {
        const r = await syncProject(admin, cfg, p) as Record<string, unknown>;
        if (r.error) failed++;
        else if (r.skipped) unchanged++;
        else committed++;
      }
      return json({ ok: failed === 0, committed, unchanged, failed, limit });
    }
    return json({ error: "unknown_action" }, 400);
  }

  // ---- Sync one app (trigger, or the owner).
  const projectId = body?.project_id;
  if (typeof projectId !== "string" || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return json({ error: "project_id_required" }, 400);
  }
  const { data: project } = await admin
    .from("projects")
    .select("id, user_id, title, generated_code, updated_at")
    .eq("id", projectId)
    .maybeSingle();
  if (!project || (callerUserId && project.user_id !== callerUserId)) return json({ error: "not_found" }, 404);

  // A person who paused automatic sync is skipped by the trigger (also checked in the database trigger).
  if (viaTrigger && project.user_id && await isPaused(admin, project.user_id)) {
    return json({ ok: true, skipped: "paused" });
  }

  const result = await syncProject(admin, cfg, project as Project) as Record<string, unknown>;
  return json(result, result.error ? 502 : 200);
});
