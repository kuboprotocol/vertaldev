// Preset do Vertal Chat: a mesma tela (mesmos componentes, ferramentas, painéis e comandos)
// com outra marca, outros textos e um contexto extra para o agente. Sem preset, nada muda.
import type { ReactNode } from 'react';
import type { AgentAction } from '@/lib/chatAgent/contract';

export interface VertalChatPreset {
  /** Nome no topo, na barra lateral e no rótulo do campo de mensagem. */
  name: string;
  /** Logo (em /public). Sem ele, o logo do Vertal. */
  logoSrc?: string;
  /** Saudação da tela vazia. */
  greeting?: (firstName?: string) => ReactNode;
  placeholder?: string;
  disclaimer?: string;
  /** Atalhos do botão "+" do compositor. */
  starters?: Array<{ label: string; text: string }>;
  /** Sugestões da tela vazia. */
  suggestions?: Array<{ title: string; text: string }>;
  /** Faixa logo abaixo do topo (ex.: conectores de pagamento). */
  topSlot?: ReactNode;
  /** VERTAL_APP_SHELL: barra do layout novo (Início · Chat · Projetos + perfil) acima do topo da conversa. */
  shellBar?: ReactNode;
  /** Contexto extra que vai ao agente em cada rodada. NUNCA coloque chaves aqui. */
  agentContext?: () => Record<string, unknown> | undefined;
  /** Roda antes de cada ação do agente. */
  beforeAction?: (action: AgentAction) => Promise<void> | void;
}
