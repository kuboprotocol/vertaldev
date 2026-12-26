// Vertal Chat · Arquivos — "Meus arquivos": tudo que o usuário enviou e o que o chat criou, de todas as conversas.
import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { listChatFiles, type ChatFileRecord } from '@/lib/chatFiles/client';
import { filesText, formatBytes } from '@/lib/chatFiles/i18n';
import { ChatFileIcon } from './ChatFileIcon';
import { onChatFileDeleted, openChatFile } from './events';

const PAGE = 30;

/**
 * `onPick` (Vibe Code): tocar num arquivo o escolhe para o pedido em vez de abrir o visualizador;
 * `picked` marca os já escolhidos.
 */
export function ChatFilesLibrary({ onClose, onPick, picked }: { onClose: () => void; onPick?: (f: ChatFileRecord) => void; picked?: ReadonlySet<string> }) {
  const t = filesText();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ChatFileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);

  const load = useCallback(async (offset: number, q: string) => {
    setLoading(true);
    try {
      const rows = await listChatFiles({ limit: PAGE, offset, ...(q.trim() ? { query: q.trim() } : {}) });
      setItems((prev) => (offset ? [...prev, ...rows] : rows));
      setDone(rows.length < PAGE);
    } catch {
      setDone(true);
    } finally {
      setLoading(false);
    }
  }, []);

  // CHAT_FILES_REFRESH: arquivo apagado no visualizador sai da lista na hora.
  useEffect(() => onChatFileDeleted((id) => setItems((prev) => prev.filter((f) => f.id !== id))), []);

  useEffect(() => {
    const h = setTimeout(() => void load(0, query), 250);
    return () => clearTimeout(h);
  }, [query, load]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-1rem)] max-w-2xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>{t.library}</DialogTitle>
          <DialogDescription className="sr-only">{t.library}</DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 rounded-xl border border-border/60 px-3 py-2">
          <Search className="h-4 w-4 text-muted-foreground" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.search} aria-label={t.search} className="w-full bg-transparent text-sm outline-none" />
        </label>
        {!loading && items.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">{t.libraryEmpty}</p>}
        <ul className="divide-y divide-border/40">
          {items.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => (onPick ? onPick(f) : openChatFile(f.id))} aria-pressed={onPick ? !!picked?.has(f.id) : undefined} className="flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-secondary/50">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary">
                  <ChatFileIcon cat={f.category} className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{f.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[f.source === 'chat_generated' ? t.fromChat : t.uploaded, formatBytes(f.size_bytes), new Date(f.created_at).toLocaleDateString(), f.status === 'stored_only' ? t.storedOnly : ''].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {onPick && picked?.has(f.id) && <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
        {loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {t.loading}</p>}
        {!loading && !done && items.length > 0 && (
          <button type="button" onClick={() => void load(items.length, query)} className="w-full rounded-lg border border-border/60 py-2 text-sm hover:bg-secondary">{t.more}</button>
        )}
      </DialogContent>
    </Dialog>
  );
}
