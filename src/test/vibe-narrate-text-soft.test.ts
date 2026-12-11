// Fase 8 (absorção, 10/12): narrate(texto) não barra o componente inteiro; o runtime lê o texto em vez de ficar mudo.
import { describe, expect, it } from "vitest";
import { fastNarrationProblems, NARRATION_SOFT_PROBLEM } from "../../supabase/functions/_shared/vibeFastBuild";
import { NARRATION_RUNTIME } from "../../supabase/functions/_shared/vibeAppKit/narration";

const onboarding = `import { narrate, stopNarration } from "../lib/vertalNarration";\nconst lines = ["Oi"]; const step = 0;\nexport default function O() { return <button onClick={() => narrate(lines[step])}>Ouvir</button>; }\n`;

describe("narração · narrate(texto) é aviso, não barra", () => {
  it("the check still reports it (goes to the fix round)", () => {
    const p = fastNarrationProblems("src/components/Onboarding.tsx", onboarding);
    expect(p.some((x) => NARRATION_SOFT_PROBLEM.test(x))).toBe(true);
  });
  it("other narration problems stay blocking", () => {
    const bad = `import { narrate, playAll } from "../lib/vertalNarration";\nnarrate("welcome");`;
    const p = fastNarrationProblems("src/components/X.tsx", bad);
    expect(p.length).toBeGreaterThan(0);
    expect(p.every((x) => NARRATION_SOFT_PROBLEM.test(x))).toBe(false);
  });
  it("vibe-code-agent only rejects files with a non-soft, non-syntax problem", async () => {
    const src = await import("node:fs").then((fs) => fs.readFileSync("supabase/functions/vibe-code-agent/index.ts", "utf8"));
    expect(src).toContain("reviewProblems[path] = reviewProblems[path].filter((p) => !NARRATION_SOFT_PROBLEM.test(p))");
  });
  it("runtime: unknown id with spaces is read as text; unknown plain id stays silent", () => {
    const line = NARRATION_RUNTIME.split("\n").find((l) => l.includes("const text = table[code]"))!;
    const expr = /\?\? \((.*)\);/.exec(line)![1];
    const f = new Function("id", `return ${expr};`) as (id: string) => string;
    expect(f("Oi! Eu sou a Gabi.")).toBe("Oi! Eu sou a Gabi.");
    expect(f("step-9")).toBe("");
  });
});
