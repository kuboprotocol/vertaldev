// Vertal Chat · Arquivos — verificação pelos primeiros bytes (MIME sniffing). Módulo puro.
//
// A extensão diz o que o arquivo DIZ ser; os primeiros bytes dizem o que ele É.
// Regras:
//   • programa (MZ/ELF/Mach-O/WASM) com extensão de imagem, documento, texto etc. → bloqueado (disfarce).
//   • imagem/PDF/ZIP cujo conteúdo não bate com a extensão → guardado só para baixar (não abre no chat).
//   • HTML/SVG nunca rodam no app: abrem em iframe com sandbox sem scripts (ver o visualizador).
import { describeChatFile, type ChatFileCategory } from "./catalog.ts";

export type SniffKind =
  | "pdf" | "zip" | "gzip" | "7z" | "rar" | "png" | "jpeg" | "gif" | "webp" | "bmp" | "ico" | "tiff" | "heic" | "avif"
  | "mp4" | "webm" | "ogg" | "wav" | "mp3" | "flac" | "ole" | "exe" | "elf" | "macho" | "wasm" | "text" | "binary" | "empty";

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len));

/** Texto (UTF-8/ASCII) sem bytes de controle estranhos. */
export function looksLikeText(b: Uint8Array): boolean {
  const n = Math.min(b.length, 4096);
  if (n === 0) return true;
  let bad = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i];
    if (c === 0) return false;
    if (c < 9 || (c > 13 && c < 32)) bad++;
  }
  return bad / n < 0.02;
}

/** Tipo real pelos primeiros bytes (bastam 64; até 4 KB melhora o palpite de texto). */
export function sniffBytes(head: Uint8Array): SniffKind {
  const b = head;
  if (!b || b.length === 0) return "empty";
  if (startsWith(b, [0x25, 0x50, 0x44, 0x46])) return "pdf"; // %PDF
  if (startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]) || startsWith(b, [0x50, 0x4b, 0x07, 0x08])) return "zip";
  if (startsWith(b, [0x1f, 0x8b])) return "gzip";
  if (startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return "7z";
  if (startsWith(b, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return "rar";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return "png";
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "jpeg";
  if (ascii(b, 0, 4) === "GIF8") return "gif";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WAVE") return "wav";
  if (ascii(b, 0, 2) === "BM" && b.length > 14 && b[6] === 0 && b[7] === 0) return "bmp";
  if (startsWith(b, [0x00, 0x00, 0x01, 0x00]) || startsWith(b, [0x00, 0x00, 0x02, 0x00])) return "ico";
  if (startsWith(b, [0x49, 0x49, 0x2a, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2a])) return "tiff";
  if (ascii(b, 4, 4) === "ftyp") {
    const brand = ascii(b, 8, 4);
    if (/^(heic|heix|hevc|hevx|mif1|msf1)$/.test(brand)) return "heic";
    if (/^(avif|avis)$/.test(brand)) return "avif";
    return "mp4"; // mp4, m4a, mov (qt  ), 3gp
  }
  if (startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])) return "webm"; // webm / mkv
  if (ascii(b, 0, 4) === "OggS") return "ogg";
  if (ascii(b, 0, 4) === "fLaC") return "flac";
  if (startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return "ole"; // doc/xls/ppt/msg
  if (ascii(b, 0, 2) === "MZ") return "exe";
  if (startsWith(b, [0x7f, 0x45, 0x4c, 0x46])) return "elf";
  if (startsWith(b, [0xcf, 0xfa, 0xed, 0xfe]) || startsWith(b, [0xfe, 0xed, 0xfa, 0xcf]) || startsWith(b, [0xca, 0xfe, 0xba, 0xbe])) return "macho";
  if (startsWith(b, [0x00, 0x61, 0x73, 0x6d])) return "wasm";
  if (startsWith(b, [0xff, 0xfe]) || startsWith(b, [0xfe, 0xff])) return "text"; // UTF-16 com BOM
  if (ascii(b, 0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "mp3";
  return looksLikeText(b) ? "text" : "binary";
}

/** O que cada extensão aceita como conteúdo real. Ausente = não verificamos (qualquer coisa vale). */
const EXPECTED: Partial<Record<string, SniffKind[]>> = {
  pdf: ["pdf"],
  jpg: ["jpeg"], jpeg: ["jpeg"], jpe: ["jpeg"], jfif: ["jpeg"],
  png: ["png"], apng: ["png"], gif: ["gif"], webp: ["webp"], bmp: ["bmp"], dib: ["bmp"], ico: ["ico", "png"], cur: ["ico"],
  tif: ["tiff"], tiff: ["tiff"], heic: ["heic"], heif: ["heic"], avif: ["avif", "heic"],
  zip: ["zip"], docx: ["zip"], docm: ["zip"], dotx: ["zip"], xlsx: ["zip"], xlsm: ["zip"], xltx: ["zip"], xlsb: ["zip"],
  pptx: ["zip"], pptm: ["zip"], potx: ["zip"], ppsx: ["zip"], odt: ["zip"], ott: ["zip"], ods: ["zip"], ots: ["zip"],
  odp: ["zip"], otp: ["zip"], epub: ["zip"],
  gz: ["gzip"], tgz: ["gzip"], "7z": ["7z"], rar: ["rar"],
  doc: ["ole"], dot: ["ole"], xls: ["ole", "text"], xlt: ["ole"], ppt: ["ole"], pps: ["ole"], pot: ["ole"], msg: ["ole"],
  mp3: ["mp3"], wav: ["wav"], wave: ["wav"], flac: ["flac"], ogg: ["ogg"], oga: ["ogg"], opus: ["ogg"], ogv: ["ogg"],
  m4a: ["mp4"], mp4: ["mp4"], m4v: ["mp4"], mov: ["mp4"], qt: ["mp4"], "3gp": ["mp4"], webm: ["webm"], weba: ["webm"], mkv: ["webm"],
};

const PROGRAM: SniffKind[] = ["exe", "elf", "macho", "wasm"];
/** Categorias que viram texto/visualizador no chat: um programa disfarçado nelas é bloqueado. */
const OPENABLE: ChatFileCategory[] = ["pdf", "document", "spreadsheet", "presentation", "text", "code", "data", "image", "audio", "video", "archive", "ebook", "email", "font"];

export type SniffVerdict =
  | { ok: true; kind: SniffKind; openable: boolean; note?: string }
  | { ok: false; kind: SniffKind; reason: "disguised_program" };

/**
 * Decide o destino do arquivo pelo nome + primeiros bytes:
 *   ok=false → bloqueado (programa disfarçado de outro tipo); o servidor apaga o objeto.
 *   openable=false → guardado só para baixar.
 */
export function verdictFor(name: string, head: Uint8Array): SniffVerdict {
  const kind = sniffBytes(head);
  const t = describeChatFile(name);
  // .bat/.cmd/.ps1/.sh são texto (código): só bloqueia se o CONTEÚDO for um programa binário.
  if (PROGRAM.includes(kind) && OPENABLE.includes(t.cat)) return { ok: false, kind, reason: "disguised_program" };
  if (t.cat === "executable" || PROGRAM.includes(kind)) return { ok: true, kind, openable: false, note: "program" };
  if (!t.known) return { ok: true, kind, openable: kind === "text", note: kind === "text" ? "unknown_text" : "unknown" };
  const expected = EXPECTED[t.ext];
  if (expected && kind !== "empty" && !expected.includes(kind)) return { ok: true, kind, openable: false, note: "mismatch" };
  // Formatos de texto que chegam binários (ex.: .txt com bytes nulos) não abrem como texto.
  if (["text", "code", "data"].includes(t.cat) && t.extract === "text" && kind !== "text" && kind !== "empty") {
    return { ok: true, kind, openable: false, note: "binary_text" };
  }
  return { ok: true, kind, openable: t.preview !== "none" || t.extract !== "none" };
}
