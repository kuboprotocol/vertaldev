// Regressão (2026-12-04, Android/Chrome num Realme): no Vibe Code, "+" → "Enviar arquivos" não abria o seletor de
// arquivos do celular. O menu (Popover em portal) chamava input.click() num <input type=file> com display:none e
// fechava no mesmo toque. Agora cada opção é um <label htmlFor> do input (o navegador abre o seletor sozinho), o input
// fica montado fora do menu e sem display:none, o menu só fecha depois do toque, o celular ganha "Fotos e vídeos"
// e "Enviar pasta" some onde o aparelho não escolhe pastas.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const addMock = vi.fn((..._a: unknown[]) => [] as string[]);

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), loading: vi.fn(() => "t") }) }));
vi.mock("@/lib/vibeFiles/store", () => ({
  addVibeLibraryFile: vi.fn(async () => true),
  useVibeAttachments: () => [],
  vibeFilesStore: { add: (...a: unknown[]) => addMock(...a), get: () => [], remove: vi.fn(), subscribe: () => () => undefined },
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
vi.mock("@/components/vertal-chat/files/ChatFilesLibrary", () => ({ ChatFilesLibrary: () => <div data-testid="library" /> }));

import { canPickFolder, isMobileDevice, MOBILE_MEDIA_ACCEPT, pickOptions } from "../lib/vibeFiles/picker";
import { VibeFilesBar } from "../components/vibe-files/VibeFilesBar";

const ANDROID = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

function setUA(ua: string) {
  Object.defineProperty(window.navigator, "userAgent", { configurable: true, get: () => ua });
}

describe("picker.ts: opções por aparelho", () => {
  it("Android: Enviar arquivos + Fotos e vídeos + Meus arquivos, sem Enviar pasta", () => {
    const d = { userAgent: ANDROID, directoryInput: true };
    expect(isMobileDevice(d)).toBe(true);
    expect(canPickFolder(d)).toBe(false);
    expect(pickOptions(d)).toEqual(["files", "media", "library"]);
  });
  it("computador com webkitdirectory: Enviar arquivos + Enviar pasta + Meus arquivos", () => {
    expect(pickOptions({ userAgent: DESKTOP, directoryInput: true })).toEqual(["files", "folder", "library"]);
    expect(pickOptions({ userAgent: DESKTOP, directoryInput: false })).toEqual(["files", "library"]);
  });
  it("iPad (se apresenta como Mac, com toque) e tela de toque contam como celular", () => {
    expect(isMobileDevice({ userAgent: IPAD, maxTouchPoints: 5 })).toBe(true);
    expect(isMobileDevice({ userAgent: IPAD, maxTouchPoints: 0 })).toBe(false);
    expect(isMobileDevice({ userAgent: DESKTOP, coarsePointer: true })).toBe(true);
  });
  it("galeria aceita fotos e vídeos", () => {
    expect(MOBILE_MEDIA_ACCEPT).toBe("image/*,video/*");
  });
});

describe("VibeFilesBar: o seletor do aparelho abre pelo toque", () => {
  beforeEach(() => {
    addMock.mockClear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    setUA(DESKTOP);
  });

  it("Android: 'Enviar arquivos' é um label do input (fora do menu, sem display:none) e o arquivo escolhido sobe", () => {
    setUA(ANDROID);
    render(<VibeFilesBar value="" onChange={() => undefined} />);
    fireEvent.click(screen.getByTestId("vibe-files-plus"));
    const menu = screen.getByTestId("vibe-files-menu");
    const item = screen.getByTestId("vibe-pick-files");
    expect(item.tagName).toBe("LABEL");
    const input = document.getElementById(item.getAttribute("for") ?? "") as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.type).toBe("file");
    expect(input.multiple).toBe(true);
    expect(menu.contains(input)).toBe(false);
    expect(input.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(input.style.display).not.toBe("none");
    expect(input.hasAttribute("webkitdirectory")).toBe(false);

    // Toque no item: o navegador ativa o input pelo label (sem click() programático).
    const opened = vi.fn();
    input.addEventListener("click", opened);
    fireEvent.click(item);
    expect(opened).toHaveBeenCalledTimes(1);
    // O menu continua montado durante o toque e só fecha depois.
    expect(screen.queryByTestId("vibe-files-menu")).not.toBeNull();
    act(() => {
      vi.runAllTimers();
    });
    expect(screen.queryByTestId("vibe-files-menu")).toBeNull();
    // O input segue montado depois que o menu fecha: o arquivo escolhido chega ao envio.
    expect(document.getElementById(input.id)).toBe(input);
    const file = new File([new Uint8Array([1, 2, 3])], "foto.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(addMock).toHaveBeenCalledTimes(1);
    expect(addMock.mock.calls[0][0]).toBe("u1");
    expect((addMock.mock.calls[0][1] as File[])[0].name).toBe("foto.jpg");
  });

  it("Android: 'Fotos e vídeos' abre a galeria e 'Enviar pasta' não aparece", () => {
    setUA(ANDROID);
    render(<VibeFilesBar value="" onChange={() => undefined} />);
    fireEvent.click(screen.getByTestId("vibe-files-plus"));
    const media = screen.getByTestId("vibe-pick-media");
    const input = document.getElementById(media.getAttribute("for") ?? "") as HTMLInputElement;
    expect(input.accept).toBe("image/*,video/*");
    expect(screen.queryByTestId("vibe-pick-folder")).toBeNull();
    expect(screen.queryByTestId("vibe-folder-input")).toBeNull();
  });

  it("computador: 'Enviar pasta' continua (input próprio com webkitdirectory); 'Enviar arquivos' sem webkitdirectory", () => {
    setUA(DESKTOP);
    // Chrome/Firefox/Safari de computador têm webkitdirectory; o jsdom não.
    Object.defineProperty(HTMLInputElement.prototype, "webkitdirectory", { configurable: true, value: false, writable: true });
    render(<VibeFilesBar value="" onChange={() => undefined} />);
    delete (HTMLInputElement.prototype as unknown as { webkitdirectory?: boolean }).webkitdirectory;
    fireEvent.click(screen.getByTestId("vibe-files-plus"));
    const folder = document.getElementById(screen.getByTestId("vibe-pick-folder").getAttribute("for") ?? "") as HTMLInputElement;
    expect(folder.hasAttribute("webkitdirectory")).toBe(true);
    const files = document.getElementById(screen.getByTestId("vibe-pick-files").getAttribute("for") ?? "") as HTMLInputElement;
    expect(files.hasAttribute("webkitdirectory")).toBe(false);
    expect(screen.queryByTestId("vibe-pick-media")).toBeNull();
  });

  it("toque fora fecha o menu; Meus arquivos abre a biblioteca", async () => {
    vi.useRealTimers();
    render(<VibeFilesBar value="" onChange={() => undefined} />);
    fireEvent.click(screen.getByTestId("vibe-files-plus"));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId("vibe-files-menu")).toBeNull();
    fireEvent.click(screen.getByTestId("vibe-files-plus"));
    fireEvent.click(screen.getByTestId("vibe-pick-library"));
    expect(screen.queryByTestId("vibe-files-menu")).toBeNull();
    expect(await screen.findByTestId("library")).toBeTruthy();
  });
});
