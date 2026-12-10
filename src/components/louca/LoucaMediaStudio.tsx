// MEDIA_V2 · a LOUCA cria imagens (e manda para o Video Studio) com o mesmo módulo de mídia dos outros chats e
// comenta o resultado na voz dela, no modo/humor escolhidos. Preço: o da imagem de sempre (creative-router); o
// comentário é uma mensagem normal da LOUCA (que nesta fase não cobra nada). Só aparece com VITE_VERTAL_MEDIA_V2;
// a conta é decidida no servidor (sem MEDIA_V2 a imagem sai como antes, só sem proporção/edição).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ImagePlus } from 'lucide-react';
import { ChatMediaComposer } from '@/components/media/ChatMediaComposer';
import { MediaResultCard } from '@/components/media/MediaResultCard';
import { callLouca, historyForServer, type LoucaChatMsg, type LoucaReply } from '@/lib/louca/client';
import type { LoucaSettings } from '@/lib/louca/config';
import { mediaV2BuildOn, queueImagesForVideo, type CreatedImage } from '@/lib/media/mediaClient';

export interface LoucaImage { url: string; aspect: string; promptUsed?: string; edited?: boolean }

/** Pedido escondido que faz a LOUCA comentar a imagem (vai só para o servidor; a tela mostra a imagem). */
export function loucaCommentRequest(prompt: string, edited: boolean, lang: string): string {
  const en = /^en/i.test(lang);
  return en
    ? `[I just created an image with you${edited ? ' from my photo' : ''}: "${prompt.slice(0, 300)}". Comment on the result in 1–2 short sentences, in your own voice and current mode. Don't describe the image again.]`
    : `[Acabei de criar uma imagem com você${edited ? ' a partir da minha foto' : ''}: "${prompt.slice(0, 300)}". Comente o resultado em 1–2 frases curtas, no seu jeito e no modo atual. Não descreva a imagem de novo.]`;
}

const FALLBACK = 'Taí, dono. Ficou bonita — não que você mereça. Quer um vídeo disso também?';

export function useLoucaMediaOn(): boolean {
  return mediaV2BuildOn();
}

/** Botão do compositor da LOUCA. */
export function LoucaMediaButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" aria-label="Criar imagem" aria-pressed={open} onClick={onToggle} data-testid="louca-media-toggle"
      className="inline-flex h-[52px] items-center rounded-md border border-border/70 px-3 text-muted-foreground hover:text-foreground">
      <ImagePlus className="h-4 w-4" />
    </button>
  );
}

/** Painel que cria a imagem e devolve as mensagens (pedido do dono + imagem com o comentário dela). */
export function LoucaMediaStudio({ msgs, settings, lang, ownerName, onAppend, onClose }: {
  msgs: LoucaChatMsg[];
  settings: LoucaSettings;
  lang: string;
  ownerName?: string;
  onAppend: (added: LoucaChatMsg[]) => void;
  onClose: () => void;
}) {
  const [commenting, setCommenting] = useState(false);
  const created = async (img: CreatedImage, req: { prompt: string; edited: boolean }) => {
    const id = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
    const mine: LoucaChatMsg = { id: id(), role: 'user', content: `🎨 ${req.prompt}` };
    setCommenting(true);
    const r = await callLouca<LoucaReply>('chat', {
      messages: [...historyForServer(msgs), { role: 'user', content: loucaCommentRequest(req.prompt, req.edited, lang) }],
      mode: settings.mode, mood: settings.mood, humor: settings.humor, sarcasm: settings.sarcasm, lang, ownerName,
    });
    setCommenting(false);
    const reply: LoucaChatMsg & { image: LoucaImage } = {
      id: id(), role: 'assistant', content: r.ok && r.data?.reply ? r.data.reply : FALLBACK,
      mood: r.ok ? r.data?.mood : null, mode: r.ok ? r.data?.mode : settings.mode,
      image: { url: img.url, aspect: img.aspect, promptUsed: img.promptUsed, edited: img.edited },
    };
    onAppend([mine, reply]);
    onClose();
  };
  return (
    <div className="mb-2">
      <ChatMediaComposer source="louca" onCreated={(img, req) => void created(img, req)} onClose={onClose}
        placeholder={settings.mode === 'professional' ? 'Descreva a imagem…' : 'Fala o que você quer que eu desenhe, dono…'} />
      {commenting && <p className="mt-1 text-xs text-muted-foreground">Ela está olhando a imagem e preparando o comentário…</p>}
    </div>
  );
}

/** Imagem dentro da mensagem da LOUCA, com Baixar e Fazer vídeo (abre o Video Studio do Vertal Chat). */
export function LoucaMessageImage({ image, title }: { image: LoucaImage; title: string }) {
  const navigate = useNavigate();
  return (
    <MediaResultCard url={image.url} title={title} aspect={image.aspect} promptUsed={image.promptUsed} edited={image.edited}
      className="max-w-[420px]"
      onMakeVideo={(url) => { queueImagesForVideo([url]); navigate('/creative/chat?tool=video_studio'); }} />
  );
}
