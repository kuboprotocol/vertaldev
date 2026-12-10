// MEDIA_V2 · cartão de resultado de mídia compartilhado pelos chats (Vertal Chat, LOUCA, Vibe Code).
// Mostra a prévia na proporção certa, o pedido usado (quando foi melhorado) e as ações: Baixar e
// "Fazer vídeo desta imagem" (abre o Video Studio com a imagem como primeira cena).
import { useState } from 'react';
import { Clapperboard, Download, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { downloadMedia } from '@/lib/media/mediaClient';

const btn =
  'inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/70 px-3 py-1.5 text-xs font-medium text-foreground/90 transition hover:border-primary/50 hover:text-foreground disabled:opacity-50';

const ASPECT_CLASS: Record<string, string> = {
  '9:16': 'aspect-[9/16] max-h-[520px]',
  '16:9': 'aspect-video',
  '4:5': 'aspect-[4/5] max-h-[520px]',
  '3:4': 'aspect-[3/4] max-h-[520px]',
  '1:1': 'aspect-square max-h-[460px]',
};

export interface MediaResultCardProps {
  url: string;
  title: string;
  aspect?: string | null;
  promptUsed?: string | null;
  edited?: boolean;
  onOpen?: () => void;
  /** Sem ela o botão "Fazer vídeo desta imagem" não aparece. */
  onMakeVideo?: (url: string) => void;
  className?: string;
  labels?: { download: string; makeVideo: string; promptUsed: string; edited: string };
}

const PT = { download: 'Baixar', makeVideo: 'Fazer vídeo desta imagem', promptUsed: 'Pedido usado', edited: 'Editada da sua foto' };

export function MediaResultCard({ url, title, aspect, promptUsed, edited, onOpen, onMakeVideo, className, labels = PT }: MediaResultCardProps) {
  const [busy, setBusy] = useState(false);
  const frame = ASPECT_CLASS[aspect ?? '1:1'] ?? ASPECT_CLASS['1:1'];
  const img = <img src={url} alt={title} loading="lazy" className="h-full w-full object-cover" />;
  return (
    <figure className={cn('space-y-2', className)} data-testid="media-result-card">
      <div className={cn('mx-auto w-full overflow-hidden rounded-2xl border border-border/60 bg-muted/30', frame)}>
        {onOpen ? (
          <button type="button" onClick={onOpen} aria-label={`Abrir imagem: ${title}`} className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {img}
          </button>
        ) : img}
      </div>
      <figcaption className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} disabled={busy} onClick={async () => { setBusy(true); await downloadMedia(url, title); setBusy(false); }}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />} {labels.download}
        </button>
        {onMakeVideo && (
          <button type="button" className={btn} onClick={() => onMakeVideo(url)} data-testid="media-make-video">
            <Clapperboard className="h-3.5 w-3.5" aria-hidden /> {labels.makeVideo}
          </button>
        )}
        {aspect && aspect !== '1:1' && <span className="text-[11px] text-muted-foreground">{aspect}</span>}
        {edited && <span className="text-[11px] text-muted-foreground">· {labels.edited}</span>}
      </figcaption>
      {promptUsed && promptUsed !== title && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none">{labels.promptUsed}</summary>
          <p className="mt-1 leading-relaxed">{promptUsed}</p>
        </details>
      )}
    </figure>
  );
}
