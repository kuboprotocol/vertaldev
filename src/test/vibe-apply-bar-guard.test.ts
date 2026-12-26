// @vitest-environment node
// VIBE_APPLY_BAR (10/12/2026): guarda do motor — só as linhas da barra "Aplicar alterações" entram no chat do Vibe Code.
import { describe, expect, it } from "vitest";
import * as guard from "../../scripts/vertal-code-ai/engine-guard.mjs";

describe("engine guard", () => {
  it("só as linhas VIBE_APPLY_BAR entram no chat do Vibe Code", () => {
    expect(guard.VIBE_APPLY_BAR_FLAGGED).toEqual(["src/components/vibe-code/VibeCodeAgentChat.tsx"]);
    const removedOther = ["src/components/vibe-code/VibeCodeAgentChat.tsx: linha existente removida/alterada: const x = 1;"];
    expect(guard.vibeApplyBarAllow([...removedOther])).toEqual(removedOther);
    const addedOther = ["src/components/vibe-code/VibeCodeAgentChat.tsx: linha nova fora do VERTAL Code AI: const y = 2;"];
    expect(guard.vibeApplyBarAllow([...addedOther])).toEqual(addedOther);
    let res: { violations: string[] } | null = null;
    try {
      res = guard.checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main
    }
    expect(res!.violations).toEqual([]);
  });
});
