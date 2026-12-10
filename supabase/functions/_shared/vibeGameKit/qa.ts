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

export const QA_MAX_SHOTS = 12;
export const QA_AUTO_CONFIDENCE = 0.7;
export const QA_PROMPT =
  "You are the QA tester of a 3D story game for children. Look at this single game frame and report ONLY clear visual " +
  "problems a player would notice: a character hidden behind a wall or object, a character floating above the ground or " +
  "sunk into it, a face cut off by the frame edge, the camera inside a wall (a big flat surface filling the view), an " +
  "empty frame during a conversation, a character's arm/limb in an unnatural pose (e.g. arm through the head), objects " +
  "intersecting people, text unreadable. The frame is small (480x270) and low-poly by design: small distant people, soft " +
  "textures, simple shadows and feet touching the ground are fine, not problems. Do not judge art style or story. For each " +
  "problem say how sure you are (confidence 0..1) and how bad it is (severity \"high\" = a player clearly sees it is " +
  "broken, \"low\" = minor or unsure). Answer with JSON only: " +
  '{"ok":true} or {"ok":false,"problems":[{"what":"short description","who":"name or null","fix":"short data-level fix","confidence":0.0,"severity":"high"}]} (max 3 problems).';

export interface QaShotIn { chapter: string; label?: string; image: string }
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
    out.push({ chapter: String(o.chapter ?? "?").slice(0, 60), label: typeof o.label === "string" ? o.label.slice(0, 60) : undefined, image: o.image });
    if (out.length >= QA_MAX_SHOTS) break;
  }
  return out;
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
  const problems: QaProblem[] = []; let checked = 0;
  const models = { own: 0, fallback: 0, none: 0 }; const names = new Set<string>();
  const one = async (s: QaShotIn, warm: boolean) => {
    const r = await deps.vision(s.image, QA_PROMPT, { warm }).catch(() => null);
    if (!r) { models.none++; return []; }
    checked++; models[r.source === "fallback" ? "fallback" : "own"]++; if (r.model) names.add(r.model);
    return parseVerdict(r.text, s.chapter);
  };
  problems.push(...(await one(shots[0], true)));
  for (let i = 1; i < shots.length; i += 4) {
    const part = await Promise.all(shots.slice(i, i + 4).map((s) => one(s, false)));
    for (const p of part) problems.push(...p);
  }
  const list = dedupeProblems(problems).map((p) => ({ ...p, auto: isAutoFix(p), text: problemText(p) }));
  return [200, { ok: true, checked, models: { ...models, names: [...names] }, auto: list.filter((p) => p.auto).length, problems: list }];
}
