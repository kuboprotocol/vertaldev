// Vertal Chat: layout único que envolve o Painel Criativo.
// Barra lateral (conversas e painéis), conversa no centro e, ao lado, o que o agente
// criou ou o painel aberto (Office, Design Premium, Canvas, Notebook…).
import { useMediaV2MakeVideo } from '@/lib/media/useMediaV2MakeVideo'; // MEDIA_V2
import { LongRunResumeBanner } from './LongRunResumeBanner'; // LONG_RUN: retomar tarefa longa cortada
import { BgRunBanner } from '@/components/bg-tasks/BgRunBanner'; // BG_TASKS: o pedido continua no servidor quando a pessoa sai da tela
import { hiddenStepsLine } from '@/lib/longRun/steps'; // LONG_RUN: contador de passos fora da tela
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { takeBuilderAsk } from '@/lib/builderAsk'; // BUILDER_ASK
import {
  AlertCircle, ArrowLeft, ArrowUp, Check, ChevronDown, Coins, Columns2, ExternalLink, LayoutGrid, Loader2,
  Maximize2, MessageSquare, MessageSquarePlus, Cable, MoreHorizontal, PanelLeft, Pencil, Pin, PinOff, Plus, ShieldCheck, Square, Trash2, X, Mic, Brain,
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useVertalChat, type VertalMessage } from '@/hooks/useVertalChat';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LOGO_SRC } from '@/components/branding/AnimatedLogo';
import { PANELS, type PanelKey } from '@/lib/chatAgent/contract';
import { KIND_LABEL, type Artifact } from '@/lib/chatAgent/artifacts';
import { isDesignId } from '@/lib/figcraft/contract';
import { ArtifactCard, ArtifactViewer, ChatMarkdown, type ViewerActions } from './ArtifactViews';
import { PANEL_BY_KEY, PANEL_LIST, type PanelRequest } from './panelList';
import { PanelHost } from './PanelHost';
import { ConnectionsDialog } from './ConnectionsDialog';
import { MemoryDialog } from './MemoryDialog';
import { FormApprovalDialog } from './FormApprovalDialog';
import { NavigatorApprovalDialog } from './NavigatorApprovalDialog';
import { VertalNavigatorInline } from './VertalNavigatorCard';
import { previewHtml } from '@/lib/chatAgent/previewHtml';
import { DomainBuyChatSlot } from '@/components/domain-buy/DomainBuySlots'; // DOMAIN_BUY: cartão "compro o domínio pra você"
import { AgentPayChatSlot } from '@/components/agent-pay/AgentPaySlots'; // AGENT_PAY: cartão do pedido do Vertal Agent Pay
import { VertalAiOfferCard } from '@/components/vertal-ai/VertalAiOfferCard'; // Vertal AI: cartão de um clique no chat
import { ThinkingLabel } from './ThinkingLabel'; // CHAT_LANG: "Pensando…" no idioma da conversa
import { useNavLang } from '@/lib/navigator/navLang'; // CHAT_CHROME_LANG: cabeçalho do painel e aviso no idioma da conversa
import { kindLabel } from '@/lib/chatAgent/chatCardLang'; // CHAT_CHROME_LANG
import { chatDisclaimerText, chatLiveHeader } from './chatChromeLang'; // CHAT_CHROME_LANG
import { toast } from 'sonner';
import { DICTATION_ERROR_TEXT, useDictation } from '@/lib/voice/useDictation';
import { VertalCodeAiEntryButton } from '@/components/vertal-code-ai/VertalCodeAiEntryButton';
import { SchedulerEntryButton } from './scheduler/SchedulerEntryButton';
import { isSchedulerBuildEnabled } from '@/lib/chatScheduler/client';
// Vertal Prospector: botão e comando "prospectar clientes" (não renderiza/age com VITE_VERTAL_PROSPECTOR desligado).
import { VertalProspectorEntryButton } from '@/components/vertal-prospector/VertalProspectorEntryButton';
import { isProspectCommand as isVertalProspectorCommand, useVertalProspectorAccess, vertalProspectorHrefFromChat } from '@/lib/vertalProspector/client';
// VertalGrowth Team: botão e comando "buscar clientes para meu app X" (não renderiza/age com VITE_VERTAL_GROWTH_TEAM desligado).
import { VertalGrowthEntryButton } from '@/components/vertal-growth/VertalGrowthEntryButton';
import { isGrowthCommand as isVertalGrowthCommand, useVertalGrowthAccess, vertalGrowthHrefFromChat } from '@/lib/vertalGrowth/client';
// VertalCrm: botão "CRM" no topo e comando "/crm" / "abrir o crm" (não renderiza/age com VITE_VERTAL_CRM desligado).
import { VertalCrmEntryButton } from '@/components/vertal-crm/VertalCrmEntryButton';
import { useVertalCrmAccess, VERTAL_CRM_ROUTE } from '@/lib/vertalCrm/client';
// VertalWallet (MetaMask; servidor = ação "wallet" do VERTAL Code AI): botão "Trader" e comando "compre 0.01 ETH de UNI quando cair 5%" (não renderiza/age com VITE_VERTAL_METAMASK desligado).
import { VertalWalletEntryButton } from '@/components/vertal-wallet/VertalWalletEntryButton'; // VERTAL Code AI · ação wallet
import { VertalTradeEntryButton } from '@/components/vertal-trade/VertalTradeEntryButton'; // VERTAL Code AI · ação trade_ai (Vertal Trade AI)
import { ChatPlusSlot } from '@/components/picucho/ChatPlusSlot'; // VERTAL Code AI · ação picucho (melhorias do chat: escolhas, /btw, 10x, /swarm; desligado sem VITE_VERTAL_CHAT_PLUS)
import { chatPlusIntercept } from '@/lib/picucho/chatPlus'; // VERTAL Code AI · ação picucho (/btw e /swarm)
import { PicuchoEntryButton } from '@/components/picucho/PicuchoParts'; // VERTAL Code AI · ação picucho (botão Picucho)
import { ChatLowCreditSlot } from '@/components/persona-kit/ChatLowCreditSlot'; // VERTAL Code AI · ação persona_kit (aviso de crédito baixo; desligado sem VITE_VERTAL_CHAT_LOW_CREDIT)
import { AgentKitSlot } from '@/components/agent-kit/AgentKitSlot'; // VERTAL Code AI · Agent Kit (botão Criar agente + janela; desligado sem VITE_VERTAL_AGENT_KIT)
import { agentKitIntercept } from '@/lib/agentKit/client'; // VERTAL Code AI · Agent Kit ("crie um agente que…")
// Preset do chat (marca, textos e contexto do agente): a mesma tela vira outro produto sem duplicar código (ex.: Dona Maria Pix).
import type { VertalChatPreset } from './chatPreset';
import { isVertalTraderCommand as isVertalWalletTraderCommand, useVertalWalletAccess, vertalTraderHrefFromChat as vertalWalletTraderHref } from '@/lib/vertalWallet/client'; // VERTAL Code AI · ação wallet
import { ChatFilesBar, ChatFilesMenuItems, chatFilesPickerIds } from './files/ChatFilesComposer'; // CHAT_FILES: + → Enviar arquivos (flag VERTAL_CHAT_FILES_*)
import { ChatFilesUserMessage } from './files/ChatFilesUserMessage'; // CHAT_FILES
import { MarketingSquadMenuItems } from './MarketingSquadMenu'; // MARKETING_SQUAD: + → Esquadrão de Marketing (só conta liberada)
import { WebGrowthMenuItems } from './WebGrowthMenu'; // WEB_GROWTH: + → Crescer na internet (só conta liberada)
import { ChatVoiceReplyButton, ChatVoiceSettingsButton, chatVoiceUnlockOnSend, useChatDictationLang, useChatVoiceAutoRead } from './voice/ChatVoice'; // CHAT_VOICE: Ouvir/Parar, leitura automática e voz (flag VERTAL_CHAT_VOICE_*)

const SIDEBAR_KEY = 'vertal-chat-sidebar';
const CHAT_ONLY_KEY = 'vertal-chat-only';

const STARTERS: Array<{ label: string; text: string }> = [
  { label: 'Imagem', text: 'Crie uma imagem de ' },
  { label: 'Post para redes sociais', text: 'Crie um post para Instagram sobre ' },
  { label: 'Documento', text: 'Escreva um documento sobre ' },
  { label: 'Planilha', text: 'Monte uma planilha de ' },
  { label: 'Apresentação', text: 'Monte uma apresentação sobre ' },
  { label: 'Design no Canvas', text: 'Desenhe no Canvas um layout de ' },
  { label: 'Site ou aplicativo', text: 'Construa um aplicativo que ' },
  { label: 'Música', text: 'Componha uma música ' },
  { label: 'Ebook', text: 'Escreva um ebook sobre ' },
  { label: 'Clima agora', text: 'Como está o tempo aqui agora?' },
  { label: 'Ler meus e-mails', text: 'Resuma meus e-mails não lidos de hoje.' },
  { label: 'Chamar uma API', text: 'Use a API ' },
];

const SUGGESTIONS = [
  { title: 'Post pronto para publicar', text: 'Crie um post para Instagram anunciando a inauguração de uma cafeteria, com legenda.' },
  { title: 'Planilha de controle', text: 'Monte uma planilha de controle financeiro mensal para um pequeno negócio.' },
  { title: 'Apresentação de vendas', text: 'Monte uma apresentação de 6 slides para vender um curso online de inglês.' },
  { title: 'Aplicativo funcionando', text: 'Construa um aplicativo de lista de tarefas com prioridades e filtro.' },
];

const GROUPS: Array<{ id: 'criar' | 'midia' | 'conectar'; label: string }> = [
  { id: 'criar', label: 'Criar' },
  { id: 'midia', label: 'Vídeo e áudio' },
  { id: 'conectar', label: 'Conectar' },
];

/** Painéis que ocupam bem a tela inteira; o chat fica a um toque de distância. */
const WIDE_PANELS: PanelKey[] = ['office', 'design', 'figcraft', 'canvas', 'notebook'];

/** Artefatos que abrem sozinhos ao lado quando ficam prontos (em telas largas). */
const AUTO_OPEN: Artifact['kind'][] = ['doc', 'sheet', 'slides', 'canvas', 'app', 'ebook', 'email'];

type Side = { type: 'artifact'; id: string } | { type: 'panel' } | { type: 'live' } | null;

export function VertalChat({ preset }: { preset?: VertalChatPreset } = {}) {
  const brandName = preset?.name ?? 'Vertal Chat';
  const brandLogo = preset?.logoSrc ?? LOGO_SRC;
  const suggestions = preset?.suggestions ?? SUGGESTIONS;
  const presetRef = useRef(preset);
  presetRef.current = preset;
  const navigate = useNavigate();
  const chromeLang = useNavLang(); // CHAT_CHROME_LANG: null (flag do idioma desligada) = textos de sempre
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const vertalProspectorAccess = useVertalProspectorAccess(); // Vertal Prospector (desligado por padrão)
  const vertalGrowthAccess = useVertalGrowthAccess(); // Vertal Growth Team (desligado por padrão)
  const vertalCrmAccess = useVertalCrmAccess(); // VertalCrm (desligado por padrão)
  const vertalWalletTraderAccess = useVertalWalletAccess({ trader: true }); // VertalWallet Trader (desligado por padrão; VERTAL Code AI · ação wallet)

  const [sidebarOpen, setSidebarOpen] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_KEY) !== 'closed';
    } catch {
      return true;
    }
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  // "Só no chat": nada abre ao lado sozinho; o que o agente cria fica na conversa.
  const [chatOnly, setChatOnlyState] = useState(() => {
    try {
      return window.localStorage.getItem(CHAT_ONLY_KEY) === 'on';
    } catch {
      return false;
    }
  });
  const chatOnlyRef = useRef(chatOnly);
  chatOnlyRef.current = chatOnly;
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [side, setSide] = useState<Side>(null);
  const [panel, setPanel] = useState<PanelRequest | null>(null);
  const [focus, setFocus] = useState(false);
  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const nonceRef = useRef(0);

  const openPanel = useCallback(
    (key: PanelKey, extra: Partial<Pick<PanelRequest, 'office' | 'designOpen' | 'figcraft'>> = {}) => {
      const info = PANEL_BY_KEY[key];
      if (!info) return; // painel desconhecido: nunca derruba o chat
      if (info.route) {
        navigate(info.route);
        return;
      }
      nonceRef.current += 1;
      setPanel({ key, nonce: nonceRef.current, ...extra });
      setSide({ type: 'panel' });
      setFocus(WIDE_PANELS.includes(key));
      setDrawerOpen(false);
    },
    [navigate],
  );

  useMediaV2MakeVideo(() => openPanel('video_studio')); // MEDIA_V2: "Fazer vídeo desta imagem" no cartão → Video Studio com a imagem como 1ª cena

  const setChatOnly = useCallback((value: boolean) => {
    setChatOnlyState(value);
    try {
      window.localStorage.setItem(CHAT_ONLY_KEY, value ? 'on' : 'off');
    } catch {
      /* vale só nesta visita */
    }
    if (value) {
      setSide(null);
      setFocus(false);
    }
  }, []);

  const chat = useVertalChat({
    onChatOnly: setChatOnly,
    agentContext: () => presetRef.current?.agentContext?.(),
    beforeAction: (action) => presetRef.current?.beforeAction?.(action),
    // Painéis com rota própria viram um botão na mensagem: o agente não tira o usuário do chat.
    onOpenPanel: (key, extra) => {
      if (!PANEL_BY_KEY[key] || PANEL_BY_KEY[key].route || chatOnlyRef.current) return;
      openPanel(key, key === 'figcraft' ? { figcraft: { designId: extra?.designId } } : {});
    },
    onArtifact: (artifact) => {
      if (!chatOnlyRef.current && AUTO_OPEN.includes(artifact.kind) && window.matchMedia('(min-width: 1024px)').matches) {
        setSide({ type: 'artifact', id: artifact.id });
        setFocus(false);
      }
    },
  });

  useChatVoiceAutoRead(chat.messages, chat.conversationId); // CHAT_VOICE: lê respostas novas se "Falar automaticamente" estiver ligado
  const artifacts = useMemo(() => chat.messages.flatMap((m) => m.extras.artifacts), [chat.messages]);
  const openArtifact = side?.type === 'artifact' ? artifacts.find((a) => a.id === side.id) : undefined;

  // App em construção: a prévia aparece ao lado enquanto o código chega.
  useEffect(() => {
    if (chat.livePreview && !chatOnlyRef.current && window.matchMedia('(min-width: 1024px)').matches) {
      setSide((s) => (s?.type === 'live' ? s : { type: 'live' }));
      setFocus(false);
    } else if (!chat.livePreview) {
      setSide((s) => (s?.type === 'live' ? null : s));
    }
  }, [chat.livePreview]);

  // Vertal Navigator: a tela ao vivo é um cartão INLINE na conversa (VertalNavigatorInline);
  // o chat não abre painel lateral nem outra página. Sem cartão montado (ex.: tarefa do Vibe Code
  // em outra aba), o pedido aparece no NavigatorApprovalDialog.

  // Link direto: /creative/chat?tool=office abre o painel já dentro do chat.
  // /creative/chat?tool=figcraft&design=<id> abre aquele design do figCraft.
  useEffect(() => {
    const tool = searchParams.get('tool');
    if (!tool) return;
    const design = searchParams.get('design');
    setSearchParams({}, { replace: true });
    if (!(PANELS as readonly string[]).includes(tool)) return;
    if (tool === 'figcraft') openPanel('figcraft', { figcraft: { designId: isDesignId(design) ? design : undefined } });
    else openPanel(tool as PanelKey);
  }, [openPanel, searchParams, setSearchParams]);

  useEffect(() => { const id = searchParams.get('conversa'); if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return; setSearchParams({}, { replace: true }); void chat.openConversation(id); }, [searchParams, setSearchParams]); // eslint-disable-line react-hooks/exhaustive-deps -- BG_TASKS: o aviso por push abre a conversa certa (/creative/chat?conversa=<id>)
  // BUILDER_ASK (07/12): pergunta de conta/ferramenta feita no /builder chega aqui pela aba (sessionStorage, nunca pelo
  // endereço) e vai sozinha numa conversa nova, depois que a conversa anterior terminou de abrir.
  const [builderAsk, setBuilderAsk] = useState<{ text: string; phase: 'new' | 'send' } | null>(null);
  useEffect(() => {
    if (searchParams.get('from') !== 'builder') return;
    const text = takeBuilderAsk();
    setSearchParams({}, { replace: true });
    if (text) setBuilderAsk({ text, phase: 'new' });
  }, [searchParams, setSearchParams]);
  useEffect(() => {
    if (!builderAsk || !user?.id || chat.loadingConversation || chat.busy) return;
    if (builderAsk.phase === 'new') {
      chat.newConversation();
      setBuilderAsk({ ...builderAsk, phase: 'send' });
      return;
    }
    if (chat.conversationId === null && chat.messages.length === 0) {
      setBuilderAsk(null);
      void chat.send(builderAsk.text);
    }
  }, [builderAsk, chat, user?.id]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_KEY, sidebarOpen ? 'open' : 'closed');
    } catch {
      /* sem armazenamento: a preferência vale só nesta visita */
    }
  }, [sidebarOpen]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [chat.messages]);

  // A caixa de mensagem cresce com o texto.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [input]);

  const submit = () => {
    if (chatPlusIntercept(input)) { setInput(''); return; } // VERTAL Code AI · ação picucho: /btw e /swarm (roda mesmo com o chat ocupado; desligado = false)
    if (agentKitIntercept(input)) { setInput(''); return; } // VERTAL Code AI · Agent Kit: "crie um agente que…" abre os cartões do kit (desligado/sem liberação = false)
    if (!input.trim() || chat.busy) return;
    if (dictation.listening) dictation.stop();
    if (vertalGrowthAccess === 'allowed' && isVertalGrowthCommand(input)) return navigate(vertalGrowthHrefFromChat(input)); // Vertal Growth Team: "buscar clientes para meu app X" abre a equipe (só liberado)
    if (vertalCrmAccess === 'allowed' && /^(\/crm|(abrir|abra|abre|open)( o| el| the| my| meu| mi)? (vertal )?crm)\s*$/i.test(input.trim())) return navigate(VERTAL_CRM_ROUTE); // VertalCrm: abre o CRM (só liberado)
    if (vertalProspectorAccess === 'allowed' && isVertalProspectorCommand(input)) return navigate(vertalProspectorHrefFromChat(input)); // Vertal Prospector: comando abre o pipeline (só liberado)
    if (vertalWalletTraderAccess === 'allowed' && isVertalWalletTraderCommand(input)) return navigate(vertalWalletTraderHref(input)); // VertalWallet Trader: ordem vai para a MetaMask (testnet, só liberado; VERTAL Code AI · ação wallet)
    const text = input;
    setInput('');
    chatVoiceUnlockOnSend(); // CHAT_VOICE: o toque em Enviar libera o áudio no celular para ler a resposta
    void chat.send(text);
  };

  const fill = (text: string) => {
    setInput(text);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(text.length, text.length);
    });
  };

  // Microfone: ditado direto na caixa de mensagem. O texto falado entra depois do que já estava escrito.
  const dictationBaseRef = useRef('');
  const dictationLang = useChatDictationLang(); // CHAT_VOICE: ditado no idioma da conversa (pt-BR sem a flag)
  const dictation = useDictation({
    lang: dictationLang,
    onText: (spoken) => {
      const base = dictationBaseRef.current;
      setInput(base ? `${base}${/\s$/.test(base) ? '' : ' '}${spoken}` : spoken);
    },
    onError: (err) => toast.error(DICTATION_ERROR_TEXT[err]),
  });
  const voiceInput = () => {
    if (!dictation.listening) dictationBaseRef.current = input;
    dictation.toggle();
    inputRef.current?.focus();
  };

  // O painel de gravação (aberto pelo agente) manda o texto para a caixa de mensagem.
  useEffect(() => {
    const onVoiceText = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      if (typeof text === 'string' && text.trim()) fill(text.trim());
    };
    window.addEventListener('vertal-chat:voice-text', onVoiceText);
    return () => window.removeEventListener('vertal-chat:voice-text', onVoiceText);
  });

  const viewerActions: ViewerActions = useMemo(
    () => ({
      openInOffice: (a) => openPanel('office', { office: { app: a.kind, recordId: a.officeId } }),
      openInCanvas: (a) => openPanel('canvas', { designOpen: { mode: 'canvas', canvasCopy: { name: a.spec.name, snapshot: undefined, spec: a.spec } } }),
      openInBuilder: (a) => navigate(`/builder/${a.projectId}`),
    }),
    [navigate, openPanel],
  );

  const firstName = useMemo(() => {
    const meta = user?.user_metadata as { full_name?: string; name?: string } | undefined;
    const name = meta?.full_name || meta?.name || user?.email?.split('@')[0] || '';
    return name.split(/[\s._-]+/)[0]?.replace(/^./, (c) => c.toUpperCase()) ?? '';
  }, [user]);

  const sideOpen = side !== null;
  const empty = chat.messages.length === 0 && !chat.loadingConversation;
  const currentTitle = chat.conversations.find((c) => c.id === chat.conversationId)?.title;

  const sidebar = (
    <SidebarContent
      chat={chat}
      activePanel={side?.type === 'panel' ? panel?.key : undefined}
      onNew={() => {
        chat.newConversation();
        setSide(null);
        setDrawerOpen(false);
        inputRef.current?.focus();
      }}
      onOpenConversation={(id) => {
        setSide(null);
        setDrawerOpen(false);
        void chat.openConversation(id);
      }}
      onOpenPanel={(key) => openPanel(key)}
      onCollapse={() => (drawerOpen ? setDrawerOpen(false) : setSidebarOpen(false))}
      onBackToPanel={() => navigate('/creative')}
      brandName={brandName}
      brandLogo={brandLogo}
      onConnections={() => {
        setDrawerOpen(false);
        setConnectionsOpen(true);
      }}
      onMemory={() => {
        setDrawerOpen(false);
        setMemoryOpen(true);
      }}
    />
  );

  const composer = (
    <Composer
      value={input}
      onChange={setInput}
      onSubmit={submit}
      onFill={fill}
      busy={chat.busy}
      onStop={chat.stop}
      inputRef={inputRef}
      onVoice={voiceInput}
      listening={dictation.listening}
      voiceTools={<ChatVoiceSettingsButton onOpenCloner={() => openPanel('voice_clone')} />} // CHAT_VOICE
      placeholder={preset?.placeholder}
      ariaLabel={`Mensagem para ${brandName}`}
      starters={preset?.starters}
    />
  );

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background text-foreground">
      {/* Barra lateral fixa (computador) */}
      <aside
        aria-label="Conversas e painéis"
        className={cn(
          'hidden shrink-0 border-r border-border/50 bg-[hsl(var(--sidebar-background))] transition-[width] duration-200 md:block',
          sidebarOpen ? 'w-72' : 'w-0 overflow-hidden border-r-0',
        )}
      >
        <div className="h-full w-72">{sidebar}</div>
      </aside>

      {/* Gaveta (celular) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-black/60" onClick={() => setDrawerOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[85%] max-w-xs border-r border-border/50 bg-[hsl(var(--sidebar-background))] shadow-2xl">{sidebar}</div>
        </div>
      )}

      {/* Conversa */}
      <section
        aria-label="Conversa"
        className={cn(
          'min-w-0 flex-col',
          !sideOpen && 'flex flex-1',
          sideOpen && (focus ? 'hidden' : side?.type === 'panel' ? 'hidden xl:flex xl:w-[420px] xl:shrink-0' : 'hidden lg:flex lg:flex-1'),
        )}
      >
        {preset?.shellBar}{/* VERTAL_APP_SHELL: barra do layout novo do Vertal Dev (só com o preset da tela principal) */}
        <header data-testid="vertal-chat-header" className="flex h-14 shrink-0 items-center gap-2 overflow-x-auto overscroll-x-contain px-3 [scrollbar-width:none] sm:px-4 [&::-webkit-scrollbar]:hidden">{/* CHAT_MOBILE_HEADER: no celular a barra rola (antes "Só no chat" e créditos ficavam fora da tela) */}
          <button
            type="button"
            onClick={() => navigate('/creative')}
            aria-label="Voltar ao Painel Criativo"
            title="Voltar ao Painel Criativo"
            className="inline-flex items-center gap-1.5 rounded-lg p-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
            <span className="hidden sm:inline">Painel Criativo</span>
          </button>
          <button
            type="button"
            aria-label="Abrir menu"
            onClick={() => setDrawerOpen(true)}
            className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground md:hidden"
          >
            <PanelLeft className="h-5 w-5" />
          </button>
          {!sidebarOpen && (
            <button
              type="button"
              aria-label="Mostrar barra lateral"
              onClick={() => setSidebarOpen(true)}
              className="hidden rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground md:inline-flex"
            >
              <PanelLeft className="h-5 w-5" />
            </button>
          )}
          <h1 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground/80">{currentTitle ?? brandName}</h1>
          {/* VERTAL Code AI: não renderiza nada com VITE_VERTAL_CODE_AI desligado (padrão). */}
          <VertalCodeAiEntryButton from="chat" />
          {/* Tarefas agendadas: não renderiza nada com VITE_VERTAL_CHAT_SCHEDULER desligado (padrão). */}
          <SchedulerEntryButton />
          <VertalProspectorEntryButton from="chat" />
          <VertalGrowthEntryButton from="chat" />
          <VertalCrmEntryButton />
          <VertalWalletEntryButton />{/* VERTAL Code AI · ação wallet: não renderiza nada com VITE_VERTAL_METAMASK desligado */}
          <VertalTradeEntryButton />{/* VERTAL Code AI · ação trade_ai: não renderiza nada com VITE_VERTAL_TRADE desligado */}
          <PicuchoEntryButton />{/* VERTAL Code AI · ação picucho: não renderiza nada com VITE_VERTAL_PICUCHO desligado */}
          <AgentKitSlot from="chat" />{/* VERTAL Code AI · Agent Kit: não renderiza nada com VITE_VERTAL_AGENT_KIT desligado */}
          <button
            type="button"
            onClick={() => setChatOnly(!chatOnly)}
            aria-pressed={chatOnly}
            title={chatOnly ? 'Tudo fica na conversa. Clique para voltar a abrir ao lado.' : 'Manter tudo só na tela do chat'}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition',
              chatOnly ? 'border-primary/60 bg-primary/15 text-primary' : 'border-border/60 text-foreground/80 hover:border-primary/50',
            )}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden />
            Só no chat
          </button>
          <button
            type="button"
            onClick={() => navigate('/pricing')}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border/60 px-3 py-1.5 text-xs font-medium text-foreground/80 hover:border-primary/50"
            aria-label={`${chat.credits} créditos. Ver planos`}
          >
            <Coins className="h-3.5 w-3.5 text-primary" aria-hidden />
            {chat.credits}
          </button>
        </header>
        {preset?.topSlot}

        {empty ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 pb-10">
            <div className="w-full max-w-2xl">
              <img src={brandLogo} alt="" className="mx-auto mb-5 h-12 w-auto" />
              <h2 className="mb-8 text-center font-serif text-3xl leading-tight text-foreground sm:text-4xl">
                {preset?.greeting ? preset.greeting(firstName || undefined) : <>{firstName ? `Olá, ${firstName}.` : 'Olá.'} O que vamos criar?</>}
              </h2>
              {composer}
              <div className="mt-4 empty:hidden"><ChatPlusSlot messages={chat.messages} busy={chat.busy} onSend={(chatPlusText) => void chat.send(chatPlusText)} onFill={fill} /></div>{/* VERTAL Code AI · ação picucho: /btw e /swarm também numa conversa nova (antes só com mensagens na tela) */}
              <ul className="mt-6 grid gap-2 sm:grid-cols-2">
                {suggestions.map((s) => (
                  <li key={s.title}>
                    <button
                      type="button"
                      onClick={() => fill(s.text)}
                      className="h-full w-full rounded-2xl border border-border/50 bg-card/40 px-4 py-3 text-left transition hover:border-primary/40 hover:bg-card"
                    >
                      <span className="block text-sm font-medium">{s.title}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{s.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-4">
              <div className="mx-auto w-full max-w-3xl space-y-6 pb-6 pt-2">
                {chat.loadingConversation && (
                  <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Carregando conversa" /></div>
                )}
                {chat.messages.map((m) => (
                  <MessageRow
                    key={m.id}
                    message={m}
                    activeArtifactId={openArtifact?.id}
                    onOpenArtifact={(id) => {
                      setSide({ type: 'artifact', id });
                      setFocus(false);
                    }}
                    onOpenPanel={(key) => openPanel(key)}
                    onOpenMemory={() => setMemoryOpen(true)}
                  />
                ))}
                <LongRunResumeBanner info={chat.longRunResume} busy={chat.busy} onResume={chat.resumeLongRun} onDismiss={chat.dismissLongRunResume} /> {/* LONG_RUN: tarefa longa cortada → Retomar */}
                <BgRunBanner run={chat.bgRun} hidden={chat.busy} onStop={(run) => void chat.stopBgRun(run)} onContinue={(run) => void chat.continueBgRun(run)} continuing={chat.bgContinuing} /> {/* BG_TASKS: tarefa no servidor (andamento, "preciso de você", Parar) */}
                {chat.vertalAiOffer && <VertalAiOfferCard projectId={null} needsVideo={chat.vertalAiOffer.video} disabled={chat.busy} onActivated={(vertalAiPrompt) => void chat.send(vertalAiPrompt)} />}
                <DomainBuyChatSlot onFollowUp={(domainBuyText) => void chat.send(domainBuyText)} /> {/* DOMAIN_BUY: só aparece com a ação domain_buy (flag no servidor) ou ?buy_domain= */}
                <AgentPayChatSlot userTurns={chat.messages.filter((m) => m.role === 'user').length} /> {/* AGENT_PAY: só com a ação agent_pay (flag no servidor), só no turno do pedido */}
                <ChatPlusSlot messages={chat.messages} busy={chat.busy} onSend={(chatPlusText) => void chat.send(chatPlusText)} onFill={fill} /> {/* VERTAL Code AI · ação picucho: não renderiza nada sem VITE_VERTAL_CHAT_PLUS + servidor */}
                <ChatLowCreditSlot turns={chat.messages.filter((m) => m.role === 'user').length} /> {/* VERTAL Code AI · ação persona_kit: crédito baixo + recarga em um toque; nada sem VITE_VERTAL_CHAT_LOW_CREDIT + servidor */}
                <div ref={endRef} />
              </div>
            </div>
            <div className="shrink-0 px-4 pb-3">
              <div className="mx-auto w-full max-w-3xl">
                {chat.error && (
                  <div role="alert" className="mb-2 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    <span className="flex-1">{chat.error}</span>
                    <button type="button" onClick={chat.clearError} aria-label="Fechar aviso"><X className="h-4 w-4" /></button>
                  </div>
                )}
                {composer}
                <p className="mt-2 text-center text-[11px] text-muted-foreground">
                  {preset?.disclaimer ?? chatDisclaimerText(chromeLang)}
                </p>
              </div>
            </div>
          </>
        )}
        {empty && chat.error && (
          <div role="alert" className="mx-auto mb-4 flex max-w-2xl items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span className="flex-1">{chat.error}</span>
            <button type="button" onClick={chat.clearError} aria-label="Fechar aviso"><X className="h-4 w-4" /></button>
          </div>
        )}
      </section>

      {/* Painel lateral: artefato, prévia ao vivo ou painel do Painel Criativo */}
      {sideOpen && (
        <section
          aria-label="Área de trabalho"
          className={cn(
            'flex min-w-0 flex-1 flex-col border-l border-border/50 bg-[hsl(var(--card))]',
            !focus && side?.type !== 'panel' && 'lg:max-w-[52%]',
          )}
        >
          <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/50 px-3">
            <button
              type="button"
              onClick={() => (side?.type === 'panel' ? setFocus(false) : setSide(null))}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground',
                focus ? '' : side?.type === 'panel' ? 'xl:hidden' : 'lg:hidden',
              )}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden /> Chat
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">
                {side?.type === 'panel' && panel ? PANEL_BY_KEY[panel.key]?.label ?? '' : side?.type === 'live' ? chatLiveHeader(chromeLang).title : openArtifact?.title ?? chatLiveHeader(chromeLang).artifact}
              </p>
              <p className="truncate text-[11px] text-muted-foreground">
                {side?.type === 'panel' && panel ? PANEL_BY_KEY[panel.key]?.hint ?? '' : side?.type === 'live' ? chatLiveHeader(chromeLang).hint : openArtifact ? kindLabel(openArtifact.kind, KIND_LABEL[openArtifact.kind], chromeLang) : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFocus((f) => !f)}
              aria-label={focus ? 'Dividir a tela com o chat' : 'Usar a tela inteira'}
              title={focus ? 'Dividir com o chat' : 'Tela inteira'}
              className={cn('hidden rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground', side?.type === 'panel' ? 'xl:inline-flex' : 'lg:inline-flex')}
            >
              {focus ? <Columns2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                if (side?.type === 'panel') setPanel(null);
                setSide(null);
                setFocus(false);
              }}
              aria-label="Fechar"
              className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="min-h-0 flex-1 overflow-auto">
            {side?.type === 'artifact' && openArtifact && <ArtifactViewer artifact={openArtifact} actions={viewerActions} />}
            {side?.type === 'artifact' && !openArtifact && (
              <p className="p-6 text-sm text-muted-foreground">Este item não está mais nesta conversa.</p>
            )}
            {side?.type === 'live' && chat.livePreview && (
              <iframe title="Prévia ao vivo do aplicativo" srcDoc={previewHtml(chat.livePreview)} sandbox="allow-scripts" className="h-full w-full bg-white" />
            )}
            {/* O painel aberto continua montado ao ver um artefato, para não perder o trabalho. */}
            {panel && (
              <div hidden={side?.type !== 'panel'} className="min-h-full">
                <Suspense fallback={<div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Carregando painel" /></div>}>
                  <PanelHost request={panel} credits={chat.credits} userId={user?.id} />
                </Suspense>
              </div>
            )}
          </div>
        </section>
      )}

      <ApiApprovalDialog approval={chat.approval} />
      <FormApprovalDialog approval={chat.formApproval} />
      <NavigatorApprovalDialog />
      <ConnectionsDialog open={connectionsOpen} onOpenChange={setConnectionsOpen} onOpenVault={() => navigate('/secrets')} />
      <MemoryDialog open={memoryOpen} onOpenChange={setMemoryOpen} />
    </div>
  );
}

// ─── Barra lateral ───────────────────────────────────────────────────────

function SidebarContent({
  chat, activePanel, onNew, onOpenConversation, onOpenPanel, onCollapse, onBackToPanel, onConnections, onMemory,
  brandName = 'Vertal Chat', brandLogo = LOGO_SRC,
}: {
  brandName?: string;
  brandLogo?: string;
  onConnections: () => void;
  onMemory: () => void;
  chat: ReturnType<typeof useVertalChat>;
  activePanel?: PanelKey;
  onNew: () => void;
  onOpenConversation: (id: string) => void;
  onOpenPanel: (key: PanelKey) => void;
  onCollapse: () => void;
  onBackToPanel: () => void;
}) {
  const [toolsOpen, setToolsOpen] = useState(true);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  return (
    <div className="flex h-full flex-col text-sm">
      <div className="flex h-14 shrink-0 items-center gap-2 px-3">
        <img src={brandLogo} alt="" className="h-7 w-auto" />
        <span className="flex-1 font-semibold tracking-tight">{brandName}</span>
        <button type="button" onClick={onCollapse} aria-label="Recolher barra lateral" className="rounded-lg p-2 text-muted-foreground hover:bg-secondary hover:text-foreground">
          <PanelLeft className="h-4 w-4" />
        </button>
      </div>

      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={onNew}
          className="flex w-full items-center gap-2 rounded-xl bg-primary/10 px-3 py-2.5 font-medium text-primary transition hover:bg-primary/15"
        >
          <MessageSquarePlus className="h-4 w-4" aria-hidden /> Nova conversa
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <button
          type="button"
          onClick={() => setToolsOpen((o) => !o)}
          aria-expanded={toolsOpen}
          className="flex w-full items-center gap-1 px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
        >
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', !toolsOpen && '-rotate-90')} aria-hidden /> Painéis
        </button>
        {toolsOpen &&
          GROUPS.map((group) => (
            <div key={group.id} className="mb-1">
              <p className="px-3 pb-0.5 pt-2 text-[11px] text-muted-foreground/70">{group.label}</p>
              <ul>
                {group.id === 'conectar' && (
                  <li>
                    <button
                      type="button"
                      onClick={onConnections}
                      title="APIs e servidores MCP que você liga ao chat"
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left text-foreground/85 transition hover:bg-secondary"
                    >
                      <Cable className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="flex-1 truncate">Minhas conexões</span>
                    </button>
                  </li>
                )}
                {group.id === 'conectar' && (
                  <li>
                    <button
                      type="button"
                      onClick={onMemory}
                      title="O que o chat lembra de você entre conversas"
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left text-foreground/85 transition hover:bg-secondary"
                    >
                      <Brain className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="flex-1 truncate">Memória</span>
                    </button>
                  </li>
                )}
                {PANEL_LIST.filter((p) => p.group === group.id).map((p) => (
                  <li key={p.key}>
                    <button
                      type="button"
                      onClick={() => onOpenPanel(p.key)}
                      title={p.hint}
                      aria-current={activePanel === p.key ? 'page' : undefined}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left text-foreground/85 transition hover:bg-secondary',
                        activePanel === p.key && 'bg-secondary text-foreground',
                      )}
                    >
                      <p.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="flex-1 truncate">{p.label}</span>
                      {p.route && <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground/60" aria-hidden />}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}

        <p className="px-2 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Recentes</p>
        {chat.conversations.length === 0 ? (
          <p className="px-3 py-2 text-xs text-muted-foreground">Suas conversas aparecem aqui.</p>
        ) : (
          <ul>
            {chat.conversations.map((c) => (
              <li key={c.id} className="group relative">
                {renaming?.id === c.id ? (
                  <form
                    className="px-1 py-0.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void chat.renameConversation(c.id, renaming.title);
                      setRenaming(null);
                    }}
                  >
                    <input
                      autoFocus
                      aria-label="Novo nome da conversa"
                      value={renaming.title}
                      maxLength={80}
                      onChange={(e) => setRenaming({ id: c.id, title: e.target.value })}
                      onBlur={() => setRenaming(null)}
                      onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                      className="w-full rounded-lg border border-primary/50 bg-background px-2 py-1.5 text-sm outline-none"
                    />
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenConversation(c.id)}
                      aria-current={chat.conversationId === c.id ? 'page' : undefined}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg py-1.5 pl-3 pr-9 text-left text-foreground/85 transition hover:bg-secondary',
                        chat.conversationId === c.id && 'bg-secondary text-foreground',
                      )}
                    >
                      {c.pinned && <Pin className="h-3 w-3 shrink-0 text-primary" aria-label="Fixada" />}
                      <span className="truncate">{c.title}</span>
                    </button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Opções da conversa ${c.title}`}
                          className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground opacity-0 hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onSelect={() => void chat.pinConversation(c.id, !c.pinned)}>
                          {c.pinned ? <PinOff className="mr-2 h-4 w-4" /> : <Pin className="mr-2 h-4 w-4" />}
                          {c.pinned ? 'Desafixar' : 'Fixar'}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setRenaming({ id: c.id, title: c.title })}>
                          <Pencil className="mr-2 h-4 w-4" /> Renomear
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => {
                            if (window.confirm(`Excluir a conversa "${c.title}"? Isso não pode ser desfeito.`)) void chat.removeConversation(c.id);
                          }}
                        >
                          <Trash2 className="mr-2 h-4 w-4" /> Excluir
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="shrink-0 border-t border-border/50 p-2">
        <button
          type="button"
          onClick={onBackToPanel}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-foreground/85 hover:bg-secondary"
        >
          <LayoutGrid className="h-4 w-4 text-muted-foreground" aria-hidden /> Painel Criativo e histórico
        </button>
      </div>
    </div>
  );
}

// ─── Mensagens ───────────────────────────────────────────────────────────

function MessageRow({
  message, activeArtifactId, onOpenArtifact, onOpenPanel, onOpenMemory,
}: {
  message: VertalMessage;
  activeArtifactId?: string;
  onOpenArtifact: (id: string) => void;
  onOpenPanel: (key: PanelKey) => void;
  onOpenMemory?: () => void;
}) {
  if (message.role === 'user' && message.files?.length) return <ChatFilesUserMessage text={message.text} files={message.files} />; // CHAT_FILES
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-3xl bg-secondary px-4 py-2.5 text-[15px] leading-relaxed">{message.text}</div>
      </div>
    );
  }
  const { artifacts, panels, errors } = message.extras;
  const thinking = message.pending && !message.text && (message.steps?.length ?? 0) === 0;
  return (
    <div className="space-y-3">
      {thinking && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> <ThinkingLabel />
        </p>
      )}
      {message.text && <ChatMarkdown text={message.text} />}
      {message.text && <ChatVoiceReplyButton messageId={message.id} text={message.text} pending={message.pending} />} {/* CHAT_VOICE */}
      <VertalNavigatorInline pending={message.pending} turnStartedAt={message.turnStartedAt} />
      {(message.stepsHidden ?? 0) > 0 && <p className="text-xs text-muted-foreground">{hiddenStepsLine(message.stepsHidden ?? 0, (message.stepsHidden ?? 0) + (message.steps?.length ?? 0))}</p>} {/* LONG_RUN: lista mostra os últimos ~30 */}
      {message.steps && message.steps.length > 0 && (
        <ul className="space-y-1.5" role="status" aria-live="polite">
          {message.steps.map((s, i) => (
            <li key={i} className="flex items-center gap-2 text-sm text-muted-foreground">
              {s.state === 'running' ? (
                <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />
              ) : s.state === 'done' ? (
                <Check className="h-4 w-4 text-emerald-400" aria-hidden />
              ) : (
                <AlertCircle className="h-4 w-4 text-destructive" aria-hidden />
              )}
              <span>{s.label}{s.state === 'running' ? '…' : ''}</span>
            </li>
          ))}
        </ul>
      )}
      {artifacts.map((a) => (
        <ArtifactCard key={a.id} artifact={a} active={a.id === activeArtifactId} onOpen={() => onOpenArtifact(a.id)} />
      ))}
      {panels.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {panels.map((key) => {
            const info = PANEL_BY_KEY[key];
            if (!info) return null;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onOpenPanel(key)}
                className="inline-flex items-center gap-2 rounded-xl border border-border/60 bg-card px-3 py-2 text-sm font-medium hover:border-primary/50"
              >
                <info.icon className="h-4 w-4 text-primary" /> Abrir {info.label}
              </button>
            );
          })}
        </div>
      )}
      {errors.map((e, i) => (
        <p key={i} className="flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {e}
        </p>
      ))}
      {message.memory && (
        <button
          type="button"
          onClick={onOpenMemory}
          className="inline-flex items-center gap-1.5 rounded-full border border-border/60 px-2.5 py-1 text-xs text-muted-foreground hover:border-primary/50 hover:text-foreground"
        >
          <Brain className="h-3.5 w-3.5" aria-hidden />
          {message.memory.forgotten ? 'Memória atualizada (esqueci o que você pediu)' : 'Memória atualizada'}
        </button>
      )}
    </div>
  );
}

// ─── Compositor ──────────────────────────────────────────────────────────

function Composer({
  value, onChange, onSubmit, onFill, busy, onStop, inputRef, onVoice, listening = false, voiceTools,
  placeholder = 'Peça o que quiser: um post, uma planilha, um app…', ariaLabel = 'Mensagem para o Vertal Chat', starters = STARTERS,
}: {
  placeholder?: string;
  ariaLabel?: string;
  starters?: Array<{ label: string; text: string }>;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onFill: (text: string) => void;
  busy: boolean;
  /** Com o chat trabalhando, o botão de enviar vira "Parar". */
  onStop?: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement>;
  onVoice?: () => void;
  listening?: boolean;
  /** CHAT_VOICE: botão da voz das respostas (só aparece com a flag). */
  voiceTools?: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // Onde o menu cabe (o compositor fica no meio da tela vazia ou no rodapé da conversa; no celular a tela é baixa).
  const [menuPlace, setMenuPlace] = useState<{ below: boolean; maxH: number }>({ below: false, maxH: 448 });
  const toggleMenu = (btn: HTMLElement) => {
    if (!menuOpen) {
      const r = btn.getBoundingClientRect();
      const above = r.top - 72;
      const below = window.innerHeight - r.bottom - 16;
      const placeBelow = below > above;
      setMenuPlace({ below: placeBelow, maxH: Math.max(160, Math.min(448, placeBelow ? below : above)) });
    }
    setMenuOpen((v) => !v);
  };
  const reactId = useId();
  const pickerIds = useMemo(() => chatFilesPickerIds(reactId), [reactId]);
  // Fecha o menu "+" ao tocar fora dele ou com Esc.
  useEffect(() => {
    if (!menuOpen) return;
    const down = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', esc);
    };
  }, [menuOpen]);
  return (
    <div className="rounded-3xl border border-border/70 bg-card shadow-[0_8px_30px_-12px_rgba(0,0,0,0.6)] transition focus-within:border-primary/50">
      <ChatFilesBar value={value} onChange={onChange} ids={pickerIds} />{/* CHAT_FILES */}
      <textarea
        ref={inputRef}
        value={value}
        rows={1}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSubmit();
          }
        }}
        aria-label={ariaLabel}
        placeholder={placeholder}
        className="block max-h-[220px] w-full resize-none bg-transparent px-5 pb-1 pt-4 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground/70"
      />
      <div className="flex items-center gap-2 px-3 pb-3 pt-1">
        {/* Menu próprio (sem portal): as opções de envio são <label htmlFor> dos inputs da ChatFilesBar e o seletor do
            celular só abre se o menu continuar montado durante o toque (bug do Android, 2026-12-05). */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-label="O que o chat pode criar"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            data-testid="chat-plus"
            onClick={(e) => toggleMenu(e.currentTarget)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/60 text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
          >
            <Plus className="h-4 w-4" />
          </button>
          {menuOpen && (
            <div
              role="menu"
              aria-label="O que o chat pode criar"
              data-testid="chat-plus-menu"
              style={{ maxHeight: menuPlace.maxH }}
              className={cn(
                'absolute left-0 z-50 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-md border bg-popover p-1.5 text-popover-foreground shadow-md',
                menuPlace.below ? 'top-full mt-2' : 'bottom-full mb-2',
              )}
            >
              <ChatFilesMenuItems ids={pickerIds} onDone={() => setMenuOpen(false)} />{/* CHAT_FILES */}
              <MarketingSquadMenuItems onPick={(text) => { setMenuOpen(false); onFill(text); }} />{/* MARKETING_SQUAD */}
              <WebGrowthMenuItems onPick={(text) => { setMenuOpen(false); onFill(text); }} />{/* WEB_GROWTH */}
              <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Pedir ao chat</p>
              <ul>
                {starters.map((s) => (
                  <li key={s.label}>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onFill(s.text);
                      }}
                      className="w-full rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-secondary"
                    >
                      {s.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => onVoice?.()}
          aria-label={listening ? 'Parar ditado' : 'Falar mensagem'}
          aria-pressed={listening}
          title={listening ? 'Ouvindo… toque para parar' : 'Falar mensagem (🎤)'}
          className={cn(
            'relative inline-flex h-9 w-9 items-center justify-center rounded-full border transition',
            listening
              ? 'border-red-500/70 bg-red-500/15 text-red-500'
              : 'border-border/60 text-muted-foreground hover:border-primary/50 hover:text-foreground',
          )}
        >
          {listening && <span className="absolute inset-0 animate-ping rounded-full bg-red-500/25" aria-hidden />}
          <Mic className="relative h-4 w-4" />
        </button>
        {voiceTools /* CHAT_VOICE */}
        <span className="flex-1" />
        {busy && onStop ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Parar resposta"
            title="Parar (o que já saiu fica na conversa)"
            className="group relative inline-flex h-9 w-9 items-center justify-center rounded-full bg-foreground text-background transition hover:bg-foreground/85"
          >
            <Loader2 className="absolute h-9 w-9 animate-spin opacity-30" strokeWidth={1.5} aria-hidden />
            <Square className="relative h-3.5 w-3.5 fill-current" aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            onClick={onSubmit}
            disabled={busy || !value.trim()}
            aria-label={busy ? 'O chat está trabalhando' : 'Enviar mensagem'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:bg-muted disabled:text-muted-foreground"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Aprovação de chamada de API ─────────────────────────────────────────

export function ApiApprovalDialog({ approval }: { approval: ReturnType<typeof useVertalChat>['approval'] }) {
  // Rótulos traduzidos só chegam do Agendador e só valem com a flag dele ligada; sem isso o cartão é idêntico ao de sempre.
  const L = approval?.labels && isSchedulerBuildEnabled() ? approval.labels : null;
  return (
    <Dialog open={!!approval} onOpenChange={(open) => !open && approval?.resolve(false)}>
      <DialogContent className={L?.dir === 'rtl' ? 'max-w-md text-right' : 'max-w-md'} dir={L?.dir} lang={L?.lang}>
        <DialogHeader className={L?.dir === 'rtl' ? 'pr-6 sm:text-right' : undefined}>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden /> {L ? L.title : 'Permitir esta ação?'}
          </DialogTitle>
          <DialogDescription>{L ? L.description : 'O chat precisa da sua permissão para agir fora dele e concluir o seu pedido.'}</DialogDescription>
        </DialogHeader>
        {approval && (
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{L ? L.service : 'Serviço'}</dt>
              <dd className="font-semibold">{approval.host}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{L ? L.call : 'Chamada'}</dt>
              <dd className="break-all rounded-lg bg-muted/50 px-2.5 py-2 font-mono text-xs">{L ? L.method : approval.method} {approval.url}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{L ? L.summary : approval.method.includes('E-MAIL') ? 'Texto exato que será enviado' : approval.method === 'TAREFA AGENDADA' ? 'Resumo (o que, quando, gatilho e permissões)' : 'Motivo'}</dt>
              <dd className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words">{approval.reason}</dd>
            </div>
            {approval.secrets.length > 0 && (
              <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
                <dt className="text-xs font-semibold text-primary">Usa segredos do seu cofre</dt>
                <dd className="mt-0.5 font-mono text-xs">{approval.secrets.join(', ')}</dd>
                <dd className="mt-1 text-xs text-muted-foreground">O valor é enviado só para {approval.host} e nunca aparece no chat.</dd>
              </div>
            )}
            {approval.hasBody && <p className="text-xs text-muted-foreground">Esta chamada envia dados e pode alterar algo no serviço.</p>}
          </dl>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          <button type="button" onClick={() => approval?.resolve(false)} className="rounded-lg border border-border/60 px-4 py-2 text-sm font-medium hover:bg-secondary">
            {L ? L.deny : 'Não permitir'}
          </button>
          <button type="button" onClick={() => approval?.resolve(true)} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
            {L ? L.allow : 'Permitir'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
