// Vertal Chat · Arquivos — peças do compositor: itens do menu "+", faixa de anexos, seletor oculto e área de soltar.
// Só aparecem com a conta liberada (VITE_VERTAL_CHAT_FILES ≠ off + allowlist do servidor). Fora disso, nada renderiza.
import { useEffect, useRef, useState } from 'react';
import { FileUp, FolderOpen, Loader2, Paperclip, ShieldAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { loadChatFilesConfig } from '@/lib/chatFiles/client';
import { addFiles, getAttachments, removeAttachment, useAttachments, type Attachment } from '@/lib/chatFiles/composerStore';
import { filesText, formatBytes } from '@/lib/chatFiles/i18n';
import { chatFilesConversation, openChatFile, openChatFilesLibrary } from './events';
import { ChatFileIcon } from './ChatFileIcon';
import { ChatFilesHost } from './ChatFilesHost';

const PICK_EVENT = 'vertal-chat-files:pick';

/** A conta pode usar os arquivos do chat? (consulta o servidor uma vez; cache de 10 min). */
export function useChatFilesAccess(): boolean {
  const { user } = useAuth();
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadChatFilesConfig(user?.id).then((c) => alive && setOn(!!c.enabled));
    return () => {
      alive = false;
    };
  }, [user?.id]);
  return on;
}

/** Itens do menu "+": Enviar arquivos e Meus arquivos. */
export function ChatFilesMenuItems({ onDone }: { onDone?: () => void }) {
  const on = useChatFilesAccess();
  if (!on) return null;
  const t = filesText();
  return (
    <div className="mb-1 border-b border-border/50 pb-1">
      <button
        type="button"
        onClick={() => {
          // Despacho síncrono: o clique no seletor continua dentro do gesto do usuário (Android/iOS exigem).
          window.dispatchEvent(new Event(PICK_EVENT));
          onDone?.();
        }}
        className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary"
      >
        <FileUp className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <span>
          <span className="block font-medium">{t.menuSend}</span>
          <span className="block text-xs text-muted-foreground">{t.menuSendHint}</span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => {
          openChatFilesLibrary();
          onDone?.();
        }}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-secondary"
      >
        <FolderOpen className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> {t.menuLibrary}
      </button>
    </div>
  );
}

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

function Chip({ a }: { a: Attachment }) {
  const t = filesText();
  const busy = a.state === 'uploading' || a.state === 'reading';
  const bad = a.state === 'failed' || a.state === 'blocked';
  return (
    <li
      className={cn(
        'group relative flex max-w-[15rem] items-center gap-2 rounded-xl border bg-background/70 py-1.5 pl-1.5 pr-7 text-xs',
        bad ? 'border-destructive/50' : 'border-border/60',
      )}
      title={a.error ?? `${a.name} · ${stateLabel(a)}`}
    >
      <button
        type="button"
        disabled={!a.record}
        onClick={() => a.record && openChatFile(a.record.id)}
        className="flex min-w-0 items-center gap-2 text-left disabled:cursor-default"
        aria-label={`${t.open}: ${a.name}`}
      >
        {a.localUrl ? (
          <img src={a.localUrl} alt="" className="h-8 w-8 shrink-0 rounded-md object-cover" />
        ) : (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary">
            <ChatFileIcon cat={a.cat} className="h-4 w-4" />
          </span>
        )}
        <span className="min-w-0">
          <span className="block truncate font-medium">{a.name}</span>
          <span className={cn('flex items-center gap-1 truncate', bad ? 'text-destructive' : 'text-muted-foreground')}>
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
            {a.state === 'blocked' && <ShieldAlert className="h-3 w-3" aria-hidden />}
            {stateLabel(a)} · {formatBytes(a.size)}
          </span>
          {a.error && <span className="block truncate text-[11px] text-muted-foreground">{a.error}</span>}
        </span>
      </button>
      <button
        type="button"
        onClick={() => removeAttachment(a.key)}
        aria-label={`${t.remove}: ${a.name}`}
        className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <X className="h-3 w-3" />
      </button>
    </li>
  );
}

/**
 * Faixa de anexos (acima do campo de texto) + seletor oculto + área de soltar arquivos na tela + diálogos.
 * `value`/`onChange`: com anexos e o campo vazio, sugere um texto editável ("Leia este arquivo…").
 */
export function ChatFilesBar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const on = useChatFilesAccess();
  const { user } = useAuth();
  const items = useAttachments();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const take = (files: File[]) => {
    if (!user?.id || !files.length) return;
    const t = filesText();
    const before = getAttachments().length;
    const errors = addFiles(user.id, files, chatFilesConversation());
    errors.forEach((e) => toast.error(e));
    const after = getAttachments().length;
    if (after > before && !valueRef.current.trim()) onChangeRef.current(after > 1 ? t.defaultPromptMany : t.defaultPromptOne);
  };
  const takeRef = useRef(take);
  takeRef.current = take;

  useEffect(() => {
    if (!on) return;
    const pick = () => inputRef.current?.click();
    window.addEventListener(PICK_EVENT, pick);
    return () => window.removeEventListener(PICK_EVENT, pick);
  }, [on]);

  // Soltar arquivos em qualquer lugar da tela do chat (computador). Só o compositor montado por último escuta.
  useEffect(() => {
    if (!on) return;
    const w = window as unknown as { __vertalChatFilesDrop?: number };
    w.__vertalChatFilesDrop = (w.__vertalChatFilesDrop ?? 0) + 1;
    const mine = w.__vertalChatFilesDrop;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e) || w.__vertalChatFilesDrop !== mine) return;
      depth += 1;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || w.__vertalChatFilesDrop !== mine) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      takeRef.current(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [on]);

  if (!on) return null;
  const t = filesText();
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        aria-label={t.attach}
        onChange={(e) => {
          take(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-2 px-4 pt-3" aria-label={t.attach}>
          {items.map((a) => <Chip key={a.key} a={a} />)}
        </ul>
      )}
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/70 backdrop-blur-sm">
          <div className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-primary/60 bg-card px-8 py-6 text-base font-medium">
            <Paperclip className="h-5 w-5 text-primary" aria-hidden /> {t.dropHere}
          </div>
        </div>
      )}
      <ChatFilesHost />
    </>
  );
}
