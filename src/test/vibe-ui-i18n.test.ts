// VIBE_UI_I18N (10/12/2026): rótulos da tela do Vibe Code em pt/en/es, sem inglês fixo na tela em português.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { vibeUiStrings } from "@/lib/vibeUiText";

const read = (p: string) => readFileSync(p, "utf8");
const FILES = [
  "src/components/vibe-code/VibeTopBar.tsx",
  "src/components/vibe-code/VibeCodeLayout.tsx",
  "src/components/vibe-code/VibeConnectorPanel.tsx",
  "src/components/vibe-code/VertalAiConnectorRow.tsx",
  "src/components/vibe-code/VibeCheckpointTimeline.tsx",
  "src/components/vibe-code/VibeCodeAgentChat.tsx",
];

describe("textos do Vibe Code por idioma", () => {
  it("pt não tem os rótulos em inglês", () => {
    const pt = vibeUiStrings("pt");
    expect(pt.projects).toBe("Projetos");
    expect(pt.tabPreview).toBe("Prévia ao vivo");
    expect(pt.tabNetwork).toBe("Rede");
    expect(pt.connectors).toBe("Conectores");
    expect(pt.aiTurnOn).toBe("Ligar");
    expect(pt.connectorAction.github).toBe("Conectar");
    expect(pt.activeBranch("main")).toBe("Ativo no branch: main");
    expect(pt.visitLive).toBe("Ver no ar");
    expect(pt.revertHere).toBe("Desfazer esta alteração");
  });
  it("en e es têm todas as chaves; null cai no pt", () => {
    const keys = Object.keys(vibeUiStrings("pt")).sort();
    expect(Object.keys(vibeUiStrings("en")).sort()).toEqual(keys);
    expect(Object.keys(vibeUiStrings("es")).sort()).toEqual(keys);
    expect(vibeUiStrings("en").tabPreview).toBe("Live preview");
    expect(vibeUiStrings("es").connectorAction.supabase).toBe("Abrir");
    expect(vibeUiStrings(null).projects).toBe("Projetos");
    expect(vibeUiStrings("en").reverted("x", 3)).toContain("3 files");
    expect(vibeUiStrings("en").revertHere).toBe("Undo this change");
    expect(vibeUiStrings("es").revertHere).toBe("Deshacer este cambio");
  });
  it("a tela não traz mais os textos fixos em inglês", () => {
    const all = FILES.map(read).join("\n");
    for (const s of [">Projects<", "Download Desktop App", "Visit Live", ">Live Preview<", ">Network<", '"Turn on"', "Active in Branch", "Vibe Code Agent</h2>"]) {
      expect(all).not.toContain(s);
    }
  });
});

