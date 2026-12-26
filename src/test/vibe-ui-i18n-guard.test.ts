// @vitest-environment node
// VIBE_UI_I18N (10/12/2026): exceção fechada do engine guard para os rótulos do Vibe Code.
import { describe, expect, it } from "vitest";
import * as guard from "../../scripts/vertal-code-ai/engine-guard.mjs";

describe("engine guard", () => {
  it("só as linhas VIBE_UI_I18N entram; outra mudança nesses arquivos ainda falha", () => {
    const other = [
      "src/components/vibe-code/VibeConnectorPanel.tsx: linha existente removida/alterada: const x = 1;",
      "src/components/vibe-code/VibeTopBar.tsx: linha nova fora do VERTAL Code AI: const y = 2;",
    ];
    expect(guard.vibeUiI18nAllow([...other], null)).toEqual(other);
    expect(guard.vibeUiI18nAllow(["src/components/vibe-code/VibeTopBar.tsx: linha nova fora do VERTAL Code AI: const vibeUiT = useVibeUiT(); // VIBE_UI_I18N"], null)).toEqual([]);
    let res: { violations: string[] } | null = null;
    try {
      res = guard.checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main
    }
    expect(res!.violations).toEqual([]);
  });
});
