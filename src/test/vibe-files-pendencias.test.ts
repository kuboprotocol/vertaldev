// @vitest-environment node
// Vibe Code · Arquivos — pendências do teste ao vivo (2026-12-02):
//  1. imagem ficava "Lendo…" 20–50 s esperando a Vertal Visão → chip "Pronto" assim que está guardada; o servidor
//     espera a descrição antes de usar;
//  2. "+" em inglês porque seguia o navegador → português por padrão (Ajustes/perfil podem trocar);
//  3. resposta do agente com o rótulo solto "observação sobre a imagem" → "message" que é só rótulo sai.
import { afterEach, describe, expect, it, vi } from "vitest";

const describeMock = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) }, functions: { invoke: vi.fn() }, storage: { from: () => ({}) } } }));
vi.mock("@/lib/chatFiles/client", () => ({
  ChatFilesError: class extends Error { code = ""; extra: Record<string, unknown> = {}; },
  attachChatFiles: vi.fn(),
  cachedChatFilesConfig: () => ({ enabled: true, max_files: 10, max_bytes: 50 * 1024 * 1024, vision: true }),
  uploadChatFileObject: vi.fn(async () => "u/2026/logo.png"),
  registerChatFile: vi.fn(async (i: { name: string }) => ({ file: { id: "f1", name: i.name, size_bytes: 10, mime: "image/png", category: "image", status: "pending", meta: {}, excerpt: null } })),
  describeChatImage: (...a: unknown[]) => describeMock(...a),
}));
vi.mock("@/lib/chatFiles/extract", () => ({
  DEFAULT_EXTRACT_LIMITS: { maxTextChars: 1000, zip: {}, maxVisionImages: 1 },
  extractForChat: vi.fn(async () => ({ text: "", visionImage: "data:image/png;base64,AAAA", info: "1×1" })),
}));

import { createAttachmentStore } from "../lib/chatFiles/composerStore";
import { pickFilesLang, filesText } from "../lib/chatFiles/i18n";
import { isLabelOnlyNote, vibeFilesCleanActions, vibeFilesPromptBlock } from "../../supabase/functions/_shared/vibeFiles/core";
import { vibeFilesForRequest, waitForVision } from "../../supabase/functions/_shared/vibeFiles/server";
import { VIBE_FILES_OWNER_IDS } from "../../supabase/functions/_shared/vibeFiles/config";

const OWNER = VIBE_FILES_OWNER_IDS[0];
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => describeMock.mockReset());

describe("1. imagem fica Pronto sem esperar a Vertal Visão", () => {
  it("Vibe Code (backgroundVision): Pronto e envio liberado enquanto a descrição roda; registro atualiza no fim", async () => {
    let finish: (v: unknown) => void = () => undefined;
    describeMock.mockImplementation(() => new Promise((r) => { finish = r; }));
    const store = createAttachmentStore({ backgroundVision: true });
    store.add(OWNER, [new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" })], null);
    await store.wait(1_000); // não fica preso na visão
    expect(store.get()[0].state).toBe("ready");
    expect(store.busy()).toBe(false);
    expect(store.visionPending()).toBe(1);
    finish({ file: { id: "f1", name: "logo.png", size_bytes: 10, mime: "image/png", category: "image", status: "ready", meta: {}, excerpt: "Quadrado roxo" } });
    await tick();
    await tick();
    expect(store.get()[0].record?.status).toBe("ready");
    expect(store.get()[0].excerpt).toBe("Quadrado roxo");
    expect(store.visionPending()).toBe(0);
  });

  it("Vertal Chat (padrão): continua esperando a descrição como antes", async () => {
    describeMock.mockResolvedValue({ file: { id: "f1", name: "logo.png", size_bytes: 10, mime: "image/png", category: "image", status: "ready", meta: {}, excerpt: "x" } });
    const store = createAttachmentStore();
    store.add(OWNER, [new File([new Uint8Array([1])], "logo.png", { type: "image/png" })], null);
    await store.wait(1_000);
    expect(describeMock).toHaveBeenCalledTimes(1);
    expect(store.get()[0].state).toBe("ready");
    expect(store.get()[0].record?.status).toBe("ready");
  });

  it("servidor espera a imagem 'pending' ficar pronta e usa a descrição", async () => {
    let reads = 0;
    const pending = { id: "aaaaaaaa-1111-4111-8111-111111111111", user_id: OWNER, parent_id: null, name: "logo.png", ext: "png", mime: "image/png", category: "image", size_bytes: 1000, storage_path: `${OWNER}/x/logo.png`, status: "pending", meta: {}, text_chars: 0, chunk_count: 0, excerpt: null };
    const admin = {
      from: (table: string) => {
        const q: Record<string, unknown> = {};
        const self = () => q;
        Object.assign(q, { select: self, eq: self, in: self, order: self, limit: self,
          then: (res: (v: unknown) => void) => {
            if (table === "vertal_chat_file_chunks") return res({ data: [{ idx: 0, content: "[Descrição da imagem pela Vertal Visão]\nQuadrado roxo liso" }], error: null });
            reads++;
            res({ data: [{ ...pending, status: reads >= 3 ? "ready" : "pending", chunk_count: reads >= 3 ? 1 : 0 }], error: null });
          } });
        return q;
      },
      storage: { from: () => ({}) },
    };
    const steps: Array<Record<string, unknown>> = [];
    const st = await vibeFilesForRequest(admin, { VERTAL_VIBE_FILES_ASSETS: "off" }, { userId: OWNER, prompt: "use a imagem", raw: { ids: [pending.id] }, treeLength: 1, send: (e) => steps.push(e), sleep: async () => undefined });
    expect(st.items[0].status).toBe("ready");
    expect(st.items[0].excerpt).toBe("Quadrado roxo liso");
    expect(steps.some((s) => s.title === "Imagem descrita pela Vertal Visão")).toBe(true);
  });

  it("waitForVision para no limite de tempo", async () => {
    const admin = { from: () => { const q: Record<string, unknown> = {}; const s = () => q; Object.assign(q, { select: s, eq: s, in: s, then: (r: (v: unknown) => void) => r({ data: [{ id: "x", status: "pending" }], error: null }) }); return q; } };
    const slept: number[] = [];
    const out = await waitForVision(admin, OWNER, ["x"], { maxMs: 4_000, sleep: async (ms) => { slept.push(ms); } });
    expect(out.get("x")?.status).toBe("pending");
    expect(slept.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(4_500);
  });
});

describe("2. textos do + em português por padrão", () => {
  it("navegador em inglês não muda nada: sem Ajustes/perfil → pt", () => {
    expect(pickFilesLang(null, null)).toBe("pt");
    expect(pickFilesLang("auto", null)).toBe("pt");
  });
  it("Ajustes ou perfil escolhem en/es (inglês continua opção)", () => {
    expect(pickFilesLang("en", null)).toBe("en");
    expect(pickFilesLang(null, "es-ES")).toBe("es");
    expect(pickFilesLang("pt-BR", "en")).toBe("pt");
  });
  it("filesText padrão (ambiente sem idioma salvo) é português", () => {
    expect(filesText().menuSend).toBe("Enviar arquivos");
    expect(filesText().ready).toBe("Pronto");
    expect(filesText().reading).toBe("Lendo…");
  });
});

describe("3. rótulo solto na resposta", () => {
  it("'observação sobre a imagem' e parecidos são só rótulo", () => {
    for (const t of ["observação sobre a imagem", "Observação sobre a imagem:", "obs.:", "nota ao usuário", "Descrição (Vertal Visão)", "Nota sobre o anexo", "", "  - observações  "]) {
      expect(isLabelOnlyNote(t), t).toBe(true);
    }
  });
  it("frases de verdade passam", () => {
    for (const t of ["A logo é um quadrado roxo liso; deixei 48 px no topo.", "Observação: a imagem é bem pequena, aumentei para 64 px.", "Guarde a chave STRIPE_KEY no Cofre."]) {
      expect(isLabelOnlyNote(t), t).toBe(false);
    }
  });
  it("vibeFilesCleanActions tira só as 'message' de rótulo, e só com anexos no pedido", () => {
    const actions = [
      { type: "read_file", path: "index.html" },
      { type: "message", reason: "observação sobre a imagem" },
      { type: "message", reason: "Usei a logo no topo com 48 px." },
      { type: "edit_file", path: "index.html", reason: "observação sobre a imagem" },
    ];
    const off = actions.map((a) => ({ ...a }));
    expect(vibeFilesCleanActions({ enabled: false }, off)).toBe(0);
    expect(off).toHaveLength(4);
    expect(vibeFilesCleanActions({ enabled: true }, actions)).toBe(1);
    expect(actions.map((a) => a.reason)).toEqual([undefined, "Usei a logo no topo com 48 px.", "observação sobre a imagem"]);
  });
  it("o bloco de DADOS não traz mais 'obs.:' e manda não copiar os rótulos", () => {
    const block = vibeFilesPromptBlock([{ id: "a", name: "logo.png", cat: "image", size: 2048, status: "ready", note: "sem descrição da Vertal Visão" }]);
    expect(block).not.toContain("obs.:");
    expect(block).toContain("nota interna (não repita ao usuário)");
    expect(block).toContain("nunca os copie na resposta");
  });
});
