// MEDIA_V2 · compositor de mídia reutilizável pelos chats (LOUCA hoje; Vibe Code/Picucho podem usar o mesmo).
// Pedido + proporção (1:1, 9:16, 16:9) + foto opcional para editar/variar → createImage (mesma rota e preço do
// Vertal Chat). O pedido é melhorado no servidor no idioma do usuário; falha mostra uma frase clara.
import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { createImage, type CreatedImage, MEDIA_ASPECT_CHOICES, type MediaAspect } from '@/lib/media/mediaClient';

/** Foto do aparelho → data URL JPEG de até 1536 px (cabe no limite do servidor). Falha = null. */
export async function fileToReferenceDataUrl(file: File, max = 1536): Promise<string | null> {
  if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) return null;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * scale));
    c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.88);
  } catch {
    return null;
  }
}

export interface ChatMediaComposerProps {
  source: string;
  onCreated: (img: CreatedImage, request: { prompt: string; aspect: MediaAspect; edited: boolean }) => void;
  onError?: (message: string) => void;
  onClose?: () => void;
  placeholder?: string;
  className?: string;
}

export function ChatMediaComposer({ source, onCreated, onError, onClose, placeholder, className }: ChatMediaComposerProps) {
  const [prompt, setPrompt] = useState('');
  const [aspect, setAspect] = useState<MediaAspect>('1:1');
  const [photo, setPhoto] = useState<{ url: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    const url = await fileToReferenceDataUrl(f);
    if (!url) return setErr('Use uma foto JPG, PNG ou WEBP.');
    setErr(null);
    setPhoto({ url, name: f.name });
  };

  const submit = async () => {
    const p = prompt.trim();
    if (p.length < 3 || busy) return;
    setBusy(true);
    setErr(null);
    const r = await createImage({ prompt: p, aspect, referenceImage: photo?.url ?? null, source });
    setBusy(false);
    if (r.ok === false) {
      setErr(r.message);
      onError?.(r.message);
      return;
    }
    onCreated(r.data, { prompt: p, aspect, edited: !!photo });
    setPrompt('');
    setPhoto(null);
  };

  return (
    <div className={cn('space-y-3 rounded-xl border border-border/60 bg-card/60 p-3', className)} data-testid="chat-media-composer">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium"><Sparkles className="h-4 w-4 text-primary" aria-hidden /> Criar imagem</p>
        {onClose && <button type="button" aria-label="Fechar" onClick={onClose} className="rounded p-1 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}
      </div>
      <textarea aria-label="Descreva a imagem" rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
        placeholder={placeholder ?? (photo ? 'O que mudar nesta foto? (ex.: estilo anime, fundo de praia)' : 'Descreva a imagem… (eu melhoro o pedido para você)')}
        className="min-h-[48px] w-full resize-y rounded-md border border-border/70 bg-background px-3 py-2 text-[15px] outline-none focus:border-primary/70" />
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Proporção" className="flex gap-1">
          {MEDIA_ASPECT_CHOICES.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={aspect === a.id} title={a.hint} onClick={() => setAspect(a.id)}
              className={cn('rounded-md border px-2.5 py-1 text-xs', aspect === a.id ? 'border-primary bg-primary/10 text-foreground' : 'border-border/60 text-muted-foreground hover:text-foreground')}>
              {a.label}
            </button>
          ))}
        </div>
        <input ref={fileRef} id={`${source}-media-photo`} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        <label htmlFor={`${source}-media-photo`} className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/60 px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground">
          <ImagePlus className="h-3.5 w-3.5" aria-hidden /> {photo ? 'Trocar foto' : 'Editar uma foto'}
        </label>
        {photo && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <img src={photo.url} alt="" className="h-6 w-6 rounded object-cover" /> {photo.name.slice(0, 24)}
            <button type="button" aria-label="Tirar a foto" onClick={() => setPhoto(null)} className="p-0.5 hover:text-foreground"><X className="h-3 w-3" /></button>
          </span>
        )}
        <button type="button" onClick={() => void submit()} disabled={busy || prompt.trim().length < 3}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />} {busy ? 'Criando…' : 'Criar'}
        </button>
      </div>
      {busy && <p className="text-xs text-muted-foreground" aria-live="polite">Melhorando o pedido e desenhando… costuma levar 10–30 s.</p>}
      {err && <p className="text-xs text-destructive" role="alert">{err}</p>}
    </div>
  );
}
