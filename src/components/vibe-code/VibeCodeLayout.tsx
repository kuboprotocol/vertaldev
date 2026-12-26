import { useState, useEffect, useRef, Suspense } from "react";
import { lazyWithRetry } from "@/lib/lazyWithRetry"; // CHAIN_STUDIO: aba Rede sob demanda
import { useLocation } from "react-router-dom";
import { 
  Bot, 
  Globe, 
  Rocket, 
  Settings, 
  Files,
  ArrowRight,
  Code,
  Laptop,
  Monitor,
  Tablet,
  Smartphone,
  Activity,
  Brain,
  Boxes
} from "lucide-react";
import { VibeSidebar } from "./VibeSidebar";
import { VibeTopBar } from "./VibeTopBar";
import { useVibeUiT } from "@/lib/vibeUiText"; // VIBE_UI_I18N: abas e títulos no idioma do usuário
import { VibeCodeAgentChat } from "./VibeCodeAgentChat";
import { VibeConnectorPanel } from "./VibeConnectorPanel";
import { VibeDomainsPanel } from "./VibeDomainsPanel";
import { VibeCloudSessionPanel } from "./VibeCloudSessionPanel";
import { VibeLivePreview } from "./VibeLivePreview";
import { VibeInstantPreviewContext, useVibeInstantPreviewState } from "@/lib/vibePreview/context"; // VIBE_INSTANT_PREVIEW: aba Preview mostra o projeto da conversa no navegador (flag VITE_VIBE_INSTANT_PREVIEW)
import { useVibeInstantPreview } from "@/lib/vibePreview/context"; // VIBE_INSTANT_PREVIEW: projeto da conversa também nos pedidos do agente
import { vibeInstantPreviewRequestProject } from "@/lib/vibePreview/flags"; // VIBE_INSTANT_PREVIEW: idem (desligado → projeto do navegador)
import { VibePreviewConsole } from "./VibePreviewConsole";
import { VibeCheckpointTimeline } from "./VibeCheckpointTimeline";
import { VibeAgentActivityPanel } from "./VibeAgentActivityPanel";
import { VibePrimeMemoryPanel } from "./VibePrimeMemoryPanel";
import { VibeConversationList } from "./VibeConversationList";
import { VibeCodeViewer } from "./VibeCodeViewer";
import type { CodeFile } from "@/lib/vibeCodeFiles";
import { useVibeConversations } from "@/hooks/useVibeConversations";
import { useWorkspaceProject } from "@/hooks/useWorkspaceProject";
import type { VibeConversationsApi } from "@/hooks/useVibeConversations";
import { cn } from "@/lib/utils";
import { vibeConversationFromSearch } from "@/lib/chatAgent/vibeBridge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PublishGameButton } from "@/components/game-publish/PublishGameButton"; // GAME_PUBLISH: some fora da flag/allowlist
import { useChainProject } from "@/lib/chainStudio/project"; // CHAIN_STUDIO
import { CS_UI, chainUiLang } from "@/lib/chainStudio/ui"; // CHAIN_STUDIO
import { getSchedulerLangSetting, useSchedulerUiLang } from "@/lib/chatScheduler/client"; // CHAIN_STUDIO: idioma da aba

const ChainStudioPanel = lazyWithRetry(() => import("./ChainStudioPanel").then((m) => ({ default: m.ChainStudioPanel }))); // CHAIN_STUDIO: aba "Rede" só em projeto do Chain Studio + conta liberada (carrega sob demanda)

export default function VibeCodeLayout() {
  const [activeTab, setActiveTab] = useState("agent");
  const [isMobile, setIsMobile] = useState(false);
  const { projectId, loadProjects } = useWorkspaceProject();
  const conversations = useVibeConversations(projectId || undefined);
  const vibeInstantPreview = useVibeInstantPreviewState(projectId, conversations); // VIBE_INSTANT_PREVIEW: projeto da conversa > projeto ativo do navegador
  // Arquivo aberto a partir de uma caixinha de código do chat.
  const [openedFile, setOpenedFile] = useState<CodeFile | null>(null);
  const [centerTab, setCenterTab] = useState("preview");

  // Vindo do Vertal Chat ("Abrir no Vibe Code"): /vibe-code?conversation=<id> abre essa conversa.
  // A chave inclui o projeto porque trocar de projeto zera a conversa ativa.
  const { search } = useLocation();
  const linkedConversation = vibeConversationFromSearch(search);
  const openedFromLink = useRef<string | null>(null);
  const openConversation = conversations.open;
  useEffect(() => {
    if (!linkedConversation) return;
    const key = `${linkedConversation}|${projectId ?? ""}`;
    if (openedFromLink.current === key) return;
    openedFromLink.current = key;
    setActiveTab("agent");
    void openConversation(linkedConversation).catch(() => {
      /* conversa apagada ou de outra conta: fica na tela inicial */
    });
  }, [linkedConversation, projectId, openConversation]);

  // Trocar de conversa fecha o arquivo da conversa anterior.
  useEffect(() => {
    setOpenedFile(null);
  }, [conversations.activeId]);

  const openFile = (file: CodeFile) => {
    setOpenedFile(file);
    if (isMobile) setActiveTab("code");
    else {
      setActiveTab("agent");
      setCenterTab("code");
    }
  };

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  return (
    <VibeInstantPreviewContext.Provider value={vibeInstantPreview}>
    <div className="flex min-h-screen bg-[#030303] text-foreground font-sans selection:bg-primary/30 selection:text-primary-foreground">
      {/* Rail Sidebar (Desktop) */}
      {!isMobile && <VibeSidebar activeTab={activeTab} onTabChange={setActiveTab} />}

      <div className={cn("flex min-w-0 flex-1 flex-col transition-all duration-300", !isMobile && "ml-16")}>
        <VibeTopBar />
        
        <main className="flex-1 overflow-auto p-4 pb-20 md:p-6 md:pb-6">
          <div className="mx-auto max-w-7xl">
            {isMobile ? (
              <MobileView
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                projectId={projectId}
                conversations={conversations}
                openedFile={openedFile}
                onOpenFile={openFile}
              />
            ) : (
              <DesktopView
                activeTab={activeTab}
                setActiveTab={setActiveTab}
                projectId={projectId}
                conversations={conversations}
                openedFile={openedFile}
                onOpenFile={openFile}
                centerTab={centerTab}
                setCenterTab={setCenterTab}
              />
            )}
          </div>
        </main>

        {/* Bottom Tab Bar (Mobile) */}
        {isMobile && (
          <div className="fixed bottom-0 left-0 z-50 flex h-16 w-full items-center justify-around border-t border-border/40 bg-card/60 backdrop-blur-xl px-2">
            <MobileNavItem 
              icon={Bot} 
              label="Agente" 
              active={activeTab === 'agent'} 
              onClick={() => setActiveTab('agent')} 
            />
            <MobileNavItem 
              icon={Code} 
              label="Preview" 
              active={activeTab === 'files'} 
              onClick={() => setActiveTab('files')} 
            />
            <MobileNavItem 
              icon={Globe} 
              label="Domínios" 
              active={activeTab === 'domains'} 
              onClick={() => setActiveTab('domains')} 
            />
            <MobileNavItem 
              icon={Rocket} 
              label="Deploys" 
              active={activeTab === 'deploys'} 
              onClick={() => setActiveTab('deploys')} 
            />
            <MobileNavItem 
              icon={Activity} 
              label="Atividade" 
              active={activeTab === 'activity'} 
              onClick={() => setActiveTab('activity')} 
            />
            <MobileNavItem 
              icon={Brain} 
              label="Memória" 
              active={activeTab === 'memory'} 
              onClick={() => setActiveTab('memory')} 
            />
          </div>
        )}
      </div>
    </div>
    </VibeInstantPreviewContext.Provider>
  );
}

/** CHAIN_STUDIO: relê o projeto quando chega mensagem nova ou o agente termina (o kit grava chain-studio.json no fim). */
function chainRefreshKey(conversations: VibeConversationsApi): string {
  const msgs = conversations.messages as Array<{ content?: string; steps?: Array<{ kind?: string }> }>;
  const last = msgs[msgs.length - 1];
  const commits = (last?.steps ?? []).filter((st) => st.kind === "commit").length;
  return `${conversations.activeId ?? ""}:${msgs.length}:${last?.content ? 1 : 0}:${commits}`;
}

function DesktopView({
  activeTab,
  projectId,
  conversations,
  openedFile,
  onOpenFile,
  centerTab,
  setCenterTab,
}: {
  activeTab: string;
  setActiveTab: (t: string) => void;
  projectId: string;
  conversations: VibeConversationsApi;
  openedFile: CodeFile | null;
  onOpenFile: (file: CodeFile) => void;
  centerTab: string;
  setCenterTab: (t: string) => void;
}) {
  const vibeInstantPreviewState = useVibeInstantPreview(); // VIBE_INSTANT_PREVIEW: estado publicado pelo VibeCodeLayout
  projectId = vibeInstantPreviewRequestProject(projectId, vibeInstantPreviewState); // VIBE_INSTANT_PREVIEW: conversa de um projeto → os pedidos saem com esse projeto (sem o aviso "o pedido veio com o projeto…")
  const chain = useChainProject(projectId || null, chainRefreshKey(conversations)); // CHAIN_STUDIO: projeto comum → nada muda
  const chainAppLang = useSchedulerUiLang(); // CHAIN_STUDIO
  const vibeUiT = useVibeUiT(); // VIBE_UI_I18N
  const chainLabel = CS_UI[chainUiLang(getSchedulerLangSetting(), chain.project?.marker.spec.lang, chainAppLang)].tab; // CHAIN_STUDIO: Ajustes → idioma do pedido → app
  if (activeTab === 'agent' || activeTab === 'files' || activeTab === 'code') {
    return (
      <div className="grid h-[calc(100vh-8rem)] gap-6 lg:grid-cols-[400px_1fr_260px]">
        <VibeCodeAgentChat
          projectId={projectId}
          conversations={conversations}
          onOpenFile={onOpenFile}
          openedPath={openedFile?.path ?? null}
        />
        <div className="flex flex-col gap-6 min-w-0">
          <Tabs value={centerTab} onValueChange={setCenterTab} className="flex-1 flex flex-col min-h-[480px]">{/* VIBE_HEALTH: Live Preview não encolhe a uma faixa quando o painel de conectores ocupa a coluna */}
            <div className="flex flex-wrap items-center justify-between gap-2">{/* GAME_PUBLISH: linha das abas + botão Publicar jogo */}
            <TabsList className="bg-white/5 border border-white/10">
              <TabsTrigger value="code">{vibeUiT.tabCode}</TabsTrigger>
              <TabsTrigger value="preview">{vibeUiT.tabPreview}</TabsTrigger>
              <TabsTrigger value="console">{vibeUiT.tabConsole}</TabsTrigger>
              <TabsTrigger value="network">{vibeUiT.tabNetwork}</TabsTrigger>
              {chain.project && <TabsTrigger value="chain" data-testid="vibe-chain-tab">{chainLabel}</TabsTrigger>}{/* CHAIN_STUDIO */}
            </TabsList>
            <PublishGameButton projectId={projectId} />{/* GAME_PUBLISH */}
            </div>
            <TabsContent value="code" className="mt-4 min-h-0 flex-1 overflow-hidden rounded-2xl border border-border/40 bg-card/20">
              <VibeCodeViewer file={openedFile} />
            </TabsContent>
            <TabsContent value="preview" className="mt-4 flex-1 rounded-2xl border border-border/40 bg-card/20 backdrop-blur-sm relative overflow-hidden">
              <VibeLivePreview />
            </TabsContent>
            <TabsContent value="console" className="mt-4 min-h-0 flex-1 overflow-hidden rounded-2xl border border-border/40 bg-card/20">
              <VibePreviewConsole />
            </TabsContent>
            <TabsContent value="network" className="mt-4 flex-1 rounded-2xl border border-dashed border-border/40 flex items-center justify-center data-[state=inactive]:hidden">{/* VIBE_HEALTH: aba Rede fechada não divide a altura com o Live Preview */}
              <p className="text-xs text-muted-foreground/60">{vibeUiT.networkSoon}</p>
            </TabsContent>
            {chain.project && (
              <TabsContent value="chain" className="mt-4 min-h-0 flex-1 overflow-hidden rounded-2xl border border-border/40 bg-card/20">
                <Suspense fallback={null}><ChainStudioPanel project={chain.project} /></Suspense>
              </TabsContent>
            )}{/* CHAIN_STUDIO */}
          </Tabs>
          <VibeConnectorPanel projectId={projectId || undefined} />
        </div>
        <div className="flex min-h-0 flex-col gap-4">
          <div className="flex h-56 min-h-0 flex-col rounded-2xl border border-border/40 bg-card/20 p-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{vibeUiT.conversations}</h3>
            <VibeConversationList
              api={conversations}
              className="min-h-0 flex-1"
              onSelect={(id) => void conversations.open(id)}
              onNew={conversations.startNew}
            />
          </div>
          <VibeCheckpointTimeline projectRepo={projectId ? `cofre:${projectId}` : undefined} projectId={projectId || undefined} />{/* VIBE_HEALTH: só os checkpoints DESTE projeto (antes listava os de todos e o rollback ia sem projeto) */}
        </div>
      </div>
    );
  }

  if (activeTab === 'domains') {
    return <VibeDomainsPanel />;
  }

  if (activeTab === 'deploys') {
    return <VibeCloudSessionPanel />;
  }

  if (activeTab === 'activity') {
    return <VibeAgentActivityPanel />;
  }

  if (activeTab === 'memory') {
    return <VibePrimeMemoryPanel projectId={projectId || undefined} />;
  }

  return (
    <div className="flex h-[calc(100vh-10rem)] items-center justify-center rounded-2xl border border-dashed border-border/60">
      <div className="text-center">
        <h3 className="text-lg font-medium text-muted-foreground">Módulo em construção</h3>
        <p className="text-sm text-muted-foreground/60">A seção de {activeTab} estará disponível em breve.</p>
      </div>
    </div>
  );
}

function MobileView({
  activeTab,
  setActiveTab,
  projectId,
  conversations,
  openedFile,
  onOpenFile,
}: {
  activeTab: string;
  setActiveTab: (t: string) => void;
  projectId: string;
  conversations: VibeConversationsApi;
  openedFile: CodeFile | null;
  onOpenFile: (file: CodeFile) => void;
}) {
  const vibeInstantPreviewState = useVibeInstantPreview(); // VIBE_INSTANT_PREVIEW: estado publicado pelo VibeCodeLayout
  projectId = vibeInstantPreviewRequestProject(projectId, vibeInstantPreviewState); // VIBE_INSTANT_PREVIEW: conversa de um projeto → os pedidos saem com esse projeto (sem o aviso "o pedido veio com o projeto…")
  const chain = useChainProject(projectId || null, chainRefreshKey(conversations)); // CHAIN_STUDIO
  const chainAppLang = useSchedulerUiLang(); // CHAIN_STUDIO
  const chainLabel = CS_UI[chainUiLang(getSchedulerLangSetting(), chain.project?.marker.spec.lang, chainAppLang)].tab; // CHAIN_STUDIO: Ajustes → idioma do pedido → app
  const chainButton = chain.project && activeTab === 'agent' ? (
    <button type="button" onClick={() => setActiveTab('chain')} className="mb-2 inline-flex items-center gap-1.5 self-start rounded-md border border-white/10 px-3 py-1.5 text-[13px] text-foreground" data-testid="vibe-chain-tab-mobile">
      <Boxes className="h-4 w-4" aria-hidden />{chainLabel}
    </button>
  ) : null; // CHAIN_STUDIO: no celular, atalho acima do chat (a barra de baixo fica igual)
  switch (activeTab) {
    case 'agent':
      // The chat's message list scrolls inside its own box, so it needs a bounded height
      // (viewport minus top bar, bottom tab bar and padding). Without it the card grows to
      // the full transcript and the page is too heavy to scroll.
      return (
        <div className="flex h-[calc(100dvh-10rem)] min-h-[420px] min-w-0 flex-col">
          {chainButton}
          <VibeCodeAgentChat
            projectId={projectId}
            conversations={conversations}
            onOpenFile={onOpenFile}
            openedPath={openedFile?.path ?? null}
          />
        </div>
      );
    case 'code':
      // Aberto por uma caixinha de código do chat; "voltar" retorna à conversa.
      return (
        <div className="h-[calc(100dvh-10rem)] min-h-[420px] overflow-hidden rounded-2xl border border-border/40 bg-card/20">
          <VibeCodeViewer file={openedFile} onBack={() => setActiveTab('agent')} />
        </div>
      );
    case 'domains':
      return <VibeDomainsPanel />;
    case 'deploys':
      return <VibeCloudSessionPanel />;
    case 'activity':
      return <VibeAgentActivityPanel />;
    case 'memory':
      return <VibePrimeMemoryPanel projectId={projectId || undefined} />;
    case 'files':
      return (
        <div className="h-[calc(100vh-12rem)] overflow-hidden rounded-2xl border border-border/40 bg-card/20">
          <VibeLivePreview />
        </div>
      );
    case 'chain': // CHAIN_STUDIO
      return chain.project ? (
        <div className="min-h-[420px] overflow-hidden rounded-2xl border border-border/40 bg-card/20">
          <button type="button" onClick={() => setActiveTab('agent')} className="px-5 pt-4 text-[13px] text-primary">← Agente</button>
          <Suspense fallback={null}><ChainStudioPanel project={chain.project} /></Suspense>
        </div>
      ) : null;
    default:
      return (
        <div className="py-20 text-center">
          <p className="text-muted-foreground">Módulo mobile disponível em breve.</p>
        </div>
      );
  }
}

function MobileNavItem({ icon: Icon, label, active, onClick }: { icon: any; label: string; active: boolean; onClick: () => void }) {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "flex flex-col items-center gap-1 transition-colors",
        active ? "text-primary" : "text-muted-foreground"
      )}
    >
      <Icon className={cn("h-5 w-5", active && "animate-pulse")} />
      <span className="text-[10px] font-medium uppercase tracking-tighter">{label}</span>
    </button>
  );
}
