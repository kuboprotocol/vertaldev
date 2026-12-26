// Publish a builder project to Cloudflare's edge as a Worker that serves its generated HTML.
//   POST { project_id }  →  { url, worker }
// Runs on the platform's Cloudflare account (CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID), so users
// publish with one click and get https://<worker>.<account-subdomain>.workers.dev. Re-publishing
// the same project overwrites the same Worker, so the URL stays stable.
import { corsHeaders } from "../_shared/cors.ts";
import * as creative from "../_shared/creative.ts";
import { vgkKilled, vgkQuotaTake } from "../_shared/vibeGameKit/quota.ts";

const CF_API = "https://api.cloudflare.com/client/v4";
const COMPATIBILITY_DATE = "2026-01-01";
/** Workers accept up to 10 MB per script; keep a margin for the wrapper. */
const MAX_HTML_BYTES = 9 * 1024 * 1024;

const defaultDeps = {
  getUser: creative.getUser,
  admin: creative.supaAdmin as () => any,
  fetch: (input: string, init?: RequestInit) => fetch(input, init),
  env: (k: string): string | undefined => Deno.env.get(k),
};

/**
 * Cloudflare credentials: edge-function env first; when unset (the project is at its secret
 * limit), Supabase Vault via public.get_cloudflare_publish_config() (service role only),
 * which reads Vault secrets 'cloudflare_api_token' and 'cloudflare_account_id'.
 */
async function cloudflareConfig(admin: any): Promise<{ token?: string; accountId?: string }> {
  let token = deps.env("CLOUDFLARE_API_TOKEN") || deps.env("CF_API_TOKEN");
  let accountId = deps.env("CLOUDFLARE_ACCOUNT_ID") || deps.env("CF_ACCOUNT_ID");
  if (token && accountId) return { token, accountId };
  try {
    const { data, error } = await admin.rpc("get_cloudflare_publish_config");
    if (error) console.error("[cloudflare-publish] vault read failed", error.code ?? "unknown");
    const row = Array.isArray(data) ? data[0] : data;
    token = token || row?.api_token || undefined;
    accountId = accountId || row?.account_id || undefined;
  } catch (e) {
    console.error("[cloudflare-publish] vault read error", creative.sanitizeError(e));
  }
  return { token, accountId };
}
let deps = defaultDeps;
/** Test seam: swap external dependencies (database, Cloudflare). */
export function __setDeps(d: Partial<typeof defaultDeps>) {
  deps = { ...defaultDeps, ...d };
}

export async function handleRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return j(405, { error: "method_not_allowed" });

  const user = await deps.getUser(req.headers.get("Authorization"));
  if (!user) return j(401, { error: "unauthorized" });

  try {
    const body = await req.json().catch(() => ({}));
    const projectId = body.project_id;
    if (typeof projectId !== "string" || !/^[0-9a-f-]{36}$/i.test(projectId)) {
      return j(400, { error: "project_id_required" });
    }

    const admin = deps.admin();
    const { token, accountId } = await cloudflareConfig(admin);
    if (!token || !accountId) return j(503, { error: "cloudflare_not_configured" });

    const { data: project } = await admin
      .from("projects")
      .select("id, user_id, title, generated_code")
      .eq("id", projectId)
      .maybeSingle();
    if (!project || project.user_id !== user.id) return j(404, { error: "not_found" });

    let html: string = project.generated_code ?? "";
    // PUBLISH_WEB_VAULT: projeto do cofre (Vibe Code / jogos) não tem generated_code; a tela monta o HTML pelo
    // mesmo caminho do Preview e manda em body.html. Flag própria (padrão: só a conta do Laércio); desligada = igual a antes.
    if (!html.trim() && typeof body.html === "string" && body.html.trim() && publishWebVaultAllowed(deps.env, user.id)) {
      const { data: vf } = await admin.from("vibe_project_files").select("path").eq("project_id", project.id).limit(1).maybeSingle();
      if (vf) {
        // rollout 2026-12-10: interruptor do admin (VERTAL_VGK_KILL web) + cota diária por usuário (web_publish)
        const envObj: Record<string, string | undefined> = { VERTAL_GPU_CONFIG: deps.env("VERTAL_GPU_CONFIG"), VERTAL_VGK_KILL: deps.env("VERTAL_VGK_KILL"), VERTAL_VGK_QUOTAS: deps.env("VERTAL_VGK_QUOTAS") };
        if (vgkKilled(envObj, "web")) return j(503, { error: "feature_paused" });
        const q = await vgkQuotaTake(admin, envObj, user.id, "web_publish", 1);
        if (!q.ok) return j(429, { error: "daily_quota", feature: "web_publish", limit: q.limit });
        html = body.html; // PUBLISH_WEB_VAULT: só projeto que tem arquivos no cofre
      }
    }
    if (!html.trim()) return j(400, { error: "no_code" });
    if (new TextEncoder().encode(html).length > MAX_HTML_BYTES) return j(413, { error: "project_too_large" });

    const worker = workerName(project.id, project.title);
    const cf = (path: string, init: RequestInit = {}) =>
      deps.fetch(`${CF_API}/accounts/${accountId}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
      });

    const form = new FormData();
    form.append(
      "metadata",
      new Blob([JSON.stringify({ main_module: "index.js", compatibility_date: COMPATIBILITY_DATE })], {
        type: "application/json",
      }),
    );
    form.append("index.js", new Blob([workerSource(html)], { type: "application/javascript+module" }), "index.js");

    const up = await cf(`/workers/scripts/${worker}`, { method: "PUT", body: form });
    if (!up.ok) {
      console.error(`[cloudflare-publish] upload failed (${up.status})`, (await up.text()).slice(0, 300));
      return j(502, { error: "upload_failed" });
    }

    const sub = await cf(`/workers/scripts/${worker}/subdomain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, previews_enabled: false }),
    });
    if (!sub.ok) console.warn(`[cloudflare-publish] enabling workers.dev failed (${sub.status})`);

    const accountSub = await cf(`/workers/subdomain`).then((r) => r.json()).catch(() => null);
    const subdomain = accountSub?.result?.subdomain;
    if (typeof subdomain !== "string" || !subdomain) return j(502, { error: "subdomain_unavailable" });

    const url = `https://${worker}.${subdomain}.workers.dev`;
    await admin
      .from("projects")
      .update({ is_published: true, published_url: url, published_at: new Date().toISOString() })
      .eq("id", project.id);

    return j(200, { ok: true, url, worker });
  } catch (e) {
    console.error("[cloudflare-publish] error:", e);
    return j(500, { error: creative.sanitizeError(e) });
  }
}

Deno.serve(handleRequest);

// PUBLISH_WEB_VAULT (2026-12-09): publicar na web projeto do cofre (body.html montado como o Preview).
//   VERTAL_PUBLISH_WEB_VAULT_ENABLED   vazio = só o Laércio · "false" = ninguém · "all" = todos
//   VERTAL_PUBLISH_WEB_VAULT_USER_IDS  uuids (vazio = só o Laércio; "*" = todos)
// Lê o env avulso ou a chave no VERTAL_GPU_CONFIG.
export const PUBLISH_WEB_VAULT_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"];
export function publishWebVaultAllowed(env: (k: string) => string | undefined, userId: string): boolean {
  const read = (k: string): string => {
    const own = String(env(k) ?? "").trim();
    if (own) return own;
    try {
      const v = (JSON.parse(String(env("VERTAL_GPU_CONFIG") ?? "").trim() || "{}") as Record<string, unknown>)?.[k];
      return Array.isArray(v) ? v.map(String).join(",") : v == null ? "" : String(v);
    } catch {
      return "";
    }
  };
  const en = read("VERTAL_PUBLISH_WEB_VAULT_ENABLED");
  if (/^(0|false|no|off|nao|não)$/i.test(en)) return false;
  const ids = read("VERTAL_PUBLISH_WEB_VAULT_USER_IDS").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (/^(all|\*)$/i.test(en) || ids.includes("*")) return true;
  return (ids.length ? ids : PUBLISH_WEB_VAULT_OWNER_IDS).includes(String(userId).toLowerCase());
}

/** Stable, DNS-safe Worker name: "vertal-<slug>-<id prefix>", at most 63 chars. */
export function workerName(projectId: string, title: string | null | undefined): string {
  const slug = (title ?? "app")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "app";
  return `vertal-${slug}-${projectId.replace(/-/g, "").slice(0, 8)}`.replace(/-+/g, "-");
}

/** Worker module that serves the project's HTML for every path (single-page apps). */
export function workerSource(html: string): string {
  return `const HTML = ${JSON.stringify(html)};
export default {
  fetch() {
    return new Response(HTML, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=60",
        "x-powered-by": "Vertal",
      },
    });
  },
};
`;
}

function j(s: number, b: unknown) {
  return new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
