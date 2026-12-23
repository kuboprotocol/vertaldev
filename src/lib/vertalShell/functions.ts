/**
 * Todas as ferramentas do Vertal Dev que o menu do perfil e a aba Início mostram (VERTAL_APP_SHELL).
 *
 * Cada item aponta para a rota que JÁ existe (nada novo no motor). Os itens com `gate` só aparecem quando o mesmo
 * interruptor e a mesma liberação do servidor que a própria tela usa dizem que este usuário pode abrir — assim o botão
 * nunca leva a uma tela de "sem acesso". Painéis que vivem dentro do chat abrem com ?tool= no próprio chat.
 */
import type { ComponentType } from 'react';
import {
  BookOpen, Bot, Briefcase, Clapperboard, Code2, Gamepad2, Globe, KeyRound, Layout, LayoutTemplate, LineChart, Megaphone, Music,
  NotebookPen, Palette, Plug, QrCode, Rocket, Search, Sparkles, Table2, Terminal, Users, Wallet, Wand2,
} from 'lucide-react';
import { SHELL_ROUTES } from './flags';

export type ShellGate =
  | 'vibePay'
  | 'sniperpay'
  | 'trade'
  | 'crm'
  | 'prospector'
  | 'growth'
  | 'codeAi'
  | 'louca'
  | 'picucho'
  | 'agentKit';

export type ShellGroup = 'criar' | 'dinheiro' | 'crescer';

export interface ShellFunction {
  id: string;
  label: string;
  hint: string;
  icon: ComponentType<{ className?: string }>;
  href: string;
  group: ShellGroup;
  /** Sem gate = todo usuário logado vê. */
  gate?: ShellGate;
  /** Aparece na grade da aba Início (as principais). */
  featured?: boolean;
}

/** Painel do chat aberto dentro do layout novo. */
export const chatTool = (tool: string) => `${SHELL_ROUTES.chat}?tool=${encodeURIComponent(tool)}`;

export const SHELL_GROUP_LABEL: Record<ShellGroup, string> = {
  criar: 'Criar',
  dinheiro: 'Dinheiro e mercado',
  crescer: 'Crescer e automatizar',
};

export const SHELL_FUNCTIONS: ShellFunction[] = [
  // Criar
  { id: 'creative', label: 'Painel Criativo', hint: 'Todas as ferramentas de criação num lugar só', icon: Palette, href: '/creative', group: 'criar', featured: true },
  { id: 'canvas', label: 'Canvas', hint: 'Canvas infinito para montar artes e layouts', icon: LayoutTemplate, href: '/canvas', group: 'criar', featured: true },
  { id: 'vibe-code', label: 'Vibe Code', hint: 'Programe apps com o agente, com preview ao vivo', icon: Code2, href: '/vibe-code', group: 'criar', featured: true },
  { id: 'builder', label: 'Dev Code', hint: 'Sites e aplicativos a partir de uma frase', icon: Rocket, href: '/builder', group: 'criar', featured: true },
  { id: 'notebook', label: 'Vertal Notebook', hint: 'Converse com PDFs, links e vídeos', icon: NotebookPen, href: chatTool('notebook'), group: 'criar', featured: true },
  { id: 'office', label: 'Vertal Office', hint: 'Documentos, planilhas, slides e PDF', icon: Table2, href: chatTool('office'), group: 'criar' },
  { id: 'design', label: 'Design Premium', hint: 'Artes com IA, estúdio e avatares', icon: Sparkles, href: chatTool('design'), group: 'criar' },
  { id: 'figcraft', label: 'figCraft', hint: 'Telas, componentes e protótipos', icon: Layout, href: chatTool('figcraft'), group: 'criar' },
  { id: 'video', label: 'Video Studio', hint: 'Fotos viram clipe, meme ou anúncio', icon: Clapperboard, href: chatTool('video_studio'), group: 'criar' },
  { id: 'music', label: 'Música IA', hint: 'Música original com IA', icon: Music, href: chatTool('music'), group: 'criar' },
  { id: 'ebook', label: 'Ebook IA', hint: 'Ebooks completos com capa', icon: BookOpen, href: chatTool('ebook'), group: 'criar' },
  { id: 'games', label: 'Games', hint: 'Crie e publique jogos', icon: Gamepad2, href: '/games', group: 'criar' },
  { id: 'agents', label: 'Agentes e habilidades', hint: 'Agentes, skills e Vertal Fluxos', icon: Bot, href: '/agents', group: 'criar' },
  // Dinheiro e mercado
  { id: 'wallet', label: 'Carteira Vertal Pay', hint: 'Sua conta, saldo e pagamentos', icon: Wallet, href: '/pay', group: 'dinheiro', gate: 'vibePay', featured: true },
  { id: 'sniperpay', label: 'SniperPay', hint: 'Receba por Pix e boleto nos seus apps', icon: QrCode, href: '/connectors/sniperpay', group: 'dinheiro', gate: 'sniperpay', featured: true },
  { id: 'trade', label: 'Trader AI', hint: 'Análises e ordens de teste com IA', icon: LineChart, href: '/trade', group: 'dinheiro', gate: 'trade', featured: true },
  { id: 'web3', label: 'Carteiras Web3', hint: 'Conecte MetaMask e outras carteiras', icon: Globe, href: '/connectors/web3', group: 'dinheiro' },
  // Crescer e automatizar
  { id: 'code-ai', label: 'Vertal Code AI', hint: 'Agente que programa e entrega por você', icon: Terminal, href: '/vertal-code-ai', group: 'crescer', gate: 'codeAi' },
  { id: 'crm', label: 'Vertal CRM', hint: 'Clientes, contatos e funil', icon: Briefcase, href: '/crm', group: 'crescer', gate: 'crm' },
  { id: 'prospector', label: 'Prospector', hint: 'Encontre clientes para o seu negócio', icon: Search, href: '/vertal-code-ai/prospector', group: 'crescer', gate: 'prospector' },
  { id: 'growth', label: 'Growth Team', hint: 'Equipe de crescimento para o seu app', icon: Megaphone, href: '/vertal-code-ai/growth', group: 'crescer', gate: 'growth' },
  { id: 'louca', label: 'Louca', hint: 'Do pedido ao app pronto', icon: Wand2, href: '/louca', group: 'crescer', gate: 'louca' },
  { id: 'picucho', label: 'Picucho', hint: 'Assistente Picucho', icon: Users, href: '/picucho', group: 'crescer', gate: 'picucho' },
  { id: 'agent-kit', label: 'Criar agente', hint: 'Monte agentes próprios', icon: Bot, href: '/agentes', group: 'crescer', gate: 'agentKit' },
  { id: 'connectors', label: 'Conectores', hint: 'Gmail, Slack, GitMoon, WhatsApp…', icon: Plug, href: '/connectors', group: 'crescer' },
  { id: 'secrets', label: 'Cofre de segredos', hint: 'Chaves de API que o chat pode usar', icon: KeyRound, href: '/secrets', group: 'crescer' },
];

/** Só o que este usuário pode abrir agora (gate desconhecido/carregando = escondido, falha fechada). */
export function visibleFunctions(
  list: ShellFunction[],
  gates: Partial<Record<ShellGate, boolean>>,
): ShellFunction[] {
  return list.filter((f) => !f.gate || gates[f.gate] === true);
}

export function groupFunctions(list: ShellFunction[]): Array<{ group: ShellGroup; label: string; items: ShellFunction[] }> {
  return (Object.keys(SHELL_GROUP_LABEL) as ShellGroup[])
    .map((group) => ({ group, label: SHELL_GROUP_LABEL[group], items: list.filter((f) => f.group === group) }))
    .filter((g) => g.items.length > 0);
}
