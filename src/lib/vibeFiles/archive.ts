// Vibe Code · Arquivos — texto EXATO dos arquivos de dentro de um ZIP/TAR/TGZ (para importar no projeto) e
// pasta já extraída → ZIP (para passar pelo mesmo caminho seguro do chat).
//
// A leitura do chat (extract.ts) transforma HTML em texto e corta arquivos para a busca; para importar um
// projeto o agente precisa do conteúdo original. Esta segunda passada só roda DEPOIS de a leitura do chat ter
// conferido o compactado (sem bomba: contador de bytes reais, limites de arquivos/total/profundidade/taxa).
import JSZip from 'jszip';
import { describeChatFile } from '../../../supabase/functions/_shared/chatFiles/catalog';
import { InflateBudget, parseTar, planArchive, tarEntryBytes, type ArchiveEntry, type ArchiveLimits } from '../../../supabase/functions/_shared/chatFiles/archive';
import { looksLikeText } from '../../../supabase/functions/_shared/chatFiles/sniff';
import { cleanImportPath, VIBE_FILES_LIMITS, type VibeArchiveFile } from '../../../supabase/functions/_shared/vibeFiles/core';

const BINARY_CATS = new Set(['image', 'audio', 'video', 'font', 'archive', 'executable', 'model3d', 'design']);
const DEFAULT_LIMITS: ArchiveLimits = { maxEntries: 500, maxTotalBytes: 200 * 1024 * 1024, maxDepth: 2, maxRatio: 200 };

/** Pastas que nunca entram (dependências, build, controle de versão). */
export const SKIP_DIR_RE = /(^|\/)(node_modules|\.git|\.svn|\.hg|__MACOSX|\.next|\.nuxt|\.turbo|\.vercel|\.cache|coverage|\.idea|\.vscode|dist|build|out)(\/|$)/;

const decode = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: false }).decode(b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b);

function wanted(path: string): boolean {
  if (SKIP_DIR_RE.test(path)) return false;
  if (!cleanImportPath(path)) return false;
  const t = describeChatFile(path.split('/').pop() || path);
  return !BINARY_CATS.has(t.cat);
}

function pushText(out: VibeArchiveFile[], path: string, bytes: Uint8Array, total: { chars: number }) {
  if (!looksLikeText(bytes.subarray(0, 4096))) return;
  const content = decode(bytes);
  if (!content.trim() || content.length > VIBE_FILES_LIMITS.maxFileChars) return;
  if (total.chars + content.length > VIBE_FILES_LIMITS.maxTotalChars) return;
  total.chars += content.length;
  out.push({ path, content });
}

async function gunzip(bytes: Uint8Array, budget: InflateBudget): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    budget.take(value.length);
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

/** Arquivos de texto de dentro do compactado (nível de cima), com o conteúdo original. */
export async function readArchiveTexts(file: Blob, name: string, limits: ArchiveLimits = DEFAULT_LIMITS): Promise<VibeArchiveFile[]> {
  const ext = describeChatFile(name).ext;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const budget = new InflateBudget(limits.maxTotalBytes);
  const out: VibeArchiveFile[] = [];
  const total = { chars: 0 };
  if (ext === 'zip') {
    const zip = await JSZip.loadAsync(bytes);
    const entries: ArchiveEntry[] = [];
    const objs = new Map<string, JSZip.JSZipObject>();
    zip.forEach((p, e) => {
      if (e.dir || !wanted(p)) return;
      const d = (e as unknown as { _data?: { uncompressedSize?: number; compressedSize?: number } })._data;
      entries.push({ path: p, size: d?.uncompressedSize ?? 0, compressed: d?.compressedSize });
      objs.set(p, e);
    });
    const plan = planArchive(entries, { ...limits, maxEntryBytes: VIBE_FILES_LIMITS.maxFileChars * 4 });
    if (plan.bomb) return [];
    for (const e of plan.read) {
      const data = await objs.get(e.path)!.async('uint8array');
      budget.take(data.length);
      pushText(out, e.path, data, total);
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }
  let tarBytes: Uint8Array | null = null;
  if (ext === 'tar') tarBytes = bytes;
  else if (ext === 'tgz' || /\.tar\.gz$/i.test(name)) tarBytes = await gunzip(bytes, budget);
  if (!tarBytes) return [];
  const files = parseTar(tarBytes, limits.maxEntries * 4).filter((f) => !f.dir && wanted(f.path));
  const plan = planArchive(files.map((f) => ({ path: f.path, size: f.size })), { ...limits, maxEntryBytes: VIBE_FILES_LIMITS.maxFileChars * 4 });
  for (const e of plan.read) {
    const f = files.find((x) => x.path === e.path)!;
    const data = tarEntryBytes(tarBytes, f);
    budget.take(data.length);
    pushText(out, e.path, data, total);
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Arquivo veio de uma pasta escolhida (webkitdirectory)? Caminho relativo, quando houver. */
export function relativePathOf(f: File): string {
  const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
  return rel && rel.includes('/') ? rel : f.name;
}

export const FOLDER_LIMITS = { maxFiles: 2_000, maxBytes: 150 * 1024 * 1024 } as const;

/**
 * Pasta já extraída (ou vários arquivos soltos de um projeto) → um ZIP. Pula dependências/build/.git, segredos
 * (.env, chaves) e passa dos limites → o resto fica de fora (contado em `skipped`).
 */
export async function zipFolder(files: File[]): Promise<{ file: File; added: number; skipped: number } | null> {
  if (!files.length) return null;
  const zip = new JSZip();
  let added = 0;
  let skipped = 0;
  let bytes = 0;
  const first = relativePathOf(files[0]);
  const folder = first.includes('/') ? first.split('/')[0] : 'projeto';
  for (const f of files) {
    const rel = relativePathOf(f);
    if (SKIP_DIR_RE.test(rel) || !cleanImportPath(rel) || added >= FOLDER_LIMITS.maxFiles || bytes + f.size > FOLDER_LIMITS.maxBytes) {
      skipped++;
      continue;
    }
    zip.file(rel, new Uint8Array(await f.arrayBuffer()));
    added++;
    bytes += f.size;
  }
  if (!added) return null;
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const safe = folder.replace(/[^\w.-]+/g, '-').slice(0, 80) || 'projeto';
  return { file: new File([blob], `${safe}.zip`, { type: 'application/zip' }), added, skipped };
}
