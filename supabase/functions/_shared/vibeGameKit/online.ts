// Vertal Game Kit 3D · online services for published games (v3.2, 2026-12-09), served by get-games ?vgk=1.
// Cloud save, achievement unlocks, one leaderboard and anonymous play stats (only after the player said yes — the
// engine never sends an event otherwise). No accounts: a random player key per device and a generated friendly name
// (no typed names, safe for kids). Tables vgk_* (migration 20261209170000_vgk_online.sql): RLS on, no policies →
// only this server code (service role) reads and writes them.
// Flag: VERTAL_VGK_ONLINE_ENABLED / VERTAL_VGK_ONLINE_USER_IDS — the project's OWNER must be on the list (empty =
// only Laércio). Off or not listed → 404, and the game simply plays offline.

export const VGK_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_RE = /^(Brave|Kind|Swift|Clever|Gentle|Bright|Lucky|Quiet|Happy|Bold|Calm|Sunny) (Fox|Owl|Otter|Panda|Robin|Turtle|Lynx|Koala|Heron|Toucan|Capybara|Hedgehog) [1-9][0-9]$/;
const ID_RE = /^[\w:.-]{1,64}$/;

export type VgkOp = "save_get" | "save_put" | "unlock" | "score" | "event";
export interface VgkRequest { project: string; player: string; op: VgkOp; data?: unknown; achievement?: string; score?: number; name?: string; kind?: "time" | "choices"; props?: Record<string, unknown>; ev?: string }

/** Validates a request body; returns the clean request or an error code. */
export function parseVgk(body: unknown): VgkRequest | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.project !== "string" || !VGK_UUID.test(b.project)) return { error: "bad_project" };
  if (typeof b.player !== "string" || !VGK_UUID.test(b.player)) return { error: "bad_player" };
  const op = b.op as VgkOp;
  const base = { project: b.project.toLowerCase(), player: b.player.toLowerCase(), op };
  switch (op) {
    case "save_get": return base;
    case "save_put": {
      if (b.data !== null && (typeof b.data !== "object" || Array.isArray(b.data))) return { error: "bad_data" };
      if (JSON.stringify(b.data ?? null).length > 32_000) return { error: "too_big" };
      return { ...base, data: b.data ?? null };
    }
    case "unlock": return typeof b.achievement === "string" && ID_RE.test(b.achievement) ? { ...base, achievement: b.achievement } : { error: "bad_achievement" };
    case "score": {
      const s = Number(b.score);
      if (!Number.isFinite(s) || s < 0 || s > 1_000_000) return { error: "bad_score" };
      if (typeof b.name !== "string" || !NAME_RE.test(b.name)) return { error: "bad_name" };
      return { ...base, score: Math.round(s), name: b.name, kind: b.kind === "time" ? "time" : "choices" };
    }
    case "event": {
      if (typeof b.name !== "string" || !ID_RE.test(b.name)) return { error: "bad_event" };
      const props: Record<string, string | number | boolean> = {};
      for (const [k, v] of Object.entries((b.props ?? {}) as Record<string, unknown>).slice(0, 12)) {
        if (!ID_RE.test(k)) continue;
        if (typeof v === "number" && Number.isFinite(v)) props[k] = v; else if (typeof v === "boolean") props[k] = v; else if (typeof v === "string") props[k] = v.slice(0, 64);
      }
      return { ...base, ev: b.name, props };
    }
    default: return { error: "bad_op" };
  }
}

/** Leaderboard order (the game's config.online.leaderboard.score): "time" → fewer minutes first; "choices" → more first. */
export function boardAscending(kind: string | null | undefined): boolean { return kind === "time"; }

// deno-lint-ignore no-explicit-any
type Db = any;
export interface VgkDeps {
  db: Db; ownerAllowed: (ownerId: string) => boolean;
  /** rollout 2026-12-10: daily write cap per published game (false = over the cap → 429). Optional (tests/old callers). */
  writeAllowed?: (projectId: string, ownerId: string) => Promise<boolean>;
}

/** Handles one request against the vgk_* tables. Returns [status, body]. */
export async function handleVgk(body: unknown, deps: VgkDeps): Promise<[number, Record<string, unknown>]> {
  const r = parseVgk(body);
  if ("error" in r) return [400, { error: r.error }];
  const { data: proj } = await deps.db.from("projects").select("user_id").eq("id", r.project).maybeSingle();
  if (!proj?.user_id || !deps.ownerAllowed(String(proj.user_id))) return [404, { error: "not_enabled" }];
  const key = { project_id: r.project, player_key: r.player };
  if (r.op !== "save_get" && deps.writeAllowed && !(await deps.writeAllowed(r.project, String(proj.user_id)))) return [429, { error: "daily_quota" }];
  switch (r.op) {
    case "save_get": {
      const { data } = await deps.db.from("vgk_saves").select("data,updated_at").match(key).maybeSingle();
      return [200, { data: data?.data ?? null, updated_at: data?.updated_at ?? null }];
    }
    case "save_put": {
      const { error } = await deps.db.from("vgk_saves").upsert({ ...key, data: r.data, updated_at: new Date().toISOString() }, { onConflict: "project_id,player_key" });
      return error ? [500, { error: "save_failed" }] : [200, { ok: true }];
    }
    case "unlock": {
      const { error } = await deps.db.from("vgk_unlocks").upsert({ ...key, achievement: r.achievement }, { onConflict: "project_id,player_key,achievement", ignoreDuplicates: true });
      return error ? [500, { error: "unlock_failed" }] : [200, { ok: true }];
    }
    case "score": {
      // one row per player (best score kept), then the top 10
      const asc = boardAscending(r.kind);
      const { data: cur } = await deps.db.from("vgk_scores").select("score").match(key).maybeSingle();
      const better = !cur || (asc ? r.score! < Number(cur.score) : r.score! > Number(cur.score));
      if (better) await deps.db.from("vgk_scores").upsert({ ...key, name: r.name, score: r.score, updated_at: new Date().toISOString() }, { onConflict: "project_id,player_key" });
      const { data: top } = await deps.db.from("vgk_scores").select("name,score").eq("project_id", r.project).order("score", { ascending: asc }).order("updated_at", { ascending: true }).limit(10);
      return [200, { top: (top ?? []).map((x: { name: string; score: number }) => ({ name: x.name, score: Number(x.score) })) }];
    }
    case "event": {
      // light flood guard: at most 300 events per player per day
      const since = new Date(Date.now() - 86_400_000).toISOString();
      const { count } = await deps.db.from("vgk_events").select("id", { count: "exact", head: true }).match(key).gte("created_at", since);
      if ((count ?? 0) >= 300) return [429, { error: "too_many" }];
      const { error } = await deps.db.from("vgk_events").insert({ ...key, name: r.ev, props: r.props ?? {} });
      return error ? [500, { error: "event_failed" }] : [200, { ok: true }];
    }
  }
  return [400, { error: "bad_op" }];
}

// ---------- v3.4 live check (Vertal Chat game_publish op "online_check") ----------
export interface VgkCheckResult { ok: boolean; unlock: boolean; save: boolean; load: boolean; score: boolean; status?: number; player: string }
/**
 * Calls the public endpoint like a published game would (fresh random player): unlock → save_put → save_get (round
 * trip) → score. The caller deletes the probe player's rows afterwards (vgkCheckCleanup) so the leaderboard stays clean.
 */
export async function vgkOnlineCheck(url: string, project: string, opts: { fetchImpl?: typeof fetch; achievement?: string; player?: string } = {}): Promise<VgkCheckResult> {
  const f = opts.fetchImpl ?? fetch;
  const player = opts.player ?? crypto.randomUUID();
  const out: VgkCheckResult = { ok: false, unlock: false, save: false, load: false, score: false, player };
  const post = async (body: Record<string, unknown>) => {
    const r = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project, player, ...body }) });
    out.status = r.status;
    return r.ok ? await r.json().catch(() => null) as Record<string, unknown> | null : null;
  };
  const mark = 1 + Math.floor(Math.random() * 90000);
  out.unlock = (await post({ op: "unlock", achievement: opts.achievement ?? "vgk-check" }))?.ok === true;
  if (out.status === 404) return out; // online off for this project/owner
  out.save = (await post({ op: "save_put", data: { chapter: "__vgk_check__", step: 0, flags: { check: mark } } }))?.ok === true;
  const back = await post({ op: "save_get" }) as { data?: { flags?: { check?: number } } } | null;
  out.load = back?.data?.flags?.check === mark;
  out.score = Array.isArray((await post({ op: "score", score: 1, kind: "time", name: "Calm Owl 42" }))?.top);
  out.ok = out.unlock && out.save && out.load && out.score;
  return out;
}
/** Deletes the probe player's rows (service role). */
export async function vgkCheckCleanup(db: { from: (t: string) => { delete: () => { eq: (k: string, v: string) => PromiseLike<unknown> } } }, player: string) {
  for (const t of ["vgk_unlocks", "vgk_saves", "vgk_scores", "vgk_events"]) { try { await db.from(t).delete().eq("player_key", player); } catch { /* best effort */ } }
}
