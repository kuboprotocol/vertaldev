// Vibe Code (10/12/2026, smoke do Chain Studio na conta do Laércio):
// 1) a barra das mudanças preparadas dizia "Deploy Changes" / "N staged change ready" em inglês numa tela em português;
// 2) o Preview continuava mostrando o projeto ANTERIOR enquanto os arquivos do projeto novo esperavam o "Aplicar":
//    uma leitura lenta do projeto anterior voltava por cima da leitura do projeto novo, e ao abrir outra conversa o
//    projeto da conversa anterior ficava valendo até o novo ser lido. Agora: só a leitura mais nova pinta o Preview,
//    a troca de conversa espera o projeto dela, e projeto vazio com mudanças preparadas mostra "Aplique as alterações…".
import { act, render, renderHook, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  vibeApplyBarText,
  vibePendingStagedCount,
  vibePreviewStagedText,
  vibeUiLangOrApp,
} from "@/lib/vibeConversationLang";

const snapshots = new Map<string, { resolve: (v: unknown) => void; promise: Promise<unknown> }>();
function deferred(id: string) {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => (resolve = r));
  snapshots.set(id, { resolve, promise });
}
const html = (name: string) => ({ path: "index.html", content: `<!DOCTYPE html><html><body><h1>${name}</h1></body></html>` });

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "5441b397-7be8-44fc-87e8-8057fdb79a0e" } }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: null } }) },
    functions: { invoke: async () => ({ data: null, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) }),
  },
}));
vi.mock("@/lib/chatScheduler/client", () => ({ useSchedulerUiLang: () => "pt-BR" }));
vi.mock("@/lib/vibePreview/vaultEnv", () => ({ loadPublicEnvFromVault: async () => ({}) }));
vi.mock("@/lib/vibePreview/loadProject", () => ({
  loadProjectSnapshot: (id: string) => {
    if (!snapshots.has(id)) deferred(id);
    return snapshots.get(id)!.promise;
  },
}));

import { VibeInstantPreview } from "@/components/vibe-preview/VibeInstantPreview";
import { VibeInstantPreviewContext, useVibeInstantPreviewState, type VibeInstantPreviewState } from "@/lib/vibePreview/context";

const ROOT = path.resolve(__dirname, "../..");

describe("barra Aplicar alterações no idioma do usuário", () => {
  it("pt/en/es, singular e plural", () => {
    expect(vibeApplyBarText(1, "pt")).toEqual({ ready: "1 alteração pronta para aplicar", button: "Aplicar alterações" });
    expect(vibeApplyBarText(3, "pt").ready).toBe("3 alterações prontas para aplicar");
    expect(vibeApplyBarText(2, "en")).toEqual({ ready: "2 changes ready to apply", button: "Apply changes" });
    expect(vibeApplyBarText(1, "es")).toEqual({ ready: "1 cambio listo para aplicar", button: "Aplicar cambios" });
    expect(vibeApplyBarText(1, null).button).toBe("Aplicar alterações");
  });
  it("idioma: conversa → app → pt", () => {
    expect(vibeUiLangOrApp("en", "pt-BR")).toBe("en");
    expect(vibeUiLangOrApp(null, "es-AR")).toBe("es");
    expect(vibeUiLangOrApp(null, "en-US")).toBe("en");
    expect(vibeUiLangOrApp(undefined, "fr")).toBe("pt");
    expect(vibeUiLangOrApp(null, null)).toBe("pt");
  });
  it("o chat não tem mais o texto fixo em inglês", () => {
    const src = readFileSync(path.join(ROOT, "src/components/vibe-code/VibeCodeAgentChat.tsx"), "utf8");
    expect(src).not.toContain("Deploy Changes");
    expect(src).not.toMatch(/staged change\{/);
    expect(src).toContain("vibeApplyBarText(pendingEdits.length");
  });
  it("aviso do Preview em pt/en/es", () => {
    expect(vibePreviewStagedText("pt")).toBe("Aplique as alterações para ver a prévia.");
    expect(vibePreviewStagedText("en")).toBe("Apply the changes to see the preview.");
    expect(vibePreviewStagedText("es")).toBe("Aplica los cambios para ver la vista previa.");
  });
  it("conta só as mudanças da última resposta com conteúdo proposto", () => {
    const msgs = [
      { steps: [{ kind: "diff", proposedContent: "x" }] },
      { steps: [{ kind: "diff", proposedContent: "a" }, { kind: "diff" }, { kind: "think" }, { kind: "diff", proposedContent: "b" }] },
    ];
    expect(vibePendingStagedCount(msgs)).toBe(2);
    expect(vibePendingStagedCount([])).toBe(0);
  });
});

describe("Preview nunca mostra outro projeto", () => {
  beforeEach(() => snapshots.clear());
  const ctx = (over: Partial<VibeInstantPreviewState> = {}): VibeInstantPreviewState => ({ enabled: true, projectId: null, refreshKey: "", ...over });
  const frame = () => document.querySelector("iframe") as HTMLIFrameElement | null;

  it("leitura lenta do projeto anterior não volta por cima do projeto novo", async () => {
    const { rerender } = render(
      <VibeInstantPreviewContext.Provider value={ctx({ projectId: "old" })}>
        <VibeInstantPreview projectId="old" />
      </VibeInstantPreviewContext.Provider>,
    );
    rerender(
      <VibeInstantPreviewContext.Provider value={ctx({ projectId: "new" })}>
        <VibeInstantPreview projectId="new" />
      </VibeInstantPreviewContext.Provider>,
    );
    await act(async () => {
      snapshots.get("new")!.resolve({ projectId: "new", title: "Novo", files: [html("NOVO")], generatedCode: "", stamp: "n1" });
    });
    await act(async () => {
      snapshots.get("old")!.resolve({ projectId: "old", title: "Antigo", files: [html("ANTIGO")], generatedCode: "", stamp: "o1" });
    });
    expect(frame()?.getAttribute("srcdoc")).toContain("NOVO");
    expect(frame()?.getAttribute("srcdoc")).not.toContain("ANTIGO");
    expect(screen.queryByText("Antigo")).toBeNull();
  });

  it("projeto novo vazio + mudanças esperando → aviso para aplicar (sem iframe)", async () => {
    render(
      <VibeInstantPreviewContext.Provider value={ctx({ projectId: "fresh", stagedCount: 57 })}>
        <VibeInstantPreview projectId="fresh" />
      </VibeInstantPreviewContext.Provider>,
    );
    await act(async () => {
      snapshots.get("fresh")!.resolve({ projectId: "fresh", title: "Vertal Smoke", files: [], generatedCode: "", stamp: "f0" });
    });
    expect(screen.getByTestId("vibe-preview-apply-hint").textContent).toBe("Aplique as alterações para ver a prévia.");
    expect(frame()).toBeNull();
  });

  it("projeto vazio sem mudanças → texto de sempre", async () => {
    render(
      <VibeInstantPreviewContext.Provider value={ctx({ projectId: "e" })}>
        <VibeInstantPreview projectId="e" />
      </VibeInstantPreviewContext.Provider>,
    );
    await act(async () => {
      snapshots.get("e")!.resolve({ projectId: "e", title: "E", files: [], generatedCode: "", stamp: "e0" });
    });
    expect(screen.getByText(/ainda não tem arquivos/)).toBeTruthy();
    expect(screen.queryByTestId("vibe-preview-apply-hint")).toBeNull();
  });

  it("conversa trocada com o projeto dela ainda sendo lido → espera, sem iframe do anterior", async () => {
    const { rerender } = render(
      <VibeInstantPreviewContext.Provider value={ctx({ projectId: "a" })}>
        <VibeInstantPreview projectId="a" />
      </VibeInstantPreviewContext.Provider>,
    );
    await act(async () => {
      snapshots.get("a")!.resolve({ projectId: "a", title: "A", files: [html("APP A")], generatedCode: "", stamp: "a1" });
    });
    expect(frame()?.getAttribute("srcdoc")).toContain("APP A");
    rerender(
      <VibeInstantPreviewContext.Provider value={ctx({ projectId: null, pending: true })}>
        <VibeInstantPreview projectId={null} />
      </VibeInstantPreviewContext.Provider>,
    );
    expect(frame()).toBeNull();
  });

  it("estado do contexto: projeto pendente → sem projeto; conta mudanças preparadas", () => {
    const base = { activeId: "c2", activeProjectId: "proj-anterior", messages: [{ steps: [{ kind: "diff", proposedContent: "x" }] }] };
    const pend = renderHook(() => useVibeInstantPreviewState("ws", { ...base, projectPending: true })).result.current;
    expect(pend.projectId).toBeNull();
    expect(pend.pending).toBe(true);
    expect(pend.stagedCount).toBe(1);
    const done = renderHook(() => useVibeInstantPreviewState("ws", { ...base, projectPending: false })).result.current;
    expect(done.projectId).toBe("proj-anterior");
    expect(done.pending).toBe(false);
  });
});
