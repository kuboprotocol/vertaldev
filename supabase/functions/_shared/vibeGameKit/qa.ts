// Vertal Game Kit 3D · v3.6 Auto-QA vision check (creative-router tool "game_qa"). Ver docs/VERTAL-GAME-KIT.md (v3.6).
//
// The Vibe Code preview's self-test sends up to 12 small JPEG frames (one per chapter, taken by the engine's AI
// Director). Each frame goes to the Vertal Visão multimodal model (the same one Vertal Chat uses to read images) with
// a strict checklist; the answer comes back as short "[autoqa-vision] …" lines for "Fix errors". Free for the user
// (like reading an image in the chat), limited by a daily quota per user (qa_vision runs) and the admin kill switch.

export const QA_MAX_SHOTS = 12;
export const QA_PROMPT =
  "You are the QA tester of a 3D story game for children. Look at this single game frame and report ONLY clear visual " +
  "problems a player would notice: a character hidden behind a wall or object, a character floating above the ground or " +
  "sunk into it, a face cut off by the frame edge, the camera inside a wall (a big flat surface filling the view), an " +
  "empty frame during a conversation, a character's arm/limb in an unnatural pose (e.g. arm through the head), objects " +
  "intersecting people, text unreadable. Do not judge art style or story. Answer with JSON only: " +
  '{"ok":true} or {"ok":false,"problems":[{"what":"short description","who":"name or null","fix":"short data-level fix"}]} (max 3 problems).';

export interface QaShotIn { chapter: string; label?: string; image: string }
export interface QaProblem { chapter: string; what: string; who?: string | null; fix?: string }
export interface GameQaDeps {
  vision: (image: string, prompt: string) => Promise<{ text: string } | null>;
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
    const j = JSON.parse(m[0]) as { ok?: boolean; problems?: Array<{ what?: unknown; who?: unknown; fix?: unknown }> };
    if (j.ok === true || !Array.isArray(j.problems)) return [];
    return j.problems.slice(0, 3).filter((p) => typeof p?.what === "string" && p.what.trim()).map((p) => ({
      chapter, what: String(p.what).slice(0, 160), who: typeof p.who === "string" && p.who.trim() && p.who !== "null" ? p.who.slice(0, 40) : null, fix: typeof p.fix === "string" ? p.fix.slice(0, 200) : undefined,
    }));
  } catch { return []; }
}

export function problemText(p: QaProblem): string {
  return `[autoqa-vision] chapter "${p.chapter}": ${p.who ? `${p.who} — ` : ""}${p.what}.${p.fix ? ` Fix: ${p.fix}.` : ""}`;
}

/** Runs the vision check over the frames (3 at a time). Returns [status, body]. */
export async function handleGameQa(raw: unknown, deps: GameQaDeps): Promise<[number, Record<string, unknown>]> {
  if (deps.killed) return [503, { error: "feature_paused" }];
  const shots = parseShots(raw);
  if (!shots.length) return [400, { error: "no_shots" }];
  const q = await deps.take();
  if (!q.ok) return [429, { error: "daily_quota", feature: "qa_vision", limit: q.limit }];
  const problems: QaProblem[] = []; let checked = 0;
  for (let i = 0; i < shots.length; i += 3) {
    const part = await Promise.all(shots.slice(i, i + 3).map(async (s) => {
      const r = await deps.vision(s.image, QA_PROMPT).catch(() => null);
      if (r) checked++;
      return r ? parseVerdict(r.text, s.chapter) : [];
    }));
    for (const p of part) problems.push(...p);
  }
  return [200, { ok: true, checked, problems: problems.map((p) => ({ ...p, text: problemText(p) })) }];
}
