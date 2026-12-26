// Regressão (2026-12-05, Android/Chrome e app Vertal Dev num Realme): "No chat do Vertal chat não está segurando o
// upload de arquivos, fotos e etc". Duas causas:
//  1. O "+" (Popover em portal) chamava input.click() num <input type=file> com display:none e fechava no mesmo toque:
//     no Android o seletor não abria (mesmo bug do Vibe Code, PR #411).
//  2. Ao voltar do seletor, o swAutoReload via a versão nova do site (deploy) e recarregava a página na hora: os
//     anexos (só na memória) sumiam.
// Agora: opções do menu são <label htmlFor> de inputs sempre montados (sem display:none), "Fotos e vídeos" no celular,
// e a página fica ocupada (pageBusy) com o seletor aberto e enquanto houver anexo no compositor.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const addMock = vi.fn((..._a: unknown[]) => [] as string[]);
let items: Array<{ key: string }> = [];
const listeners = new Set<() => void>();
function setItems(next: Array<{ key: string }>) {
  items = next;
  listeners.forEach((l) => l());
}

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/components/vertal-chat/files/useChatFilesAccess", () => ({ useChatFilesAccess: () => true }));
vi.mock("@/lib/chatFiles/composerStore", () => ({
  addFiles: (...a: unknown[]) => {
    const r = addMock(...a);
    setItems([...items, ...(a[1] as File[]).map((f) => ({ key: f.name }))]);
    return r;
  },
  getAttachments: () => items,
  removeAttachment: vi.fn(),
  subscribeAttachments: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  useAttachments: () => [],
}));
vi.mock("@/lib/chatFiles/i18n", () => ({
  filesText: () => ({
    menuSend: "Enviar arquivos", menuSendHint: "PDF, fotos", menuLibrary: "Meus arquivos", menuMedia: "Fotos e vídeos", menuMediaHint: "Galeria",
    attach: "Anexar arquivos", dropHere: "Solte", defaultPromptOne: "Leia este arquivo", defaultPromptMany: "Leia estes arquivos",
  }),
  formatBytes: (n: number) => `${n} B`,
}));
vi.mock("@/components/vertal-chat/files/events", () => ({
  chatFilesConversation: () => null,
  openChatFile: vi.fn(),
  openChatFilesLibrary: vi.fn(),
}));
vi.mock("@/components/vertal-chat/files/ChatFileIcon", () => ({ ChatFileIcon: () => null }));
vi.mock("@/components/vertal-chat/files/ChatFilesHost", () => ({ ChatFilesHost: () => null }));

import { useState } from "react";
import { ChatFilesBar, ChatFilesMenuItems, chatFilesPickerIds } from "../components/vertal-chat/files/ChatFilesComposer";
import { __resetPickerGuardForTests, holdPageForPicker, normalizePickedFile, releasePickerHold, syncAttachmentsBusy } from "../lib/chatFiles/pickerGuard";
import { __resetPageBusyForTests, isPageBusy, whenPageIdle } from "../lib/pageBusy";
import { installServiceWorkerAutoReload } from "../lib/swAutoReload";

const ANDROID = "Mozilla/5.0 (Linux; Android 15; RMX3933) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
function setUA(ua: string) {
  Object.defineProperty(window.navigator, "userAgent", { configurable: true, get: () => ua });
}

/** O compositor como no VertalChat: faixa de anexos + menu "+" próprio que fecha depois do toque. */
function Harness() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const ids = chatFilesPickerIds(":r1:");
  return (
    <div>
      <ChatFilesBar value={value} onChange={setValue} ids={ids} />
      <button type="button" data-testid="plus" onClick={() => setOpen((v) => !v)}>+</button>
      {open && (
        <div data-testid="menu">
          <ChatFilesMenuItems ids={ids} onDone={() => setOpen(false)} />
        </div>
      )}
      <output data-testid="value">{value}</output>
    </div>
  );
}

beforeEach(() => {
  addMock.mockClear();
  items = [];
  listeners.clear();
  __resetPageBusyForTests();
  __resetPickerGuardForTests();
});
afterEach(() => {
  vi.useRealTimers();
  setUA(DESKTOP);
});

describe("Vertal Chat: '+' abre o seletor do celular e o arquivo fica anexado", () => {
  it("Android: 'Enviar arquivos' é label do input (fora do menu, sem display:none); a foto escolhida entra", () => {
    vi.useFakeTimers();
    setUA(ANDROID);
    render(<Harness />);
    fireEvent.click(screen.getByTestId("plus"));
    const item = screen.getByTestId("chat-pick-files");
    expect(item.tagName).toBe("LABEL");
    const input = document.getElementById(item.getAttribute("for") ?? "") as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.type).toBe("file");
    expect(input.multiple).toBe(true);
    expect(screen.getByTestId("menu").contains(input)).toBe(false);
    expect(input.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    expect(input.style.display).not.toBe("none");

    // O toque no label ativa o input (o navegador abre o seletor; nenhum click() programático).
    const opened = vi.fn();
    input.addEventListener("click", opened);
    fireEvent.click(item);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("menu")).not.toBeNull(); // menu ainda montado durante o toque
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("menu")).toBeNull();
    expect(document.getElementById(input.id)).toBe(input); // input segue montado

    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff])], "IMG_20261205.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [photo] } });
    expect(addMock).toHaveBeenCalledTimes(1);
    expect(addMock.mock.calls[0][0]).toBe("u1");
    expect((addMock.mock.calls[0][1] as File[])[0].name).toBe("IMG_20261205.jpg");
    expect(screen.getByTestId("value").textContent).toBe("Leia este arquivo");
  });

  it("Android: foto sem extensão e sem tipo ('1000012345', type '') entra como .jpg e a página segue ocupada até entrar", async () => {
    setUA(ANDROID);
    render(<Harness />);
    fireEvent.click(screen.getByTestId("plus"));
    const item = screen.getByTestId("chat-pick-media");
    const input = document.getElementById(item.getAttribute("for") ?? "") as HTMLInputElement;
    fireEvent.click(item); // holdPageForPicker
    expect(isPageBusy()).toBe(true);
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])], "1000012345", { type: "" });
    fireEvent.change(input, { target: { files: [photo] } });
    await vi.waitFor(() => expect(addMock).toHaveBeenCalledTimes(1));
    const sent = (addMock.mock.calls[0][1] as File[])[0];
    expect(sent.name).toBe("1000012345.jpg");
    expect(sent.type).toBe("image/jpeg");
    expect(isPageBusy()).toBe(true); // anexo no compositor segura a página
  });

  it("Android: 'Fotos e vídeos' abre a galeria (image/*,video/*)", () => {
    setUA(ANDROID);
    render(<Harness />);
    fireEvent.click(screen.getByTestId("plus"));
    const media = screen.getByTestId("chat-pick-media");
    expect(media.tagName).toBe("LABEL");
    const input = document.getElementById(media.getAttribute("for") ?? "") as HTMLInputElement;
    expect(input.accept).toBe("image/*,video/*");
    expect(input.style.display).not.toBe("none");
  });

  it("computador: sem 'Fotos e vídeos'; 'Enviar arquivos' continua", () => {
    setUA(DESKTOP);
    render(<Harness />);
    fireEvent.click(screen.getByTestId("plus"));
    expect(screen.getByTestId("chat-pick-files").tagName).toBe("LABEL");
    expect(screen.queryByTestId("chat-pick-media")).toBeNull();
  });
});

describe("Vertal Chat: versão nova do site não apaga o anexo ao voltar do seletor", () => {
  function fakeSw() {
    const handlers: Record<string, () => void> = {};
    const update = vi.fn(async () => undefined);
    const sw = {
      controller: {},
      addEventListener: (ev: string, fn: () => void) => {
        handlers[ev] = fn;
      },
      getRegistration: vi.fn(async () => ({ update })),
    };
    return { nav: { serviceWorker: sw } as unknown as Navigator, fire: (ev: string) => handlers[ev]?.() };
  }

  it("seletor aberto + deploy novo: só recarrega depois que a foto foi enviada e saiu do compositor", () => {
    vi.useFakeTimers();
    setUA(ANDROID);
    const reload = vi.fn();
    const { nav, fire } = fakeSw();
    installServiceWorkerAutoReload(nav, document, reload);
    render(<Harness />);
    fireEvent.click(screen.getByTestId("plus"));
    const item = screen.getByTestId("chat-pick-files");
    fireEvent.click(item);
    expect(isPageBusy()).toBe(true); // seletor aberto

    // Versão nova assume enquanto a pessoa escolhe a foto: antes recarregava aqui e o anexo sumia.
    fire("controllerchange");
    expect(reload).not.toHaveBeenCalled();

    const input = document.getElementById(item.getAttribute("for") ?? "") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([new Uint8Array([1])], "foto.jpg", { type: "image/jpeg" })] } });
    expect(items.length).toBe(1);
    expect(reload).not.toHaveBeenCalled(); // anexo no compositor segura a página
    act(() => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(reload).not.toHaveBeenCalled();

    // Enviou (anexos saem do compositor): a versão nova entra depois da folga.
    act(() => setItems([]));
    expect(reload).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("seletor cancelado solta a página (evento cancel) e há teto de tempo", () => {
    vi.useFakeTimers();
    setUA(ANDROID);
    render(<Harness />);
    fireEvent.click(screen.getByTestId("plus"));
    const item = screen.getByTestId("chat-pick-files");
    fireEvent.click(item);
    expect(isPageBusy()).toBe(true);
    const input = document.getElementById(item.getAttribute("for") ?? "") as HTMLInputElement;
    input.dispatchEvent(new Event("cancel"));
    expect(isPageBusy()).toBe(false);

    holdPageForPicker(1_000);
    expect(isPageBusy()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1_001);
    });
    expect(isPageBusy()).toBe(false);
  });

  it("syncAttachmentsBusy: segura com anexo, solta sem anexo; whenPageIdle espera", () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    syncAttachmentsBusy(2);
    whenPageIdle(fn);
    expect(fn).not.toHaveBeenCalled();
    syncAttachmentsBusy(0, 100);
    syncAttachmentsBusy(1); // anexou de novo antes da folga: continua segurando
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(fn).not.toHaveBeenCalled();
    syncAttachmentsBusy(0, 100);
    act(() => {
      vi.advanceTimersByTime(101);
    });
    expect(fn).toHaveBeenCalledTimes(1);
    releasePickerHold(); // sem trava: não faz nada
  });
});

describe("normalizePickedFile: foto do celular sem extensão", () => {
  it("'1000012345' com image/jpeg vira '1000012345.jpg' (mesmo conteúdo)", async () => {
    const f = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], "1000012345", { type: "image/jpeg" });
    const out = normalizePickedFile(f);
    expect(out.name).toBe("1000012345.jpg");
    expect(out.type).toBe("image/jpeg");
    expect(out.size).toBe(4);
  });
  it("nome reconhecido ou tipo vazio: o próprio arquivo", () => {
    const a = new File(["x"], "nota.pdf", { type: "" });
    expect(normalizePickedFile(a)).toBe(a);
    const b = new File(["x"], "semtipo", { type: "" });
    expect(normalizePickedFile(b)).toBe(b);
  });
});
