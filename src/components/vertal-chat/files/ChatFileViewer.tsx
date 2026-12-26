// Vertal Chat · Arquivos — visualizador: abre cada arquivo do jeito certo, sempre com "Baixar" como reserva.
//   PDF → páginas desenhadas pelo pdfjs (funciona no Android, onde o iframe de PDF não abre)
//   Imagem/SVG → <img> (SVG em <img> não roda scripts)
//   Texto/código → destaque de sintaxe (spans, nunca innerHTML) · Markdown → ChatMarkdown · CSV/planilha → tabela
//   Word/PowerPoint/ODF → importadores do Vertal Office · HTML → iframe com sandbox SEM scripts + CSP
//   Áudio/vídeo → players nativos · ZIP/TAR/EPUB → árvore com os arquivos de dentro · E-mail → cabeçalhos + texto
//   Fonte → amostra · Resto → aviso claro + Baixar
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Download, Loader2, Trash2 } from 'lucide-react';
import JSZip from 'jszip';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ChatMarkdown } from '@/components/vertal-chat/ArtifactViews';
import { describeChatFile, CHAT_FILE_CATEGORY_LABEL } from '../../../../supabase/functions/_shared/chatFiles/catalog';
import { emailToText, parseEml } from '../../../../supabase/functions/_shared/chatFiles/archive';
import { deleteChatFile, getChatFile, listChatFiles, readChatFileText, type ChatFileRecord } from '@/lib/chatFiles/client';
import { filesLang, filesText, formatBytes } from '@/lib/chatFiles/i18n';
import { tokenize, type TokenKind } from '@/lib/chatFiles/highlight';
import { cn } from '@/lib/utils';
import { ChatFileIcon } from './ChatFileIcon';
import { openChatFile, chatFileDeleted } from './events';

const TEXT_PREVIEW_MAX = 2 * 1024 * 1024;
const TOKEN_CLASS: Record<TokenKind, string> = {
  comment: 'text-muted-foreground italic',
  string: 'text-emerald-500',
  number: 'text-amber-500',
  keyword: 'text-sky-500 font-semibold',
  tag: 'text-pink-500',
  plain: '',
};

async function fetchBytes(url: string, max = Infinity): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`http_${r.status}`);
  const len = Number(r.headers.get('content-length'));
  if (Number.isFinite(len) && len > max) throw new Error('too_big');
  return new Uint8Array(await r.arrayBuffer());
}

const decode = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: false }).decode(b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b);

function Notice({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-border/60 bg-muted/40 px-4 py-3 text-sm text-muted-foreground">{children}</p>;
}

function CodeView({ text, lang }: { text: string; lang?: string }) {
  const tokens = useMemo(() => tokenize(text, lang ?? 'generic'), [text, lang]);
  return (
    <pre className="max-h-[65vh] overflow-auto rounded-xl bg-muted/50 p-4 text-xs leading-relaxed"><code>
      {tokens.map((tk, i) => (tk.kind === 'plain' ? tk.text : <span key={i} className={TOKEN_CLASS[tk.kind]}>{tk.text}</span>))}
    </code></pre>
  );
}

function TableView({ rows, note }: { rows: string[][]; note?: string }) {
  return (
    <div className="space-y-2">
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="max-h-[65vh] overflow-auto rounded-xl border border-border/60">
        <table className="w-full border-collapse text-xs">
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={i === 0 ? 'bg-muted/60 font-semibold' : 'odd:bg-muted/20'}>
                {r.map((c, j) => <td key={j} className="whitespace-nowrap border-b border-border/40 px-2 py-1">{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PdfPages({ bytes }: { bytes: Uint8Array }) {
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(10);
  const [total, setTotal] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const pdfjs = await import('pdfjs-dist/build/pdf.mjs');
      const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      if (cancelled) return;
      setTotal(pdf.numPages);
      const el = host.current;
      if (!el) return;
      el.innerHTML = '';
      const width = Math.min(900, el.clientWidth || 600);
      for (let i = 1; i <= Math.min(pdf.numPages, shown) && !cancelled; i++) {
        const page = await pdf.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const scale = (width / base.width) * (window.devicePixelRatio > 1 ? 1.5 : 1);
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width);
        canvas.height = Math.floor(vp.height);
        canvas.style.width = '100%';
        canvas.className = 'mb-3 rounded-lg border border-border/40 bg-white';
        el.appendChild(canvas);
        await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp, canvas } as never).promise;
      }
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [bytes, shown]);
  const t = filesText();
  return (
    <div className="max-h-[70vh] overflow-auto">
      <div ref={host} />
      {total > shown && (
        <button type="button" onClick={() => setShown((n) => n + 10)} className="w-full rounded-lg border border-border/60 py-2 text-sm hover:bg-secondary">
          {t.more} ({shown}/{total})
        </button>
      )}
    </div>
  );
}

/** HTML do usuário: iframe com sandbox vazio (sem scripts, sem mesma origem) + CSP que bloqueia rede. */
function SafeHtml({ html }: { html: string }) {
  const doc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:">${html}`;
  return <iframe title="html" sandbox="" srcDoc={doc} referrerPolicy="no-referrer" className="h-[65vh] w-full rounded-xl border border-border/60 bg-white" />;
}

function ArchiveTree({ file }: { file: ChatFileRecord }) {
  const t = filesText();
  const [children, setChildren] = useState<ChatFileRecord[] | null>(null);
  useEffect(() => {
    void listChatFiles({ parent_id: file.id, limit: 100 }).then(setChildren).catch(() => setChildren([]));
  }, [file.id]);
  const tree = (Array.isArray(file.meta?.tree) ? file.meta.tree : []) as Array<{ path: string; size: number; read: boolean; reason?: string }>;
  const byPath = new Map((children ?? []).map((c) => [String(c.meta?.zip_path ?? c.name), c]));
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t.archiveTree} ({tree.length})</p>
      {file.meta?.bomb ? <Notice>{t.bomb}</Notice> : null}
      <ul className="max-h-[60vh] divide-y divide-border/40 overflow-auto rounded-xl border border-border/60 text-xs">
        {tree.map((e) => {
          const child = byPath.get(e.path);
          return (
            <li key={e.path} className="flex items-center gap-2 px-3 py-1.5">
              <ChatFileIcon cat={describeChatFile(e.path).cat} className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              {child ? (
                <button type="button" onClick={() => openChatFile(child.id)} className="min-w-0 flex-1 truncate text-left text-primary hover:underline">{e.path}</button>
              ) : (
                <span className={cn('min-w-0 flex-1 truncate', !e.read && 'text-muted-foreground line-through')}>{e.path}</span>
              )}
              <span className="shrink-0 text-muted-foreground">{formatBytes(e.size)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Body = { kind: 'loading' } | { kind: 'error'; msg: string } | { kind: 'node'; node: ReactNode };

/** Bytes de um arquivo de dentro de um ZIP (para abrir imagens/PDFs de dentro). null quando não dá. */
async function zipChildBytes(parentUrl: string, zipPath: string): Promise<Uint8Array | null> {
  const bytes = await fetchBytes(parentUrl, 200 * 1024 * 1024);
  let zip = await JSZip.loadAsync(bytes);
  const parts = zipPath.split('/');
  // Caminhos aninhados: "a.zip/b.zip/x.png" → abre os ZIPs de dentro em ordem.
  for (let i = 0; i < parts.length; i++) {
    const head = parts.slice(0, i + 1).join('/');
    if (/\.zip$/i.test(head) && zip.file(head) && i < parts.length - 1) {
      zip = await JSZip.loadAsync(await zip.file(head)!.async('uint8array'));
      parts.splice(0, i + 1);
      i = -1;
    }
  }
  const f = zip.file(parts.join('/'));
  return f ? f.async('uint8array') : null;
}

export function ChatFileViewer({ fileId, onClose }: { fileId: string; onClose: () => void }) {
  const t = filesText();
  const lang = filesLang();
  const [file, setFile] = useState<ChatFileRecord | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [body, setBody] = useState<Body>({ kind: 'loading' });
  const objectUrls = useRef<string[]>([]);

  useEffect(() => {
    let alive = true;
    const blobUrl = (bytes: Uint8Array, type: string) => {
      const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
      objectUrls.current.push(u);
      return u;
    };
    (async () => {
      setBody({ kind: 'loading' });
      const g = await getChatFile(fileId);
      if (!alive) return;
      const f = g.file;
      setFile(f);
      setDownloadUrl(g.download_url);
      const d = describeChatFile(f.name, f.mime);
      const openable = f.meta?.openable !== false;
      const set = (node: ReactNode) => alive && setBody({ kind: 'node', node });
      const textFromServer = async () => {
        const parts: string[] = [];
        let next: number | null = 0;
        for (let i = 0; i < 4 && next !== null; i++) {
          const r = await readChatFileText(f.id, next);
          parts.push(r.text);
          next = r.next;
        }
        return { text: parts.join('\n'), more: next !== null };
      };

      // Arquivo de dentro de um compactado: imagem/PDF saem do ZIP; o resto mostra o texto lido.
      if (f.parent_id) {
        if ((d.preview === 'image' || d.preview === 'svg' || d.preview === 'pdf') && g.url && g.parent?.ext === 'zip') {
          const bytes = await zipChildBytes(g.url, String(f.meta?.zip_path ?? f.name)).catch(() => null);
          if (bytes && d.preview === 'pdf') return set(<PdfPages bytes={bytes} />);
          if (bytes) return set(<img src={blobUrl(bytes, d.mime)} alt={f.name} className="mx-auto max-h-[70vh] rounded-xl object-contain" />);
        }
        const r = await textFromServer();
        return set(r.text ? <CodeView text={r.text} lang={d.lang} /> : <Notice>{t.noPreview}</Notice>);
      }

      if (!openable || !g.url) return set(<Notice>{d.known ? t.noPreview : t.unknownType}</Notice>);
      const url = g.url;
      switch (d.preview) {
        case 'image':
        case 'svg':
          return set(
            <img
              src={url}
              alt={f.name}
              className="mx-auto max-h-[70vh] rounded-xl object-contain"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).replaceWith(Object.assign(document.createElement('p'), { className: 'text-sm text-muted-foreground', textContent: t.browserNoPreview }));
              }}
            />,
          );
        case 'audio':
          return set(<audio controls preload="metadata" src={url} className="w-full" />);
        case 'video':
          return set(<video controls playsInline preload="metadata" src={url} className="max-h-[70vh] w-full rounded-xl bg-black" />);
        case 'pdf':
          return set(<PdfPages bytes={await fetchBytes(url, 200 * 1024 * 1024)} />);
        case 'text':
        case 'code':
        case 'markdown': {
          const bytes = await fetchBytes(url, Infinity);
          const cut = bytes.length > TEXT_PREVIEW_MAX;
          const text = decode(cut ? bytes.subarray(0, TEXT_PREVIEW_MAX) : bytes);
          const view = d.ext === 'rtf'
            ? <CodeView text={(await import('../../../../supabase/functions/_shared/chatFiles/archive')).rtfToText(text)} />
            : d.preview === 'markdown' ? <div className="max-h-[65vh] overflow-auto rounded-xl border border-border/60 p-4"><ChatMarkdown text={text} /></div> : <CodeView text={text} lang={d.lang} />;
          return set(<div className="space-y-2">{cut && <p className="text-xs text-muted-foreground">{t.textCut}</p>}{view}</div>);
        }
        case 'html': {
          const bytes = await fetchBytes(url, TEXT_PREVIEW_MAX);
          return set(<SafeHtml html={decode(bytes)} />);
        }
        case 'csv':
        case 'sheet': {
          const XLSX = await import('xlsx');
          const bytes = await fetchBytes(url, 50 * 1024 * 1024);
          const wb = d.preview === 'csv' ? XLSX.read(decode(bytes), { type: 'string' }) : XLSX.read(bytes, { type: 'array' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = (XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false }) as unknown[][]).slice(0, 200).map((r) => r.slice(0, 40).map((c) => String(c ?? '')));
          return set(<TableView rows={rows} note={`${wb.SheetNames.length > 1 ? `${wb.SheetNames[0]} (1/${wb.SheetNames.length}) · ` : ''}${t.sheetSample}`} />);
        }
        case 'office': {
          const bytes = await fetchBytes(url, 50 * 1024 * 1024);
          if (d.extract === 'odf') {
            const zip = await JSZip.loadAsync(bytes);
            const { xmlToText } = await import('../../../../supabase/functions/_shared/chatFiles/archive');
            return set(<CodeView text={xmlToText((await zip.file('content.xml')?.async('string')) ?? '')} />);
          }
          const { importBytes } = await import('@/lib/office/importers');
          const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          const isDeck = d.cat === 'presentation';
          const r = await importBytes(isDeck ? 'x.pptx' : 'x.docx', ab);
          if (r.kind === 'doc') {
            return set(
              <article className="max-h-[65vh] space-y-3 overflow-auto rounded-xl border border-border/60 bg-card p-5 text-sm leading-relaxed">
                {r.doc.blocks.map((b, i) => (b.type === 'heading' ? <h3 key={i} className="text-base font-semibold">{b.text}</h3> : b.type === 'bullet' ? <p key={i}>• {b.text}</p> : <p key={i}>{b.text}</p>))}
              </article>,
            );
          }
          if (r.kind === 'deck') {
            return set(
              <ol className="max-h-[65vh] space-y-3 overflow-auto">
                {r.deck.slides.map((s, i) => (
                  <li key={i} className="rounded-xl border border-border/60 bg-card p-4">
                    <p className="text-xs text-muted-foreground">{i + 1}</p>
                    <p className="font-semibold">{s.title}</p>
                    <ul className="mt-1 list-disc pl-5 text-sm">{s.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>
                  </li>
                ))}
              </ol>,
            );
          }
          return set(<Notice>{t.noPreview}</Notice>);
        }
        case 'email': {
          const bytes = await fetchBytes(url, TEXT_PREVIEW_MAX);
          return set(<CodeView text={emailToText(parseEml(decode(bytes)))} />);
        }
        case 'archive':
          return set(<ArchiveTree file={f} />);
        case 'font': {
          const family = `vtlfont-${f.id.slice(0, 8)}`;
          try {
            const face = new FontFace(family, `url(${url})`);
            await face.load();
            document.fonts.add(face);
          } catch {
            return set(<Notice>{t.browserNoPreview}</Notice>);
          }
          return set(<div style={{ fontFamily: family }} className="space-y-2 rounded-xl border border-border/60 p-5"><p className="text-4xl">Aa Bb Cc 123</p><p className="text-lg">Vertal Chat — à é ü ñ ç</p></div>);
        }
        default: {
          // Sem visualizador: se o servidor leu algum texto (ex.: .doc antigo), mostra; senão, Baixar.
          if (f.status === 'ready') {
            const r = await textFromServer();
            if (r.text) return set(<div className="space-y-2">{f.meta?.partial ? <p className="text-xs text-muted-foreground">{t.partialText}</p> : null}<CodeView text={r.text} /></div>);
          }
          return set(<Notice>{d.known ? t.noPreview : t.unknownType}</Notice>);
        }
      }
    })().catch(() => alive && setBody({ kind: 'error', msg: t.loadError }));
    return () => {
      alive = false;
      objectUrls.current.forEach((u) => URL.revokeObjectURL(u));
      objectUrls.current = [];
    };
  }, [fileId, t]);

  const d = file ? describeChatFile(file.name, file.mime) : null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] w-[calc(100vw-1rem)] max-w-4xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-6 text-base">
            <ChatFileIcon cat={d?.cat ?? 'other'} className="h-4 w-4 shrink-0" />
            <span className="truncate">{file?.name ?? t.loading}</span>
          </DialogTitle>
          <DialogDescription className="text-xs">
            {file ? [CHAT_FILE_CATEGORY_LABEL[lang][(d?.cat ?? 'other') as keyof (typeof CHAT_FILE_CATEGORY_LABEL)['pt']], formatBytes(file.size_bytes), typeof file.meta?.info === 'string' ? file.meta.info : '', file.source === 'chat_generated' ? t.fromChat : file.parent_id ? t.insideArchive : t.uploaded].filter(Boolean).join(' · ') : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {downloadUrl && (
            <a href={downloadUrl} download={file?.name} rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 px-3 py-1.5 text-xs font-medium hover:border-primary/50">
              <Download className="h-3.5 w-3.5" /> {t.download}
            </a>
          )}
          {file && (
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm(t.deleteConfirm)) return;
                try {
                  await deleteChatFile(file.id);
                  chatFileDeleted(file.id); // CHAT_FILES_REFRESH: "Meus arquivos" aberto tira o item na hora
                  onClose();
                } catch { /* fica aberto */ }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 px-3 py-1.5 text-xs font-medium text-destructive hover:border-destructive/50"
            >
              <Trash2 className="h-3.5 w-3.5" /> {t.delete}
            </button>
          )}
        </div>
        <div className="min-h-[8rem]">
          {body.kind === 'loading' && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {t.loading}</p>
          )}
          {body.kind === 'error' && <Notice>{body.msg}</Notice>}
          {body.kind === 'node' && body.node}
        </div>
      </DialogContent>
    </Dialog>
  );
}
