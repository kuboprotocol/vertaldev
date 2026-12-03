// @vitest-environment node
// Vertal Visão rápida (2026-12-03): a leitura de uma imagem anexada levava ~47 s (64×64 px!) porque a GPU própria
// fria era tentada primeiro com prazo de 45 s e só depois a reserva (~2 s). Agora:
//  1. arquivos do chat usam a reserva rápida primeiro, com prazo por tentativa (VERTAL_CHAT_FILES_VISION_ORDER/_TIMEOUT_S);
//  2. o chip do Vertal Chat fica "Pronto" assim que a imagem está guardada; o envio espera a descrição (curta).
import { afterEach, describe, expect, it, vi } from "vitest";

const describeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) }, functions: { invoke: vi.fn() }, storage: { from: () => ({}) } } }));
vi.mock("@/lib/chatFiles/client", () => ({
  ChatFilesError: class extends Error { code = ""; extra: Record<string, unknown> = {}; },
  attachChatFiles: vi.fn(),
  cachedChatFilesConfig: () => ({ enabled: true, max_files: 10, max_bytes: 50 * 1024 * 1024, vision: true }),
  uploadChatFileObject: vi.fn(async () => "u/2026/foto.png"),
  registerChatFile: vi.fn(async (i: { name: string }) => ({ file: { id: "f1", name: i.name, size_bytes: 10, mime: "image/png", category: "image", status: "pending", meta: {}, excerpt: null } })),
  describeChatImage: (...a: unknown[]) => describeMock(...a),
}));
vi.mock("@/lib/chatFiles/extract", () => ({
  DEFAULT_EXTRACT_LIMITS: { maxTextChars: 1000, zip: {}, maxVisionImages: 1 },
  extractForChat: vi.fn(async () => ({ text: "", visionImage: "data:image/png;base64,AAAA", info: "1×1" })),
}));

import { addFiles, getAttachments, takeAttachments, waitAttachments, createAttachmentStore } from "../lib/chatFiles/composerStore";
import { loadChatFilesConfig } from "../../supabase/functions/_shared/chatFiles/config";

const OWNER = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const tick = () => new Promise((r) => setTimeout(r, 0));
const READY = { file: { id: "f1", name: "foto.png", size_bytes: 10, mime: "image/png", category: "image", status: "ready", meta: {}, excerpt: "Gato laranja" } };

afterEach(() => describeMock.mockReset());

describe("config da visão dos arquivos", () => {
  it("padrão: reserva rápida primeiro, 20 s por tentativa", () => {
    const c = loadChatFilesConfig({});
    expect(c.visionOrder).toBe("fast");
    expect(c.visionTimeoutMs).toBe(20_000);
  });
  it("VERTAL_GPU_CONFIG pode voltar para a própria primeiro e mudar o prazo (5–60 s)", () => {
    const c = loadChatFilesConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAT_FILES_VISION_ORDER: "own", VERTAL_CHAT_FILES_VISION_TIMEOUT_S: 999 }) });
    expect(c.visionOrder).toBe("own");
    expect(c.visionTimeoutMs).toBe(60_000);
  });
});

describe("Vertal Chat: imagem Pronto na hora", () => {
  it("chip fica Pronto antes da descrição; o envio espera a descrição e leva o registro já descrito", async () => {
    let finish: (v: unknown) => void = () => undefined;
    describeMock.mockImplementation(() => new Promise((r) => { finish = r; }));
    addFiles(OWNER, [new File([new Uint8Array([1, 2, 3])], "foto.png", { type: "image/png" })], null);
    for (let i = 0; i < 6; i++) await tick();
    expect(getAttachments()[0].state).toBe("ready"); // Pronto sem esperar a visão
    expect(getAttachments()[0].record?.status).toBe("pending");
    const sent = waitAttachments(5_000);
    let done = false;
    void sent.then(() => { done = true; });
    await tick();
    expect(done).toBe(false); // envio espera a descrição
    finish(READY);
    await sent;
    const refs = takeAttachments();
    expect(refs[0]).toMatchObject({ id: "f1", status: "ready", excerpt: "Gato laranja" });
  });

  it("a espera da visão no envio tem teto (visionWaitMs)", async () => {
    describeMock.mockImplementation(() => new Promise(() => undefined));
    const store = createAttachmentStore({ backgroundVision: true, awaitVisionOnSend: true, visionWaitMs: 30 });
    store.add(OWNER, [new File([new Uint8Array([1])], "foto.png", { type: "image/png" })], null);
    const t0 = Date.now();
    await store.wait(5_000);
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(store.get()[0].state).toBe("ready");
  });
});
