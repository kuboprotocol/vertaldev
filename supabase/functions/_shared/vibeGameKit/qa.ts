// Vertal Game Kit 3D · v3.6 Auto-QA vision check (creative-router tool "game_qa"). Ver docs/VERTAL-GAME-KIT.md (v3.6).
//
// The Vibe Code preview's self-test sends up to 12 small JPEG frames (one per chapter, taken by the engine's AI
// Director). Each frame goes to the Vertal Visão multimodal model (the same one Vertal Chat uses to read images) with
// a strict checklist; the answer comes back as short "[autoqa-vision] …" lines for "Fix errors". Free for the user
// (like reading an image in the chat), limited by a daily quota per user (qa_vision runs) and the admin kill switch.
//
// v3.6.1:
// - the in-house model (Vertal Omni, own GPU) answers; the paid reserve is OFF unless the admin opts in
//   (VERTAL_VGK_QA_PAID_FALLBACK=1), and then each frame it reads is counted in its own daily quota (qa_vision_paid).
//   The reply says which model answered each frame (models: { own, fallback, none }).
// - each problem carries confidence (0..1) + severity; only confident (>= 0.7) high-severity ones are auto=true
//   (→ "Fix errors"); the rest are listed but never fixed automatically.
// - the same finding in several chapters is reported once (chapters listed).
//
// v3.6.2 (generic, any kit game):
// - the prompt tells the model what is normal in kit games: the objective marker (a faint see-through golden light beam
//   with a small glowing diamond), the player seen from behind in third person, glows/haze/night.
// - each frame may carry the engine's scene facts (shot.context, from frameContext in the engine's director.ts): who
//   the player is and whether the camera sees their back, who speaks and how far, who is in the frame, where the beam
//   is. They go into that frame's prompt ("Scene facts … trust them").
// - findings that are the beam ("person in a transparent bubble", "glowing pillar") or the player seen from behind
//   ("player hidden", "face not visible") are dropped when the facts confirm it (counted in `filtered`); without facts
//   (older engine) a beam-like finding is kept but never auto.

export const QA_MAX_SHOTS = 12;
export const QA_AUTO_CONFIDENCE = 0.7;
export const QA_KIT_FACTS =
  "Things that are NORMAL in this game and never problems: (1) the objective marker: a tall, faint, see-through golden " +
  "light beam (column) rising from the ground, with a small glowing golden diamond floating in it about head height; a " +
  "person standing inside or behind that light is not floating, not in a bubble, not a ghost and not transparent. (2) The " +
  "player character is usually seen from behind (back of the head, face not visible) in the third-person view; that is " +
  "not hidden and not a cut face. (3) Lit windows, lamp glow, small glowing lights or fruit in trees, fireflies, haze/fog, " +
  "dark night frames and people far away in the background are art, not bugs.";
export const QA_PROMPT =
  "You are the QA tester of a 3D story game for children. Look at this single game frame and report ONLY clear visual " +
  "problems a player would notice: a character hidden behind a wall or object, a character floating above the ground or " +
  "sunk into it, a face cut off by the frame edge, the camera inside a wall (a big flat surface filling the view), an " +
  "empty frame during a conversation, a character's arm/limb in an unnatural pose (e.g. arm through the head), objects " +
  "intersecting people, text unreadable. The frame is small (480x270) and low-poly by design: small distant people, soft " +
  "textures, simple shadows and feet touching the ground are fine, not problems. Do not judge art style or story. " + QA_KIT_FACTS + " For each " +
  "problem say how sure you are (confidence 0..1) and how bad it is (severity \"high\" = a player clearly sees it is " +
  "broken, \"low\" = minor or unsure). Answer with JSON only: " +
  '{"ok":true} or {"ok":false,"problems":[{"what":"short description","who":"name or null","fix":"short data-level fix","confidence":0.0,"severity":"high"}]} (max 3 problems).';

/** v3.6.2: the engine's facts about one frame (see QaContext in templates/vibe-game-3d/src/engine/director.ts). */
export interface QaPersonCtx { name: string; role: string; m?: number; where?: string; pose?: string; fromBehind?: boolean; view?: "partly" | "blocked" }
export interface QaContextIn {
  player?: { name: string; inFrame?: boolean; fromBehind?: boolean; m?: number } | null;
  speaker?: { name: string; m?: number; inFrame?: boolean } | null;
  narrator?: boolean;
  people?: QaPersonCtx[];
  objective?: { inFrame?: boolean; where?: string; on?: string | null } | null;
  time?: string;
  shot?: string;
  /** v3.8.1: people the engine measured inside a solid prop in this frame ([] = measured, nobody). */
  clipping?: { who: string; prop: string }[];
  /** v3.8.1: the engine measured each person's line of sight (view absent = clear). */
  sight?: boolean;
}
export interface QaShotIn { chapter: string; label?: string; image: string; context?: QaContextIn }
export interface QaProblem { chapter: string; what: string; who?: string | null; fix?: string; confidence?: number; severity?: "high" | "low"; chapters?: string[] }
export type QaSource = "own" | "fallback";
export interface GameQaDeps {
  /** source = which model answered ("own" = Vertal Omni in-house, "fallback" = paid reserve); model = its name. */
  vision: (image: string, prompt: string, opts?: { warm?: boolean }) => Promise<{ text: string; source?: QaSource; model?: string } | null>;
  /** reserves one daily run; false = over the quota */
  take: () => Promise<{ ok: boolean; limit: number }>;
  killed: boolean;
}

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_IMAGE_CHARS = 400_000; // ~300 KB per frame

export function parseShots(raw: unknown): QaShotIn[] {
  const list = Array.isArray((raw as { shots?: unknown })?.shots) ? (raw as { shots: unknown[] }).shots : [];
  const out: QaShotIn[] = [];
  for (const s of list) {
    const o = s as Record<string, unknown>;
    if (typeof o?.image !== "string" || o.image.length > MAX_IMAGE_CHARS || !DATA_URL.test(o.image)) continue;
    const context = parseContext(o.context);
    out.push({ chapter: String(o.chapter ?? "?").slice(0, 60), label: typeof o.label === "string" ? o.label.slice(0, 60) : undefined, image: o.image, ...(context ? { context } : {}) });
    if (out.length >= QA_MAX_SHOTS) break;
  }
  return out;
}

const str = (v: unknown, n = 40) => (typeof v === "string" && v.trim() ? v.replace(/[\u0000-\u001f"`]/g, " ").trim().slice(0, n) : undefined);
const num = (v: unknown) => { const x = Number(v); return v !== null && v !== undefined && Number.isFinite(x) ? Math.round(Math.max(0, Math.min(999, x)) * 10) / 10 : undefined; };
const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
const side = (v: unknown) => (v === "left" || v === "center" || v === "right" ? v : undefined);

/** v3.6.2: keeps only known, short fields of the engine's scene facts (never trusted as free text). */
export function parseContext(raw: unknown): QaContextIn | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>; const c: QaContextIn = {};
  const pl = o.player as Record<string, unknown> | null | undefined;
  if (pl && str(pl.name)) c.player = { name: str(pl.name)!, inFrame: bool(pl.inFrame), fromBehind: bool(pl.fromBehind), m: num(pl.m) };
  const sp = o.speaker as Record<string, unknown> | null | undefined;
  if (sp && str(sp.name)) c.speaker = { name: str(sp.name)!, m: num(sp.m), inFrame: bool(sp.inFrame) };
  if (o.narrator === true) c.narrator = true;
  if (Array.isArray(o.people)) {
    c.people = o.people.slice(0, 8).map((x) => x as Record<string, unknown>).filter((x) => x && str(x.name)).map((x) => {
      const role = x.role === "player" || x.role === "speaker" || x.role === "listener" ? x.role : "bystander";
      return { name: str(x.name)!, role, m: num(x.m), where: side(x.where), pose: str(x.pose, 12), fromBehind: bool(x.fromBehind), view: x.view === "partly" || x.view === "blocked" ? x.view : undefined };
    });
  }
  const ob = o.objective as Record<string, unknown> | null | undefined;
  if (ob && typeof ob === "object") c.objective = { inFrame: ob.inFrame === true, where: side(ob.where), on: str(ob.on) ?? null };
  if (str(o.time, 12)) c.time = str(o.time, 12);
  if (str(o.shot, 24)) c.shot = str(o.shot, 24);
  // v3.8.1: collision facts (who stands inside which prop; whether each person's line of sight was measured)
  if (Array.isArray(o.clipping)) c.clipping = o.clipping.slice(0, 6).map((x) => x as Record<string, unknown>).filter((x) => x && str(x.name ?? x.who)).map((x) => ({ who: str(x.who ?? x.name)!, prop: str(x.prop, 40) ?? "a prop" }));
  if (o.sight === true) c.sight = true;
  return Object.keys(c).length ? c : undefined;
}

/** v3.6.2: the frame's prompt = base checklist + the engine's scene facts for this frame (when it sent them). */
export function framePrompt(ctx?: QaContextIn): string {
  if (!ctx) return QA_PROMPT;
  const f: string[] = [];
  const m = (x?: number) => (typeof x === "number" ? `${x} m from the camera` : "");
  if (ctx.player) f.push(`The player character is ${ctx.player.name}${ctx.player.inFrame === false ? " (not in this frame)" : ctx.player.fromBehind ? ", seen from behind (back of the head toward the camera; normal, not hidden)" : ""}${ctx.player.inFrame !== false && ctx.player.m !== undefined ? `, ${m(ctx.player.m)}` : ""}.`);
  if (ctx.narrator) f.push("The narrator is speaking (no person talks in this frame).");
  else if (ctx.speaker) f.push(`${ctx.speaker.name} is speaking${ctx.speaker.m !== undefined ? `, ${m(ctx.speaker.m)}` : ""}${ctx.speaker.inFrame === false ? " (off screen: a voice from out of the frame is fine)" : ""}.`);
  else if (ctx.shot === "chapter start") f.push("This is the opening view of a chapter while exploring (nobody is talking).");
  const ppl = (ctx.people ?? []).map((p) => `${p.name} (${p.role}${p.where ? `, ${p.where}` : ""}${p.m !== undefined ? `, ${p.m} m` : ""}${p.pose ? `, ${p.pose}` : ""}${p.fromBehind ? ", seen from behind" : ""}${p.view === "blocked" ? ", behind something" : p.view === "partly" ? ", partly behind something" : ctx.sight ? ", clear view" : ""})`);
  if (ppl.length) f.push(`People in the frame: ${ppl.join("; ")}.`);
  if (ctx.objective?.inFrame) f.push(`The objective marker (faint golden light beam with a glowing diamond) is in the frame${ctx.objective.where ? ` at the ${ctx.objective.where}` : ""}${ctx.objective.on ? `, on ${ctx.objective.on}: ${ctx.objective.on} standing inside the light is normal` : ""}.`);
  if (ctx.time) f.push(`Time of day: ${ctx.time}.`);
  // v3.8.1: the engine measures people against every solid (trees, bushes, houses, walls, fences, stalls, rocks)
  if (ctx.clipping?.length) f.push(`The engine measured someone INSIDE a solid prop in this frame: ${ctx.clipping.map((c) => `${c.who} inside ${c.prop}`).join("; ")}. Report it as a problem (high).`);
  else if (ctx.clipping) f.push("The engine measured collisions: nobody in this frame stands inside a tree, bush, house, wall, fence or other solid prop; a person in front of or beside a tree or wall is depth, not a person passing through it.");
  return `${QA_PROMPT}\nScene facts from the game engine for THIS frame (trust them; report a person as hidden or missing only if these facts say they should be visible): ${f.join(" ")}`;
}

const BEAM_WORDS = /\b(bubble|beam|pillar|column|cylinder|halo|aura|ghost|ghostly|transparent|translucent|see[- ]through|spotlight|shaft of light|light shaft|glow(ing)? (light|column|cone|cylinder|tube)|diamond|crystal|gem|hologram|force ?field|cone of light)\b/i;
const BEHIND_WORDS = /\b(hidden|obscured|from behind|back (is )?(turned|to the camera|facing)|facing away|turned away|face (is )?(not visible|hidden|cut|obscured|not shown)|can(no|')?t see (his|her|their|the) face|only (the )?back)\b/i;
const PROP_WORDS = /\b(tree|trees|trunk|bush|bushes|hedge|wall|walls|house|building|fence|stall|rock|post|pole|lamp|bench|table)\b/i;
const CLIP_WORDS = /\b(inside|through|intersect(s|ing)?|clip(s|ping)?|merg(ed|ing) (with|into)|embedded|stuck in|half in|passing through|walks? through|overlap(s|ping)?)\b/i;
const MISSING_WORDS = /\b(missing|absent|not (visible|shown|present|in (the )?(frame|shot|view|scene|picture))|out of (the )?(frame|shot)|cannot be seen|can't be seen|nowhere to be seen)\b/i;
const BEHIND_PROP = /\b(hidden|obscured|blocked|covered|occluded|partially behind|partly behind|behind (a|the) )/i;
const sameName = (a?: string | null, b?: string | null) => { const x = (a ?? "").toLowerCase().trim(), y = (b ?? "").toLowerCase().trim(); if (!x || !y) return false; return x === y || x.includes(y) || y.includes(x) || x.split(/\s+/)[0] === y.split(/\s+/)[0]; };
/**
 * v3.6.2: drops findings the engine's facts explain: the objective light beam read as a bubble/ghost, and the player
 * seen from behind read as hidden. "keep" = real finding; "drop" = explained; "low" = beam-like but no facts (not auto).
 */
export function knownFalsePositive(p: QaProblem, ctx?: QaContextIn): "keep" | "drop" | "low" {
  const text = `${p.what} ${p.who ?? ""}`;
  // v3.8.1: "inside / through / behind a tree (wall, bush…)" is checked against the engine's measurements: nobody clips
  // and that person's line of sight is clear → it is depth in a small frame, not a bug
  if (ctx && PROP_WORDS.test(p.what) && !/\b(camera|lens|view|screen|frame)\b/i.test(p.what) && (CLIP_WORDS.test(p.what) || BEHIND_PROP.test(p.what))) {
    const clipped = (ctx.clipping ?? []).some((c) => sameName(c.who, p.who));
    if (clipped) return "keep";
    const person = (ctx.people ?? []).find((x) => sameName(x.name, p.who));
    if (CLIP_WORDS.test(p.what) && !BEHIND_PROP.test(p.what) && ctx.clipping !== undefined) return "drop"; // measured: nobody inside a prop
    if (BEHIND_PROP.test(p.what) && ctx.sight && person && !person.view) return "drop"; // measured: clear line of sight to face + chest
  }
  // v4.1 (VIBE_GAME_KIT fase 10): "X is missing from / not in the frame" against the engine's own list of who is in this
  // frame. In frame with a clear or partial view → the model missed them (drop). Not in frame and neither the speaker nor
  // the player → a bystander off screen is not a bug (low). The speaker really missing stays a problem.
  if (ctx?.people && p.who && MISSING_WORDS.test(p.what)) {
    const person = ctx.people.find((x) => sameName(x.name, p.who));
    if (person && person.view !== "blocked") return "drop";
    const key = sameName(ctx.speaker?.name, p.who) || sameName(ctx.player?.name, p.who);
    if (!person && !key) return "low";
  }
  if (BEAM_WORDS.test(text)) {
    if (ctx?.objective?.inFrame) return "drop";
    if (!ctx) return "low";
  }
  const pl = ctx?.player;
  if (pl && pl.fromBehind && BEHIND_WORDS.test(p.what)) {
    const who = (p.who ?? "").toLowerCase(), name = pl.name.toLowerCase();
    const first = name.split(/\s+/)[0];
    if (!p.who || /player|main character|protagonist|hero|boy|girl|child|kid/.test(who) || who.includes(first) || name.includes(who)) return "drop";
  }
  return "keep";
}

/** Reads the model's JSON (tolerates code fences / extra text). */
export function parseVerdict(text: string, chapter: string): QaProblem[] {
  const m = /\{[\s\S]*\}/.exec(String(text ?? ""));
  if (!m) return [];
  try {
    const j = JSON.parse(m[0]) as { ok?: boolean; problems?: Array<{ what?: unknown; who?: unknown; fix?: unknown; confidence?: unknown; severity?: unknown }> };
    if (j.ok === true || !Array.isArray(j.problems)) return [];
    return j.problems.slice(0, 3).filter((p) => typeof p?.what === "string" && p.what.trim()).map((p) => {
      const out: QaProblem = {
        chapter, what: String(p.what).slice(0, 160), who: typeof p.who === "string" && p.who.trim() && p.who !== "null" ? p.who.slice(0, 40) : null, fix: typeof p.fix === "string" ? p.fix.slice(0, 200) : undefined,
      };
      const c = Number(p.confidence);
      if (p.confidence !== undefined && Number.isFinite(c)) out.confidence = Math.max(0, Math.min(1, c > 1 ? c / 100 : c));
      if (p.severity === "high" || p.severity === "low") out.severity = p.severity;
      return out;
    });
  } catch { return []; }
}

export function problemText(p: QaProblem): string {
  const where = p.chapters && p.chapters.length > 1 ? `chapters ${p.chapters.map((c) => `"${c}"`).join(", ")}` : `chapter "${p.chapter}"`;
  return `[autoqa-vision] ${where}: ${p.who ? `${p.who} — ` : ""}${p.what}.${p.fix ? ` Fix: ${p.fix}.` : ""}`;
}

/** Goes to "Fix errors" by itself only when the model is sure and it is clearly broken (no answer on either = not auto). */
export function isAutoFix(p: QaProblem): boolean {
  return (p.confidence ?? 0) >= QA_AUTO_CONFIDENCE && p.severity !== "low";
}

/** Same finding in several chapters → one entry (chapters listed). Key = normalized words of what + who. */
export function dedupeProblems(list: QaProblem[]): QaProblem[] {
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z ]+/g, " ").split(/\s+/)
    .filter((w) => w.length > 3 && !/^(the|with|into|from|character|characters|player)$/.test(w)).map((w) => w.replace(/(ing|ed|s)$/, "")).sort().join(" ");
  const seen = new Map<string, QaProblem>(); const out: QaProblem[] = [];
  for (const p of list) {
    const k = `${norm(p.what)}|${(p.who ?? "").toLowerCase()}`; const had = seen.get(k);
    if (had) {
      const chs = had.chapters ?? [had.chapter]; if (!chs.includes(p.chapter)) chs.push(p.chapter); had.chapters = chs;
      if ((p.confidence ?? 0) > (had.confidence ?? 0)) had.confidence = p.confidence;
      if (p.severity === "high") had.severity = "high";
      continue;
    }
    const c = { ...p }; seen.set(k, c); out.push(c);
  }
  return out;
}

/** Runs the vision check over the frames (first one alone to wake the own GPU, then 4 at a time). Returns [status, body]. */
export async function handleGameQa(raw: unknown, deps: GameQaDeps): Promise<[number, Record<string, unknown>]> {
  if (deps.killed) return [503, { error: "feature_paused" }];
  const shots = parseShots(raw);
  if (!shots.length) return [400, { error: "no_shots" }];
  const q = await deps.take();
  if (!q.ok) return [429, { error: "daily_quota", feature: "qa_vision", limit: q.limit }];
  const problems: QaProblem[] = []; let checked = 0, filtered = 0;
  const models = { own: 0, fallback: 0, none: 0 }; const names = new Set<string>();
  const one = async (s: QaShotIn, warm: boolean) => {
    const r = await deps.vision(s.image, framePrompt(s.context), { warm }).catch(() => null);
    if (!r) { models.none++; return []; }
    checked++; models[r.source === "fallback" ? "fallback" : "own"]++; if (r.model) names.add(r.model);
    const out: QaProblem[] = [];
    for (const p of parseVerdict(r.text, s.chapter)) {
      const k = knownFalsePositive(p, s.context);
      if (k === "drop") { filtered++; continue; }
      out.push(k === "low" ? { ...p, severity: "low" } : p);
    }
    return out;
  };
  problems.push(...(await one(shots[0], true)));
  for (let i = 1; i < shots.length; i += 4) {
    const part = await Promise.all(shots.slice(i, i + 4).map((s) => one(s, false)));
    for (const p of part) problems.push(...p);
  }
  const list = dedupeProblems(problems).map((p) => ({ ...p, auto: isAutoFix(p), text: problemText(p) }));
  return [200, { ok: true, checked, models: { ...models, names: [...names] }, auto: list.filter((p) => p.auto).length, filtered, problems: list }];
}
