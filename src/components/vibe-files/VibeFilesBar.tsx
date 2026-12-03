// Vibe Code · Arquivos — botão "+" e faixa de anexos do compositor do Vibe Code (aba AGENTE).
// Reusa o sistema de arquivos do Vertal Chat (envio, leitura, visualizador, "Meus arquivos"); só aparece com a
// conta liberada (VERTAL_CHAT_FILES_* + VERTAL_VIBE_FILES_*). Fora disso o pai nem monta este componente.
import { lazy, Suspense, useMemo, useRef, useState, type DragEvent } from 'react';
import { FileUp, FolderOpen, FolderUp, Loader2, Plus, ShieldAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChatFileIcon } from '@/components/vertal-chat/files/ChatFileIcon';
import { closeChatFile, openChatFile, useFilesUi } from '@/components/vertal-chat/files/events';
import { cachedChatFilesConfig, type ChatFileRecord } from '@/lib/chatFiles/client';
import type { Attachment } from '@/lib/chatFiles/composerStore';
import { filesText, formatBytes } from '@/lib/chatFiles/i18n';
import { describeChatFile } from '../../../supabase/functions/_shared/chatFiles/catalog';
import { zipFolder } from '@/lib/vibeFiles/archive';
import { suggestedVibePrompt, vibeFilesText } from '@/lib/vibeFiles/i18n';
import { addVibeLibraryFile, useVibeAttachments, vibeFilesStore } from '@/lib/vibeFiles/store';

const ChatFileViewer = lazy(() => import('@/components/vertal-chat/files/ChatFileViewer').then((m) => ({ default: m.ChatFileViewer })));
const ChatFilesLibrary = lazy(() => import('@/components/vertal-chat/files/ChatFilesLibrary').then((m) => ({ default: m.ChatFilesLibrary })));

function stateLabel(a: Attachment): string {
  const t = filesText();
  switch (a.state) {
    case 'uploading': return t.uploading;
    case 'reading': return t.reading;
    case 'ready': return t.ready;
    case 'stored_only': return t.storedOnly;
    case 'blocked': return t.blocked;
    default: return t.failed;
  }
}

function Chip({ a, disabled }: { a: Attachment; disabled?: boolean }) {
  const t = filesText();
  const busy = a.state === 'uploading' || a.state === 'reading';
  const bad = a.state === 'failed' || a.state === 'blocked';
  return (
    <li
      className={cn(
        'relative flex max-w-[13rem] shrink-0 items-center gap-2 rounded-xl border bg-black/50 py-1 pl-1 pr-6 text-[11px]',
        bad ? 'border-destructive/50' : 'border-border/30',
      )}
      title={a.error ?? `${a.name} · ${stateLabel(a)}`}
      data-testid="vibe-file-chip"
    >
      <button
        type="button"
        disabled={!a.record}
        onClick={() => a.record && openChatFile(a.record.id)}
        className="flex min-w-0 items-center gap-2 text-left disabled:cursor-default"
        aria-label={`${t.open}: ${a.name}`}
      >
        {a.localUrl ? (
          <img src={a.localUrl} alt="" className="h-7 w-7 shrink-0 rounded-md object-cover" />
        ) : (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/5">
            <ChatFileIcon cat={a.cat} className="h-3.5 w-3.5" />
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate font-medium">{a.name}</span>
          <span className={cn('flex items-center gap-1 truncate', bad ? 'text-destructive' : 'text-muted-foreground')}>
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
            {a.state === 'blocked' && <ShieldAlert className="h-3 w-3" aria-hidden />}
            {stateLabel(a)} · {formatBytes(a.size)}
          </span>
        </span>
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => vibeFilesStore.remove(a.key)}
        aria-label={`${t.remove}: ${a.name}`}
        className="absolute right-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-white/10 hover:text-foreground"
      >
        <X className="h-3 w-3" />
      </button>
    </li>
  );
}

/**
 * "+" do Vibe Code: Enviar arquivos · Enviar pasta · Meus arquivos, e os anexos como chips antes de enviar.
 * `value`/`onChange`: com o campo vazio, sugere um texto editável pelo tipo do anexo.
 */
export function VibeFilesBar({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const { user } = useAuth();
  const items = useVibeAttachments();
  const ui = useFilesUi();
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picked = useMemo(() => new Set(items.map((a) => a.record?.id).filter((x): x is string => !!x)), [items]);
  const tv = vibeFilesText();

  const suggest = (cats: string[]) => {
    if (!value.trim() && cats.length) onChange(suggestedVibePrompt(cats));
  };

  const take = async (files: File[], fromFolder = false) => {
    if (!user?.id || !files.length) return;
    let list = files;
    const room = Math.max(0, (cachedChatFilesConfig()?.max_files ?? 10) - vibeFilesStore.get().length);
    // Pasta já extraída, ou mais arquivos do que cabem por vez: vira um ZIP (mesma leitura segura do chat).
    if (fromFolder || list.length > room) {
      setZipping(true);
      const id = toast.loading(tv.zipping(list.length));
      try {
        const z = await zipFolder(list);
        if (!z) {
          toast.error(tv.folderEmpty, { id });
          return;
        }
        toast.success(fromFolder ? tv.zipped(z.added, z.skipped) : tv.manyZipped(z.added), { id });
        list = [z.file];
      } finally {
        setZipping(false);
      }
    }
    const errors = vibeFilesStore.add(user.id, list, null);
    errors.forEach((e) => toast.error(e));
    suggest(list.map((f) => describeChatFile(f.name, f.type).cat));
  };

  const onPick = async (f: ChatFileRecord) => {
    if (picked.has(f.id)) return;
    const ok = await addVibeLibraryFile(f);
    if (!ok) toast.error(tv.limitAttach);
    else suggest([f.category]);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    void take(Array.from(e.dataTransfer.files ?? []));
  };

  return (
    <div
      className={cn('mb-2 flex items-center gap-2 rounded-xl', dragging && 'ring-2 ring-primary/50')}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      data-testid="vibe-files-bar"
    >
      <input
        ref={filesRef}
        type="file"
        multiple
        className="hidden"
        aria-label={tv.send}
        data-testid="vibe-files-input"
        onChange={(e) => {
          void take(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      <input
        ref={folderRef}
        type="file"
        multiple
        className="hidden"
        aria-label={tv.folder}
        data-testid="vibe-folder-input"
        // webkitdirectory: escolher uma pasta inteira (projeto já extraído)
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          void take(Array.from(e.target.files ?? []), true);
          e.target.value = '';
        }}
      />
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled || zipping}
            aria-label={tv.plus}
            title={tv.plus}
            data-testid="vibe-files-plus"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border/30 bg-black/50 text-primary transition-colors hover:border-primary/50 hover:bg-primary/10 disabled:opacity-50"
          >
            {zipping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" side="top" className="w-72 p-1.5">
          <button
            type="button"
            onClick={() => {
              // Clique síncrono: o seletor abre dentro do gesto do usuário (Android/iOS exigem).
              filesRef.current?.click();
              setMenuOpen(false);
            }}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary"
          >
            <FileUp className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span>
              <span className="block font-medium">{tv.send}</span>
              <span className="block text-xs text-muted-foreground">{tv.sendHint}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              folderRef.current?.click();
              setMenuOpen(false);
            }}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary"
          >
            <FolderUp className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            <span>
              <span className="block font-medium">{tv.folder}</span>
              <span className="block text-xs text-muted-foreground">{tv.folderHint}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setLibraryOpen(true);
              setMenuOpen(false);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary"
          >
            <FolderOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> {tv.library}
          </button>
        </PopoverContent>
      </Popover>
      {items.length > 0 && (
        <ul className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-0.5" aria-label={tv.plus}>
          {items.map((a) => <Chip key={a.key} a={a} disabled={disabled} />)}
        </ul>
      )}
      <Suspense fallback={null}>
        {libraryOpen && <ChatFilesLibrary onClose={() => setLibraryOpen(false)} onPick={(f) => void onPick(f)} picked={picked} />}
        {ui.openFileId && <ChatFileViewer fileId={ui.openFileId} onClose={closeChatFile} />}
      </Suspense>
    </div>
  );
}

export default VibeFilesBar;
