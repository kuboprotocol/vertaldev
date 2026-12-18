// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// VERTAL_AUTOCUT no creative-video: {mode:"agent_autocut"} envia o vídeo ao motor Modal "vertal-autocut" (só CPU) e
// {mode:"agent_autocut", action:"status", id, out_path} acompanha. O MP4 editado é enviado pelo próprio motor direto
// para o Storage (bucket privado video-autocut, pasta da conta) por um link de upload assinado; a resposta devolve um
// link assinado de 7 dias. Sem cobrança nesta fase (preço não aprovado). Regras puras em _shared/vertalAutocut/autocutChat.ts.
import {
  autocutOutPath, autocutPathBelongsTo, vertalAutocutAllowed, vertalAutocutEnvFrom,
} from "../_shared/vertalAutocut/autocutChat.ts";
import { jobStatus, submitAnalyze, submitEdit } from "../_shared/vertalEditor/service.ts"; // VERTAL_EDITOR

const BUCKET = "video-autocut";
const CHAT_BUCKET = "chat-files";
let vaultCache: { at: number; v: Record<string, unknown> | null } | null = null;

async function vaultConfig(admin: any): Promise<Record<string, unknown> | null> {
  if (vaultCache && Date.now() - vaultCache.at < 60_000) return vaultCache.v;
  let v: Record<string, unknown> | null = null;
  try {
    const { data } = await admin.rpc("get_video_autocut_config");
    v = data && typeof data === "object" ? data : null;
  } catch { v = null; }
  vaultCache = { at: Date.now(), v };
  return v;
}

export async function autocutEnv(admin: any): Promise<Record<string, string | undefined>> {
  return vertalAutocutEnvFrom(Deno.env.toObject(), await vaultConfig(admin));
}

export async function autocutAllowedFor(admin: any, userId: string): Promise<boolean> {
  return vertalAutocutAllowed(await autocutEnv(admin), userId);
}

function j(s: number, b: unknown, headers: Record<string, string>) {
  return new Response(JSON.stringify(b), { status: s, headers: { ...headers, "Content-Type": "application/json" } });
}

/** Vídeo de origem: video_path (upload direto no bucket video-autocut) ou arquivo do chat (file_id ou o último vídeo). */
export async function sourceUrl(admin: any, userId: string, body: Record<string, unknown>): Promise<string | null> {
  if (autocutPathBelongsTo(body.video_path, userId)) {
    const { data } = await admin.storage.from(BUCKET).createSignedUrl(body.video_path, 2 * 3600);
    return data?.signedUrl ?? null;
  }
  let q = admin.from("vertal_chat_files").select("id, storage_path, category, mime, status, created_at").eq("user_id", userId);
  const fid = typeof body.file_id === "string" && /^[0-9a-f-]{8,64}$/i.test(body.file_id) ? body.file_id : "";
  q = fid ? q.eq("id", fid) : q.gte("created_at", new Date(Date.now() - 6 * 3600_000).toISOString()).order("created_at", { ascending: false }).limit(10);
  const { data: rows } = await q;
  const row = (rows ?? []).find((r: any) => r?.storage_path && (r.category === "video" || /^video\//i.test(r.mime ?? "")) && r.status !== "blocked" && r.status !== "failed");
  if (!row) return null;
  const { data } = await admin.storage.from(CHAT_BUCKET).createSignedUrl(row.storage_path, 2 * 3600);
  return data?.signedUrl ?? null;
}

export async function autocutSubmit(admin: any, user: { id: string; user_metadata?: Record<string, unknown> }, body: Record<string, unknown>, cors: Record<string, string>): Promise<Response> {
  const env = await autocutEnv(admin);
  if (!vertalAutocutAllowed(env, user.id)) return j(403, { error: "autocut_not_enabled" }, cors);
  if (!env.VERTAL_AUTOCUT_URL || !env.VERTAL_AUTOCUT_TOKEN) return j(503, { error: "engine_temporarily_unavailable" }, cors);
  const video_url = await sourceUrl(admin, user.id, body);
  if (!video_url) return j(400, { error: "no_video" }, cors);
  const out_path = autocutOutPath(user.id, crypto.randomUUID());
  const { data: up, error: upErr } = await admin.storage.from(BUCKET).createSignedUploadUrl(out_path);
  if (upErr || !up?.signedUrl) return j(500, { error: "storage_error" }, cors);
  const name = String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? "").trim().slice(0, 80);
  const ctx = [typeof body.context === "string" ? body.context.slice(0, 400) : "", name ? `Nome de quem tem a conta (provavelmente quem fala): ${name}.` : ""]
    .filter(Boolean).join(" ");
  const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
  const payload: Record<string, unknown> = {
    video_url, upload_url: up.signedUrl, context: ctx || undefined,
    title: str(body.title, 40), subtitle: str(body.subtitle, 40),
    highlight: Array.isArray(body.highlight) && body.highlight.length ? body.highlight.slice(0, 6) : undefined,
    fillers: body.fillers !== false, captions: body.captions !== false,
    language: str(body.language, 8),
  };
  let res: Response;
  try {
    res = await fetch(env.VERTAL_AUTOCUT_URL.replace(/\/+$/, "") + "/autocut", {
      method: "POST", headers: { Authorization: `Bearer ${env.VERTAL_AUTOCUT_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return j(503, { error: "engine_temporarily_unavailable" }, cors);
  }
  const txt = await res.text();
  if (!res.ok) {
    console.warn(`[creative-video] autocut submit ${res.status}: ${txt.slice(0, 200)}`);
    const paused = /spend limit|is disabled|workspace/i.test(txt);
    return j(paused ? 503 : 502, { error: paused ? "engine_temporarily_unavailable" : "engine_error" }, cors);
  }
  const id = (() => { try { return JSON.parse(txt).id; } catch { return null; } })();
  if (typeof id !== "string") return j(502, { error: "engine_error" }, cors);
  return j(202, { id, out_path, status: "pending" }, cors);
}

const STAT_KEYS = ["duration", "source", "removed_s", "cuts", "size", "fixes", "llm_cuts", "title", "transcribe_s", "render_s", "total_s",
  "cost_usd", "cost_per_min_usd", "proposed_credits", "proposed_credits_per_min"] as const;

export async function autocutStatus(admin: any, userId: string, body: Record<string, unknown>, cors: Record<string, string>): Promise<Response> {
  const env = await autocutEnv(admin);
  if (!vertalAutocutAllowed(env, userId)) return j(403, { error: "autocut_not_enabled" }, cors);
  const id = typeof body.id === "string" && /^fc-[A-Za-z0-9]{6,40}$/.test(body.id) ? body.id : null;
  if (!id || !autocutPathBelongsTo(body.out_path, userId)) return j(400, { error: "invalid_job" }, cors);
  let st: any;
  try {
    const r = await fetch(`${env.VERTAL_AUTOCUT_URL!.replace(/\/+$/, "")}/status?id=${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${env.VERTAL_AUTOCUT_TOKEN}` }, signal: AbortSignal.timeout(20_000),
    });
    st = await r.json();
  } catch {
    return j(200, { status: "pending", stage: "aguardando o motor" }, cors);
  }
  if (st?.status === "pending") return j(200, { status: "pending", stage: st.stage ?? null }, cors);
  if (st?.status !== "completed") return j(200, { status: "failed", error: st?.error ?? st?.status ?? "engine_error" }, cors);
  if (!st.uploaded) return j(200, { status: "failed", error: "upload_failed" }, cors);
  const { data } = await admin.storage.from(BUCKET).createSignedUrl(body.out_path, 7 * 86400);
  if (!data?.signedUrl) return j(200, { status: "failed", error: "storage_error" }, cors);
  const stats: Record<string, unknown> = {};
  for (const k of STAT_KEYS) if (st[k] !== undefined) stats[k] = st[k];
  return j(200, { status: "completed", video_url: data.signedUrl, ...stats }, cors);
}

// ───────────── VERTAL_EDITOR: editor novo (variantes, gancho, números, B-roll, formatos, receitas, referência) ─────────────

/** {mode:"agent_edit"} submit | {action:"reference", file_id, save_as} | {action:"status", id}. Mesma lista de contas do Autocut. */
export async function editorChat(admin: any, user: { id: string; user_metadata?: Record<string, unknown> }, body: Record<string, unknown>, cors: Record<string, string>): Promise<Response> {
  const env = await autocutEnv(admin);
  if (!vertalAutocutAllowed(env, user.id)) return j(403, { error: "autocut_not_enabled" }, cors);
  if (body.action === "status") {
    const r = await jobStatus(admin, user.id, String(body.id ?? ""));
    return j(r.status, r.body, cors);
  }
  const fileBody = body.action === "reference" ? { ...body, file_id: body.reference_file_id ?? body.file_id } : body;
  const video_url = await sourceUrl(admin, user.id, fileBody);
  if (!video_url) return j(400, { error: "no_video" }, cors);
  const name = String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? "").trim().slice(0, 80);
  const caller = { owner: user.id, keyId: "chat", videoUrl: video_url, defaultContext: name ? `Nome de quem tem a conta (provavelmente quem fala): ${name}.` : "" };
  const r = body.action === "reference"
    ? await submitAnalyze(admin, caller, { name: body.save_as ?? body.name })
    : await submitEdit(admin, caller, body);
  const code = (r.body.error as any)?.code;
  return j(r.status, code ? { error: code } : r.body, cors);
}
