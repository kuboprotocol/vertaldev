// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// VERTAL AI EDITOR — serviço (Deno): fala com o motor Modal "vertal-autocut" (/edit, /analyze, /status), guarda os
// vídeos no bucket privado video-autocut (pasta do dono) e as receitas na tabela vertal_video_recipes.
// Usado por: vertal-ai-api/editor.ts (API pública, chave vtl_ai_), creative-video (Vertal Chat) e mcp (Claude/ChatGPT).
// Regras puras em ./editor.ts. Cobrança DESLIGADA.
import { vertalAutocutEnvFrom } from "../vertalAutocut/autocutChat.ts";
import {
  EDITOR_BUCKET, cleanRecipe, editJobPrefix, enginePausedText, inputPathOk, mergeRecipe, parseEditRequest, proposedCredits,
  publicVariants, signEditJob, validRecipeName, variantCount, variantPath, verifyEditJob, type EditorRecipe,
} from "./editor.ts";

type Env = Record<string, string | undefined>;
export type SvcResult = { status: number; body: Record<string, unknown> };

const ok = (status: number, body: Record<string, unknown>): SvcResult => ({ status, body });
const err = (status: number, code: string, message?: string): SvcResult => ({ status, body: { error: { code, message: message ?? code } } });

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

/** Endereço/token do motor: os mesmos do Autocut (segredo avulso → VERTAL_GPU_CONFIG → Vault). */
export async function editorEnv(admin: any): Promise<Env> {
  return vertalAutocutEnvFrom(Deno.env.toObject(), await vaultConfig(admin));
}

const secret = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

async function engineCall(env: Env, path: string, init: RequestInit = {}): Promise<{ status: number; txt: string; json: any }> {
  const base = (env.VERTAL_AUTOCUT_URL ?? "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(base) || !env.VERTAL_AUTOCUT_TOKEN) return { status: 503, txt: "not configured", json: null };
  try {
    const r = await fetch(base + path, {
      ...init, headers: { Authorization: `Bearer ${env.VERTAL_AUTOCUT_TOKEN}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(30_000),
    });
    const txt = await r.text();
    let json: any = null;
    try { json = JSON.parse(txt); } catch { json = null; }
    return { status: r.status, txt, json };
  } catch (e) {
    return { status: 503, txt: e instanceof Error ? e.message : "fetch_failed", json: null };
  }
}

// ───────────────────────── receitas ─────────────────────────

export async function listRecipes(admin: any, owner: string, endUser = ""): Promise<SvcResult> {
  const { data, error } = await admin.from("vertal_video_recipes").select("name, recipe, source, metrics, updated_at")
    .eq("owner_id", owner).eq("end_user", endUser).order("updated_at", { ascending: false }).limit(100);
  if (error) return err(500, "storage_error", "Recipes table unavailable.");
  return ok(200, { object: "list", data: data ?? [] });
}

export async function getRecipe(admin: any, owner: string, endUser: string, name: string): Promise<EditorRecipe | null> {
  const { data } = await admin.from("vertal_video_recipes").select("recipe").eq("owner_id", owner).eq("end_user", endUser)
    .ilike("name", name.replace(/[%_]/g, "\\$&")).maybeSingle();
  return data?.recipe ? cleanRecipe(data.recipe) : null;
}

export async function saveRecipe(admin: any, owner: string, endUser: string, name: string, recipe: EditorRecipe,
  source = "manual", metrics: unknown = null): Promise<SvcResult> {
  if (!validRecipeName(name)) return err(400, "invalid_recipe_name", "Name: 1–40 letters, numbers, space, dot or dash.");
  const row = { owner_id: owner, end_user: endUser, name: name.trim(), recipe: cleanRecipe(recipe), source, metrics, updated_at: new Date().toISOString() };
  const { error } = await admin.from("vertal_video_recipes").upsert(row, { onConflict: "owner_id,end_user,name" });
  if (error) return err(500, "storage_error", "Could not save the recipe.");
  return ok(200, { object: "video.recipe", name: row.name, recipe: row.recipe, source });
}

export async function deleteRecipe(admin: any, owner: string, endUser: string, name: string): Promise<SvcResult> {
  const { error, count } = await admin.from("vertal_video_recipes").delete({ count: "exact" }).eq("owner_id", owner).eq("end_user", endUser).eq("name", name);
  if (error) return err(500, "storage_error");
  return count ? ok(200, { deleted: true, name }) : err(404, "recipe_not_found");
}

// ───────────────────────── envio direto do vídeo ─────────────────────────

/** Link de upload assinado (2 h) para o app mandar o vídeo bruto direto ao Storage da Vertal. */
export async function createUpload(admin: any, owner: string, endUser = ""): Promise<SvcResult> {
  const path = `${owner}/api-in/${endUser ? `u_${endUser.replace(/[^\w-]/g, "_").slice(0, 40)}/` : ""}${crypto.randomUUID()}.mp4`;
  const { data, error } = await admin.storage.from(EDITOR_BUCKET).createSignedUploadUrl(path);
  if (error || !data?.signedUrl) return err(500, "storage_error");
  return ok(200, { object: "video.upload", video_path: path, upload_url: data.signedUrl, method: "PUT", content_type: "video/mp4", max_bytes: 200 * 1024 * 1024 });
}

async function sourceUrl(admin: any, owner: string, body: Record<string, unknown>): Promise<string | null> {
  if (inputPathOk(body.video_path, owner)) {
    const { data } = await admin.storage.from(EDITOR_BUCKET).createSignedUrl(body.video_path, 2 * 3600);
    return data?.signedUrl ?? null;
  }
  const u = body.video_url;
  return typeof u === "string" && /^https:\/\//.test(u) && u.length < 4000 ? u : null;
}

// ───────────────────────── editar / analisar ─────────────────────────

export interface Caller { owner: string; keyId: string; videoUrl?: string; defaultContext?: string }

export async function submitEdit(admin: any, caller: Caller, body: Record<string, unknown>): Promise<SvcResult> {
  const env = await editorEnv(admin);
  const req = parseEditRequest(body);
  const video_url = caller.videoUrl ?? await sourceUrl(admin, caller.owner, body);
  if (!video_url) return err(400, "no_video", "Send video_url (https) or video_path from POST /v1/video-edits/uploads.");
  let recipe = req.recipe;
  if (req.recipe_name) {
    const saved = await getRecipe(admin, caller.owner, req.end_user, req.recipe_name);
    if (!saved) return err(404, "recipe_not_found", `Recipe "${req.recipe_name}" not found.`);
    recipe = mergeRecipe(saved, req.recipe);
  }
  const n = variantCount(recipe);
  const prefix = editJobPrefix(caller.owner, req.end_user, crypto.randomUUID().replace(/-/g, "").slice(0, 20));
  const upload_urls: string[] = [];
  for (let i = 0; i < n; i++) {
    const { data, error } = await admin.storage.from(EDITOR_BUCKET).createSignedUploadUrl(variantPath(prefix, i));
    if (error || !data?.signedUrl) return err(500, "storage_error");
    upload_urls.push(data.signedUrl);
  }
  const ctx = [req.context ?? "", caller.defaultContext ?? ""].filter(Boolean).join(" ").slice(0, 500);
  const payload: Record<string, unknown> = {
    video_url, upload_urls, recipe, context: ctx || undefined, title: req.title, subtitle: req.subtitle,
    highlight: req.highlight?.length ? req.highlight : undefined, language: req.language, hook_text: req.hook_text,
    broll_urls: req.broll_urls.length ? req.broll_urls : undefined,
  };
  const r = await engineCall(env, "/edit", { method: "POST", body: JSON.stringify(payload) });
  if (r.status !== 200 || typeof r.json?.id !== "string") {
    console.warn(`[vertal-editor] /edit ${r.status}: ${r.txt.slice(0, 200)}`);
    return enginePausedText(r.status, r.txt) ? err(503, "engine_paused", "Video editor engine is paused right now. Nothing was charged.") : err(502, "engine_error");
  }
  const id = await signEditJob({ f: r.json.id, o: caller.owner, k: caller.keyId, t: "edit", n, p: prefix, u: req.end_user || undefined,
    s: req.save_as, c: Math.floor(Date.now() / 1000) }, secret());
  if (req.save_as) await saveRecipe(admin, caller.owner, req.end_user, req.save_as, recipe, "manual");
  return ok(202, { id, object: "video.edit", status: "processing", variants: n, recipe, price: { charged: false, credits: 0 } });
}

export async function submitAnalyze(admin: any, caller: Caller, body: Record<string, unknown>): Promise<SvcResult> {
  const env = await editorEnv(admin);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!validRecipeName(name)) return err(400, "invalid_recipe_name", "Give the recipe a name (1–40 chars).");
  const video_url = caller.videoUrl ?? await sourceUrl(admin, caller.owner, body);
  if (!video_url) return err(400, "no_video", "Send the reference video_url (https) or video_path.");
  const r = await engineCall(env, "/analyze", { method: "POST", body: JSON.stringify({ video_url }) });
  if (r.status !== 200 || typeof r.json?.id !== "string") {
    return enginePausedText(r.status, r.txt) ? err(503, "engine_paused", "Video editor engine is paused right now. Nothing was charged.") : err(502, "engine_error");
  }
  const endUser = parseEditRequest(body).end_user;
  const id = await signEditJob({ f: r.json.id, o: caller.owner, k: caller.keyId, t: "analyze", n: 0, p: "", u: endUser || undefined, s: name,
    c: Math.floor(Date.now() / 1000) }, secret());
  return ok(202, { id, object: "video.recipe_analysis", status: "processing", name });
}

export async function jobStatus(admin: any, owner: string, id: string): Promise<SvcResult> {
  const c = await verifyEditJob(id, secret());
  if (!c || c.o !== owner) return err(404, "job_not_found");
  const env = await editorEnv(admin);
  const r = await engineCall(env, `/status?id=${encodeURIComponent(c.f)}`);
  if (r.status === 404) return ok(200, { id, status: "expired" });
  if (r.status !== 200 || !r.json) return ok(200, { id, status: "processing", stage: "aguardando o motor" });
  const st = r.json;
  if (st.status === "pending") return ok(200, { id, status: "processing", stage: st.stage ?? null });
  if (st.status !== "completed") return ok(200, { id, status: "failed", error: st.error ?? st.status ?? "engine_error", charged: false });
  if (c.t === "analyze") {
    const recipe = cleanRecipe(st.recipe);
    if (c.s) await saveRecipe(admin, owner, c.u ?? "", c.s, recipe, "reference", st.metrics ?? null);
    return ok(200, { id, status: "completed", object: "video.recipe", name: c.s, recipe, metrics: st.metrics ?? null, estimated: true,
      cost_usd: st.cost_usd ?? null, charged: false });
  }
  const pv = publicVariants(st);
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < pv.length; i++) {
    if (!pv[i].uploaded) { out.push({ ...pv[i], video_url: null }); continue; }
    const { data } = await admin.storage.from(EDITOR_BUCKET).createSignedUrl(variantPath(c.p, i), 7 * 86400);
    out.push({ ...pv[i], video_url: data?.signedUrl ?? null });
  }
  if (!out.some((v) => v.video_url)) return ok(200, { id, status: "failed", error: "upload_failed", charged: false });
  return ok(200, {
    id, status: "completed", object: "video.edit", variants: out, source_s: st.source ?? null, title: st.title ?? null,
    hooks: st.hooks ?? null, language: st.language ?? null, timings: { transcribe_s: st.transcribe_s, llm_s: st.llm_s, render_s: st.render_s, total_s: st.total_s },
    cost_usd: st.cost_usd ?? null, price: { charged: false, credits: 0, proposed_credits: proposedCredits(st.cost_usd ?? 0) },
    expires_in_s: 7 * 86400,
  });
}
