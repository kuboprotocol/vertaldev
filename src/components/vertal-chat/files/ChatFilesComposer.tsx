// Vertal Chat · Arquivos — peças do compositor: itens do menu "+", faixa de anexos, seletor oculto e área de soltar.
// Só aparecem com a conta liberada (VITE_VERTAL_CHAT_FILES ≠ off + allowlist do servidor). Fora disso, nada renderiza.
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { FileUp, FolderOpen, Image as ImageIcon, Loader2, Paperclip, ShieldAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';
import { useChatFilesAccess } from './useChatFilesAccess';
import { addFiles, getAttachments, removeAttachment, subscribeAttachments, useAttachments, type Attachment } from '@/lib/chatFiles/composerStore';
import { holdPageForPicker, needsSniff, normalizePickedFile, releasePickerHold, sniffPickedFile, syncAttachmentsBusy } from '@/lib/chatFiles/pickerGuard';
import { MOBILE_MEDIA_ACCEPT, pickOptions, readDevice } from '@/lib/vibeFiles/picker';
import { filesText, formatBytes } from '@/lib/chatFiles/i18n';
import { chatFilesConversation, openChatFile, openChatFilesLibrary } from './events';
import { ChatFileIcon } from './ChatFileIcon';
import { ChatFilesHost } from './ChatFilesHost';

/** Ids dos inputs de arquivo de um compositor (o menu "+" aponta para eles com <label htmlFor>). */
export interface ChatFilesPickerIds {
  files: string;
  media: string;
}

export function chatFilesPickerIds(base: string): ChatFilesPickerIds {
  const safe = base.replace(/[^A-Za-z0-9_-]/g, '');
  return { files: `vertal-chat-files-${safe}`, media: `vertal-chat-media-${safe}` };
}

/**
 * Itens do menu "+": Enviar arquivos, Fotos e vídeos (só no celular) e Meus arquivos.
 * As opções de envio são <label htmlFor> dos inputs da ChatFilesBar (sempre montados): o navegador abre o
 * seletor do aparelho sozinho, sem click() programático (bug do Android, ver src/lib/chatFiles/pickerGuard.ts).
 * `onDone` roda depois do toque (o label precisa existir enquanto o navegador abre o seletor).
 */
export function ChatFilesMenuItems({ ids, onDone }: { ids: ChatFilesPickerIds; onDone?: () => void }) {
  const on = useChatFilesAccess();
  const mobile = useMemo(() => pickOptions(readDevice()).includes('media'), []);
  if (!on) return null;
  const t = filesText();
  const after = () => {
    holdPageForPicker();
    window.setTimeout(() => onDone?.(), 0);
  };
  const keyOpen = (id: string) => (e: KeyboardEvent<HTMLLabelElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    (document.getElementById(id) as HTMLInputElement | null)?.click();
    after();
  };
  const itemClass = 'flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-secondary focus:bg-secondary focus:outline-none';
  return (
    <div className="mb-1 border-b border-border/50 pb-1">
      <label htmlFor={ids.files} role="menuitem" tabIndex={0} className={itemClass} onClick={after} onKeyDown={keyOpen(ids.files)} data-testid="chat-pick-files">
        <FileUp className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <span>
          <span className="block font-medium">{t.menuSend}</span>
          <span className="block text-xs text-muted-foreground">{t.menuSendHint}</span>
        </span>
      </label>
      {mobile && (
        <label htmlFor={ids.media} role="menuitem" tabIndex={0} className={itemClass} onClick={after} onKeyDown={keyOpen(ids.media)} data-testid="chat-pick-media">
          <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>
            <span className="block font-medium">{t.menuMedia}</span>
            <span className="block text-xs text-muted-foreground">{t.menuMediaHint}</span>
          </span>
        </label>
      )}
      <button
        type="button"
        role="menuitem"
        data-testid="chat-pick-library"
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
export function ChatFilesBar({ value, onChange, ids }: { value: string; onChange: (v: string) => void; ids: ChatFilesPickerIds }) {
  const on = useChatFilesAccess();
  const { user } = useAuth();
  const items = useAttachments();
  const mobile = useMemo(() => pickOptions(readDevice()).includes('media'), []);
  const [dragging, setDragging] = useState(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const add = (userId: string, files: File[]) => {
    const t = filesText();
    const before = getAttachments().length;
    const errors = addFiles(userId, files, chatFilesConversation());
    errors.forEach((e) => toast.error(e));
    const after = getAttachments().length;
    if (after > before && !valueRef.current.trim()) onChangeRef.current(after > 1 ? t.defaultPromptMany : t.defaultPromptOne);
  };
  /** Devolve uma promessa só quando algum arquivo precisa ter o tipo lido pelos bytes (foto do celular sem nome/tipo). */
  const take = (files: File[]): void | Promise<void> => {
    if (!user?.id || !files.length) return;
    const userId = user.id;
    const normalized = files.map(normalizePickedFile);
    if (!normalized.some(needsSniff)) return add(userId, normalized);
    return Promise.all(normalized.map(sniffPickedFile)).then((list) => add(userId, list), () => add(userId, normalized));
  };
  const takeRef = useRef(take);
  takeRef.current = take;

  // Com anexo no compositor a página não recarrega (versão nova do site espera o envio). Ver pickerGuard.ts.
  useEffect(() => {
    if (!on) return;
    const sync = () => syncAttachmentsBusy(getAttachments().length);
    sync();
    return subscribeAttachments(sync);
  }, [on]);

  // Seletor cancelado (Chrome 113+ dispara "cancel" no input): solta a trava da página. O React 18 não liga onCancel em <input>.
  useEffect(() => {
    if (!on) return;
    const els = [ids.files, ids.media].map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    const cancel = () => releasePickerHold();
    els.forEach((el) => el.addEventListener('cancel', cancel));
    return () => els.forEach((el) => el.removeEventListener('cancel', cancel));
  }, [on, ids.files, ids.media, mobile]);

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
      void takeRef.current(Array.from(e.dataTransfer?.files ?? []));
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
  const pickerProps = {
    type: 'file' as const,
    multiple: true,
    tabIndex: -1,
    className: 'sr-only',
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const list = Array.from(e.target.files ?? []);
      e.target.value = '';
      // os anexos entram (e seguram a página) antes de soltar a trava do seletor
      const pending = take(list);
      if (pending) void pending.finally(releasePickerHold);
      else releasePickerHold();
    },
  };
  return (
    <>
      {/* Inputs sempre montados e só visualmente escondidos (nunca display:none): o menu "+" abre com <label htmlFor>. */}
      <input id={ids.files} aria-label={t.attach} data-testid="chat-files-input" {...pickerProps} />
      {mobile && <input id={ids.media} aria-label={t.menuMedia} data-testid="chat-media-input" accept={MOBILE_MEDIA_ACCEPT} {...pickerProps} />}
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
