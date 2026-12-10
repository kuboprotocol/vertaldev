// "+" do Vertal Chat → Avatar IA / Video Studio (Laércio, 07/12 23:11: "não tem o + para fazer upload de fotos para
// criar avatares falantes, vídeos a partir de imagem ou foto"). A foto enviada no chat vira a foto do painel que o
// chat abre em seguida; os seletores do Avatar e do Video Studio não usam mais display:none (Android, PR #428/#432).
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, storage: { from: vi.fn() } } }));
vi.mock("../lib/chatFiles/client", () => ({ getChatFile: vi.fn(async (id: string) => ({ file: { id }, url: id === "sem-link" ? null : `https://files.test/${id}.jpg`, download_url: null, parent: null })) }));

import { chatImageAsFile, isImageRef, rememberSentImages, resetSentImages, takeRecentSentImages } from "../lib/chatFiles/sentMedia";

const ref = (id: string, mime = "image/jpeg", cat = "image", status = "ready") => ({ id, name: `${id}.jpg`, size: 10, mime, cat, status });
const ROOT = path.resolve(__dirname, "../..");

afterEach(() => resetSentImages());

describe("foto enviada no chat", () => {
  it("guarda só imagens da última mensagem e entrega uma vez", () => {
    rememberSentImages([ref("a"), ref("doc", "application/pdf", "pdf"), ref("b", "image/png", "other")], 1000);
    expect(takeRecentSentImages(2000).map((r) => r.id)).toEqual(["a", "b"]);
    expect(takeRecentSentImages(2000)).toEqual([]);
  });
  it("mensagem sem imagem não apaga a foto anterior; foto velha (30 min) não entra", () => {
    rememberSentImages([ref("a")], 0);
    rememberSentImages([ref("doc", "application/pdf", "pdf")], 10);
    expect(takeRecentSentImages(31 * 60_000)).toEqual([]);
    rememberSentImages([ref("c")], 0);
    expect(takeRecentSentImages(60_000).map((r) => r.id)).toEqual(["c"]);
  });
  it("bloqueada/falha não entra", () => {
    rememberSentImages([ref("x", "image/jpeg", "image", "blocked"), ref("y", "image/jpeg", "image", "failed")], 0);
    expect(takeRecentSentImages(1)).toEqual([]);
    expect(isImageRef({ cat: "other", mime: "image/webp" })).toBe(true);
  });
  it("baixa como File pelo link assinado; sem link ou erro = null", async () => {
    const fetcher = vi.fn(async () => new Response(new Blob(["jpg"], { type: "image/jpeg" }), { status: 200 })) as unknown as typeof fetch;
    const f = await chatImageAsFile(ref("a"), fetcher);
    expect(f?.name).toBe("a.jpg");
    expect(f?.type).toBe("image/jpeg");
    expect(await chatImageAsFile(ref("sem-link"), fetcher)).toBeNull();
    const bad = vi.fn(async () => new Response("x", { status: 403 })) as unknown as typeof fetch;
    expect(await chatImageAsFile(ref("a"), bad)).toBeNull();
  });
  it("o envio do chat (takeAttachments) guarda as fotos", () => {
    const src = readFileSync(path.join(ROOT, "src/lib/chatFiles/composerStore.ts"), "utf8");
    expect(src).toMatch(/export const takeAttachments = \(\): ChatFileRef\[\] => \{\s*const refs = chatStore\.take\(\);\s*rememberSentImages\(refs\);/);
  });
});

describe("painéis usam a foto e os seletores funcionam no Android", () => {
  const avatar = readFileSync(path.join(ROOT, "src/components/creative/CreativeToolInterface.tsx"), "utf8");
  const studio = readFileSync(path.join(ROOT, "src/components/creative/VideoStudio.tsx"), "utf8");
  it("Avatar IA abre o recorte com a foto do chat", () => {
    expect(avatar).toMatch(/if \(toolKey !== "avatar"\) return;\s*const \[first\] = takeRecentSentImages\(\);/);
    expect(avatar).toContain("setAvatarCropSrc(URL.createObjectURL(file))");
  });
  it("Avatar: Galeria/Tirar foto/Google Fotos são <label htmlFor> de inputs sem display:none", () => {
    for (const id of ["avatar-gallery-input", "avatar-camera-input", "avatar-photos-input"]) {
      expect(avatar).toContain(`<label htmlFor="${id}"`);
      expect(avatar).toMatch(new RegExp(`<input id="${id}" [^>]*className="sr-only"`));
      expect(avatar).not.toContain(`document.getElementById("${id}")?.click()`);
    }
    expect(avatar).not.toMatch(/<input id="avatar-[a-z]+-input" [^>]*className="hidden"/);
  });
  it("Video Studio recebe as fotos do chat e o input não é display:none", () => {
    expect(studio).toMatch(/takeRecentSentImages\(\)\.slice\(0, VIDEO_LIMITS\.maxImages\)/); // MEDIA_V2: a imagem do cartão (takeImagesForVideo) vem primeiro
    expect(studio).toContain("addImages(ok)");
    expect(studio).not.toMatch(/<input ref=\{imageInput\}[^>]*className="hidden"/);
  });
});
