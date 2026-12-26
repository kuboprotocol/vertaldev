// MEDIA_V2 · ação `image` do Vertal Chat pelo módulo de mídia compartilhado (fora do motor do chat: o runAction só
// ganha o import e o desvio com o marcador). A proporção vem da ação (ou do próprio pedido, no servidor) e, com
// use_photo, a última foto enviada pelo "+" vira a base da edição. O servidor decide se a conta tem o MEDIA_V2; sem
// ele a resposta é a de antes e o cartão fica igual.
import { getChatFile } from '@/lib/chatFiles/client';
import { takeRecentSentImages } from '@/lib/chatFiles/sentMedia';
import { createImage } from './mediaClient';

export interface ImageV2Action { tool: 'image'; prompt: string; aspect?: '1:1' | '9:16' | '16:9'; use_photo?: boolean }
export interface ImageV2Ctx { newId: () => string }

/** Artefato de imagem com os campos do MEDIA_V2 (o cartão lê estes campos; artefatos antigos não têm). */
export interface MediaV2ImageArtifact {
  id: string; kind: 'image'; title: string; image: { url: string; path?: string }; prompt: string;
  mediaV2?: boolean; aspect?: string; promptUsed?: string; edited?: boolean;
}

/** Pedido que fala de editar a foto enviada (pt/en/es). */
export const PHOTO_EDIT_RE = /\b(ess[ae]|est[ae]|minha|da|na) (foto|imagem enviada)\b|\b(this|my|the) (photo|picture)\b|\b(esta|mi|la) foto\b|\bfoto (que )?(enviei|mandei|anexei)\b/i;

const titleFrom = (text: string, max = 60) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

export async function runImageV2Action(action: ImageV2Action, ctx: ImageV2Ctx, deps: { create?: typeof createImage; photoUrl?: () => Promise<string | null> } = {}) {
  const photoUrl = deps.photoUrl ?? (async () => {
    const [ref] = takeRecentSentImages();
    return ref ? ((await getChatFile(ref.id).catch(() => null))?.url ?? null) : null;
  });
  // A foto entra quando a ação pede (use_photo) ou quando o próprio pedido fala da foto enviada ("deixa essa foto em anime").
  const referenceImage = action.use_photo || PHOTO_EDIT_RE.test(action.prompt) ? await photoUrl() : null;
  const r = await (deps.create ?? createImage)({ prompt: action.prompt, aspect: action.aspect ?? null, referenceImage, source: 'vertal_chat' });
  if (r.ok === false) return { error: r.message, result: { tool: 'image', ok: false, summary: r.message } };
  const d = r.data;
  const note = [d.edited ? 'foto enviada editada' : null, d.aspect !== '1:1' ? `proporção ${d.aspect}` : null].filter(Boolean).join(', ');
  const artifact: MediaV2ImageArtifact = {
    id: ctx.newId(), kind: 'image', title: titleFrom(action.prompt), image: { url: d.url }, prompt: action.prompt,
    ...(d.mediaV2 ? { mediaV2: true, aspect: d.aspect, promptUsed: d.promptUsed, edited: d.edited } : {}),
  };
  return {
    artifact,
    result: { tool: 'image', ok: true, summary: `Imagem gerada e mostrada ao usuário${note ? ` (${note})` : ''}. O cartão tem Baixar e "Fazer vídeo desta imagem".` },
  };
}
