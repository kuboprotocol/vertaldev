/**
 * Input Universal da Vertal (UNIVERSAL_INPUT; ver docs/VERTAL-INPUT-UNIVERSAL.md).
 *
 * Camadas: INPUT UNIVERSAL → INTERPRETAÇÃO → ORQUESTRADOR → AGENTES → CONECTORES → EXECUÇÃO → RESULTADO.
 * O cliente vê só capacidades, progresso e resultados. Modelos, provedores, funções e chaves ficam na
 * visão administrativa (connectors.ts → AdminConnectorInfo), nunca na tela do cliente.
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
  | 'voice_transcription';

export type AgentId = 'creative' | 'image' | 'video' | 'audio' | 'design' | 'marketing' | 'content' | 'production';

/**
 * Como o conector entrega:
 * - "auto": a Vertal executa sozinha e mostra o resultado aqui.
 * - "open": abre a ferramenta que já existe, com o pedido e os anexos à mão.
 */
export type ExecutionMode = 'auto' | 'open';

/**
 * Estado que o cliente vê:
 * - "connected": funciona hoje.
 * - "checking": depende de uma verificação do servidor que ainda não respondeu.
 * - "pending": capacidade pendente de conexão. Nunca é executada nem mostrada como conectada.
 * - "disabled": a equipe Vertal desligou na área administrativa.
 */
export type ConnectorStatus = 'connected' | 'checking' | 'pending' | 'disabled';

/** Verificação no servidor que decide se o conector está operacional (sem custo para o cliente). */
export type ProbeKey = 'none' | 'audio' | 'video_ai' | 'avatar';

/** Ferramenta existente do Painel Criativo que um conector "open" abre (mesmas chaves do CreativePage). */
export type ToolTarget =
  | 'design'
  | 'slides'
  | 'image_editor'
  | 'office'
  | 'sheet'
  | 'video_studio'
  | 'avatar'
  | 'clips'
  | 'downloader'
  | 'notebook'
  | 'clock'
  | 'chat';

export type Lang = 'pt' | 'en' | 'es';
export type Localized = Record<Lang, string>;

/** O que o cliente anexou ao pedido. */
export type AttachmentKind = 'image' | 'audio' | 'video' | 'document';
export interface Attachment {
  id: string;
  name: string;
  kind: AttachmentKind;
  /** Só no navegador; não vai para o histórico. */
  file?: File;
  /** URL local (object URL) para pré-visualizar. */
  previewUrl?: string;
}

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

export type StepState = 'waiting' | 'running' | 'done' | 'failed' | 'skipped' | 'ready_to_open';

export interface PlanStep {
  id: string;
  agent: AgentId;
  capability: CapabilityId;
  /** Conectores em ordem de preferência; o orquestrador tenta o próximo se um falhar. */
  connectorIds: string[];
  /** Índice desta peça quando há várias iguais (1 de 3). */
  index: number;
  total: number;
  /** Passos que precisam terminar antes (ex.: o briefing da campanha). */
  dependsOn: string[];
  /** Instrução que o agente manda ao conector, já com o contexto da campanha. */
  prompt: string;
  /** Estimativa em créditos (0 para ferramentas grátis ou "open"). */
  estimatedCredits: number;
  mode: ExecutionMode;
}

export interface ExecutionPlan {
  id: string;
  interpretation: Interpretation;
  steps: PlanStep[];
  /** Capacidades pedidas que ainda não têm conector operacional: aparecem como pendentes, nunca executam. */
  pending: Array<{ capability: CapabilityId; quantity: number }>;
  estimatedCredits: number;
  createdAt: string;
}

/** Resultado de um passo, sem nada técnico. */
export interface StepOutput {
  images?: string[];
  audio?: Array<{ url: string; title?: string }>;
  text?: string;
  title?: string;
  /** Link para baixar ou abrir (documento, ebook). */
  links?: Array<{ url: string; label: string }>;
  creditsCharged?: number;
}

export interface StepResult {
  stepId: string;
  state: StepState;
  output?: StepOutput;
  /** Mensagem amigável ao cliente (sem nome de modelo/provedor). */
  message?: string;
  /** Conector que entregou (só para a área administrativa). */
  connectorId?: string;
  /** Conectores que falharam antes, com o erro técnico (só para a área administrativa). */
  attempts: Array<{ connectorId: string; ok: boolean; error?: string; ms: number }>;
}

export interface RunRecord {
  id: string;
  request: string;
  lang: Lang;
  createdAt: string;
  finishedAt?: string;
  plan: ExecutionPlan;
  results: StepResult[];
  status: 'running' | 'done' | 'partial' | 'failed';
  creditsCharged: number;
}
