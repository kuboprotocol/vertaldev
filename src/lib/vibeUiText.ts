// VIBE_UI_I18N (10/12/2026, "quero que o Vibe Code funcione direito assim como o chat"): a tela do Vibe Code em
// português mostrava rótulos em inglês (Projects, Download Desktop App, Visit Live, Live Preview, Console, Network,
// CONNECTORS, CHECKPOINTS, "Turn on/Connect/Open", "Active in Branch: main"). Os textos agora moram aqui (pt/en/es).
// Idioma: o da conversa (quando a flag do idioma está ligada) → o do app (Ajustes → perfil → navegador) → pt.
import { useNavLang } from '@/lib/navigator/navLang';
import { useSchedulerUiLang } from '@/lib/chatScheduler/client';
import { vibeUiLangOrApp, type VibeUiLang } from '@/lib/vibeConversationLang';

export type VibeConnectorSlug = 'github' | 'supabase' | 'stripe' | 'ionos' | 'mcp';

export interface VibeUiStrings {
  projects: string;
  downloadApp: string;
  downloadDescription: string;
  downloadAction: string;
  visitLive: string;
  tabCode: string;
  tabPreview: string;
  tabConsole: string;
  tabNetwork: string;
  networkSoon: string;
  conversations: string;
  agentTitle: string;
  activeBranch: (branch: string) => string;
  connectors: string;
  checkingConnectors: string;
  requiredByApp: (n: number) => string;
  inVault: (key: string) => string;
  saveKey: (key: string) => string;
  vaultTitle: string;
  vaultDescription: string;
  open: string;
  connectorDescription: Record<VibeConnectorSlug, string>;
  connectorAction: Record<VibeConnectorSlug, string>;
  aiOnDescription: string;
  aiOffDescription: string;
  aiTurnOn: string;
  aiError: string;
  checkpoints: string;
  checkpointsEmpty: string;
  revertHere: string;
  credits: (n: number) => string;
  loginToRevert: string;
  revertFailed: string;
  reverted: (when: string, files: number) => string;
  dateLocale: string;
}

const PT: VibeUiStrings = {
  projects: 'Projetos',
  downloadApp: 'Baixar app para computador',
  downloadDescription: 'Para Mac (M1/M2/Intel), iOS (iPhone/iPad), Windows e Android.',
  downloadAction: 'Versões',
  visitLive: 'Ver no ar',
  tabCode: 'Código',
  tabPreview: 'Prévia ao vivo',
  tabConsole: 'Console',
  tabNetwork: 'Rede',
  networkSoon: 'Aba de rede em breve.',
  conversations: 'Conversas',
  agentTitle: 'Agente do Vibe Code',
  activeBranch: (b) => `Ativo no branch: ${b}`,
  connectors: 'Conectores',
  checkingConnectors: 'Verificando conectores…',
  requiredByApp: (n) => `Exigidos pelo seu app (${n})`,
  inVault: (k) => `${k} no cofre`,
  saveKey: (k) => `Guardar ${k}`,
  vaultTitle: 'Cofre de segredos',
  vaultDescription: 'Onde ficam as chaves de API, tokens e senhas do app. Separado dos conectores.',
  open: 'Abrir',
  connectorDescription: {
    github: 'Salva cada edição do agente no seu repositório.',
    supabase: 'Banco de dados, login e funções.',
    stripe: 'Cobrança e recarga de créditos.',
    ionos: 'Domínios e DNS automáticos.',
    mcp: 'Servidores de ferramentas externas para o agente.',
  },
  connectorAction: { github: 'Conectar', supabase: 'Abrir', stripe: 'Conectar', ionos: 'Abrir', mcp: 'Docs' },
  aiOnDescription: 'IA deste app ligada. A chave fica no Cofre, nunca no código.',
  aiOffDescription: 'IA para o seu app com um clique. O uso sai dos seus créditos Vertal.',
  aiTurnOn: 'Ligar',
  aiError: 'Não consegui ativar agora.',
  checkpoints: 'Checkpoints',
  checkpointsEmpty: 'Nenhum checkpoint ainda — aplique uma mudança para começar a timeline.',
  revertHere: 'Desfazer esta alteração',
  credits: (n) => `${n} crédito${n === 1 ? '' : 's'}`,
  loginToRevert: 'Faça login para reverter.',
  revertFailed: 'Falha ao reverter checkpoint.',
  reverted: (when, files) =>
    files > 0 ? `Revertido para o checkpoint de ${when} (${files} arquivo${files === 1 ? '' : 's'})` : `Revertido para o checkpoint de ${when}`,
  dateLocale: 'pt-BR',
};

const EN: VibeUiStrings = {
  projects: 'Projects',
  downloadApp: 'Download desktop app',
  downloadDescription: 'Available for Mac (M1/M2/Intel), iOS (iPhone/iPad), Windows and Android.',
  downloadAction: 'Builds',
  visitLive: 'Visit live',
  tabCode: 'Code',
  tabPreview: 'Live preview',
  tabConsole: 'Console',
  tabNetwork: 'Network',
  networkSoon: 'Network tab coming soon.',
  conversations: 'Conversations',
  agentTitle: 'Vibe Code agent',
  activeBranch: (b) => `Active on branch: ${b}`,
  connectors: 'Connectors',
  checkingConnectors: 'Checking connectors…',
  requiredByApp: (n) => `Required by your app (${n})`,
  inVault: (k) => `${k} in vault`,
  saveKey: (k) => `Save ${k}`,
  vaultTitle: 'Secrets vault',
  vaultDescription: "Where your app's API keys, tokens and passwords live. Separate from connectors.",
  open: 'Open',
  connectorDescription: {
    github: 'Commits every agent edit into your repository.',
    supabase: 'Database, auth and edge functions.',
    stripe: 'Billing and credit top-ups.',
    ionos: 'Domains and DNS automation.',
    mcp: 'External tool servers for the agent.',
  },
  connectorAction: { github: 'Connect', supabase: 'Open', stripe: 'Connect', ionos: 'Open', mcp: 'Docs' },
  aiOnDescription: 'AI for this app is on. The key stays in the Vault, never in the code.',
  aiOffDescription: 'AI for your app with one click. Usage comes from your Vertal credits.',
  aiTurnOn: 'Turn on',
  aiError: "Couldn't turn it on right now.",
  checkpoints: 'Checkpoints',
  checkpointsEmpty: 'No checkpoints yet — apply a change to start the timeline.',
  revertHere: 'Undo this change',
  credits: (n) => `${n} credit${n === 1 ? '' : 's'}`,
  loginToRevert: 'Sign in to revert.',
  revertFailed: "Couldn't revert the checkpoint.",
  reverted: (when, files) =>
    files > 0 ? `Reverted to the checkpoint from ${when} (${files} file${files === 1 ? '' : 's'})` : `Reverted to the checkpoint from ${when}`,
  dateLocale: 'en-US',
};

const ES: VibeUiStrings = {
  projects: 'Proyectos',
  downloadApp: 'Descargar app de escritorio',
  downloadDescription: 'Para Mac (M1/M2/Intel), iOS (iPhone/iPad), Windows y Android.',
  downloadAction: 'Versiones',
  visitLive: 'Ver en vivo',
  tabCode: 'Código',
  tabPreview: 'Vista previa',
  tabConsole: 'Consola',
  tabNetwork: 'Red',
  networkSoon: 'Pestaña de red muy pronto.',
  conversations: 'Conversaciones',
  agentTitle: 'Agente de Vibe Code',
  activeBranch: (b) => `Activo en la rama: ${b}`,
  connectors: 'Conectores',
  checkingConnectors: 'Revisando conectores…',
  requiredByApp: (n) => `Requeridos por tu app (${n})`,
  inVault: (k) => `${k} en la bóveda`,
  saveKey: (k) => `Guardar ${k}`,
  vaultTitle: 'Bóveda de secretos',
  vaultDescription: 'Donde viven las claves de API, tokens y contraseñas de tu app. Separada de los conectores.',
  open: 'Abrir',
  connectorDescription: {
    github: 'Guarda cada edición del agente en tu repositorio.',
    supabase: 'Base de datos, login y funciones.',
    stripe: 'Cobros y recarga de créditos.',
    ionos: 'Dominios y DNS automáticos.',
    mcp: 'Servidores de herramientas externas para el agente.',
  },
  connectorAction: { github: 'Conectar', supabase: 'Abrir', stripe: 'Conectar', ionos: 'Abrir', mcp: 'Docs' },
  aiOnDescription: 'IA de esta app activada. La clave queda en la Bóveda, nunca en el código.',
  aiOffDescription: 'IA para tu app con un clic. El uso sale de tus créditos Vertal.',
  aiTurnOn: 'Activar',
  aiError: 'No pude activarla ahora.',
  checkpoints: 'Checkpoints',
  checkpointsEmpty: 'Aún no hay checkpoints — aplica un cambio para empezar la línea de tiempo.',
  revertHere: 'Deshacer este cambio',
  credits: (n) => `${n} crédito${n === 1 ? '' : 's'}`,
  loginToRevert: 'Inicia sesión para revertir.',
  revertFailed: 'No pude revertir el checkpoint.',
  reverted: (when, files) =>
    files > 0 ? `Revertido al checkpoint de ${when} (${files} archivo${files === 1 ? '' : 's'})` : `Revertido al checkpoint de ${when}`,
  dateLocale: 'es-ES',
};

const TABLE: Record<VibeUiLang, VibeUiStrings> = { pt: PT, en: EN, es: ES };

/** Textos da tela do Vibe Code num idioma (null/desconhecido = pt). */
export function vibeUiStrings(lang: VibeUiLang | null | undefined): VibeUiStrings {
  return TABLE[lang ?? 'pt'] ?? PT;
}

/** Hook: textos no idioma da conversa → do app → pt. Repinta quando um dos dois muda. */
export function useVibeUiT(): VibeUiStrings {
  return vibeUiStrings(vibeUiLangOrApp(useNavLang(), useSchedulerUiLang()));
}
