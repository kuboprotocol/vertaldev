import { useState, useEffect, useRef } from "react";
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
  Brain
} from "lucide-react";
import { VibeSidebar } from "./VibeSidebar";
import { VibeTopBar } from "./VibeTopBar";
import { VibeCodeAgentChat } from "./VibeCodeAgentChat";
import { VibeConnectorPanel } from "./VibeConnectorPanel";
import { VibeDomainsPanel } from "./VibeDomainsPanel";
import { VibeCloudSessionPanel } from "./VibeCloudSessionPanel";
import { VibeLivePreview } from "./VibeLivePreview";
import { VibeInstantPreview } from "./VibeInstantPreview";
import { useAuth } from "@/hooks/useAuth";
import { vibeInstantPreviewAllowed } from "@/lib/vibePreview/flags";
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

export default function VibeCodeLayout() {
  const [activeTab, setActiveTab] = useState("agent");
  const [isMobile, setIsMobile] = useState(false);
  const { projectId: workspaceProjectId, loadProjects } = useWorkspaceProject();
  const conversations = useVibeConversations(workspaceProjectId || undefined);
  // Preview instantâneo + projeto da conversa (flag VITE_VIBE_INSTANT_PREVIEW, só a allowlist):
  // conversa aberta de outro projeto → chat, preview e painéis usam o projeto DA CONVERSA, não o "ativo" velho do navegador.
  const { user } = useAuth();
  const instantPreview = vibeInstantPreviewAllowed(user?.id);
  const projectId = (instantPreview && conversations.activeProjectId) || workspaceProjectId;
  const lastMsg = conversations.messages[conversations.messages.length - 1];
  const previewRefreshKey = `${conversations.activeId ?? ""}:${conversations.messages.length}:${lastMsg?.steps?.length ?? 0}`;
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
    const key = `${linkedConversation}|${workspaceProjectId ?? ""}`;
    if (openedFromLink.current === key) return;
    openedFromLink.current = key;
    setActiveTab("agent");
    void openConversation(linkedConversation).catch(() => {
      /* conversa apagada ou de outra conta: fica na tela inicial */
    });
  }, [linkedConversation, workspaceProjectId, openConversation]);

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
                instantPreview={instantPreview}
                previewRefreshKey={previewRefreshKey}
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
                instantPreview={instantPreview}
                previewRefreshKey={previewRefreshKey}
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
  );
}

function DesktopView({
  activeTab,
  projectId,
  conversations,
  openedFile,
  onOpenFile,
  centerTab,
  setCenterTab,
  instantPreview = false,
  previewRefreshKey,
}: {
  instantPreview?: boolean;
  previewRefreshKey?: string;
  activeTab: string;
  setActiveTab: (t: string) => void;
  projectId: string;
  conversations: VibeConversationsApi;
  openedFile: CodeFile | null;
  onOpenFile: (file: CodeFile) => void;
  centerTab: string;
  setCenterTab: (t: string) => void;
}) {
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
          <Tabs value={centerTab} onValueChange={setCenterTab} className="flex-1 flex flex-col min-h-0">
            <TabsList className="bg-white/5 border border-white/10">
              <TabsTrigger value="code">Código</TabsTrigger>
              <TabsTrigger value="preview">Live Preview</TabsTrigger>
              <TabsTrigger value="console">Console</TabsTrigger>
              <TabsTrigger value="network">Network</TabsTrigger>
            </TabsList>
            <TabsContent value="code" className="mt-4 min-h-0 flex-1 overflow-hidden rounded-2xl border border-border/40 bg-card/20">
              <VibeCodeViewer file={openedFile} />
            </TabsContent>
            <TabsContent value="preview" className="mt-4 flex-1 rounded-2xl border border-border/40 bg-card/20 backdrop-blur-sm relative overflow-hidden">
              {instantPreview ? <VibeInstantPreview projectId={projectId || null} refreshKey={previewRefreshKey} /> : <VibeLivePreview />}
            </TabsContent>
            <TabsContent value="console" className="mt-4 min-h-0 flex-1 overflow-hidden rounded-2xl border border-border/40 bg-card/20">
              <VibePreviewConsole />
            </TabsContent>
            <TabsContent value="network" className="mt-4 flex-1 rounded-2xl border border-dashed border-border/40 flex items-center justify-center">
              <p className="text-xs text-muted-foreground/60">Aba de rede em breve.</p>
            </TabsContent>
          </Tabs>
          <VibeConnectorPanel projectId={projectId || undefined} />
        </div>
        <div className="flex min-h-0 flex-col gap-4">
          <div className="flex h-56 min-h-0 flex-col rounded-2xl border border-border/40 bg-card/20 p-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Conversas</h3>
            <VibeConversationList
              api={conversations}
              className="min-h-0 flex-1"
              onSelect={(id) => void conversations.open(id)}
              onNew={conversations.startNew}
            />
          </div>
          <VibeCheckpointTimeline projectRepo={undefined} />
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
  instantPreview = false,
  previewRefreshKey,
}: {
  activeTab: string;
  setActiveTab: (t: string) => void;
  projectId: string;
  conversations: VibeConversationsApi;
  openedFile: CodeFile | null;
  onOpenFile: (file: CodeFile) => void;
  instantPreview?: boolean;
  previewRefreshKey?: string;
}) {
  switch (activeTab) {
    case 'agent':
      // The chat's message list scrolls inside its own box, so it needs a bounded height
      // (viewport minus top bar, bottom tab bar and padding). Without it the card grows to
      // the full transcript and the page is too heavy to scroll.
      return (
        <div className="flex h-[calc(100dvh-10rem)] min-h-[420px] min-w-0 flex-col">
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
        <div className={instantPreview ? "h-[calc(100dvh-10rem)] min-h-[420px] overflow-hidden rounded-2xl border border-border/40 bg-card/20" : "h-[calc(100vh-12rem)] overflow-hidden rounded-2xl border border-border/40 bg-card/20"}>
          {instantPreview ? <VibeInstantPreview projectId={projectId || null} refreshKey={previewRefreshKey} /> : <VibeLivePreview />}
        </div>
      );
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
