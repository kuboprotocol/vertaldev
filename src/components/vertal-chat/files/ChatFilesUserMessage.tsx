// Vertal Chat · Arquivos — mensagem do usuário com anexos: cartões dos arquivos (tocar abre) + o texto.
import type { ChatFileRef } from '../../../../supabase/functions/_shared/chatFiles/prompt';
import { filesText, formatBytes } from '@/lib/chatFiles/i18n';
import { ChatFileIcon } from './ChatFileIcon';
import { openChatFile } from './events';

export function ChatFilesChips({ files }: { files: ChatFileRef[] }) {
  const t = filesText();
  return (
    <ul className="flex flex-wrap justify-end gap-2">
      {files.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            onClick={() => openChatFile(f.id)}
            className="flex max-w-[16rem] items-center gap-2 rounded-xl border border-border/60 bg-card px-2 py-1.5 text-left text-xs transition hover:border-primary/50"
            aria-label={`${t.open}: ${f.name}`}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary">
              <ChatFileIcon cat={f.cat} className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{f.name}</span>
              <span className="block truncate text-muted-foreground">
                {[f.info, formatBytes(f.size), f.status === 'stored_only' ? t.storedOnly : ''].filter(Boolean).join(' · ')}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ChatFilesUserMessage({ text, files }: { text: string; files: ChatFileRef[] }) {
  return (
    <div className="flex flex-col items-end gap-2">
      <ChatFilesChips files={files} />
      {text && <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-3xl bg-secondary px-4 py-2.5 text-[15px] leading-relaxed">{text}</div>}
    </div>
  );
}
