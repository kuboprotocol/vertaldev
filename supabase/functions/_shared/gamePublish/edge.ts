// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Publicar jogo (itch.io + Steam) · ligação na edge function. No creative-router entram só duas linhas:
//   {tool:"game_publish"} → gamePublishEdge (usuário logado; fora da flag/allowlist → 404)
//   cabeçalho x-vertal-game-runner (token OIDC do GitHub Actions) → gamePublishRunnerEdge
// Ver docs/PUBLICAR-JOGO.md.
import { decryptSecret, encryptSecret } from "../connectorCrypto.ts";
import {
  cleanRunnerMessage, exeBaseName, FINAL_STATUSES, gamePublishAllowed, gamePublishConfig, itchGamesFrom,
  itchTargetFrom, type JobStatus, runnerTransitionOk, steamLaunchPaths, steamSettingsFrom, steamVdfs,
  STEAM_PLATFORMS, type SteamPlatform, validItchChannel, validItchKey, validVersion,
} from "./core.ts";
import { verifyEngineRunnerKey, verifyRunnerToken } from "./oidc.ts";
import { vgkCheckCleanup, vgkOnlineCheck } from "../vibeGameKit/online.ts";
import { publishQuotaFor, vgkKilled, vgkQuotaRefund, vgkQuotaTake } from "../vibeGameKit/quota.ts";

type Env = Record<string, string | undefined>;
type Json = (status: number, body: unknown) => Response;
type RateLimit = (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail: string | null }) => Promise<{ ok: boolean; error?: string }>;

const BUCKET = "game-publish";
const WORKFLOW_FILE = "game-publish.yml";
const REPO = "kuboprotocol/vertaldev";
const ITCH_API = "https://itch.io/api/1";
const SECRET_TTL_MS = 30 * 60_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function vaultConfig(admin: any): Promise<{ enabled?: string | null; user_ids?: string | null; github_token?: string | null; runner_key?: string | null }> {
  try {
    const { data, error } = await admin.rpc("get_game_publish_config");
    if (error || !data || typeof data !== "object") return {};
    return data as any;
  } catch {
    return {};
  }
}

export async function gamePublishAllowedFor(env: Env, admin: any, userId: string): Promise<boolean> {
  return gamePublishAllowed(gamePublishConfig(env, await vaultConfig(admin)), userId);
}

async function itchMe(key: string): Promise<{ ok: true; user: { username: string; id: number; url: string } } | { ok: false; error: string }> {
  try {
    const r = await fetch(`${ITCH_API}/${encodeURIComponent(key)}/me`, { headers: { accept: "application/json", "user-agent": "VertalDev/1.0" } });
    const j = (await r.json().catch(() => ({}))) as any;
    if (!r.ok || j?.errors || !j?.user?.username) return { ok: false, error: "itch_key_invalid" };
    return { ok: true, user: { username: String(j.user.username), id: Number(j.user.id ?? 0), url: String(j.user.url ?? `https://${j.user.username}.itch.io`) } };
  } catch {
    return { ok: false, error: "itch_unreachable" };
  }
}

async function itchGames(key: string) {
  try {
    const r = await fetch(`${ITCH_API}/${encodeURIComponent(key)}/my-games`, { headers: { accept: "application/json", "user-agent": "VertalDev/1.0" } });
    if (!r.ok) return [];
    return itchGamesFrom(await r.json().catch(() => ({})));
  } catch {
    return [];
  }
}

async function itchKeyFor(admin: any, userId: string): Promise<{ key: string; meta: any } | null> {
  const { data } = await admin.from("game_publish_accounts").select("secret, meta").eq("user_id", userId).eq("provider", "itch").maybeSingle();
  if (!data?.secret) return null;
  try {
    return { key: await decryptSecret(data.secret), meta: data.meta ?? {} };
  } catch {
    return null;
  }
}

async function dispatchRunner(admin: any, jobId: string): Promise<boolean> {
  const cfg = await vaultConfig(admin);
  const token = String(cfg.github_token ?? "").trim();
  if (!token) return false;
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "VertalDev/1.0", "content-type": "application/json" },
      body: JSON.stringify({ ref: "main", inputs: { job_id: jobId } }),
    });
    return r.status === 204;
  } catch {
    return false;
  }
}

function publicJob(j: any) {
  return {
    id: j.id, provider: j.provider, status: j.status, title: j.title, message: j.message ?? null,
    result: j.result ?? {}, target: j.target ?? {}, project_id: j.project_id ?? null,
    created_at: j.created_at, finished_at: j.finished_at ?? null,
  };
}

/** Operações da tela/chat (usuário logado). */
export async function gamePublishEdge(
  user: { id: string; email?: string | null },
  raw: unknown,
  ctx: { env: Env; admin: any; rateLimit: RateLimit; json: Json },
): Promise<Response> {
  const { admin, json } = ctx;
  if (!(await gamePublishAllowedFor(ctx.env, admin, user.id))) return json(404, { error: "not_found" });
  const b = (raw ?? {}) as Record<string, any>;
  const op = String(b.op ?? "status");
  const rl = await ctx.rateLimit(user.id, `game_publish_${op === "status" || op === "job" ? "read" : "write"}`, { max: op === "status" || op === "job" ? 240 : 40, windowSeconds: 600, userEmail: user.email ?? null });
  if (!rl.ok) return json(429, { error: "rate_limited" });

  if (op === "status") {
    const [{ data: accts }, { data: jobs }, cfg] = await Promise.all([
      admin.from("game_publish_accounts").select("provider, meta, updated_at").eq("user_id", user.id),
      admin.from("game_publish_jobs").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(10),
      vaultConfig(admin),
    ]);
    const itch = (accts ?? []).find((a: any) => a.provider === "itch");
    const steam = (accts ?? []).find((a: any) => a.provider === "steam");
    return json(200, {
      ok: true,
      itch: itch ? { connected: true, username: itch.meta?.username ?? null, url: itch.meta?.url ?? null } : { connected: false },
      steam: steam ? { configured: true, ...steam.meta } : { configured: false },
      jobs: (jobs ?? []).map(publicJob),
      runner: { instant: !!String(cfg.github_token ?? "").trim() },
    });
  }

  if (op === "itch_connect") {
    const key = String(b.api_key ?? "").trim();
    if (!validItchKey(key)) return json(400, { error: "itch_key_format" });
    const me = await itchMe(key);
    if (!me.ok) return json(400, { error: me.error });
    const secret = await encryptSecret(key);
    const meta = { username: me.user.username, user_id: me.user.id, url: me.user.url };
    const { error } = await admin.from("game_publish_accounts").upsert({ user_id: user.id, provider: "itch", secret, meta, updated_at: new Date().toISOString() });
    if (error) return json(500, { error: "save_failed" });
    return json(200, { ok: true, itch: { connected: true, ...meta }, games: await itchGames(key) });
  }

  if (op === "itch_games") {
    const acct = await itchKeyFor(admin, user.id);
    if (!acct) return json(400, { error: "itch_not_connected" });
    return json(200, { ok: true, games: await itchGames(acct.key) });
  }

  if (op === "itch_disconnect") {
    await admin.from("game_publish_accounts").delete().eq("user_id", user.id).eq("provider", "itch");
    return json(200, { ok: true });
  }

  if (op === "steam_save") {
    const s = steamSettingsFrom(b.settings);
    if (!s.ok) return json(400, { error: `steam_${s.error}` });
    const { error } = await admin.from("game_publish_accounts").upsert({ user_id: user.id, provider: "steam", secret: null, meta: s.value, updated_at: new Date().toISOString() });
    if (error) return json(500, { error: "save_failed" });
    return json(200, { ok: true, steam: { configured: true, ...s.value } });
  }

  if (op === "steam_forget") {
    await admin.from("game_publish_accounts").delete().eq("user_id", user.id).eq("provider", "steam");
    return json(200, { ok: true });
  }

  if (op === "upload_url") {
    const path = `${user.id}/${crypto.randomUUID()}.zip`;
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) return json(500, { error: "upload_url_failed" });
    return json(200, { ok: true, path, token: data.token, signed_url: data.signedUrl });
  }

  // v3.4: teste ao vivo dos serviços online de um jogo do kit (conquista, save na nuvem + leitura, placar), como um
  // jogo publicado chamaria; o jogador de teste é apagado no fim para não aparecer no placar.
  if (op === "online_check") {
    const projectId = String(b.project_id ?? b.project ?? "");
    if (!UUID_RE.test(projectId)) return json(400, { error: "project_id" });
    const { data: proj } = await admin.from("projects").select("id, user_id").eq("id", projectId).maybeSingle();
    if (!proj || proj.user_id !== user.id) return json(404, { error: "project_not_found" });
    if (vgkKilled(ctx.env, "online")) return json(503, { error: "feature_paused" });
    const oq = await vgkQuotaTake(admin, ctx.env, user.id, "online_check", 1);
    if (!oq.ok) return json(429, { error: "daily_quota", feature: "online_check", limit: oq.limit });
    const url = `${ctx.env.SUPABASE_URL}/functions/v1/get-games?vgk=1`;
    const r = await vgkOnlineCheck(url, projectId, { achievement: typeof b.achievement === "string" ? b.achievement.slice(0, 64) : undefined });
    await vgkCheckCleanup(admin, r.player);
    return json(200, { ok: true, check: { ok: r.ok, unlock: r.unlock, save: r.save, load: r.load, score: r.score, online_off: r.status === 404 } });
  }

  if (op === "publish") {
    const provider = String(b.provider ?? "");
    if (!["itch", "steam", "desktop", "android"].includes(provider)) return json(400, { error: "provider" });
    const sourcePath = String(b.source_path ?? "");
    if (!sourcePath.startsWith(`${user.id}/`) || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.zip$/i.test(sourcePath)) return json(400, { error: "source_path" });
    const projectId = UUID_RE.test(String(b.project_id ?? "")) ? String(b.project_id) : null;
    const title = String(b.title ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120) || "Game";
    const lim = await ctx.rateLimit(user.id, "game_publish_jobs", { max: 12, windowSeconds: 3600, userEmail: user.email ?? null });
    if (!lim.ok) return json(429, { error: "rate_limited" });
    // rollout para todos (2026-12-10): interruptor do admin + cota diária por usuário (docs/VERTAL-GAME-KIT.md)
    const pq = publishQuotaFor(provider);
    if (pq && vgkKilled(ctx.env, pq.kill)) return json(503, { error: "feature_paused" });
    const version = validVersion(b.version) ?? new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
    let target: Record<string, unknown> = {};
    let loginSecret: unknown = null;
    if (provider === "itch") {
      const acct = await itchKeyFor(admin, user.id);
      if (!acct) return json(400, { error: "itch_not_connected" });
      const t = itchTargetFrom(b.target);
      if (!t) return json(400, { error: "itch_target" });
      if (acct.meta?.username && !t.startsWith(`${String(acct.meta.username).toLowerCase()}/`)) return json(400, { error: "itch_target_owner" });
      const channel = validItchChannel(b.channel);
      if (!channel) return json(400, { error: "itch_channel" });
      target = { target: t, channel, version, url: `https://${t.split("/")[0]}.itch.io/${t.split("/")[1]}` };
    } else if (provider === "steam") {
      const { data: st } = await admin.from("game_publish_accounts").select("meta").eq("user_id", user.id).eq("provider", "steam").maybeSingle();
      const s = steamSettingsFrom(st?.meta);
      if (!s.ok) return json(400, { error: "steam_not_configured" });
      const username = String(b.steam_username ?? s.value.builder ?? "").trim();
      const password = String(b.steam_password ?? "");
      if (!/^[A-Za-z0-9_.@-]{2,64}$/.test(username)) return json(400, { error: "steam_username" });
      if (!password || password.length > 200) return json(400, { error: "steam_password" });
      loginSecret = await encryptSecret(JSON.stringify({ username, password, at: Date.now() }));
      target = { app_id: s.value.app_id, depots: s.value.depots, set_live: s.value.set_live, version, exe: exeBaseName(title), launch: steamLaunchPaths(title) };
    } else if (provider === "android") {
      // APK de depuração + AAB sem assinatura (scripts/game-publish/android.mjs); nada vai para a Play Store
      target = { platforms: ["android"], version, exe: exeBaseName(title), ...(b.app_kind === "app" ? { kind: "app" } : {}) }; // Fase 7: app comum (não jogo) → APK em pé, voltar do sistema
    } else {
      const plats = (Array.isArray(b.platforms) ? b.platforms : STEAM_PLATFORMS).filter((p: string) => STEAM_PLATFORMS.includes(p as SteamPlatform));
      if (!plats.length) return json(400, { error: "platforms" });
      target = { platforms: plats, version, exe: exeBaseName(title), launch: steamLaunchPaths(title), ...(b.app_kind === "app" ? { kind: "app" } : {}) }; // Fase 7: app comum → janela de app
    }
    if (pq) {
      const q = await vgkQuotaTake(admin, ctx.env, user.id, pq.quota, 1);
      if (!q.ok) return json(429, { error: "daily_quota", feature: pq.quota, limit: q.limit });
    }
    const { data: job, error } = await admin.from("game_publish_jobs").insert({
      user_id: user.id, project_id: projectId, provider, title, target, source_path: sourcePath, login_secret: loginSecret, status: "queued",
    }).select("*").single();
    if (error || !job) { if (pq) await vgkQuotaRefund(admin, user.id, pq.quota, 1); return json(500, { error: "job_failed" }); }
    const instant = await dispatchRunner(admin, job.id);
    return json(200, { ok: true, job: publicJob(job), instant });
  }

  const jobId = String(b.job_id ?? "");
  if (!UUID_RE.test(jobId)) return json(400, { error: "job_id" });
  const { data: job } = await admin.from("game_publish_jobs").select("*").eq("id", jobId).eq("user_id", user.id).maybeSingle();
  if (!job) return json(404, { error: "job_not_found" });

  if (op === "job") {
    const out = publicJob(job);
    const files = (job.result?.files ?? []) as Array<{ platform: string; path: string; size?: number }>;
    if (files.length && job.status === "done") {
      const links = [];
      for (const f of files.slice(0, 6)) {
        if (!String(f.path).startsWith(`${user.id}/`)) continue;
        const { data } = await admin.storage.from(BUCKET).createSignedUrl(f.path, 3600, { download: true });
        if (data?.signedUrl) links.push({ platform: f.platform, url: data.signedUrl, size: f.size ?? null });
      }
      (out as any).downloads = links;
    }
    return json(200, { ok: true, job: out });
  }

  if (op === "guard_code") {
    const code = String(b.code ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{5}$/.test(code)) return json(400, { error: "guard_code_format" });
    if (FINAL_STATUSES.includes(job.status)) return json(400, { error: "job_finished" });
    const guard = await encryptSecret(JSON.stringify({ code, at: Date.now() }));
    await admin.from("game_publish_jobs").update({ guard_secret: guard, updated_at: new Date().toISOString() }).eq("id", jobId);
    return json(200, { ok: true });
  }

  if (op === "cancel") {
    if (FINAL_STATUSES.includes(job.status)) return json(200, { ok: true, job: publicJob(job) });
    const { data: upd } = await admin.from("game_publish_jobs").update({
      status: "canceled", login_secret: null, guard_secret: null, finished_at: new Date().toISOString(), updated_at: new Date().toISOString(), message: "canceled",
    }).eq("id", jobId).select("*").single();
    return json(200, { ok: true, job: publicJob(upd ?? job) });
  }

  return json(400, { error: "op" });
}

/** Apaga segredos vencidos e encerra trabalhos presos. Barato; roda a cada claim do executor. */
async function sweep(admin: any) {
  const now = Date.now();
  const old = new Date(now - SECRET_TTL_MS).toISOString();
  await admin.from("game_publish_jobs").update({ login_secret: null, guard_secret: null }).in("status", ["done", "failed", "canceled"]).not("login_secret", "is", null);
  await admin.from("game_publish_jobs").update({ status: "failed", message: "timeout", login_secret: null, guard_secret: null, finished_at: new Date().toISOString() })
    .in("status", ["running", "needs_guard_code"]).lt("claimed_at", new Date(now - 75 * 60_000).toISOString());
  await admin.from("game_publish_jobs").update({ status: "failed", message: "expired_before_start", login_secret: null, guard_secret: null, finished_at: new Date().toISOString() })
    .eq("status", "queued").eq("provider", "steam").lt("created_at", old);
}

/** Executor: GitMoon Action (chave GAME_PUBLISH_RUNNER_KEY) ou GitHub Actions (token OIDC do game-publish.yml da main). */
export async function gamePublishRunnerEdge(req: Request, ctx: { admin: any; json: Json }): Promise<Response> {
  const { admin, json } = ctx;
  // GitMoon Action: chave compartilhada (GAME_PUBLISH_RUNNER_KEY). GitHub Actions: token OIDC do workflow da main.
  const engineKey = req.headers.get("x-vertal-game-runner-key");
  const v = engineKey
    ? verifyEngineRunnerKey(engineKey, Deno.env.get("GAME_PUBLISH_RUNNER_KEY") || (await vaultConfig(admin)).runner_key)
    : await verifyRunnerToken(req.headers.get("x-vertal-game-runner") ?? "");
  if (!v.ok) return json(401, { error: "runner_unauthorized", reason: v.reason });
  const engineRun = String(req.headers.get("x-vertal-game-run-id") ?? "").replace(/[^\w-]/g, "").slice(0, 64);
  const runId = engineKey ? `gitmoon:${engineRun || "run"}` : String(v.claims.run_id ?? "");
  const b = (await req.json().catch(() => ({}))) as Record<string, any>;
  const op = String(b.op ?? "");

  if (op === "claim") {
    await sweep(admin);
    let q = admin.from("game_publish_jobs").select("*").eq("status", "queued").order("created_at", { ascending: true }).limit(1);
    if (UUID_RE.test(String(b.job_id ?? ""))) q = admin.from("game_publish_jobs").select("*").eq("status", "queued").eq("id", String(b.job_id)).limit(1);
    const { data: rows } = await q;
    const cand = rows?.[0];
    if (!cand) return json(200, { ok: true, job: null });
    const { data: claimed } = await admin.from("game_publish_jobs")
      .update({ status: "running", claimed_at: new Date().toISOString(), runner_run_id: runId, updated_at: new Date().toISOString(), message: "started" })
      .eq("id", cand.id).eq("status", "queued").select("*");
    const job = claimed?.[0];
    if (!job) return json(200, { ok: true, job: null });
    const { data: src } = await admin.storage.from(BUCKET).createSignedUrl(job.source_path, 3600);
    if (!src?.signedUrl) {
      await admin.from("game_publish_jobs").update({ status: "failed", message: "source_missing", finished_at: new Date().toISOString(), login_secret: null }).eq("id", job.id);
      return json(200, { ok: true, job: null });
    }
    const payload: Record<string, unknown> = { id: job.id, provider: job.provider, title: job.title, target: job.target, source_url: src.signedUrl };
    if (job.provider === "itch") {
      const acct = await itchKeyFor(admin, job.user_id);
      if (!acct) {
        await admin.from("game_publish_jobs").update({ status: "failed", message: "itch_not_connected", finished_at: new Date().toISOString() }).eq("id", job.id);
        return json(200, { ok: true, job: null });
      }
      payload.itch_api_key = acct.key;
    }
    if (job.provider === "steam") {
      const t = job.target ?? {};
      payload.vdfs = steamVdfs({ app_id: t.app_id, depots: t.depots ?? {}, builder: "", set_live: t.set_live ?? "" }, `Vertal Dev ${String(job.title).slice(0, 60)} ${t.version ?? ""}`.trim());
    }
    return json(200, { ok: true, job: payload });
  }

  const jobId = String(b.job_id ?? "");
  if (!UUID_RE.test(jobId)) return json(400, { error: "job_id" });
  const { data: job } = await admin.from("game_publish_jobs").select("*").eq("id", jobId).maybeSingle();
  if (!job || job.runner_run_id !== runId) return json(404, { error: "job_not_found" });

  if (op === "update") {
    const to = String(b.status ?? job.status) as JobStatus;
    if (to !== job.status && !runnerTransitionOk(job.status, to)) return json(409, { error: "transition", status: job.status });
    if (to === "done" || to === "failed") return json(400, { error: "use_finish" });
    await admin.from("game_publish_jobs").update({ status: to, message: cleanRunnerMessage(b.message), updated_at: new Date().toISOString() }).eq("id", jobId);
    return json(200, { ok: true, status: to, canceled: false });
  }

  if (op === "steam_secret") {
    if (job.status === "canceled") return json(200, { ok: true, canceled: true });
    if (job.provider !== "steam" || !job.login_secret) return json(400, { error: "no_login" });
    const login = JSON.parse(await decryptSecret(job.login_secret));
    let code: string | null = null;
    if (job.guard_secret) {
      try {
        code = JSON.parse(await decryptSecret(job.guard_secret)).code ?? null;
      } catch { /* ignora */ }
      await admin.from("game_publish_jobs").update({ guard_secret: null }).eq("id", jobId); // uso único
    }
    return json(200, { ok: true, username: login.username, password: login.password, guard_code: code });
  }

  if (op === "upload_urls") {
    const names = (Array.isArray(b.files) ? b.files : []).map(String).filter((n: string) => /^[a-z0-9][a-z0-9._-]{0,80}\.(zip|apk|aab)$/i.test(n)).slice(0, 6);
    const out: Record<string, { path: string; signed_url: string; token: string }> = {};
    for (const n of names) {
      const path = `${job.user_id}/${job.id}/${n}`;
      const { data } = await admin.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
      if (data) out[n] = { path, signed_url: data.signedUrl, token: data.token };
    }
    return json(200, { ok: true, uploads: out });
  }

  if (op === "finish") {
    if (FINAL_STATUSES.includes(job.status)) return json(200, { ok: true, status: job.status });
    const ok = b.ok === true;
    const rIn = (b.result ?? {}) as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    if (typeof rIn.url === "string" && /^https:\/\//.test(rIn.url)) result.url = rIn.url.slice(0, 300);
    if (typeof rIn.build_id === "string") result.build_id = rIn.build_id.replace(/[^0-9]/g, "").slice(0, 20);
    if (Array.isArray(rIn.files)) {
      result.files = rIn.files.slice(0, 6).map((f: any) => ({ platform: String(f?.platform ?? "").slice(0, 12), path: String(f?.path ?? ""), size: Number(f?.size ?? 0) || null }))
        .filter((f: any) => f.path.startsWith(`${job.user_id}/${job.id}/`));
    }
    await admin.from("game_publish_jobs").update({
      status: ok ? "done" : "failed", message: cleanRunnerMessage(b.message), result, login_secret: null, guard_secret: null,
      finished_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq("id", jobId);
    return json(200, { ok: true, status: ok ? "done" : "failed" });
  }

  return json(400, { error: "op" });
}
