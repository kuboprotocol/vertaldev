// @vitest-environment node
//
// Vertal Karpathy Rules (VERTAL_KARPATHY_RULES_ENABLED, off by default).
// Proves: (1) flag off / other user / empty request → messages sent to the model byte-for-byte identical
// to today; (2) the engine only gains the rules' own lines (engine guard), the system prompt is untouched;
// (3) the guide carries the four principles + the bug → regression-test rule and stays within budget;
// (4) the credit to forrestchang/andrej-karpathy-skills is in THIRD_PARTY_NOTICES.md.

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  loadVertalKarpathyRulesConfig,
  VERTAL_KARPATHY_RULES_COMPACT,
  VERTAL_KARPATHY_RULES_GUIDE,
  VERTAL_KARPATHY_RULES_LIMITS,
  VERTAL_KARPATHY_RULES_OWNER_IDS,
  VERTAL_KARPATHY_RULES_SOURCE,
  vertalKarpathyRulesAllowed,
  vertalKarpathyRulesApply,
  vertalKarpathyRulesEnvFrom,
  vertalKarpathyRulesFor,
  vertalKarpathyRulesInsert,
  vertalKarpathyRulesMessages,
} from "../../supabase/functions/_shared/vertalKarpathyRules";
import { vertalHallmarkDesignApply, vertalHallmarkDesignMessages } from "../../supabase/functions/_shared/vertalHallmarkDesign";
import {
  checkEngine,
  VERTAL_HALLMARK_DESIGN_FLAGGED,
  VERTAL_HALLMARK_DESIGN_LINE,
  VERTAL_KARPATHY_RULES_FLAGGED,
  VERTAL_KARPATHY_RULES_LINE,
  VIBE_WEB_LINE,
  vertalKarpathyRulesAllow,
} from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const OTHER = "11111111-2222-4333-8444-555555555555";
const ON = { VERTAL_KARPATHY_RULES_ENABLED: "true" };
const BUGFIX = "O botão de salvar não grava o e-mail quando tem espaço no fim; corrija";
const LANDING = "Crie uma landing page para minha clínica odontológica em São Paulo";

type Msg = { role: string; content: string };

/** vibe-code-agent messages as the engine builds them today (Hallmark line included, rules line absent). */
function engineMessagesToday(env: Record<string, string | undefined>, userId: string | null, prompt: string, system: string, history: Msg[], docs: Msg[], user: string) {
  return [
    { role: "system", content: system },
    ...history,
    ...vertalHallmarkDesignMessages(env, { userId, prompt, existingProject: false }),
    ...docs,
    { role: "user", content: user },
  ];
}
/** The same messages with the new rules line (exact position in index.ts: right after the Hallmark line). */
function engineMessagesWithRules(env: Record<string, string | undefined>, userId: string | null, prompt: string, system: string, history: Msg[], docs: Msg[], user: string, send?: (e: Record<string, unknown>) => void) {
  return [
    { role: "system", content: system },
    ...history,
    ...vertalHallmarkDesignMessages(env, { userId, prompt, existingProject: false }),
    ...vertalKarpathyRulesMessages(env, { userId, prompt }, send),
    ...docs,
    { role: "user", content: user },
  ];
}

describe("config (flag + allowlist)", () => {
  it("off by default", () => {
    expect(loadVertalKarpathyRulesConfig({}).enabled).toBe(false);
    expect(vertalKarpathyRulesFor({}, { userId: LAERCIO, prompt: BUGFIX })).toBe("");
  });

  it("on with no list: only Laércio's account", () => {
    const cfg = loadVertalKarpathyRulesConfig(ON);
    expect(cfg.userIds).toEqual(VERTAL_KARPATHY_RULES_OWNER_IDS);
    expect(vertalKarpathyRulesAllowed(cfg, LAERCIO)).toBe(true);
    expect(vertalKarpathyRulesAllowed(cfg, LAERCIO.toUpperCase())).toBe(true);
    expect(vertalKarpathyRulesAllowed(cfg, OTHER)).toBe(false);
    expect(vertalKarpathyRulesAllowed(cfg, null)).toBe(false);
  });

  it("reads from VERTAL_GPU_CONFIG; standalone secret wins; broken JSON = off", () => {
    const gpu = JSON.stringify({ VERTAL_KARPATHY_RULES_ENABLED: true, VERTAL_KARPATHY_RULES_USER_IDS: [OTHER], OTHER_KEY: "x" });
    expect(vertalKarpathyRulesEnvFrom({ VERTAL_GPU_CONFIG: gpu })).toMatchObject({ VERTAL_KARPATHY_RULES_ENABLED: "true", VERTAL_KARPATHY_RULES_USER_IDS: OTHER });
    expect(vertalKarpathyRulesEnvFrom({ VERTAL_GPU_CONFIG: gpu }).OTHER_KEY).toBeUndefined();
    expect(vertalKarpathyRulesAllowed(loadVertalKarpathyRulesConfig({ VERTAL_GPU_CONFIG: gpu }), OTHER)).toBe(true);
    expect(loadVertalKarpathyRulesConfig({ VERTAL_GPU_CONFIG: gpu, VERTAL_KARPATHY_RULES_ENABLED: "false" }).enabled).toBe(false);
    expect(loadVertalKarpathyRulesConfig({ VERTAL_GPU_CONFIG: "{x" }).enabled).toBe(false);
    expect(loadVertalKarpathyRulesConfig({ VERTAL_GPU_CONFIG: "[1]" }).enabled).toBe(false);
  });

  it("explicit allowlist replaces the default; '*' = everyone; invalid ids ignored", () => {
    const cfg = loadVertalKarpathyRulesConfig({ ...ON, VERTAL_KARPATHY_RULES_USER_IDS: `${OTHER}, nope` });
    expect(cfg.userIds).toEqual([OTHER]);
    expect(vertalKarpathyRulesAllowed(cfg, LAERCIO)).toBe(false);
    expect(vertalKarpathyRulesAllowed(loadVertalKarpathyRulesConfig({ ...ON, VERTAL_KARPATHY_RULES_USER_IDS: "*" }), OTHER)).toBe(true);
  });

  it("independent from the Hallmark flag", () => {
    expect(vertalKarpathyRulesFor({ VERTAL_HALLMARK_DESIGN_ENABLED: "true", VERTAL_HALLMARK_DESIGN_USER_IDS: "*" }, { userId: LAERCIO, prompt: BUGFIX })).toBe("");
    expect(vertalKarpathyRulesFor({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_HALLMARK_DESIGN_ENABLED: true }) }, { userId: LAERCIO, prompt: BUGFIX })).toBe("");
  });
});

describe("regression: flag off → prompt/messages byte-for-byte identical", () => {
  const system = "ENGINE SYSTEM PROMPT (untouched)";
  const history = [
    { role: "user", content: "oi" },
    { role: "assistant", content: "olá" },
  ];
  const docs = [{ role: "user", content: "DOCS (web search)" }];
  const user = `${BUGFIX}\n\nArquivos do projeto:\nsrc/App.tsx`;

  const offEnvs: Array<[string, Record<string, string | undefined>, string | null]> = [
    ["no flag at all", {}, LAERCIO],
    ["flag false", { VERTAL_KARPATHY_RULES_ENABLED: "false" }, LAERCIO],
    ["flag on, other user", ON, OTHER],
    ["flag on, no user", ON, null],
    ["GPU_CONFIG without the flag", { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_WEB_SEARCH_ENABLED: true }) }, LAERCIO],
    ["GPU_CONFIG broken", { VERTAL_GPU_CONFIG: "{x" }, LAERCIO],
    // Production today: Hallmark on for everyone, rules off → still identical (visual request too).
    ["Hallmark on for all, rules off", { VERTAL_HALLMARK_DESIGN_ENABLED: "true", VERTAL_HALLMARK_DESIGN_USER_IDS: "*" }, LAERCIO],
  ];

  for (const [name, env, uid] of offEnvs) {
    for (const prompt of [BUGFIX, LANDING]) {
      it(`vibe-code-agent: ${name} (${prompt === BUGFIX ? "bug fix" : "landing"})`, () => {
        const send = vi.fn();
        const today = JSON.stringify(engineMessagesToday(env, uid, prompt, system, history, docs, user));
        const withLine = JSON.stringify(engineMessagesWithRules(env, uid, prompt, system, history, docs, user, send));
        expect(withLine).toBe(today);
        expect(send).not.toHaveBeenCalled();
        expect(vertalKarpathyRulesMessages(env, { userId: uid, prompt })).toEqual([]);
      });

      it(`generate-code: ${name} (${prompt === BUGFIX ? "bug fix" : "landing"})`, () => {
        const today = [{ role: "system", content: system }, ...history, { role: "user", content: prompt }];
        vertalHallmarkDesignApply(env, uid, today);
        const msgs = [{ role: "system", content: system }, ...history, { role: "user", content: prompt }];
        vertalHallmarkDesignApply(env, uid, msgs);
        const before = JSON.stringify(msgs);
        const out = vertalKarpathyRulesApply(env, uid, msgs);
        expect(out).toBe(msgs);
        expect(JSON.stringify(msgs)).toBe(before);
        expect(JSON.stringify(msgs)).toBe(JSON.stringify(today));
      });
    }
  }

  it("on but empty request → nothing changes", () => {
    expect(vertalKarpathyRulesMessages(ON, { userId: LAERCIO, prompt: "   " })).toEqual([]);
    const msgs = [{ role: "system", content: "S" }];
    expect(vertalKarpathyRulesApply(ON, LAERCIO, msgs)).toBe(msgs);
    expect(msgs).toHaveLength(1);
  });

  it("insert with an empty block does not touch the array", () => {
    const msgs = [{ role: "user", content: "a" }];
    expect(vertalKarpathyRulesInsert(msgs, "")).toBe(msgs);
    expect(vertalKarpathyRulesInsert(msgs, "   ")).toEqual([{ role: "user", content: "a" }]);
  });
});

describe("on for Laércio", () => {
  it("vibe-code-agent: one extra message after history (and after Hallmark), before docs and the request; system intact; one chat step", () => {
    const send = vi.fn();
    const env = { ...ON, VERTAL_HALLMARK_DESIGN_ENABLED: "true" };
    const msgs = engineMessagesWithRules(env, LAERCIO, LANDING, "SYS", [{ role: "assistant", content: "x" }], [{ role: "user", content: "DOCS" }], LANDING, send);
    expect(msgs).toHaveLength(6);
    expect(msgs[0]).toEqual({ role: "system", content: "SYS" });
    expect(msgs[2].content).toMatch(/^GUIA DE DESIGN VERTAL/);
    expect(msgs[3]).toEqual({ role: "user", content: VERTAL_KARPATHY_RULES_GUIDE });
    expect(msgs[4]).toEqual({ role: "user", content: "DOCS" });
    expect(msgs[5]).toEqual({ role: "user", content: LANDING });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ kind: "message", status: "success", title: "Regras de código Vertal (Karpathy)" });
  });

  it("vibe-code-agent: applies to non-visual requests too (bug fix, backend)", () => {
    expect(vertalKarpathyRulesMessages(ON, { userId: LAERCIO, prompt: BUGFIX })).toEqual([{ role: "user", content: VERTAL_KARPATHY_RULES_GUIDE }]);
  });

  it("generate-code: compact guide right before the last user message (after Hallmark when both are on)", () => {
    const env = { ...ON, VERTAL_HALLMARK_DESIGN_ENABLED: "true" };
    const msgs = [{ role: "system", content: "S" }, { role: "user", content: "antes" }, { role: "assistant", content: "ok" }, { role: "user", content: LANDING }];
    vertalHallmarkDesignApply(env, LAERCIO, msgs);
    vertalKarpathyRulesApply(env, LAERCIO, msgs);
    expect(msgs).toHaveLength(6);
    expect(msgs[3].content).toMatch(/^GUIA DE DESIGN VERTAL/);
    expect(msgs[4].content).toBe(VERTAL_KARPATHY_RULES_COMPACT);
    expect(msgs[5].content).toBe(LANDING);
    expect(msgs[0].content).toBe("S");
  });

  it("an internal failure never breaks the request", () => {
    expect(vertalKarpathyRulesMessages(ON, null as never)).toEqual([]);
    expect(vertalKarpathyRulesApply(ON, LAERCIO, null as never)).toBeNull();
    const boom = () => {
      throw new Error("x");
    };
    expect(vertalKarpathyRulesMessages(ON, { userId: LAERCIO, prompt: BUGFIX }, boom)).toHaveLength(1);
  });
});

describe("guide content and budget", () => {
  it("within budget (full ~500 tokens, compact fits the 8k light model)", () => {
    expect(VERTAL_KARPATHY_RULES_GUIDE.length).toBeLessThanOrEqual(VERTAL_KARPATHY_RULES_LIMITS.maxChars);
    expect(VERTAL_KARPATHY_RULES_COMPACT.length).toBeLessThanOrEqual(VERTAL_KARPATHY_RULES_LIMITS.compactMaxChars);
    // Never truncated: the full text reaches the model.
    expect(vertalKarpathyRulesFor(ON, { userId: LAERCIO, prompt: BUGFIX })).toBe(VERTAL_KARPATHY_RULES_GUIDE);
    expect(vertalKarpathyRulesFor(ON, { userId: LAERCIO, prompt: BUGFIX, compact: true })).toBe(VERTAL_KARPATHY_RULES_COMPACT);
  });

  it("the four principles + bug → regression test, in both guides", () => {
    for (const g of [VERTAL_KARPATHY_RULES_GUIDE, VERTAL_KARPATHY_RULES_COMPACT]) {
      expect(g).toMatch(/Think/);
      expect(g).toMatch(/Simplicity/);
      expect(g).toMatch(/Surgical/);
      expect(g).toMatch(/Goal-driven/);
      expect(g).toMatch(/[Bb]ug fix/);
      expect(g).toMatch(/test runner/);
      expect(g).toMatch(/never change the (JSON response format|output format)/);
    }
    // Only when the project already has a test runner; otherwise describe the manual check, never install one.
    expect(VERTAL_KARPATHY_RULES_GUIDE).toMatch(/already has a test runner/);
    expect(VERTAL_KARPATHY_RULES_GUIDE).toMatch(/do not install one/);
    // Speaks the Vibe Code protocol and defers to the system prompt.
    expect(VERTAL_KARPATHY_RULES_GUIDE).toMatch(/ask_user/);
    expect(VERTAL_KARPATHY_RULES_GUIDE).toMatch(/system prompt and the user's explicit request win/);
  });
});

describe("credit", () => {
  it("THIRD_PARTY_NOTICES.md and the module credit forrestchang/andrej-karpathy-skills (MIT)", () => {
    const notices = read("THIRD_PARTY_NOTICES.md");
    expect(notices).toContain("https://github.com/forrestchang/andrej-karpathy-skills");
    expect(notices).toContain(VERTAL_KARPATHY_RULES_SOURCE.commit);
    expect(VERTAL_KARPATHY_RULES_SOURCE.license).toBe("MIT");
    expect(read("supabase/functions/_shared/vertalKarpathyRules.ts")).toContain("forrestchang/andrej-karpathy-skills");
  });
});

describe("engine guard (vibe-code-agent and generate-code)", () => {
  it("closed list: only the two engine entry points, same as Hallmark", () => {
    expect(VERTAL_KARPATHY_RULES_FLAGGED).toEqual(["supabase/functions/vibe-code-agent/index.ts", "supabase/functions/generate-code/index.ts"]);
    expect(VERTAL_KARPATHY_RULES_FLAGGED).toEqual(VERTAL_HALLMARK_DESIGN_FLAGGED);
  });

  it("vibe-code-agent gains exactly 2 rules lines, outside the system prompt", () => {
    const src = read("supabase/functions/vibe-code-agent/index.ts");
    const touched = src.split("\n").map((l) => l.trim()).filter((l) => VERTAL_KARPATHY_RULES_LINE.test(l));
    expect(touched).toEqual([
      'import { vertalKarpathyRulesMessages } from "../_shared/vertalKarpathyRules.ts"; // VERTAL_KARPATHY_RULES: coding rules for the agent (flag off by default)',
      "...vertalKarpathyRulesMessages(Deno.env.toObject(), { userId, prompt }, send), // VERTAL_KARPATHY_RULES: rules as a separate message (flag off → nothing)",
    ]);
    const systemStart = src.indexOf("const system =");
    const systemEnd = src.indexOf(";", src.indexOf("conv?.summary", systemStart));
    expect(src.slice(systemStart, systemEnd)).not.toMatch(/Karpathy/i);
    expect(src).not.toMatch(/^const SYSTEM = [^`]*Karpathy/m);
    // Right after the Hallmark line, inside the messages array.
    const lines = src.split("\n").map((l) => l.trim());
    const h = lines.findIndex((l) => l.startsWith("...vertalHallmarkDesignMessages("));
    expect(lines[h + 1]).toBe(touched[1]);
    // Does not get mistaken for the other flagged lines.
    expect(touched.some((l) => VERTAL_HALLMARK_DESIGN_LINE.test(l) || VIBE_WEB_LINE.test(l))).toBe(false);
  });

  it("generate-code gains exactly 2 rules lines; the system prompt does not change", () => {
    const src = read("supabase/functions/generate-code/index.ts");
    const touched = src.split("\n").map((l) => l.trim()).filter((l) => VERTAL_KARPATHY_RULES_LINE.test(l));
    expect(touched).toEqual([
      'import { vertalKarpathyRulesApply } from "../_shared/vertalKarpathyRules.ts"; // VERTAL_KARPATHY_RULES: coding rules for the agent (flag off by default)',
      "vertalKarpathyRulesApply(Deno.env.toObject(), data.user.id, fullMessages); // VERTAL_KARPATHY_RULES: compact rules as a separate message (flag off → nothing changes)",
    ]);
    expect(src).toContain('const systemPrompt = design.enabled ? basePrompt + buildDesignPrompt(design.surface, { target: "html" }) : basePrompt;');
    expect(src).toContain('const fullMessages = [{ role: "system", content: systemPrompt }, ...messages];');
  });

  it("vertalKarpathyRulesAllow drops only its own new lines in its own files", () => {
    const v = [
      "supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector Vertal AI / busca na web do Vibe Code / design Hallmark: ...vertalKarpathyRulesMessages(Deno.env.toObject(), { userId, prompt }, send),",
      "supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector Vertal AI / busca na web do Vibe Code / design Hallmark: const evil = 1;",
      "supabase/functions/vibe-code-agent/index.ts: linha existente removida/alterada: ...vertalKarpathyRulesMessages(x)",
      "supabase/functions/agent-chat/index.ts: linha nova fora do VERTAL Code AI: vertalKarpathyRulesApply(x)",
      "arquivo do motor alterado: supabase/functions/_shared/llm.ts",
    ];
    expect(vertalKarpathyRulesAllow([...v])).toEqual(v.slice(1));
  });

  it("checkEngine: no existing engine line removed or changed", () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // shallow checkout without origin/main: the "VERTAL Code AI guard" workflow covers it
    }
    expect(res!.violations).toEqual([]);
  });
});
