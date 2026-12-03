// Vertal Chat · Arquivos — compactados e formatos "de texto escondido". Módulo puro (sem Deno, sem DOM).
//
//   • planArchive: decide QUAIS arquivos de dentro de um ZIP/TAR ler, com limites de quantidade,
//     total descompactado, profundidade e taxa de compressão (proteção contra "zip bomb").
//   • InflateBudget: conta os bytes descompactados DE VERDADE (o cabeçalho do ZIP pode mentir).
//   • parseTar: lista e lê um .tar (cabeçalhos de 512 bytes).
//   • parseEml: cabeçalhos + corpo de texto de um e-mail .eml (multipart simples, base64/quoted-printable).
//   • htmlToText / xmlToText / rtfToText / printableStrings: texto de HTML, ODF/EPUB, RTF e binários antigos.

export interface ArchiveEntry {
  path: string;
  /** Tamanho descompactado declarado (bytes). */
  size: number;
  /** Tamanho compactado (bytes), quando o formato informa. */
  compressed?: number;
  dir?: boolean;
}

export interface ArchiveLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxDepth: number;
  maxRatio: number;
  /** Teto por arquivo lido de dentro (padrão 25 MB). */
  maxEntryBytes?: number;
}

export type SkipReason = "dir" | "unsafe_path" | "too_many" | "too_big" | "total_limit" | "ratio" | "depth";

export interface ArchivePlan {
  read: ArchiveEntry[];
  skipped: Array<{ path: string; reason: SkipReason }>;
  /** Suspeita de bomba (taxa absurda ou total declarado muito acima do limite): nada é lido. */
  bomb: boolean;
  totalDeclared: number;
}

/** Caminho perigoso: absoluto, com "..", com bytes de controle ou muito longo. */
export function unsafeArchivePath(p: string): boolean {
  if (!p || p.length > 500) return true;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(p)) return true;
  if (p.startsWith("/") || p.startsWith("\\") || /^[a-zA-Z]:[\\/]/.test(p)) return true;
  return p.split(/[\\/]/).some((seg) => seg === "..");
}

/**
 * Plano de leitura. `depth` = nível atual (0 = arquivo enviado). Lê em ordem de tamanho crescente, para que
 * muitos arquivos pequenos (código, textos) entrem antes de um gigante.
 */
export function planArchive(entries: ArchiveEntry[], limits: ArchiveLimits, depth = 0): ArchivePlan {
  const maxEntry = limits.maxEntryBytes ?? 25 * 1024 * 1024;
  const skipped: ArchivePlan["skipped"] = [];
  const read: ArchiveEntry[] = [];
  if (depth > limits.maxDepth) {
    return { read, skipped: entries.map((e) => ({ path: e.path, reason: "depth" as const })), bomb: false, totalDeclared: 0 };
  }
  const files = entries.filter((e) => {
    if (e.dir || /[\\/]$/.test(e.path)) {
      skipped.push({ path: e.path, reason: "dir" });
      return false;
    }
    if (unsafeArchivePath(e.path)) {
      skipped.push({ path: e.path, reason: "unsafe_path" });
      return false;
    }
    return true;
  });
  const totalDeclared = files.reduce((s, e) => s + Math.max(0, e.size || 0), 0);
  // Bomba: algum arquivo com taxa de compressão absurda (10× o limite), ou total declarado 20× acima do limite.
  const ratioBomb = files.some((e) => (e.compressed ?? 0) > 0 && e.size / (e.compressed as number) > limits.maxRatio * 10);
  if (ratioBomb || totalDeclared > limits.maxTotalBytes * 20) {
    return { read, skipped: [...files.map((e) => ({ path: e.path, reason: "ratio" as const })), ...skipped], bomb: true, totalDeclared };
  }
  let used = 0;
  const sorted = [...files].sort((a, b) => (a.size || 0) - (b.size || 0));
  for (const e of sorted) {
    if (read.length >= limits.maxEntries) {
      skipped.push({ path: e.path, reason: "too_many" });
      continue;
    }
    if ((e.compressed ?? 0) > 0 && e.size / (e.compressed as number) > limits.maxRatio) {
      skipped.push({ path: e.path, reason: "ratio" });
      continue;
    }
    if (e.size > maxEntry) {
      skipped.push({ path: e.path, reason: "too_big" });
      continue;
    }
    if (used + e.size > limits.maxTotalBytes) {
      skipped.push({ path: e.path, reason: "total_limit" });
      continue;
    }
    used += e.size;
    read.push(e);
  }
  return { read, skipped, bomb: false, totalDeclared };
}

/** Contador de bytes descompactados de verdade: lança "archive_limit" quando passa do teto. */
export class InflateBudget {
  used = 0;
  constructor(readonly max: number) {}
  take(n: number): void {
    this.used += n;
    if (this.used > this.max) throw new Error("archive_limit");
  }
}

// ─── TAR ────────────────────────────────────────────────────────────────

export interface TarFile {
  path: string;
  size: number;
  offset: number;
  dir: boolean;
}

const dec = new TextDecoder();
const cstr = (b: Uint8Array, at: number, len: number) => {
  const s = b.subarray(at, at + len);
  const z = s.indexOf(0);
  return dec.decode(z >= 0 ? s.subarray(0, z) : s);
};

/** Lista os arquivos de um .tar (ustar/gnu). Não copia o conteúdo. */
export function parseTar(bytes: Uint8Array, maxEntries = 10_000): TarFile[] {
  const out: TarFile[] = [];
  let off = 0;
  let longName: string | null = null;
  while (off + 512 <= bytes.length && out.length < maxEntries) {
    const h = bytes.subarray(off, off + 512);
    if (h.every((x) => x === 0)) break;
    const name = cstr(h, 0, 100);
    const size = parseInt(cstr(h, 124, 12).trim() || "0", 8) || 0;
    const type = String.fromCharCode(h[156] || 48);
    const prefix = cstr(h, 345, 155);
    const dataAt = off + 512;
    if (type === "L") {
      longName = cstr(bytes, dataAt, size);
    } else if (type === "0" || type === "5" || type === "7") {
      const path = longName ?? (prefix ? `${prefix}/${name}` : name);
      out.push({ path, size, offset: dataAt, dir: type === "5" || path.endsWith("/") });
      longName = null;
    } else {
      longName = null; // links, cabeçalhos pax etc.: ignorados
    }
    off = dataAt + Math.ceil(size / 512) * 512;
  }
  return out;
}

export function tarEntryBytes(bytes: Uint8Array, f: TarFile): Uint8Array {
  return bytes.subarray(f.offset, Math.min(bytes.length, f.offset + f.size));
}

// ─── HTML / XML / RTF / binários ────────────────────────────────────────

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

/** HTML → texto (sem scripts/estilos). Só leitura: nada é executado. */
export function htmlToText(html: string): string {
  return decodeEntities(
    String(html ?? "")
      .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/section|\/article)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  ).replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** XML de ODF (content.xml) / EPUB (xhtml) / OOXML → texto, com quebra nos parágrafos. */
export function xmlToText(xml: string): string {
  return decodeEntities(
    String(xml ?? "")
      .replace(/<(text:p|text:h|table:table-row|w:p|a:p|p|h[1-6]|li|div|br)\b[^>]*\/?>/gi, "\n")
      .replace(/<(text:tab|w:tab)\s*\/>/g, "\t")
      .replace(/<text:s\s*\/>/g, " ")
      .replace(/<[^>]+>/g, ""),
  ).replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** RTF → texto (remove grupos de controle, mantém parágrafos e caracteres \'xx / \uN). */
export function rtfToText(rtf: string): string {
  let s = String(rtf ?? "");
  // Grupos que não são texto (fontes, cores, estilos, imagens): remove com contagem de chaves.
  const drop = /^\{(\\\*)?\\(fonttbl|colortbl|stylesheet|info|pict|themedata|colorschememapping|latentstyles|datastore|xmlnstbl|listtable|listoverridetable|rsidtbl|generator)\b/;
  let out = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "{" && drop.test(s.slice(i, i + 40))) {
      let depth = 0;
      for (; i < s.length; i++) {
        if (s[i] === "\\") { i++; continue; }
        if (s[i] === "{") depth++;
        else if (s[i] === "}" && --depth === 0) break;
      }
      continue;
    }
    out += s[i];
  }
  s = out;
  s = s.replace(/\\par[d]?\b ?/g, "\n").replace(/\\line\b ?/g, "\n").replace(/\\tab\b ?/g, "\t");
  s = s.replace(/\\'([0-9a-f]{2})/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
  s = s.replace(/\\u(-?\d+)\??/g, (_m, n) => String.fromCharCode((Number(n) + 65536) % 65536));
  s = s.replace(/\\[a-z]+-?\d* ?/gi, "").replace(/\\([{}\\])/g, "$1").replace(/[{}]/g, "");
  return s.replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Texto legível de binários antigos (.doc, .ppt, .msg, .wps): sequências de caracteres
 * imprimíveis em UTF-16LE e Latin-1. É parcial (sem formatação) e fica marcado assim.
 */
export function printableStrings(bytes: Uint8Array, minLen = 5, maxChars = 400_000): string {
  const out: string[] = [];
  let total = 0;
  const push = (s: string) => {
    const t = s.trim();
    if (t.length >= minLen && /\p{L}{3}/u.test(t)) {
      out.push(t);
      total += t.length;
    }
  };
  let cur = "";
  for (let i = 0; i + 1 < bytes.length && total < maxChars; i += 2) {
    const c = bytes[i] | (bytes[i + 1] << 8);
    if ((c >= 32 && c < 0xd800 && c !== 0xfffd) || c === 9) cur += String.fromCharCode(c);
    else if (c === 10 || c === 13) cur += "\n";
    else {
      push(cur);
      cur = "";
    }
  }
  push(cur);
  if (total < 200) {
    cur = "";
    for (let i = 0; i < bytes.length && total < maxChars; i++) {
      const c = bytes[i];
      if ((c >= 32 && c < 127) || c >= 160 || c === 9 || c === 10 || c === 13) cur += String.fromCharCode(c);
      else {
        push(cur);
        cur = "";
      }
    }
    push(cur);
  }
  return out.join("\n").slice(0, maxChars);
}

// ─── E-mail (.eml) ──────────────────────────────────────────────────────

export interface ParsedEmail {
  subject: string;
  from: string;
  to: string;
  date: string;
  text: string;
  attachments: string[];
}

function decodeQP(s: string): string {
  const bytes: number[] = [];
  const src = s.replace(/=\r?\n/g, "");
  for (let i = 0; i < src.length; i++) {
    if (src[i] === "=" && /^[0-9A-F]{2}$/i.test(src.slice(i + 1, i + 3))) {
      bytes.push(parseInt(src.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = src.charCodeAt(i);
      if (code < 128) bytes.push(code);
      else bytes.push(...new TextEncoder().encode(src[i]));
    }
  }
  return dec.decode(new Uint8Array(bytes));
}

function decodeB64(s: string): string {
  try {
    const bin = atob(s.replace(/\s+/g, ""));
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return dec.decode(u);
  } catch {
    return "";
  }
}

/** Palavras codificadas nos cabeçalhos (=?utf-8?B?...?=). */
function decodeHeaderWords(v: string): string {
  return v.replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_m, _cs, enc: string, data: string) =>
    enc.toUpperCase() === "B" ? decodeB64(data) : decodeQP(data.replace(/_/g, " ")));
}

function splitHeaders(raw: string): { headers: Record<string, string>; body: string } {
  const m = /\r?\n\r?\n/.exec(raw);
  const head = m ? raw.slice(0, m.index) : raw;
  const body = m ? raw.slice(m.index + m[0].length) : "";
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const h = /^([\w-]+):\s*(.*)$/.exec(line);
    if (h) headers[h[1].toLowerCase()] = h[2];
  }
  return { headers, body };
}

function partText(headers: Record<string, string>, body: string, attachments: string[], depth = 0): string {
  const ctype = headers["content-type"] ?? "text/plain";
  const boundary = /boundary="?([^";]+)"?/i.exec(ctype)?.[1];
  if (/^multipart\//i.test(ctype) && boundary && depth < 5) {
    const parts = body.split(`--${boundary}`).slice(1).filter((p) => !p.startsWith("--"));
    const texts = parts.map((p) => {
      const sub = splitHeaders(p.replace(/^\r?\n/, ""));
      return partText(sub.headers, sub.body, attachments, depth + 1);
    }).filter(Boolean);
    // multipart/alternative: o texto puro basta.
    return /alternative/i.test(ctype) ? texts[0] ?? "" : texts.join("\n\n");
  }
  const disp = headers["content-disposition"] ?? "";
  const fname = /filename\*?="?([^";]+)"?/i.exec(disp)?.[1] ?? /name="?([^";]+)"?/i.exec(ctype)?.[1];
  if (/attachment/i.test(disp) || (fname && !/^text\//i.test(ctype))) {
    if (fname) attachments.push(decodeHeaderWords(fname));
    return "";
  }
  if (!/^text\//i.test(ctype)) return "";
  const enc = (headers["content-transfer-encoding"] ?? "").toLowerCase();
  let text = enc === "base64" ? decodeB64(body) : enc === "quoted-printable" ? decodeQP(body) : body;
  if (/^text\/html/i.test(ctype)) text = htmlToText(text);
  return text.trim();
}

export function parseEml(raw: string): ParsedEmail {
  const { headers, body } = splitHeaders(String(raw ?? ""));
  const attachments: string[] = [];
  const text = partText(headers, body, attachments);
  return {
    subject: decodeHeaderWords(headers.subject ?? ""),
    from: decodeHeaderWords(headers.from ?? ""),
    to: decodeHeaderWords(headers.to ?? ""),
    date: headers.date ?? "",
    text,
    attachments,
  };
}

export function emailToText(e: ParsedEmail): string {
  const head = [
    e.subject ? `Assunto: ${e.subject}` : "",
    e.from ? `De: ${e.from}` : "",
    e.to ? `Para: ${e.to}` : "",
    e.date ? `Data: ${e.date}` : "",
    e.attachments.length ? `Anexos: ${e.attachments.join(", ")}` : "",
  ].filter(Boolean);
  return [...head, "", e.text].join("\n").trim();
}
