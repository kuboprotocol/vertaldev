// Vertal Karpathy Rules: a short coding-behaviour guide for the code agents (Vibe Code and Vertal Chat).
//
// Source: "Karpathy-Inspired Claude Code Guidelines" by forrestchang
// (https://github.com/forrestchang/andrej-karpathy-skills, now served from
// github.com/multica-ai/andrej-karpathy-skills; MIT per its README; reference commit 2c60614), derived from
// Andrej Karpathy's observations on LLM coding pitfalls. Condensed and adapted here (not copied verbatim)
// to the Vibe Code JSON protocol; plus one Vertal rule: a bug fix comes with a regression test.
// Credit in THIRD_PARTY_NOTICES.md and docs/VERTAL-KARPATHY-RULES.md.
//
// PURE module (no Deno, no DOM, no network, no database). Purely ADDITIVE: the Vibe Code engine, prompts,
// defaults, templates and model routing do not change. The guide goes in as a SEPARATE message
// (role "user", right before the request), never inside the system prompt: same pattern as the Hallmark
// design guide (vertalHallmarkDesign.ts). Flag off, user not in the allowlist or empty request →
// empty string / empty list: the messages sent to the model stay byte-for-byte identical to today.
//
// Flags (standalone secret or key inside VERTAL_GPU_CONFIG; the standalone secret wins):
//   VERTAL_KARPATHY_RULES_ENABLED   off by default
//   VERTAL_KARPATHY_RULES_USER_IDS  allowlist (comma-separated uuids). No list = only Laércio's account
//                                   (VERTAL_KARPATHY_RULES_OWNER_IDS). "*" = everyone (Laércio's call,
//                                   never the default).
// See docs/VERTAL-KARPATHY-RULES.md.

type Env = Record<string, string | undefined>;

export const VERTAL_KARPATHY_RULES_SOURCE = {
  repo: "https://github.com/forrestchang/andrej-karpathy-skills",
  commit: "2c606141936f1eeef17fa3043a72095b4765b9c2",
  license: "MIT",
} as const;

export const VERTAL_KARPATHY_RULES_LIMITS = {
  /** Vibe Code guide ceiling (characters): ~500 tokens. */
  maxChars: 2_200,
  /** Compact mode (generate-code, whose light model has an 8k context). */
  compactMaxChars: 900,
} as const;

/** Allowlist when VERTAL_KARPATHY_RULES_USER_IDS is not set (the flag itself stays off by default). */
export const VERTAL_KARPATHY_RULES_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

export const VERTAL_KARPATHY_RULES_STEP_TITLE = "Regras de código Vertal (Karpathy)";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const FLAG_KEY = /^VERTAL_KARPATHY_RULES_[A-Z_]+$/;

// ---------------------------------------------------------------------------
// Config (flag + allowlist)
// ---------------------------------------------------------------------------

/** Pulls VERTAL_KARPATHY_RULES_* out of VERTAL_GPU_CONFIG. The standalone secret wins. */
export function vertalKarpathyRulesEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface VertalKarpathyRulesConfig {
  enabled: boolean;
  userIds: string[];
  allUsers: boolean;
}

export function loadVertalKarpathyRulesConfig(envIn: Env): VertalKarpathyRulesConfig {
  const env = vertalKarpathyRulesEnvFrom(envIn ?? {});
  const rawIds = (env.VERTAL_KARPATHY_RULES_USER_IDS ?? "").trim();
  const ids = (rawIds || VERTAL_KARPATHY_RULES_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return {
    enabled: truthy(env.VERTAL_KARPATHY_RULES_ENABLED),
    userIds: ids.filter((s) => UUID_RE.test(s)),
    allUsers: ids.includes("*"),
  };
}

/** Rules on for this user? Flag + allowlist (no list = only Laércio's account). */
export function vertalKarpathyRulesAllowed(cfg: VertalKarpathyRulesConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled || !userId) return false;
  return cfg.allUsers || cfg.userIds.includes(String(userId).toLowerCase());
}

// ---------------------------------------------------------------------------
// The guide
// ---------------------------------------------------------------------------

/**
 * Full guide for the Vibe Code agent. Mapped to its JSON protocol ("thought", "summary", "message",
 * ask_user, edit_file) and explicitly subordinate to the system prompt, so it never changes the response
 * format. Rule 1 is softened on purpose: Vibe Code users are mostly non-developers, so the agent asks only
 * when a wrong guess is costly (same as system rule 6) instead of stopping on every ambiguity.
 */
export const VERTAL_KARPATHY_RULES_GUIDE = [
  "VERTAL CODING RULES (Karpathy-inspired). They shape HOW you work. They never change the JSON response format or any rule of the system prompt; if anything conflicts, the system prompt and the user's explicit request win.",
  "1. Think before coding. State the assumptions you are making in \"thought\" or \"summary\". If the request has more than one reasonable reading and a wrong guess is costly, ask one ask_user question; otherwise take the most likely reading, say which one, and proceed. If a simpler approach exists, say so.",
  "2. Simplicity first. Write the minimum code that solves what was asked. No features, abstractions, options or error handling for cases nobody asked for or that cannot happen. If 200 lines could be 50, write 50.",
  "3. Surgical changes. Edit only the files the request needs. Inside a file you rewrite, keep every unrelated line exactly as it was (code, comments, formatting, style). Do not refactor working code. Remove only the imports and code that YOUR change left unused; mention other dead code in \"message\" instead of deleting it. Every changed line must trace back to the request.",
  "4. Goal-driven. Turn the request into a checkable goal (\"an empty email is rejected\", \"the total includes shipping\"). For multi-step work, give a short plan in \"summary\": each step and how to verify it. Finish only when the goal is met.",
  "5. Bug fix = regression test. When you fix a bug in the user's app and the project already has a test runner (a \"test\" script or vitest/jest in package.json, or existing *.test.* / *.spec.* files), also add or update a test that reproduces the bug and passes with the fix, using the same runner and folder conventions. If there is no test runner, do not install one: describe in \"message\" the exact steps to check the fix by hand.",
  "Trivial edits (a typo, one obvious line) need judgment, not the full process.",
].join("\n");

/** Compact guide for generate-code (single-text answer, light model). */
export const VERTAL_KARPATHY_RULES_COMPACT = [
  "VERTAL CODING RULES (Karpathy-inspired). They never change the output format asked above.",
  "- Think first: if the request is ambiguous, state your assumption in one line and take the most likely reading.",
  "- Simplicity: the minimum code that does what was asked; no extra features, abstractions or options.",
  "- Surgical: when changing existing code, touch only what the request needs and keep the rest as it was.",
  "- Goal-driven: know how the result will be checked and make sure it passes.",
  "- Bug fix: if the project has a test runner, add a test that reproduces the bug; if not, say in one line how to check the fix.",
].join("\n");

export interface VertalKarpathyRulesOptions {
  userId: string | null | undefined;
  prompt: string;
  /** generate-code: compact guide. */
  compact?: boolean;
}

/** The guide for this request, or "" when the flag is off, the user is not allowed or the request is empty. */
export function vertalKarpathyRulesFor(env: Env, opts: VertalKarpathyRulesOptions): string {
  const cfg = loadVertalKarpathyRulesConfig(env ?? {});
  if (!vertalKarpathyRulesAllowed(cfg, opts?.userId)) return "";
  if (!String(opts.prompt ?? "").trim()) return "";
  const block = opts.compact ? VERTAL_KARPATHY_RULES_COMPACT : VERTAL_KARPATHY_RULES_GUIDE;
  return block.slice(0, opts.compact ? VERTAL_KARPATHY_RULES_LIMITS.compactMaxChars : VERTAL_KARPATHY_RULES_LIMITS.maxChars);
}

type SendFn = (event: Record<string, unknown>) => void;

/**
 * Vibe Code: extra message for the model (role "user", separate from the request, outside the system prompt).
 * Off → empty list and no chat step. On → one message and one step "Regras de código Vertal (Karpathy)".
 */
export function vertalKarpathyRulesMessages(env: Env, opts: VertalKarpathyRulesOptions, send?: SendFn): Array<{ role: "user"; content: string }> {
  let block: string;
  try {
    block = vertalKarpathyRulesFor(env, opts);
  } catch {
    return [];
  }
  if (!block.trim()) return [];
  try {
    send?.({ kind: "message", status: "success", title: VERTAL_KARPATHY_RULES_STEP_TITLE, detail: "Pensar antes, código mínimo, mudanças cirúrgicas, meta verificável; bug corrigido ganha teste" });
  } catch {
    /* the chat step is cosmetic */
  }
  return [{ role: "user", content: block }];
}

/**
 * generate-code: inserts the guide as a separate message right before the last user message.
 * Empty block → the list is not touched (same array, same content, byte for byte).
 */
export function vertalKarpathyRulesInsert<T extends { role: string; content: string }>(messages: T[], block: string): T[] {
  if (!Array.isArray(messages) || !block || !block.trim()) return messages;
  let at = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user") {
      at = i;
      break;
    }
  }
  messages.splice(at, 0, { role: "user", content: block } as T);
  return messages;
}

/** generate-code in one line: env + user + messages → inserts (or not) the compact guide. */
export function vertalKarpathyRulesApply<T extends { role: string; content: string }>(env: Env, userId: string | null | undefined, messages: T[]): T[] {
  try {
    const lastUser = [...(messages ?? [])].reverse().find((m) => m?.role === "user")?.content ?? "";
    const block = vertalKarpathyRulesFor(env, { userId, prompt: lastUser, compact: true });
    return vertalKarpathyRulesInsert(messages, block);
  } catch {
    return messages;
  }
}
