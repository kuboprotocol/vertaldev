/**
 * Catálogo de conectores do Input Universal (UNIVERSAL_INPUT).
 *
 * Cada funcionalidade do Painel Criativo virou um conector com a mesma estrutura. Para ligar uma tecnologia nova
 * basta acrescentar um item aqui (e, se executar sozinho, um adaptador em executors.ts): a tela do cliente não muda,
 * a capacidade passa a aparecer no Input Universal.
 *
 * Regras:
 * - Nada de "admin" (funções, provedores, chaves) vai para a visão do cliente: use toClientConnector().
 * - Conector com baseStatus "pending" nunca executa nem aparece como conectado.
 * - Conector que depende de verificação no servidor (probe) só fica "connected" depois que o servidor confirma.
 */
import type {
  AgentId,
  AttachmentKind,
  CapabilityId,
  ConnectorStatus,
  ExecutionMode,
  Localized,
  Need,
  ProbeKey,
  ToolTarget,
} from './types';
import { ebookCost } from '@/config/ebookPricing';

/** Informação técnica, só para a área administrativa. */
export interface AdminConnectorInfo {
  /** Função ou caminho no servidor que executa (ou "—" se ainda não existe). */
  backend: string;
  /** Provedores e motores por trás (podem mudar sem mudar a tela do cliente). */
  providers: string[];
  /** Nomes dos Secrets no Supabase (Edge Functions → Secrets). Os valores nunca passam por aqui. */
  secrets: string[];
  notes: string;
}

export interface ConnectorDefinition {
  id: string;
  capability: CapabilityId;
  agent: AgentId;
  name: Localized;
  description: Localized;
  mode: ExecutionMode;
  /** "pending" = capacidade preparada, ainda sem integração. */
  baseStatus: 'connected' | 'pending';
  probe: ProbeKey;
  /** Menor = preferido. A área administrativa pode mudar. */
  priority: number;
  /** Ferramenta existente que um conector "open" abre. */
  tool?: ToolTarget;
  /** Anexo necessário para funcionar (ex.: editar imagem precisa de uma imagem). */
  requiresAttachment?: AttachmentKind;
  estimatedCredits: (need: Need) => number;
  admin: AdminConnectorInfo;
}

const L = (pt: string, en: string, es: string): Localized => ({ pt, en, es });
const free = () => 0;

export const CONNECTORS: ConnectorDefinition[] = [
  {
    id: 'content_writer',
    capability: 'text',
    agent: 'content',
    name: L('Conector de Conteúdo', 'Content connector', 'Conector de Contenido'),
    description: L('Textos, legendas, artigos, roteiros e traduções', 'Copy, captions, articles, scripts and translations', 'Textos, leyendas, artículos, guiones y traducciones'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    estimatedCredits: () => 1,
    admin: {
      backend: 'creative-router (tool "chat")',
      providers: ['OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Mesmo caminho do Vertal Chat do painel (TOOL_REQUESTS.chat). 1 crédito por mensagem.',
    },
  },
  {
    id: 'image_studio',
    capability: 'image',
    agent: 'image',
    name: L('Conector de Imagem', 'Image connector', 'Conector de Imagen'),
    description: L('Imagens criadas a partir do seu pedido', 'Images created from your request', 'Imágenes creadas a partir de tu pedido'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    estimatedCredits: () => 1,
    admin: {
      backend: 'creative-router (tool "image", source "creative_panel")',
      providers: ['GPU própria (FLUX)', 'Nano Banana via OpenRouter (reserva)'],
      secrets: ['VERTAL_GPU_CONFIG', 'OPENROUTER_API_KEY'],
      notes: 'O servidor tenta a GPU própria e cai no Nano Banana. 1 crédito por imagem.',
    },
  },
  {
    id: 'image_via_design',
    capability: 'image',
    agent: 'image',
    name: L('Conector de Imagem (reserva)', 'Image connector (backup)', 'Conector de Imagen (reserva)'),
    description: L('Imagem pelo estúdio de design quando o principal falha', 'Image through the design studio when the main one fails', 'Imagen por el estudio de diseño si el principal falla'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 2,
    estimatedCredits: () => 1,
    admin: {
      backend: 'creative-design (tier simple, format post)',
      providers: ['Gemini 2.5 Flash Image via OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Alternativa de execução da capacidade "imagem".',
    },
  },
  {
    id: 'design_premium',
    capability: 'design',
    agent: 'design',
    name: L('Conector de Design', 'Design connector', 'Conector de Diseño'),
    description: L('Artes de divulgação: post, story, banner e cartaz', 'Promo art: post, story, banner and poster', 'Artes de difusión: post, story, banner y cartel'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    estimatedCredits: (need) => (need.options?.tier === 'premium' ? 2 : 1),
    admin: {
      backend: 'creative-design',
      providers: ['Gemini 2.5 Flash Image via OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Design Premium. Simples = 1 crédito (1 variação); Premium = 2 créditos (2 variações).',
    },
  },
  {
    id: 'design_via_image',
    capability: 'design',
    agent: 'design',
    name: L('Conector de Design (reserva)', 'Design connector (backup)', 'Conector de Diseño (reserva)'),
    description: L('Arte pelo conector de imagem quando o principal falha', 'Art through the image connector when the main one fails', 'Arte por el conector de imagen si el principal falla'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 2,
    estimatedCredits: () => 1,
    admin: {
      backend: 'creative-router (tool "image", source "creative_panel")',
      providers: ['GPU própria (FLUX)', 'Nano Banana via OpenRouter'],
      secrets: ['VERTAL_GPU_CONFIG', 'OPENROUTER_API_KEY'],
      notes: 'Alternativa de execução da capacidade "design".',
    },
  },
  {
    id: 'brand_identity',
    capability: 'brand_identity',
    agent: 'design',
    name: L('Conector de Identidade Visual', 'Brand identity connector', 'Conector de Identidad Visual'),
    description: L('Conceito da marca e uma arte de identidade visual', 'Brand concept and a brand identity board', 'Concepto de marca y una pieza de identidad visual'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    estimatedCredits: () => 2,
    admin: {
      backend: 'creative-design (tier premium, format poster)',
      providers: ['Gemini 2.5 Flash Image via OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Prancha de identidade (logo, paleta, tipografia) gerada pelo Design Premium.',
    },
  },
  {
    id: 'marketing_brief_agent',
    capability: 'marketing',
    agent: 'marketing',
    name: L('Conector de Marketing', 'Marketing connector', 'Conector de Marketing'),
    description: L('Conceito, slogan, público, canais e mensagens da campanha', 'Campaign concept, tagline, audience, channels and messages', 'Concepto, eslogan, público, canales y mensajes de la campaña'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    estimatedCredits: () => 2,
    admin: {
      backend: 'agent-route → agent-creative-panel (agent_registry "creative-panel")',
      providers: ['aiText (_shared/aiText.ts, tarefa "marketing")'],
      secrets: ['OPENROUTER_API_KEY', 'LOVABLE_API_KEY', 'DEEPSEEK_API_KEY'],
      notes: 'Agente já existente (beta). Se falhar, o orquestrador usa o briefing pelo Conector de Conteúdo.',
    },
  },
  {
    id: 'marketing_brief_text',
    capability: 'marketing',
    agent: 'marketing',
    name: L('Conector de Marketing (reserva)', 'Marketing connector (backup)', 'Conector de Marketing (reserva)'),
    description: L('Briefing da campanha escrito pelo Conector de Conteúdo', 'Campaign brief written by the content connector', 'Briefing de la campaña escrito por el conector de contenido'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 2,
    estimatedCredits: () => 1,
    admin: {
      backend: 'creative-router (tool "chat")',
      providers: ['OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Alternativa de execução da capacidade "marketing".',
    },
  },
  {
    id: 'music_ai',
    capability: 'music',
    agent: 'audio',
    name: L('Conector de Áudio', 'Audio connector', 'Conector de Audio'),
    description: L('Músicas originais, com ou sem letra', 'Original songs, with or without lyrics', 'Canciones originales, con o sin letra'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'audio',
    priority: 1,
    estimatedCredits: () => 1,
    admin: {
      backend: 'creative-music (action "generate" → "status")',
      providers: ['Motor próprio de música (Vertal)', 'Suno (reserva)'],
      secrets: ['VERTAL_OWN_MUSIC_URL', 'VERTAL_OWN_MUSIC_TOKEN', 'SUNO_API_KEY', 'VERTAL_MUSIC_PROVIDER'],
      notes: 'Assíncrono: o orquestrador consulta "status" até ficar pronto. Verificação grátis pela action "config".',
    },
  },
  {
    id: 'video_short',
    capability: 'video_short',
    agent: 'video',
    name: L('Conector de Vídeo Curto', 'Short video connector', 'Conector de Video Corto'),
    description: L('Roteiro e capa vertical para Reels, Shorts e TikTok', 'Script and vertical cover for Reels, Shorts and TikTok', 'Guion y portada vertical para Reels, Shorts y TikTok'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    estimatedCredits: () => 3,
    admin: {
      backend: 'creative-video (mode "shorts")',
      providers: ['DeepSeek / Lovable / OpenRouter (roteiro)', 'GPU própria + Nano Banana (capa)'],
      secrets: ['DEEPSEEK_API_KEY', 'LOVABLE_API_KEY', 'OPENROUTER_API_KEY', 'VERTAL_GPU_CONFIG'],
      notes: 'Entregável real = roteiro + capa (não renderiza vídeo). A tela do cliente diz isso.',
    },
  },
  {
    id: 'video_ai_studio',
    capability: 'video_ai',
    agent: 'video',
    name: L('Conector de Vídeo com IA', 'AI video connector', 'Conector de Video con IA'),
    description: L('Vídeo gerado por IA no Video Studio', 'AI-generated video in Video Studio', 'Video generado por IA en Video Studio'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'video_ai',
    priority: 1,
    tool: 'video_studio',
    estimatedCredits: free,
    admin: {
      backend: 'creative-video-studio (qualidades Realista/Ultra)',
      providers: ['fal.ai'],
      secrets: ['FAL_KEY'],
      notes: 'Só aparece como conectado quando creative-video "capabilities" responde video_ai=true. O custo é mostrado no Video Studio.',
    },
  },
  {
    id: 'video_from_photos',
    capability: 'video_photos',
    agent: 'video',
    name: L('Conector de Vídeo com Fotos', 'Photo video connector', 'Conector de Video con Fotos'),
    description: L('Clipe, meme ou anúncio a partir de 1 a 10 fotos', 'Clip, meme or ad from 1 to 10 photos', 'Clip, meme o anuncio con 1 a 10 fotos'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'video_studio',
    estimatedCredits: free,
    admin: {
      backend: 'creative-video-studio',
      providers: ['Render próprio do Video Studio'],
      secrets: [],
      notes: 'Abre o Vertal Video Studio; custo a partir de 2 créditos, mostrado lá.',
    },
  },
  {
    id: 'slides_studio',
    capability: 'presentation',
    agent: 'production',
    name: L('Conector de Apresentações', 'Presentations connector', 'Conector de Presentaciones'),
    description: L('Apresentações no estúdio de slides do Design Premium', 'Presentations in the Design Premium slides studio', 'Presentaciones en el estudio de diapositivas'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'slides',
    estimatedCredits: free,
    admin: {
      backend: 'CreativeDesign → CreativeSlides (slideGeneratorService.chatViaServer → creative-router chat_json)',
      providers: ['OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Abre o estúdio de slides com o pedido copiado.',
    },
  },
  {
    id: 'image_editor',
    capability: 'image_edit',
    agent: 'image',
    name: L('Conector de Edição', 'Editing connector', 'Conector de Edición'),
    description: L('Editar a imagem que você anexou', 'Edit the image you attached', 'Editar la imagen que adjuntaste'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'image_editor',
    requiresAttachment: 'image',
    estimatedCredits: free,
    admin: {
      backend: 'Image Editor do Design Premium (PENDING_IMAGE_KEY)',
      providers: ['Edição local + agent-image-editor'],
      secrets: [],
      notes: 'Abre o editor já com a imagem anexada.',
    },
  },
  {
    id: 'office_docs',
    capability: 'document',
    agent: 'production',
    name: L('Conector de Documentos', 'Documents connector', 'Conector de Documentos'),
    description: L('Documentos no Vertal Office (grátis; a IA custa 1 crédito)', 'Documents in Vertal Office (free; AI costs 1 credit)', 'Documentos en Vertal Office (gratis; la IA cuesta 1 crédito)'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'office',
    estimatedCredits: free,
    admin: {
      backend: 'OfficeSuite (officeAiService → creative-router office_ai)',
      providers: ['OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Abre o Office; um documento anexado já entra aberto.',
    },
  },
  {
    id: 'office_sheets',
    capability: 'spreadsheet',
    agent: 'production',
    name: L('Conector de Planilhas', 'Spreadsheets connector', 'Conector de Hojas de cálculo'),
    description: L('Planilhas automáticas com IA', 'Automatic spreadsheets with AI', 'Hojas de cálculo automáticas con IA'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'sheet',
    estimatedCredits: free,
    admin: {
      backend: 'CreativeSheets (spreadsheetGeneratorService)',
      providers: ['OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Abre o gerador de planilhas com o pedido copiado.',
    },
  },
  {
    id: 'ebook_ai',
    capability: 'ebook',
    agent: 'content',
    name: L('Conector de eBook', 'eBook connector', 'Conector de eBook'),
    description: L('eBook completo com capa e capítulos', 'Full eBook with cover and chapters', 'eBook completo con portada y capítulos'),
    mode: 'auto',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    estimatedCredits: (need) => ebookCost(Number(need.options?.chapters ?? 5)).credits,
    admin: {
      backend: 'creative-ebook',
      providers: ['DeepSeek / Lovable / OpenRouter'],
      secrets: ['DEEPSEEK_API_KEY', 'LOVABLE_API_KEY', 'OPENROUTER_API_KEY', 'EBOOK_MODEL'],
      notes: 'Custo pela tabela de ebookPricing (capítulos).',
    },
  },
  {
    id: 'avatar_ai',
    capability: 'avatar',
    agent: 'video',
    name: L('Conector de Avatar', 'Avatar connector', 'Conector de Avatar'),
    description: L('Avatar falante com voz', 'Talking avatar with voice', 'Avatar parlante con voz'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'avatar',
    priority: 1,
    tool: 'avatar',
    estimatedCredits: free,
    admin: {
      backend: 'creative-video (mode "avatar")',
      providers: ['GPU própria (Vertal Avatar na Modal)', 'fal.ai'],
      secrets: ['FAL_KEY', 'FAL_MODEL_AVATAR_TTS', 'FAL_MODEL_AVATAR_VIDEO'],
      notes: 'Só conectado quando creative-video "capabilities" responde avatar=true. Custo por segundo, mostrado no Avatar.',
    },
  },
  {
    id: 'clips_ai',
    capability: 'clips',
    agent: 'video',
    name: L('Conector de Cortes', 'Clips connector', 'Conector de Cortes'),
    description: L('Melhores momentos de um vídeo, em 9:16 e com legenda', 'Best moments of a video, 9:16 with captions', 'Mejores momentos de un video, 9:16 con subtítulos'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'clips',
    estimatedCredits: free,
    admin: {
      backend: 'creative-clips',
      providers: ['Groq / OpenAI (transcrição)', 'DeepSeek / Lovable (seleção)'],
      secrets: ['GROQ_API_KEY', 'OPENAI_API_KEY', 'DEEPSEEK_API_KEY', 'LOVABLE_API_KEY'],
      notes: 'Abre o Vertal Clips.',
    },
  },
  {
    id: 'downloader',
    capability: 'downloader',
    agent: 'production',
    name: L('Conector de Download', 'Download connector', 'Conector de Descarga'),
    description: L('Baixar vídeos de redes sociais', 'Download videos from social networks', 'Descargar videos de redes sociales'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'downloader',
    estimatedCredits: free,
    admin: {
      backend: 'creative-download',
      providers: ['Cobalt'],
      secrets: ['COBALT_API_URL', 'COBALT_API_KEY'],
      notes: 'Abre o Universal Downloader (2 créditos, mostrado lá).',
    },
  },
  {
    id: 'notebook',
    capability: 'research',
    agent: 'content',
    name: L('Conector de Pesquisa', 'Research connector', 'Conector de Investigación'),
    description: L('Conversar com PDFs, links e vídeos, com citações', 'Chat with PDFs, links and videos, with citations', 'Conversar con PDFs, enlaces y videos, con citas'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'notebook',
    estimatedCredits: free,
    admin: {
      backend: 'VertalNotebook (notebookAiService → creative-router notebook_ai)',
      providers: ['OpenRouter'],
      secrets: ['OPENROUTER_API_KEY'],
      notes: 'Abre o Vertal Notebook.',
    },
  },
  {
    id: 'clock',
    capability: 'alarm',
    agent: 'production',
    name: L('Conector de Relógio', 'Clock connector', 'Conector de Reloj'),
    description: L('Despertador, cronômetro e timer', 'Alarm, stopwatch and timer', 'Despertador, cronómetro y temporizador'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'clock',
    estimatedCredits: free,
    admin: { backend: 'VertalClock (navegador)', providers: [], secrets: [], notes: 'Grátis, roda no navegador.' },
  },
  {
    id: 'site_builder',
    capability: 'site_app',
    agent: 'production',
    name: L('Conector de Sites e Apps', 'Sites and apps connector', 'Conector de Sitios y Apps'),
    description: L('Criar site ou aplicativo no construtor da Vertal', 'Create a site or app in the Vertal builder', 'Crear sitio o app en el constructor de Vertal'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    estimatedCredits: free,
    admin: {
      backend: '/builder (Vibe Code: vibe-code-agent)',
      providers: ['Roteador de modelos do Vibe Code'],
      secrets: ['OPENROUTER_API_KEY', 'DEEPSEEK_API_KEY'],
      notes: 'Abre o construtor (/builder). Não mexe no motor do Vibe Code.',
    },
  },
  // Capacidades preparadas, ainda sem integração operacional: nunca executam.
  {
    id: 'code_generator',
    capability: 'code',
    agent: 'production',
    name: L('Conector de Código', 'Code connector', 'Conector de Código'),
    description: L('Trechos de código avulsos', 'Standalone code snippets', 'Fragmentos de código sueltos'),
    mode: 'auto',
    baseStatus: 'pending',
    probe: 'none',
    priority: 1,
    estimatedCredits: free,
    admin: { backend: '—', providers: [], secrets: [], notes: 'Gerador de Código estava "em desenvolvimento" no painel antigo. Sites e apps usam o Conector de Sites e Apps.' },
  },
  {
    id: 'cad_ai',
    capability: 'technical_drawing',
    agent: 'design',
    name: L('Conector de Desenho Técnico', 'Technical drawing connector', 'Conector de Dibujo Técnico'),
    description: L('Plantas e desenhos técnicos com IA', 'Floor plans and technical drawings with AI', 'Planos y dibujos técnicos con IA'),
    mode: 'open',
    baseStatus: 'pending',
    probe: 'none',
    priority: 1,
    estimatedCredits: free,
    admin: { backend: 'cad-generate (não publicada no Supabase)', providers: [], secrets: [], notes: 'Auto Cadê existe no código, mas a função de IA não está publicada e a tela não tem rota no painel atual.' },
  },
  {
    id: 'figcraft',
    capability: 'prototype',
    agent: 'design',
    name: L('Conector de Protótipos', 'Prototypes connector', 'Conector de Prototipos'),
    description: L('Telas e protótipos de app e site', 'App and site screens and prototypes', 'Pantallas y prototipos de app y sitio'),
    mode: 'open',
    baseStatus: 'pending',
    probe: 'none',
    priority: 1,
    estimatedCredits: free,
    admin: { backend: 'FigcraftEditor (sem rota no painel atual)', providers: [], secrets: [], notes: 'Pronto para ligar quando a tela ganhar rota.' },
  },
  {
    id: 'voice_transcription',
    capability: 'voice_transcription',
    agent: 'content',
    name: L('Conector de Transcrição', 'Transcription connector', 'Conector de Transcripción'),
    description: L('Transformar áudio anexado em texto', 'Turn attached audio into text', 'Convertir audio adjunto en texto'),
    mode: 'auto',
    baseStatus: 'pending',
    probe: 'none',
    priority: 1,
    estimatedCredits: free,
    admin: { backend: 'transcribe-audio (não publicada no Supabase)', providers: [], secrets: [], notes: 'O microfone do Input Universal usa o reconhecimento de voz do navegador, sem servidor.' },
  },
  {
    // YOUTUBE_WATCH: assistir vídeo do YouTube pelo link (docs/VERTAL-ASSISTIR-YOUTUBE.md). Abre o Vertal Chat, que assiste.
    id: 'youtube_watch',
    capability: 'video_watch',
    agent: 'content',
    name: L('Conector Assistir YouTube', 'Watch YouTube connector', 'Conector Ver YouTube'),
    description: L('Assistir um vídeo público do YouTube e explicar o que é falado e mostrado', 'Watch a public YouTube video and explain what is said and shown', 'Ver un video público de YouTube y explicar lo que se dice y se muestra'),
    mode: 'open',
    baseStatus: 'connected',
    probe: 'none',
    priority: 1,
    tool: 'chat',
    estimatedCredits: free,
    admin: {
      backend: 'creative-router (agent_op web_read com link do YouTube → _shared/youtubeWatch)',
      providers: ['OpenRouter → Google AI Studio (Gemini)'],
      secrets: ['OPENROUTER_API_KEY', 'YOUTUBE_API_KEY (opcional: duração e privacidade)'],
      notes: 'Desligado até VERTAL_YOUTUBE_WATCH=on (Secrets ou tabela vertal_flags). Desligado, o chat lê só título e descrição. ~US$0,035 por 10 min de vídeo. Só vídeos públicos; nada é baixado.',
    },
  },
];

export function connectorsFor(capability: CapabilityId, list: ConnectorDefinition[] = CONNECTORS): ConnectorDefinition[] {
  return list.filter((c) => c.capability === capability).sort((a, b) => a.priority - b.priority);
}

export function getConnector(id: string, list: ConnectorDefinition[] = CONNECTORS): ConnectorDefinition | undefined {
  return list.find((c) => c.id === id);
}

/** Resultado das verificações no servidor. undefined = ainda verificando. */
export type ProbeResults = Partial<Record<Exclude<ProbeKey, 'none'>, boolean>>;

/** Ajustes da área administrativa (tabela vertal_universal_settings). */
export interface ConnectorOverride {
  enabled?: boolean;
  priority?: number;
}

export function resolveStatus(
  c: ConnectorDefinition,
  probes: ProbeResults,
  override?: ConnectorOverride,
): ConnectorStatus {
  if (c.baseStatus === 'pending') return 'pending';
  if (override?.enabled === false) return 'disabled';
  if (c.probe === 'none') return 'connected';
  const p = probes[c.probe];
  if (p === undefined) return 'checking';
  return p ? 'connected' : 'pending';
}

/** Aplica prioridade da área administrativa (sem mudar o catálogo original). */
export function withOverrides(overrides: Record<string, ConnectorOverride>, list: ConnectorDefinition[] = CONNECTORS): ConnectorDefinition[] {
  return list.map((c) => {
    const o = overrides[c.id];
    return o && typeof o.priority === 'number' && Number.isFinite(o.priority) ? { ...c, priority: o.priority } : c;
  });
}

/** O que a tela do cliente pode ver: sem funções, provedores, chaves ou modelos. */
export interface ClientConnector {
  id: string;
  capability: CapabilityId;
  agent: AgentId;
  name: string;
  description: string;
  status: ConnectorStatus;
  mode: ExecutionMode;
}

export function toClientConnector(
  c: ConnectorDefinition,
  status: ConnectorStatus,
  lang: keyof Localized = 'pt',
): ClientConnector {
  return {
    id: c.id,
    capability: c.capability,
    agent: c.agent,
    name: c.name[lang],
    description: c.description[lang],
    status,
    mode: c.mode,
  };
}
