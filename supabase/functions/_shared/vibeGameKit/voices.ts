// Vertal Game Kit 3D · Asset Studio · voiced dialogue (VIBE_GAME_VOICES, 2026-12-09).
//
// After the agent writes the game, Vertal reads every spoken line ({ who, text } in src/game/**) without running it,
// casts a Vertal preset voice per character (female/male × the game's language: en / pt / es) and records the lines
// with the Vertal voice engine (creative-music voice_chat_* actions, as the user → normal credits: 1 credit per
// 1,500 characters, the chat-voice price). Lines are grouped in "replies" of up to 60 lines / ~8,800 characters, so
// a whole game costs about its character count / 1,500. Recordings are copied to the public bucket and written to
// src/game/assets.ts → assets.voices[lineKey(who, text)]; the engine plays them under the subtitles.
// Lines already recorded are kept; a run records at most `max` lines (the next run continues).
// Flag: VERTAL_VIBE_GAME_VOICES_ENABLED / _USER_IDS (default only Laércio). Off = nothing changes.

export type VoiceLang = "en" | "pt" | "es";
export type VoiceGender = "female" | "male";
export interface VoiceLine { key: string; who: string; text: string }
export interface CastCharacter { id: string; name: string; role?: string; voice?: VoiceGender; look?: string; voicePreset?: string }
export interface VoiceJob extends VoiceLine { voice: string }
export interface VoiceReply { lines: VoiceJob[]; totalChars: number }

export const VOICE_MAX_REPLY_LINES = 60;
export const VOICE_MAX_REPLY_CHARS = 8_800;
export const VOICE_MAX_LINE_CHARS = 1_200;
export const VOICE_PRESETS: Record<VoiceLang, Record<VoiceGender, string>> = {
  en: { female: "en-female", male: "en-male" },
  pt: { female: "pt-br-feminina", male: "pt-br-masculina" },
  es: { female: "es-femenina", male: "es-masculina" },
};

const norm = (t: string) => t.replace(/\s+/g, " ").trim();

/** Same key as the engine's lineKey() (templates/vibe-game-3d/src/engine/util.ts): FNV-1a 32-bit of "who|text", base 36. */
export function lineKey(who: string, text: string): string {
  const s = `${who}|${norm(text)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

/** Source string literal → its value ("..." / '...' / `...` without ${}). null when it is not a plain literal. */
function literal(q: string, body: string): string | null {
  if (q === "`" && body.includes("${")) return null;
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== "\\") { out += c; continue; }
    const n = body[++i];
    if (n === "n") out += "\n"; else if (n === "t") out += "\t"; else if (n === "r") out += "";
    else if (n === "u") { const hex = body.slice(i + 1, i + 5); if (/^[0-9a-f]{4}$/i.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 4; } else out += "u"; }
    else if (n === "x") { const hex = body.slice(i + 1, i + 3); if (/^[0-9a-f]{2}$/i.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 2; } else out += "x"; }
    else if (n !== undefined) out += n;
  }
  return out;
}

const LINE_RE = /\{\s*who\s*:\s*(["'`])([\w-]+)\1\s*,\s*text\s*:\s*(["'`])((?:\\.|(?!\3)[^\\])*)\3/g;

/** Every spoken line in the game files (dialogue lines and lines inside choices), de-duplicated by key. */
export function readVoiceLines(files: string[]): VoiceLine[] {
  const seen = new Set<string>(); const out: VoiceLine[] = [];
  for (const src of files) {
    for (const m of src.matchAll(LINE_RE)) {
      const text = literal(m[3], m[4]);
      if (!text || norm(text).length < 2) continue;
      const key = lineKey(m[2], text);
      if (seen.has(key)) continue;
      seen.add(key); out.push({ key, who: m[2], text: norm(text) });
    }
  }
  return out;
}

const WORDS: Record<VoiceLang, RegExp> = {
  en: /\b(the|and|you|is|are|what|with|this|that|was|his|her|not)\b/gi,
  pt: /\b(que|não|você|está|com|uma|isso|ele|ela|para|mas|também|vó|avó)\b/gi,
  es: /\b(que|el|los|las|está|usted|pero|con|una|esto|él|ella|también|abuela)\b/gi,
};
/** Language the lines are written in (en / pt / es; English when unsure). */
export function detectVoiceLang(lines: Array<{ text: string }>): VoiceLang {
  const sample = lines.slice(0, 120).map((l) => l.text).join(" ");
  const score = (l: VoiceLang) => (sample.match(WORDS[l]) ?? []).length;
  const en = score("en"), pt = score("pt"), es = score("es");
  if (pt > en && pt >= es) return "pt";
  if (es > en && es > pt) return "es";
  return "en";
}

const FEMALE = /\b(she|her|girl|grandma|granny|grandmother|mother|mom|mum|mommy|aunt|auntie|woman|lady|queen|princess|daughter|sister|witch|avó|vó|vovó|mãe|mamãe|menina|garota|tia|mulher|senhora|dona|rainha|princesa|filha|irmã|abuela|madre|mamá|niña|chica|señora|reina|hija|hermana)\b/i;
const MALE = /\b(he|his|him|boy|grandpa|granddad|grandfather|father|dad|daddy|uncle|man|king|prince|son|brother|baker|old man|avô|vô|vovô|pai|papai|menino|garoto|tio|homem|senhor|seu|rei|príncipe|filho|irmão|abuelo|padre|papá|niño|chico|señor|rey|hijo|hermano)\b/i;

/** "female" | "male" for a character: explicit `voice`, else role/name words, else the look (dress/beard), else male. */
export function guessGender(c: CastCharacter): VoiceGender {
  if (c.voice === "female" || c.voice === "male") return c.voice;
  const words = `${c.name} ${c.role ?? ""}`;
  const f = FEMALE.test(words), m = MALE.test(words);
  if (f && !m) return "female";
  if (m && !f) return "male";
  const look = c.look ?? "";
  if (/\b(dress|skirt|bun)\b/i.test(look)) return "female";
  return "male";
}

/**
 * v3.5 character voices per language: kids, elders and a narrator, so a cast does not share one voice
 * (chatVoice.ts GAME_VOICE_PRESETS; Spanish falls back to the two adult presets).
 */
export const GAME_CAST_PRESETS: Record<VoiceLang, { boys: string[]; girls: string[]; elderMale: string; elderFemale: string; narrator: string }> = {
  en: { boys: ["en-boy", "en-boy-bold", "en-boy-small"], girls: ["en-girl"], elderMale: "en-elder-male", elderFemale: "en-elder-female", narrator: "en-narrator" },
  pt: { boys: ["pt-br-menino"], girls: ["pt-br-menina"], elderMale: "pt-br-idoso", elderFemale: "pt-br-idosa", narrator: "pt-br-feminina" },
  es: { boys: ["es-masculina"], girls: ["es-femenina"], elderMale: "es-masculina", elderFemale: "es-femenina", narrator: "es-femenina" },
};
const ELDER = /\b(old|elder|elderly|grandma|granny|grandmother|grandpa|granddad|grandfather|aged|idos[oa]|velh[oa]|av[óô]|vov[óô]|anci[aã]n[oa]|abuel[oa])\b/i;
/** Child or elder from the cast line: look height (kids < 1.55 m), "child"/"kid"/age words, hunch/cane, elder words. */
export function castAge(c: CastCharacter): "child" | "elder" | "adult" {
  const look = c.look ?? ""; const words = `${c.name} ${c.role ?? ""} ${look}`;
  const h = Number(look.match(/height\D{0,4}(\d(?:\.\d+)?)/i)?.[1] ?? NaN);
  if ((h > 0 && h < 1.55) || /\b(child|kid|boy|girl|menin[oa]|crian[çc]a|ni[ñn][oa]|\d{1,2}[- ]?(years?|anos|años)[- ]old)\b/i.test(words) || /\b([5-9]|1[0-3])\s*(years? old|anos|años)\b/i.test(words)) return "child";
  if (ELDER.test(words) || /\bhunch\b|\bcane\b/i.test(look)) return "elder";
  return "adult";
}

/**
 * Character id → preset voice id (v3.5 casting). An explicit `voicePreset` wins; otherwise children get the kid voices
 * (boys rotate through the boy voices so friends sound different), elders the elder voices, the narrator its own voice,
 * and two adults of the same gender share the adult preset only when there is no other choice.
 */
export function castVoices(chars: CastCharacter[], lang: VoiceLang): Record<string, string> {
  const p = VOICE_PRESETS[lang], g = GAME_CAST_PRESETS[lang];
  const cast: Record<string, string> = { narrator: g.narrator };
  let boy = 0, girl = 0;
  for (const c of chars) {
    if (c.voicePreset) { cast[c.id] = c.voicePreset; continue; }
    const sex = c.voice ?? guessGender(c), age = castAge(c);
    if (age === "child") cast[c.id] = sex === "female" ? g.girls[girl++ % g.girls.length] : g.boys[boy++ % g.boys.length];
    else if (age === "elder") cast[c.id] = sex === "female" ? g.elderFemale : g.elderMale;
    else cast[c.id] = p[sex];
  }
  return cast;
}

/** Lines still without a recording, grouped in paid replies (≤ 60 lines, ≤ 8,800 chars each), at most `max` lines. */
export function planVoiceReplies(lines: VoiceLine[], have: Record<string, string> | undefined, cast: Record<string, string>, fallback: string, max = 120): VoiceReply[] {
  const todo = lines.filter((l) => !have?.[l.key] && l.text.length <= VOICE_MAX_LINE_CHARS).slice(0, Math.max(0, max));
  const replies: VoiceReply[] = [];
  let cur: VoiceReply = { lines: [], totalChars: 0 };
  for (const l of todo) {
    if (cur.lines.length >= VOICE_MAX_REPLY_LINES || cur.totalChars + l.text.length > VOICE_MAX_REPLY_CHARS) { replies.push(cur); cur = { lines: [], totalChars: 0 }; }
    cur.lines.push({ ...l, voice: cast[l.who] ?? (l.who === "player" ? cast.player ?? fallback : fallback) });
    cur.totalChars += l.text.length;
  }
  if (cur.lines.length) replies.push(cur);
  return replies;
}

/** Credits a plan costs at the chat-voice price (1 per 1,500 characters per reply, at least 1). */
export function voicePlanCost(replies: VoiceReply[], costPerCharge = 1, charsPerCharge = 1500): number {
  return replies.reduce((n, r) => n + Math.max(1, Math.ceil(r.totalChars / charsPerCharge)) * costPerCharge, 0);
}

export interface VoiceDeps {
  /** creative-music voice_chat_speak → { status, job_id?, code? } */
  speak: (body: Record<string, unknown>) => Promise<{ status: number; job_id?: string; code?: string }>;
  /** creative-music voice_chat_status → audio_url when ready, failed when the engine gave up. */
  status: (jobId: string) => Promise<{ audio_url?: string | null; failed?: boolean }>;
  /** Copies a finished recording to a public URL (null = keep trying another time). */
  host: (url: string, key: string) => Promise<string | null>;
  uuid?: () => string;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Stop starting new work after this time (ms epoch); lines not finished are left for the next run. */
  deadline?: number;
  /** v3.9: wait between status rounds (default 2 s; app narration uses 0.8 s). */
  pollMs?: number;
  /** v3.9: chunks after chunk 0 of a reply are submitted this many at a time (default 1 = in order). */
  submitConcurrency?: number;
}

/**
 * Records the replies: chunk 0 of each reply pays the whole reply, the next lines ride on it (same reply_key).
 * Each line is polled until its audio is ready, then hosted. Stops at the first refusal (no credits, flag off).
 */
export async function generateVoices(replies: VoiceReply[], deps: VoiceDeps): Promise<{ voices: Record<string, string>; made: string[]; failed: string[]; stopped?: string }> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const uuid = deps.uuid ?? (() => crypto.randomUUID());
  const voices: Record<string, string> = {}; const made: string[] = []; const failed: string[] = [];
  let stopped: string | undefined;
  const pollMs = Math.max(250, deps.pollMs ?? 2_000);
  const maxRounds = Math.ceil(180_000 / pollMs);
  const conc = Math.max(1, Math.min(8, deps.submitConcurrency ?? 1));
  for (const reply of replies) {
    if (stopped || (deps.deadline && now() > deps.deadline)) break;
    const replyKey = uuid();
    const jobs: Array<{ line: VoiceJob; job: string }> = [];
    const speakOne = (i: number) => {
      const line = reply.lines[i];
      return deps.speak({ action: "voice_chat_speak", text: line.text, reply_key: replyKey, chunk_index: i, total_chars: reply.totalChars, voice: `preset:${line.voice}` })
        .catch(() => ({ status: 0 } as { status: number; job_id?: string; code?: string }));
    };
    const take = (i: number, r: { status: number; job_id?: string; code?: string }): "stop" | "fail" | "ok" => {
      const line = reply.lines[i];
      if (r.status === 402 || r.status === 403 || r.status === 429 || r.status === 503) { stopped = r.code ?? String(r.status); return "stop"; }
      if (r.status !== 200 || !r.job_id) { failed.push(line.key); return "fail"; }
      jobs.push({ line, job: r.job_id }); return "ok";
    };
    // chunk 0 pays the whole reply; it must exist before the others ride on it
    if (reply.lines.length && take(0, await speakOne(0)) === "ok") {
      for (let i = 1; i < reply.lines.length && !stopped; i += conc) {
        if (deps.deadline && now() > deps.deadline) break;
        const idx = Array.from({ length: Math.min(conc, reply.lines.length - i) }, (_, k) => i + k);
        const rs = await Promise.all(idx.map(speakOne));
        rs.forEach((r, k) => { if (!stopped) take(idx[k], r); });
      }
    }
    // poll this reply's jobs (the engine renders them in order); v3.9: one round asks every open job at once
    const open = [...jobs];
    for (let round = 0; open.length && round < maxRounds; round++) {
      const ss = await Promise.all(open.map((o) => deps.status(o.job).catch(() => ({} as { audio_url?: string | null; failed?: boolean }))));
      const done = new Set<number>();
      await Promise.all(ss.map(async (s, k) => {
        const { line } = open[k];
        if (s.failed) { failed.push(line.key); done.add(k); return; }
        if (s.audio_url) {
          const url = await deps.host(s.audio_url, line.key).catch(() => null);
          if (url) { voices[line.key] = url; made.push(line.key); } else failed.push(line.key);
          done.add(k);
        }
      }));
      for (let k = open.length - 1; k >= 0; k--) if (done.has(k)) open.splice(k, 1);
      if (open.length) await sleep(pollMs);
      if (deps.deadline && now() > deps.deadline + 120_000) break;
    }
    for (const o of open) failed.push(o.line.key);
  }
  return { voices, made, failed, stopped };
}

// ---------- v3.6 dubbed voice tracks (src/game/dubs.ts) ----------
export const GAME_DUBS_PATH = "src/game/dubs.ts";
export interface DubSpec { lang: string; label?: string; lines: Record<string, string>; /** v3.9: the story's other words (titles, objectives, choices, labels…) keyed by the original text */ ui?: Record<string, string> }
const PAIR_RE = /(["'`])((?:\\.|(?!\1)[^\\])*)\1\s*:\s*(["'`])((?:\\.|(?!\3)[^\\])*)\3/g;
function balanced(src: string, i: number): string {
  let d = 0;
  for (let k = i; k < src.length; k++) { const c = src[k]; if (c === "{") d++; else if (c === "}" && --d === 0) return src.slice(i, k + 1); }
  return src.slice(i);
}
/** Reads `export const dubs = { "pt-BR": { label, lines: { "<original line>": "<translation>" } } }` without running it. */
export function readDubs(src: string | null | undefined): DubSpec[] {
  if (!src) return [];
  const out: DubSpec[] = [];
  for (const m of src.matchAll(/["']?([a-z]{2}(?:-[A-Z]{2})?)["']?\s*:\s*\{/g)) {
    const blk = balanced(src, (m.index ?? 0) + m[0].length - 1);
    const li = /lines\s*:\s*\{/.exec(blk); if (!li) continue;
    const lines: Record<string, string> = {};
    for (const p of balanced(blk, li.index + li[0].length - 1).matchAll(PAIR_RE)) {
      const a = literal(p[1], p[2]), b = literal(p[3], p[4]);
      if (a && b && a.trim() && b.trim()) lines[norm(a)] = norm(b);
    }
    const label = /label\s*:\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/.exec(blk.slice(0, li.index));
    // v3.9: optional `ui: { "<original>": "<translation>" }` (story text outside the spoken lines)
    const ui: Record<string, string> = {};
    const ub = /\bui\s*:\s*\{/.exec(blk);
    if (ub) for (const p of balanced(blk, ub.index + ub[0].length - 1).matchAll(PAIR_RE)) { const a = literal(p[1], p[2]), b = literal(p[3], p[4]); if (a && b && a.trim() && b.trim()) ui[norm(a)] = norm(b); }
    if (Object.keys(lines).length) out.push({ lang: m[1], label: label ? literal(label[1], label[2]) ?? undefined : undefined, lines, ...(Object.keys(ui).length ? { ui } : {}) });
  }
  return out;
}
/** The voice-language of a dub code ("pt-BR" → pt). */
export function dubVoiceLang(code: string): VoiceLang | null { const b = code.toLowerCase().split("-")[0]; return b === "pt" || b === "en" || b === "es" ? b : null; }
