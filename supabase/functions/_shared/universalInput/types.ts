/**
 * Tipos puros do Input Universal (UNIVERSAL_INPUT; ver docs/VERTAL-INPUT-UNIVERSAL.md), usados pelo navegador
 * (src/lib/universalInput) e pelo agente da Vertal AI no servidor (Vertal Chat e Vibe Code). Uma fonte só: o
 * src/lib/universalInput/types.ts re-exporta estes tipos, então a tela e o agente entendem o pedido do mesmo jeito.
 */

/** Capacidades que o cliente pode pedir em linguagem natural. */
export type CapabilityId =
  | 'text'
  | 'image'
  | 'design'
  | 'brand_identity'
  | 'marketing'
  | 'music'
  | 'video_short'
  | 'video_ai'
  | 'video_photos'
  | 'presentation'
  | 'image_edit'
  | 'document'
  | 'spreadsheet'
  | 'ebook'
  | 'avatar'
  | 'clips'
  | 'downloader'
  | 'research'
  | 'alarm'
  | 'site_app'
  | 'code'
  | 'technical_drawing'
  | 'prototype'
  | 'voice_transcription'
  | 'video_watch';

export type AgentId = 'creative' | 'image' | 'video' | 'audio' | 'design' | 'marketing' | 'content' | 'production';

export type Lang = 'pt' | 'en' | 'es';

/** O que o cliente anexou ao pedido. */
export type AttachmentKind = 'image' | 'audio' | 'video' | 'document';

/** Um pedido interpretado: o que fazer, quantas vezes e com quais detalhes. */
export interface Need {
  capability: CapabilityId;
  quantity: number;
  /** Trecho do pedido que gerou esta necessidade (para o cliente entender o plano). */
  evidence?: string;
  options?: Record<string, string | number | boolean>;
}

export interface Interpretation {
  lang: Lang;
  /** Pedido original, sem alteração. */
  request: string;
  needs: Need[];
  /** Assunto principal (empresa, produto, tema), usado como contexto comum entre os agentes. */
  subject: string;
  /** Pede várias peças que formam uma entrega única (campanha, lançamento, projeto). */
  isCampaign: boolean;
  /** Referências encontradas no texto (links). */
  links: string[];
}
