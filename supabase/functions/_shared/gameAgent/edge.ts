// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Game Agents · operações (dependências injetadas: roda no creative-router e no Vitest). Ver docs/GAME-AGENTS.md.
//
// Entrada: { tool: "gamekit", gamekit: { op, agent, ... } } no creative-router (JWT do usuário), ou
// POST https://vertal.dev/api/gamekit/<op> (Worker → creative-router, mesmo JWT). Fora da flag/interruptor → 404/503.
import { staticPlaytest } from "../vibeGameKit/playtest.ts";
import { GAME_KIT_MARKER_PATH } from "../vibeGameKit/core.ts";
import { VGK_QUOTA_DEFAULTS, vgkKilled, vgkQuotaLimit, type VgkKillFeature } from "../vibeGameKit/quota.ts";
import {
  cleanAgent, cleanBrief, flattenProblems, GAME_AGENT_ENGINE, GAME_AGENT_ENGINE_FEATURES, GAME_AGENT_LIMITS, GAME_AGENT_OPS, GAME_AGENT_QUEUE_STORES, GAME_AGENT_STORES,
  gameAgentAllowed, gameCreatePrompt, gameFixPrompt, isUuid, readVibeEvents, type GameAgentId, type GameAgentStore, type VibeStreamState,
} from "./core.ts";

type Env = Record<string, string | undefined>;
type Json = (status: number, body: unknown) => Response;
type RateLimit = (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail: string | null }) => Promise<{ ok: boolean; error?: string }>;

export interface GameAgentDeps {
  env: Env;
  admin: any;
  json: Json;
  rateLimit: RateLimit;
  /** POST no vibe-code-agent com o JWT do próprio usuário (créditos de sempre do Vibe Code). */
  vibe: (body: Record<string, unknown>) => Promise<Response>;
  /** game_qa de sempre (cota qa_vision, interruptor "qa"). */
  gameQa: (raw: unknown) => Promise<[number, Record<string, unknown>]>;
  /** game_publish de sempre (cotas build_*, interruptores desktop/android/itch). */
  publish: (raw: unknown) => Promise<Response>;
  /** LOUCA: allowlist própria (VERTAL_LOUCA_VIBECODE_*); ausente = sem LOUCA. */
  loucaAllowed?: (userId: string) => boolean;
  appOrigin?: string;
  /** Testes: quanto esperar o stream (ms). */
  waitMs?: number;
}

const APP = (d: GameAgentDeps) => (d.appOrigin || "https://vertal.dev").replace(/\/+$/, "");
const vibeLink = (d: GameAgentDeps, conversationId?: string) => conversationId ? `${APP(d)}/vibe-code?conversation=${conversationId}` : null;
const publishLink = (d: GameAgentDeps, project?: string | null, store?: string | null) => {
  const q = new URLSearchParams(); if (project) q.set("project", project); if (store) q.set("store", store);
  return `${APP(d)}/publicar-jogo${q.toString() ? `?${q}` : ""}`;
};

/** Lê o stream do vibe-code-agent até ter conversa (e, se der tempo, o fim). O build segue no servidor depois. */
async function readUntil(resp: Response, waitMs: number): Promise<VibeStreamState & { finished: boolean }> {
  let st: VibeStreamState = { files: [], committed: false };
  if (!resp.body) { st = readVibeEvents(await resp.text().catch(() => "")); return { ...st, finished: true }; }
  const reader = resp.body.getReader(); const dec = new TextDecoder(); let buf = ""; let finished = false;
  const deadline = Date.now() + waitMs;
  try {
    for (;;) {
      const left = deadline - Date.now();
      if (left <= 0) break;
      const r = await Promise.race([reader.read(), new Promise<null>((res) => setTimeout(() => res(null), left))]);
      if (r === null) break;
      if (r.done) { finished = true; break; }
      buf += dec.decode(r.value, { stream: true });
      const cut = buf.lastIndexOf("\n");
      if (cut >= 0) { st = readVibeEvents(buf.slice(0, cut + 1), st); buf = buf.slice(cut + 1); }
      if (st.done || st.error) { finished = true; break; }
    }
  } catch { /* conexão caiu: o build segue no servidor (vertal_chat robusto) */ }
  if (buf) st = readVibeEvents(buf, st);
  // não cancela o reader: o vibe-code-agent continua (waitUntil) e grava o resultado na conversa
  return { ...st, finished: finished || !!st.done || !!st.error };
}

async function ownConversation(admin: any, userId: string, id: string): Promise<{ id: string; project_id: string | null; title: string | null } | null> {
  const { data } = await admin.from("vibe_conversations").select("id, user_id, project_id, title").eq("id", id).maybeSingle();
  return data && data.user_id === userId ? { id: data.id, project_id: data.project_id ?? null, title: data.title ?? null } : null;
}
async function ownProject(admin: any, userId: string, id: string): Promise<{ id: string; title: string } | null> {
  const { data } = await admin.from("projects").select("id, user_id, title").eq("id", id).maybeSingle();
  return data && data.user_id === userId ? { id: data.id, title: String(data.title ?? "Game") } : null;
}

/** Última versão de cada arquivo do jogo (src/game/* + marcador do motor), só do dono. */
async function gameFiles(admin: any, userId: string, projectId: string): Promise<Map<string, { content: string }>> {
  const { data } = await admin.from("vibe_project_files").select("path, content, version")
    .eq("user_id", userId).eq("project_id", projectId).or(`path.like.src/game/%,path.eq.${GAME_KIT_MARKER_PATH}`)
    .order("version", { ascending: false }).limit(600);
  const out = new Map<string, { content: string }>();
  for (const r of (data ?? []) as Array<{ path: string; content: string }>) if (!out.has(r.path)) out.set(r.path, { content: String(r.content ?? "") });
  return out;
}

/** Self-test estático do servidor: motor presente, arquivos essenciais, imports das partes, playtest das posições. */
export function checkGameFiles(files: Map<string, { content: string }>): { ok: boolean; engine: { present: boolean; version: string | null }; problems: string[]; byFile: Record<string, string[]> } {
  const byFile: Record<string, string[]> = {};
  const add = (p: string, m: string) => { (byFile[p] ??= []).push(m); };
  const marker = files.get(GAME_KIT_MARKER_PATH)?.content ?? "";
  const version = marker.match(/VGK_PATCH\s*=\s*["'`]([^"'`]+)/)?.[1] ?? marker.match(/VGK_VERSION\s*=\s*["'`]([^"'`]+)/)?.[1] ?? null;
  if (!marker) add(GAME_KIT_MARKER_PATH, "engine missing: this project does not use the Vertal Game Kit (or the build has not finished)");
  for (const p of ["src/game/config.ts", "src/game/world.ts", "src/game/story.ts"]) if (!files.has(p)) add(p, "file missing");
  const story = files.get("src/game/story.ts")?.content ?? "";
  for (const m of story.matchAll(/from\s+["']\.\/(chapters\/[\w-]+)["']/g)) {
    const p = `src/game/${m[1]}.ts`;
    if (!files.has(p)) add("src/game/story.ts", `imports ${p}, which does not exist`);
  }
  if (marker) {
    try {
      for (const [p, msgs] of Object.entries(staticPlaytest(files))) for (const m of msgs) add(p, m);
    } catch (e) { add("src/game/world.ts", `playtest could not read the world: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200)); }
  }
  const problems = flattenProblems(byFile);
  return { ok: problems.length === 0, engine: { present: !!marker, version }, problems, byFile };
}

const KILL_FOR: Partial<Record<GameAgentStore, VgkKillFeature>> = { android: "android", desktop: "desktop", itch: "itch", steam: "steam", web: "web" };

export async function gameAgentEdge(user: { id: string; email?: string | null }, raw: unknown, d: GameAgentDeps): Promise<Response> {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, any>;
  const agent: GameAgentId = cleanAgent(b.agent);
  if (!gameAgentAllowed(d.env, user.id, agent)) return d.json(404, { error: "not_found" });
  if (agent === "louca" && !(d.loucaAllowed?.(user.id))) return d.json(404, { error: "not_found" });
  const op = String(b.op ?? "capabilities");
  if (!(GAME_AGENT_OPS as readonly string[]).includes(op)) return d.json(400, { error: "op" });
  const rl = await d.rateLimit(user.id, "game_agent", { max: GAME_AGENT_LIMITS.callsPer10Min, windowSeconds: 600, userEmail: user.email ?? null });
  if (!rl.ok) return d.json(429, { error: "rate_limited" });
  const waitMs = Math.max(0, Math.min(d.waitMs ?? Number(b.wait_ms ?? 25_000), 120_000));

  if (op === "capabilities") {
    const kill = (f: VgkKillFeature) => vgkKilled(d.env, f);
    return d.json(200, {
      ok: true, agent, ops: GAME_AGENT_OPS,
      engine: { version: GAME_AGENT_ENGINE, features: GAME_AGENT_ENGINE_FEATURES },
      stores: GAME_AGENT_STORES.map((s) => ({ store: s, queue: (GAME_AGENT_QUEUE_STORES as readonly string[]).includes(s), paused: kill(KILL_FOR[s]!) })),
      paused: { qa: kill("qa"), voices: kill("voices"), images: kill("images"), online: kill("online") },
      quotas: Object.fromEntries((Object.keys(VGK_QUOTA_DEFAULTS) as Array<keyof typeof VGK_QUOTA_DEFAULTS>).map((k) => [k, vgkQuotaLimit(d.env, k, user.id)])),
      pricing: "build/fix: Vibe Code credits as usual; check/status: free; qa/export/online_check: Game Kit daily quotas",
    });
  }

  // GAME_AGENTS (fase 11, teste ao vivo 14/12): o agente grava como o próprio Vibe Code do usuário (origin vibe_code, mode apply).
  // origin "vertal_chat" é só preview → o vibe-code-agent recusava (delegation_preview_only). gameAgent: true desliga ask_chat e navegador.
  if (op === "create" || op === "fix") {
    const lim = await d.rateLimit(user.id, "game_agent_build", { max: GAME_AGENT_LIMITS.createPerHour, windowSeconds: 3600, userEmail: user.email ?? null });
    if (!lim.ok) return d.json(429, { error: "rate_limited" });
    let body: Record<string, unknown>;
    if (op === "create") {
      const brief = cleanBrief({ ...b, agent });
      if (!brief) return d.json(400, { error: "brief" });
      body = { gameAgent: true, prompt: gameCreatePrompt(brief), mode: "apply", ...(brief.lang ? { lang: brief.lang } : {}) };
    } else {
      if (!isUuid(b.conversationId)) return d.json(400, { error: "conversationId" });
      const conv = await ownConversation(d.admin, user.id, String(b.conversationId).toLowerCase());
      if (!conv) return d.json(404, { error: "conversation_not_found" });
      const problems = Array.isArray(b.problems) ? b.problems.map(String) : [];
      const note = typeof b.note === "string" ? b.note : "";
      if (!problems.length && !note.trim()) return d.json(400, { error: "problems" });
      body = { gameAgent: true, conversationId: conv.id, ...(conv.project_id ? { projectId: conv.project_id } : {}), prompt: gameFixPrompt(problems, note), mode: "apply" };
    }
    let resp: Response;
    try { resp = await d.vibe(body); } catch { return d.json(502, { error: "vibe_unreachable" }); }
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return d.json(resp.status === 402 || resp.status === 429 ? resp.status : 502, { error: resp.status === 402 ? "no_credits" : resp.status === 429 ? "rate_limited" : "vibe_failed", detail: txt.slice(0, 300) });
    }
    const st = await readUntil(resp, waitMs);
    if (!st.conversationId) return d.json(502, { error: st.error ? "vibe_failed" : "no_conversation", detail: st.error ?? null });
    return d.json(200, {
      ok: !st.error, op, agent,
      state: st.error ? "failed" : st.finished ? "done" : "running",
      conversationId: st.conversationId, projectId: st.projectId ?? null,
      gameKit: !!st.gameKit, committed: st.committed, files: st.files.slice(0, 60),
      reply: st.reply ?? null, error: st.error ?? null,
      link: vibeLink(d, st.conversationId),
      next: st.error ? "fix or create again" : st.finished ? "check" : "status",
    });
  }

  if (op === "status") {
    if (!isUuid(b.conversationId)) return d.json(400, { error: "conversationId" });
    const conv = await ownConversation(d.admin, user.id, String(b.conversationId).toLowerCase());
    if (!conv) return d.json(404, { error: "conversation_not_found" });
    const { data: msgs } = await d.admin.from("vibe_messages").select("role, content, steps, created_at").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(2);
    const last = (msgs ?? [])[0] as { role: string; content: string; steps: unknown } | undefined;
    const steps = Array.isArray(last?.steps) ? last!.steps as Array<Record<string, unknown>> : [];
    const failed = steps.some((s) => s?.kind === "error");
    const files = [...new Set(steps.filter((s) => (s?.kind === "commit" || s?.kind === "diff") && typeof s.path === "string").map((s) => String(s.path)))].slice(0, 60);
    const state = !last || last.role !== "assistant" ? "running" : failed ? "failed" : "done";
    // o projeto pode ter sido criado depois do create (VIBE_FRESH_PROJECT)
    const { data: c2 } = state === "done" && !conv.project_id ? await d.admin.from("vibe_conversations").select("project_id").eq("id", conv.id).maybeSingle() : { data: null };
    const projectId = conv.project_id ?? c2?.project_id ?? null;
    return d.json(200, {
      ok: true, state, conversationId: conv.id, projectId, title: conv.title,
      reply: last?.role === "assistant" ? String(last.content ?? "").slice(0, 2000) : null,
      files, committed: steps.some((s) => s?.kind === "commit"),
      link: vibeLink(d, conv.id), next: state === "done" ? "check" : state === "failed" ? "fix" : "status",
    });
  }

  if (op === "check") {
    if (!isUuid(b.project)) return d.json(400, { error: "project" });
    const proj = await ownProject(d.admin, user.id, String(b.project).toLowerCase());
    if (!proj) return d.json(404, { error: "project_not_found" });
    const files = await gameFiles(d.admin, user.id, proj.id);
    const r = checkGameFiles(files);
    return d.json(200, { ok: true, passed: r.ok, project: proj.id, engine: r.engine, problems: r.problems, files: files.size, next: r.ok ? "qa or export" : "fix" });
  }

  if (op === "qa") {
    if (!isUuid(b.project)) return d.json(400, { error: "project" });
    const proj = await ownProject(d.admin, user.id, String(b.project).toLowerCase());
    if (!proj) return d.json(404, { error: "project_not_found" });
    const shots = Array.isArray(b.shots) ? b.shots : [];
    if (!shots.length) return d.json(409, { error: "needs_frames", detail: "qa reads the frames of the Preview self-test (?autoplay=1); open the game in Vibe Code or send shots[]", link: null });
    const [st, out] = await d.gameQa({ shots });
    return d.json(st, { ...out, project: proj.id });
  }

  if (op === "export") {
    const store = String(b.store ?? "") as GameAgentStore;
    if (!(GAME_AGENT_STORES as readonly string[]).includes(store)) return d.json(400, { error: "store" });
    if (!isUuid(b.project)) return d.json(400, { error: "project" });
    const proj = await ownProject(d.admin, user.id, String(b.project).toLowerCase());
    if (!proj) return d.json(404, { error: "project_not_found" });
    const kill = KILL_FOR[store];
    if (kill && vgkKilled(d.env, kill)) return d.json(503, { error: "feature_paused" });
    if (!(GAME_AGENT_QUEUE_STORES as readonly string[]).includes(store)) {
      return d.json(200, { ok: true, queued: false, needs_screen: true, open_url: publishLink(d, proj.id, store), reason: store === "steam" ? "Steam asks for the creator's password and Steam Guard code on the Publish screen only" : "web publish runs on the Publish screen" });
    }
    let source = typeof b.source_path === "string" ? b.source_path : "";
    if (!source) {
      // reaproveita o pacote mais recente deste projeto (mesmo dono) se já existir
      const { data: prev } = await d.admin.from("game_publish_jobs").select("source_path, created_at").eq("user_id", user.id).eq("project_id", proj.id).order("created_at", { ascending: false }).limit(1);
      source = String(prev?.[0]?.source_path ?? "");
    }
    if (!source) return d.json(409, { error: "needs_package", detail: "build the package in the browser (buildGamePackage + upload_url) and send source_path, or open the Publish screen", open_url: publishLink(d, proj.id, store) });
    const r = await d.publish({
      op: "publish", provider: store, source_path: source, project_id: proj.id, title: clipTitle(b.title) || proj.title,
      ...(store === "itch" ? { target: b.target, channel: b.channel ?? "html5" } : {}),
      ...(b.app_kind === "app" ? { app_kind: "app" } : {}),
    });
    const out = await r.json().catch(() => ({}));
    return d.json(r.status, { ...out, queued: r.ok, store, project: proj.id, next: r.ok ? "job" : null });
  }

  if (op === "job") {
    if (!isUuid(b.job)) return d.json(400, { error: "job" });
    const r = await d.publish({ op: "job", job_id: String(b.job).toLowerCase() });
    return d.json(r.status, await r.json().catch(() => ({})));
  }

  // online_check
  if (!isUuid(b.project)) return d.json(400, { error: "project" });
  const r = await d.publish({ op: "online_check", project_id: String(b.project).toLowerCase() });
  return d.json(r.status, await r.json().catch(() => ({})));
}

function clipTitle(v: unknown): string { return typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120) : ""; }
