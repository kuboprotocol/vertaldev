// Regressão (2026-12-05, Android): no Vibe Code (/vibe-code, "+" dos PRs #403/#411) escolher uma foto esconde a aba;
// ao voltar, o swAutoReload via a versão nova do site (vários deploys no dia) e recarregava a página na hora: o anexo,
// que vive só na memória, sumia. Mesmo bug que o PR #428 corrigiu no Vertal Chat; agora o Vibe Code usa a mesma trava
// (src/lib/chatFiles/pickerGuard.ts): página ocupada com o seletor aberto, com anexo na faixa e com o agente
// respondendo; a versão nova entra depois do envio. Também: foto sem extensão no nome ganha ".jpg" pelo tipo.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let items: Array<{ key: string }> = [];
const listeners = new Set<() => void>();
function setItems(next: Array<{ key: string }>) {
  items = next;
  listeners.forEach((l) => l());
}
const addMock = vi.fn((_uid: string, files: File[]) => {
  setItems([...items, ...files.map((f) => ({ key: f.name }))]);
  return [] as string[];
});

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), loading: vi.fn(() => "t") }) }));
vi.mock("@/lib/vibeFiles/store", () => ({
  addVibeLibraryFile: vi.fn(async () => true),
  useVibeAttachments: () => [],
  vibeFilesStore: {
    add: (uid: string, files: File[]) => addMock(uid, files),
    get: () => items,
    remove: vi.fn(),
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  },
}));
vi.mock("@/lib/vibeFiles/archive", () => ({ zipFolder: vi.fn(async () => null) }));
vi.mock("@/lib/chatFiles/client", () => ({ cachedChatFilesConfig: () => ({ enabled: true, max_files: 10 }) }));
vi.mock("@/lib/chatFiles/i18n", () => ({
  filesText: () => ({ uploading: "Enviando", reading: "Lendo", ready: "Pronto", storedOnly: "Guardado", blocked: "Bloqueado", failed: "Falhou", open: "Abrir", remove: "Remover" }),
  formatBytes: (n: number) => `${n} B`,
  filesLang: () => "pt",
}));
vi.mock("@/components/vertal-chat/files/events", () => ({ closeChatFile: vi.fn(), openChatFile: vi.fn(), useFilesUi: () => ({ openFileId: null }) }));
vi.mock("@/components/vertal-chat/files/ChatFileIcon", () => ({ ChatFileIcon: () => null }));
vi.mock("@/components/vertal-chat/files/ChatFileViewer", () => ({ ChatFileViewer: () => null }));
vi.mock("@/components/vertal-chat/files/ChatFilesLibrary", () => ({ ChatFilesLibrary: () => null }));

import { VibeFilesBar } from "../components/vibe-files/VibeFilesBar";
import { __resetPickerGuardForTests, syncAttachmentsBusy } from "../lib/chatFiles/pickerGuard";
import { __resetPageBusyForTests, isPageBusy } from "../lib/pageBusy";
import { installServiceWorkerAutoReload } from "../lib/swAutoReload";

const ANDROID = "Mozilla/5.0 (Linux; Android 15; RMX3933) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
function setUA(ua: string) {
  Object.defineProperty(window.navigator, "userAgent", { configurable: true, get: () => ua });
}

function fakeSw() {
  const handlers: Record<string, () => void> = {};
  const sw = {
    controller: {},
    addEventListener: (ev: string, fn: () => void) => {
      handlers[ev] = fn;
    },
    getRegistration: vi.fn(async () => ({ update: vi.fn(async () => undefined) })),
  };
  return { nav: { serviceWorker: sw } as unknown as Navigator, fire: (ev: string) => handlers[ev]?.() };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  addMock.mockClear();
  items = [];
  listeners.clear();
  __resetPageBusyForTests();
  __resetPickerGuardForTests();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  setUA(DESKTOP);
});

describe("Vibe Code: versão nova do site não apaga o anexo ao voltar do seletor", () => {
  it("deploy novo com o seletor aberto e com a foto na faixa: não recarrega; recarrega só depois do envio e da resposta", async () => {
    setUA(ANDROID);
    const reload = vi.fn();
    const { nav, fire } = fakeSw();
    installServiceWorkerAutoReload(nav, document, reload);
    const view = render(<VibeFilesBar value="" onChange={() => undefined} />);
    fireEvent.click(screen.getByTestId("vibe-files-plus"));
    const item = screen.getByTestId("vibe-pick-media");
    fireEvent.click(item);
    expect(isPageBusy()).toBe(true); // seletor aberto (aba em segundo plano)

    // Versão nova assume enquanto a pessoa escolhe a foto: antes recarregava aqui e o anexo sumia.
    fire("controllerchange");
    expect(reload).not.toHaveBeenCalled();

    const input = document.getElementById(item.getAttribute("for") ?? "") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([new Uint8Array([0xff, 0xd8, 0xff])], "foto.jpg", { type: "image/jpeg" })] } });
    await flush();
    expect(items.length).toBe(1);
    expect(reload).not.toHaveBeenCalled(); // anexo na faixa segura a página
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(reload).not.toHaveBeenCalled();

    // Enviou: os anexos saem da faixa e o agente começa a responder (compositor desabilitado).
    view.rerender(<VibeFilesBar value="" onChange={() => undefined} disabled />);
    act(() => setItems([]));
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(reload).not.toHaveBeenCalled(); // não recarrega no meio da resposta

    // Resposta terminou: a versão nova entra.
    view.rerender(<VibeFilesBar value="" onChange={() => undefined} />);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("seletor cancelado (evento cancel) solta a página", () => {
    setUA(ANDROID);
    render(<VibeFilesBar value="" onChange={() => undefined} />);
    fireEvent.click(screen.getByTestId("vibe-files-plus"));
    const item = screen.getByTestId("vibe-pick-files");
    fireEvent.click(item);
    expect(isPageBusy()).toBe(true);
    const input = document.getElementById(item.getAttribute("for") ?? "") as HTMLInputElement;
    input.dispatchEvent(new Event("cancel"));
    expect(isPageBusy()).toBe(false);
  });

  it("Vertal Chat e Vibe Code têm travas separadas: esvaziar um não solta o outro", () => {
    syncAttachmentsBusy(1); // Vertal Chat com anexo
    syncAttachmentsBusy(1, 0, "vibe"); // Vibe Code com anexo
    syncAttachmentsBusy(0, 0, "vibe");
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(isPageBusy()).toBe(true); // o anexo do chat ainda segura
    syncAttachmentsBusy(0, 0);
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(isPageBusy()).toBe(false);
  });
});

describe("Vibe Code: foto do celular sem extensão no nome", () => {
  it("'1000012345' (image/jpeg) entra como '1000012345.jpg'", async () => {
    setUA(ANDROID);
    render(<VibeFilesBar value="" onChange={() => undefined} />);
    const input = screen.getByTestId("vibe-media-input") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "1000012345", { type: "image/jpeg" })] } });
    await flush();
    expect(addMock).toHaveBeenCalledTimes(1);
    const sent = addMock.mock.calls[0][1][0];
    expect(sent.name).toBe("1000012345.jpg");
    expect(sent.type).toBe("image/jpeg");
  });
});
