// Vertal Chat · Arquivos — leitura do texto NO NAVEGADOR (de graça, sem teto de CPU de edge function).
// Usa as bibliotecas que o app já tem: pdfjs-dist (PDF), xlsx (planilhas), jszip (ZIP/Office/ODF/EPUB) e os
// importadores do Vertal Office (Word/PowerPoint). Nada é executado: HTML/SVG viram texto; programas nem são lidos.
import JSZip from 'jszip';
import { chatFileType, describeChatFile } from '../../../supabase/functions/_shared/chatFiles/catalog';
import {
  InflateBudget, emailToText, htmlToText, parseEml, parseTar, planArchive, printableStrings, rtfToText, tarEntryBytes, xmlToText,
  type ArchiveEntry, type ArchiveLimits,
} from '../../../supabase/functions/_shared/chatFiles/archive';
import { looksLikeText } from '../../../supabase/functions/_shared/chatFiles/sniff';

export interface ExtractLimits {
  maxTextChars: number;
  zip: ArchiveLimits;
  /** Imagens que vão para a Vertal Visão por envio (inclui as de dentro de compactados). */
  maxVisionImages: number;
}

export const DEFAULT_EXTRACT_LIMITS: ExtractLimits = {
  maxTextChars: 400_000,
  zip: { maxEntries: 500, maxTotalBytes: 200 * 1024 * 1024, maxDepth: 2, maxRatio: 200 },
  maxVisionImages: 10,
};

export interface TreeEntry {
  path: string;
  size: number;
  read: boolean;
  reason?: string;
}

export interface ChildFile {
  path: string;
  name: string;
  size: number;
  text: string;
  info?: string;
  visionImage?: string;
  partial?: boolean;
}

export interface ExtractResult {
  text: string;
  info?: string;
  partial?: boolean;
  meta?: Record<string, unknown>;
  /** Imagem reduzida (JPEG) para a Vertal Visão. */
  visionImage?: string;
  tree?: TreeEntry[];
  children?: ChildFile[];
  bomb?: boolean;
  skipped?: number;
}

const dec = (b: Uint8Array) => {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  return new TextDecoder('utf-8', { fatal: false }).decode(b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b);
};

const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

export async function blobBytes(b: Blob): Promise<Uint8Array> {
  if (typeof b.arrayBuffer === 'function') return new Uint8Array(await b.arrayBuffer());
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(new Error('read_failed'));
    r.readAsArrayBuffer(b);
  });
}

// ─── PDF ────────────────────────────────────────────────────────────────

async function pdfText(bytes: Uint8Array, max: number): Promise<{ text: string; pages: number }> {
  const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const pages: string[] = [];
  let used = 0;
  for (let i = 1; i <= pdf.numPages && used < max; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const text = content.items.map((item: unknown) => {
      const it = item as { str?: string; hasEOL?: boolean };
      return typeof it.str === 'string' ? it.str + (it.hasEOL ? '\n' : ' ') : '';
    }).join('').trim();
    if (text) {
      const block = `[Página ${i}]\n${text}`;
      pages.push(block);
      used += block.length;
    }
  }
  return { text: clip(pages.join('\n\n'), max), pages: pdf.numPages };
}

// ─── Office / ODF / EPUB ────────────────────────────────────────────────

async function officeText(name: string, bytes: Uint8Array): Promise<{ text: string; info?: string }> {
  const ext = describeChatFile(name).ext;
  // Até 10 MB: importadores do Vertal Office (mesma leitura do Notebook). Acima: XML direto do pacote.
  if (bytes.byteLength <= 10 * 1024 * 1024) {
    try {
      const { importBytes } = await import('@/lib/office/importers');
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const r = await importBytes(`x.${ext.startsWith('ppt') || ext.startsWith('pot') || ext === 'ppsx' ? 'pptx' : 'docx'}`, ab);
      if (r.kind === 'doc') return { text: r.doc.blocks.map((b) => (b.type === 'heading' ? `## ${b.text}` : b.type === 'bullet' ? `- ${b.text}` : b.text)).join('\n\n') };
      if (r.kind === 'deck') return { text: r.deck.slides.map((s, i) => `## Slide ${i + 1}: ${s.title}\n${s.bullets.map((b) => `- ${b}`).join('\n')}`).join('\n\n'), info: `${r.deck.slides.length} slides` };
    } catch { /* cai no XML direto */ }
  }
  const zip = await JSZip.loadAsync(bytes);
  const parts = Object.keys(zip.files)
    .filter((f) => /^word\/document\.xml$|^ppt\/slides\/slide\d+\.xml$/.test(f))
    .sort((a, b) => (Number(/(\d+)\.xml$/.exec(a)?.[1]) || 0) - (Number(/(\d+)\.xml$/.exec(b)?.[1]) || 0));
  const texts: string[] = [];
  for (const p of parts) texts.push(xmlToText((await zip.file(p)?.async('string')) ?? '').replace(/<\/?a:t>/g, ''));
  return { text: texts.join('\n\n') };
}

async function odfText(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  return xmlToText((await zip.file('content.xml')?.async('string')) ?? '');
}

async function epubText(bytes: Uint8Array, max: number): Promise<{ text: string; info?: string }> {
  const zip = await JSZip.loadAsync(bytes);
  let order: string[] = [];
  try {
    const container = (await zip.file('META-INF/container.xml')?.async('string')) ?? '';
    const opfPath = /full-path="([^"]+)"/.exec(container)?.[1];
    const opf = opfPath ? (await zip.file(opfPath)?.async('string')) ?? '' : '';
    const base = opfPath?.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
    const manifest = new Map<string, string>();
    for (const m of opf.matchAll(/<item\b[^>]*\bid="([^"]+)"[^>]*\bhref="([^"]+)"/g)) manifest.set(m[1], base + decodeURIComponent(m[2]));
    for (const m of opf.matchAll(/<item\b[^>]*\bhref="([^"]+)"[^>]*\bid="([^"]+)"/g)) if (!manifest.has(m[2])) manifest.set(m[2], base + decodeURIComponent(m[1]));
    order = [...opf.matchAll(/<itemref\b[^>]*\bidref="([^"]+)"/g)].map((m) => manifest.get(m[1])).filter((p): p is string => !!p && !!zip.file(p));
  } catch { /* sem OPF legível */ }
  if (!order.length) order = Object.keys(zip.files).filter((f) => /\.(x?html?)$/i.test(f)).sort();
  const out: string[] = [];
  let used = 0;
  for (const p of order) {
    if (used >= max) break;
    const t = htmlToText((await zip.file(p)?.async('string')) ?? '');
    if (t) {
      out.push(t);
      used += t.length;
    }
  }
  return { text: clip(out.join('\n\n'), max), info: `${order.length} capítulo(s)` };
}

// ─── Planilhas ──────────────────────────────────────────────────────────

async function sheetText(name: string, bytes: Uint8Array, max: number): Promise<{ text: string; info: string }> {
  const XLSX = await import('xlsx');
  const ext = describeChatFile(name).ext;
  const isText = ext === 'csv' || ext === 'tsv' || ext === 'tab';
  const wb = isText ? XLSX.read(dec(bytes), { type: 'string', FS: ext === 'csv' ? undefined : '\t' } as never) : XLSX.read(bytes, { type: 'array' });
  const parts: string[] = [];
  let rowsTotal = 0;
  let used = 0;
  for (const sn of wb.SheetNames) {
    const ws = wb.Sheets[sn];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_csv(ws, { blankrows: false }).split('\n');
    rowsTotal += rows.length;
    const block = `# Aba: ${sn} (${rows.length} linhas)\n${rows.join('\n')}`;
    parts.push(block.slice(0, Math.max(0, max - used)));
    used += block.length;
    if (used >= max) break;
  }
  return { text: parts.join('\n\n'), info: `${wb.SheetNames.length} aba(s), ${rowsTotal} linha(s)` };
}

// ─── Mídia e imagens ────────────────────────────────────────────────────

function mediaDuration(blob: Blob, kind: 'audio' | 'video'): Promise<{ seconds?: number; width?: number; height?: number }> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return resolve({});
    const el = document.createElement(kind);
    const url = URL.createObjectURL(blob);
    const done = (v: { seconds?: number; width?: number; height?: number }) => {
      clearTimeout(t);
      URL.revokeObjectURL(url);
      resolve(v);
    };
    const t = setTimeout(() => done({}), 6_000);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const v = el as HTMLVideoElement;
      done({ seconds: Number.isFinite(el.duration) ? el.duration : undefined, ...(kind === 'video' ? { width: v.videoWidth, height: v.videoHeight } : {}) });
    };
    el.onerror = () => done({});
    el.src = url;
  });
}

export function formatDuration(s?: number): string {
  if (!s || !Number.isFinite(s)) return '';
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}min` : `${m}:${String(sec).padStart(2, '0')}`;
}

/** Imagem → JPEG reduzido (máx. 1600 px) para a Vertal Visão. null quando o navegador não decodifica (HEIC/TIFF). */
export async function imageForVision(blob: Blob, maxSide = 1600): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (typeof document === 'undefined') return null;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('decode_failed'));
      i.src = url;
    });
    const w = img.naturalWidth || 0;
    const h = img.naturalHeight || 0;
    if (!w || !h) return null;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return /^data:image\/jpeg;base64,/.test(dataUrl) ? { dataUrl, width: w, height: h } : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ─── Compactados ────────────────────────────────────────────────────────

interface ZipStream {
  on(ev: 'data', cb: (chunk: Uint8Array) => void): ZipStream;
  on(ev: 'error', cb: (e: Error) => void): ZipStream;
  on(ev: 'end', cb: () => void): ZipStream;
  pause(): ZipStream;
  resume(): ZipStream;
}

interface ZipObjInternal { _data?: { uncompressedSize?: number; compressedSize?: number } }

/** Descompacta um arquivo do ZIP contando bytes DE VERDADE (o cabeçalho pode mentir). */
function inflateZipEntry(entry: JSZip.JSZipObject, budget: InflateBudget, maxEntry: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const parts: Uint8Array[] = [];
    let n = 0;
    let stopped = false;
    // internalStream existe no JSZip 3 (StreamHelper), mas não está nos tipos publicados.
    const h = (entry as unknown as { internalStream(t: 'uint8array'): ZipStream }).internalStream('uint8array');
    h.on('data', (chunk: Uint8Array) => {
      if (stopped) return;
      n += chunk.length;
      try {
        budget.take(chunk.length);
        if (n > maxEntry) throw new Error('archive_limit');
      } catch (e) {
        stopped = true;
        h.pause();
        reject(e);
        return;
      }
      parts.push(chunk);
    })
      .on('error', (e: Error) => !stopped && reject(e))
      .on('end', () => {
        if (stopped) return;
        const out = new Uint8Array(n);
        let o = 0;
        for (const p of parts) {
          out.set(p, o);
          o += p.length;
        }
        resolve(out);
      })
      .resume();
  });
}

async function gunzip(bytes: Uint8Array, budget: InflateBudget): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('gzip_unsupported');
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    try {
      budget.take(value.length);
    } catch (e) {
      await reader.cancel();
      throw e;
    }
    parts.push(value);
    n += value.length;
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

interface ArchiveCtx {
  limits: ExtractLimits;
  budget: InflateBudget;
  depth: number;
  prefix: string;
  tree: TreeEntry[];
  children: ChildFile[];
  vision: { used: number };
  bomb: boolean;
}

async function handleInner(path: string, bytes: Uint8Array, ctx: ArchiveCtx) {
  const name = path.split('/').pop() || path;
  const t = chatFileType(name);
  const full = ctx.prefix + path;
  if (t && (t.extract === 'zip' || t.extract === 'tar' || t.extract === 'gzip') && ctx.depth < ctx.limits.zip.maxDepth) {
    await walkArchive(name, bytes, { ...ctx, depth: ctx.depth + 1, prefix: `${full}/` });
    return;
  }
  if (ctx.children.length >= ctx.limits.zip.maxEntries) return;
  try {
    const r = await extractBytes(name, bytes, { ...ctx.limits, maxTextChars: Math.min(ctx.limits.maxTextChars, 100_000) }, { allowVision: ctx.vision.used < ctx.limits.maxVisionImages, depth: ctx.depth });
    if (r.visionImage) ctx.vision.used += 1;
    if (r.text.trim() || r.visionImage) ctx.children.push({ path: full, name, size: bytes.length, text: r.text, info: r.info, visionImage: r.visionImage, partial: r.partial });
  } catch { /* um arquivo ruim lá dentro não derruba o resto */ }
}

async function walkArchive(name: string, bytes: Uint8Array, ctx: ArchiveCtx): Promise<void> {
  const ext = describeChatFile(name).ext;
  if (ext === 'zip' || ext === 'epub') {
    const zip = await JSZip.loadAsync(bytes);
    const entries: ArchiveEntry[] = [];
    const objs = new Map<string, JSZip.JSZipObject>();
    zip.forEach((p, e) => {
      const d = (e as unknown as ZipObjInternal)._data;
      entries.push({ path: p, size: d?.uncompressedSize ?? 0, compressed: d?.compressedSize, dir: e.dir });
      objs.set(p, e);
    });
    const plan = planArchive(entries, ctx.limits.zip, ctx.depth);
    if (plan.bomb) ctx.bomb = true;
    for (const s of plan.skipped) if (s.reason !== 'dir') ctx.tree.push({ path: ctx.prefix + s.path, size: entries.find((e) => e.path === s.path)?.size ?? 0, read: false, reason: s.reason });
    for (const e of plan.read) {
      ctx.tree.push({ path: ctx.prefix + e.path, size: e.size, read: true });
      const maxEntry = Math.min(ctx.limits.zip.maxEntryBytes ?? 25 * 1024 * 1024, Math.max(e.size, 1) * 1.05 + 65_536);
      const data = await inflateZipEntry(objs.get(e.path)!, ctx.budget, maxEntry);
      await handleInner(e.path, data, ctx);
    }
    return;
  }
  if (ext === 'tar') {
    const files = parseTar(bytes, ctx.limits.zip.maxEntries * 4);
    const plan = planArchive(files.map((f) => ({ path: f.path, size: f.size, dir: f.dir })), ctx.limits.zip, ctx.depth);
    for (const s of plan.skipped) if (s.reason !== 'dir') ctx.tree.push({ path: ctx.prefix + s.path, size: files.find((f) => f.path === s.path)?.size ?? 0, read: false, reason: s.reason });
    for (const e of plan.read) {
      ctx.tree.push({ path: ctx.prefix + e.path, size: e.size, read: true });
      const f = files.find((x) => x.path === e.path)!;
      const data = tarEntryBytes(bytes, f);
      ctx.budget.take(data.length);
      await handleInner(e.path, data, ctx);
    }
    return;
  }
  if (ext === 'gz' || ext === 'tgz') {
    const out = await gunzip(bytes, ctx.budget);
    const inner = ext === 'tgz' || /\.tar\.gz$/i.test(name) ? `${name.replace(/\.(tgz|tar\.gz)$/i, '')}.tar` : name.replace(/\.gz$/i, '');
    if (describeChatFile(inner).ext === 'tar') {
      await walkArchive(inner, out, ctx);
    } else {
      ctx.tree.push({ path: ctx.prefix + inner, size: out.length, read: true });
      await handleInner(inner, out, ctx);
    }
  }
}

function treeText(name: string, tree: TreeEntry[], children: ChildFile[]): string {
  const lines = tree.slice(0, 2_000).map((e) => `${e.read ? '-' : 'x'} ${e.path} (${Math.max(1, Math.round(e.size / 1024))} KB)${e.reason ? ` [não lido: ${e.reason}]` : ''}`);
  return [`Conteúdo do compactado "${name}" (${tree.length} arquivo(s); ${children.length} com texto lido):`, ...lines].join('\n');
}

// ─── Entrada principal ─────────────────────────────────────────────────

/** Lê bytes de um arquivo (enviado ou de dentro de um compactado). */
export async function extractBytes(name: string, bytes: Uint8Array, limits: ExtractLimits = DEFAULT_EXTRACT_LIMITS, o: { allowVision?: boolean; depth?: number; blob?: Blob } = {}): Promise<ExtractResult> {
  const t = describeChatFile(name);
  const max = limits.maxTextChars;
  switch (t.extract) {
    case 'pdf': {
      const r = await pdfText(bytes, max);
      return { text: r.text, info: `${r.pages} página(s)`, meta: { pages: r.pages, ...(r.text.trim() ? {} : { scanned: true }) } };
    }
    case 'office': {
      const r = await officeText(name, bytes);
      return { text: clip(r.text, max), info: r.info };
    }
    case 'odf': {
      if (t.cat === 'spreadsheet') return sheetText(name, bytes, max);
      return { text: clip(await odfText(bytes), max) };
    }
    case 'sheet':
      return sheetText(name, bytes, max);
    case 'rtf':
      return { text: clip(rtfToText(dec(bytes)), max) };
    case 'html':
      return { text: clip(htmlToText(dec(bytes)), max) };
    case 'eml':
      return { text: clip(emailToText(parseEml(dec(bytes))), max) };
    case 'epub':
      return epubText(bytes, max);
    case 'strings':
      return { text: clip(printableStrings(bytes, 5, max), max), partial: true };
    case 'text': {
      if (!looksLikeText(bytes.subarray(0, 4096)) && !(bytes[0] === 0xff || bytes[0] === 0xfe)) return { text: '' };
      const text = dec(bytes);
      return { text: clip(text, max), info: `${text.split('\n').length} linha(s)` };
    }
    case 'vision': {
      if (t.ext === 'svg') {
        // SVG: o texto dos rótulos vale como conteúdo; nunca executado.
        const svgText = xmlToText(dec(bytes).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''));
        const img = o.allowVision !== false ? await imageForVision(new Blob([bytes as BlobPart], { type: 'image/svg+xml' })) : null;
        return { text: svgText ? `[Texto do SVG]\n${clip(svgText, 20_000)}` : '', visionImage: img?.dataUrl, ...(img ? { info: `${img.width}×${img.height}`, meta: { width: img.width, height: img.height } } : {}) };
      }
      const img = o.allowVision !== false ? await imageForVision(o.blob ?? new Blob([bytes as BlobPart], { type: t.mime })) : null;
      return { text: '', visionImage: img?.dataUrl, ...(img ? { info: `${img.width}×${img.height}`, meta: { width: img.width, height: img.height } } : { meta: { browser_decode: false } }) };
    }
    case 'media': {
      const kind = t.cat === 'video' ? 'video' : 'audio';
      const m = await mediaDuration(o.blob ?? new Blob([bytes as BlobPart], { type: t.mime }), kind);
      const dur = formatDuration(m.seconds);
      const dims = m.width && m.height ? `${m.width}×${m.height}` : '';
      const info = [dur, dims].filter(Boolean).join(', ');
      return {
        text: `Arquivo de ${kind === 'video' ? 'vídeo' : 'áudio'} "${name}"${dur ? `, duração ${dur}` : ''}${dims ? `, ${dims}` : ''}, ${Math.max(1, Math.round(bytes.length / 1024))} KB. (Sem transcrição.)`,
        info: info || undefined,
        meta: { ...(m.seconds ? { seconds: Math.round(m.seconds) } : {}), ...(m.width ? { width: m.width, height: m.height } : {}) },
      };
    }
    case 'zip':
    case 'tar':
    case 'gzip': {
      const ctx: ArchiveCtx = { limits, budget: new InflateBudget(limits.zip.maxTotalBytes), depth: o.depth ?? 0, prefix: '', tree: [], children: [], vision: { used: 0 }, bomb: false };
      try {
        await walkArchive(name, bytes, ctx);
      } catch (e) {
        if (!(e instanceof Error && e.message === 'archive_limit')) throw e;
      }
      const skipped = ctx.tree.filter((e) => !e.read).length;
      return {
        text: treeText(name, ctx.tree, ctx.children),
        info: `${ctx.tree.length} arquivo(s)`,
        tree: ctx.tree.slice(0, 2_000),
        children: ctx.children,
        bomb: ctx.bomb,
        skipped,
        meta: { entries: ctx.tree.length, skipped, ...(ctx.bomb ? { bomb: true } : {}) },
      };
    }
    default:
      return { text: '' };
  }
}

export async function extractForChat(file: Blob, name: string, limits: ExtractLimits = DEFAULT_EXTRACT_LIMITS): Promise<ExtractResult> {
  const t = describeChatFile(name);
  if (t.extract === 'none' || t.cat === 'executable') return { text: '' };
  // Mídia: só os metadados (não precisa ler o arquivo inteiro na memória).
  if (t.extract === 'media') return extractBytes(name, new Uint8Array(0), limits, { blob: file }).then((r) => ({ ...r, text: r.text.replace(/, \d+ KB\./, `, ${Math.max(1, Math.round(file.size / 1024))} KB.`) }));
  if (t.extract === 'vision' && t.ext !== 'svg') return extractBytes(name, new Uint8Array(0), limits, { blob: file, allowVision: true });
  const bytes = await blobBytes(file);
  return extractBytes(name, bytes, limits, { blob: file });
}
