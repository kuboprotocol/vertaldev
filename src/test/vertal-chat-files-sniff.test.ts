// Regressão 2026-12-08 (Android/Chrome, Realme): foto do celular sem extensão e sem tipo ("1000012345", type "")
// virava "Tipo que o chat não abre". Agora o tipo vem dos primeiros bytes.
import { describe, expect, it } from "vitest";
import { needsSniff, sniffFileHead, sniffPickedFile } from "../lib/chatFiles/pickerGuard";

const bytes = (...a: Array<number | string>) => {
  const out: number[] = [];
  for (const x of a) {
    if (typeof x === "number") out.push(x);
    else for (const c of x) out.push(c.charCodeAt(0));
  }
  return new Uint8Array(out);
};
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, "JFIF", 0, 1, 1, 0, 0, 1);
const PNG = bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, "IHDR");
const WEBP = bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 ");
const HEIC = bytes(0, 0, 0, 0x18, "ftypheic", 0, 0, 0, 0);
const MP4 = bytes(0, 0, 0, 0x20, "ftypisom", 0, 0, 2, 0);

describe("sniffFileHead", () => {
  it("reconhece as assinaturas de foto/vídeo do celular", () => {
    expect(sniffFileHead(JPEG)).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(sniffFileHead(PNG)).toEqual({ mime: "image/png", ext: "png" });
    expect(sniffFileHead(WEBP)).toEqual({ mime: "image/webp", ext: "webp" });
    expect(sniffFileHead(HEIC)).toEqual({ mime: "image/heic", ext: "heic" });
    expect(sniffFileHead(MP4)).toEqual({ mime: "video/mp4", ext: "mp4" });
    expect(sniffFileHead(bytes("%PDF-1.7"))).toEqual({ mime: "application/pdf", ext: "pdf" });
    expect(sniffFileHead(bytes("hello world, plain"))).toBeNull();
  });
});

describe("sniffPickedFile", () => {
  it("foto sem extensão e sem tipo vira .jpg image/jpeg (mesmo conteúdo)", async () => {
    const f = new File([JPEG], "1000012345", { type: "" });
    expect(needsSniff(f)).toBe(true);
    const out = await sniffPickedFile(f);
    expect(out.name).toBe("1000012345.jpg");
    expect(out.type).toBe("image/jpeg");
    expect(out.size).toBe(f.size);
    expect(needsSniff(out)).toBe(false);
  });
  it("sem nome nenhum ganha nome", async () => {
    const out = await sniffPickedFile(new File([PNG], "", { type: "" }));
    expect(out.name).toBe("arquivo.png");
    expect(out.type).toBe("image/png");
  });
  it("arquivo já reconhecido volta igual (sem ler bytes)", async () => {
    const f = new File([JPEG], "IMG_20261208.jpg", { type: "image/jpeg" });
    expect(needsSniff(f)).toBe(false);
    expect(await sniffPickedFile(f)).toBe(f);
  });
  it("tipo pelo MIME continua valendo (normalizePickedFile)", async () => {
    const out = await sniffPickedFile(new File([JPEG], "1000012345", { type: "image/jpeg" }));
    expect(out.name).toBe("1000012345.jpg");
  });
  it("conteúdo desconhecido fica como veio", async () => {
    const f = new File([bytes("qualquer coisa aqui")], "dados", { type: "" });
    expect(await sniffPickedFile(f)).toBe(f);
  });
});
