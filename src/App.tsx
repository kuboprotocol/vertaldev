import { APP_NAME } from '@/config/brand'
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import ReferralTracker from "@/components/affiliates/ReferralTracker";
import ProtectedRoute from "@/components/ProtectedRoute";
import { lazy, Suspense, forwardRef } from "react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ClockRinger } from "@/components/clock/ClockRinger";
import { WelcomeEmailTrigger } from "@/components/vertal-welcome/WelcomeEmailTrigger";
import AdGate from "@/components/AdGate";
import VrcPresence from "@/components/shortlinks/VrcPresence";
import { VertalPixel } from "@/components/VertalPixel";
import { CreativeEconomyGate } from "@/components/creative/CreativeEconomyComingSoon";
import { shouldRedirect, buildTarget } from "@/lib/canonicalRedirect";

import { VibePayDevGate } from "@/components/vibepay/VibePayDevGate";
// VERTAL Code AI (aditivo, desligado por padrão: VITE_VERTAL_CODE_AI=true liga a rota).
import { isVertalCodeAiEnabled, VERTAL_CODE_AI_ROUTE } from "@/lib/vertalCodeAi/client";
// Vertal Prospector (aditivo, desligado por padrão: VITE_VERTAL_PROSPECTOR=true liga a rota; o servidor libera por usuário).
import { isVertalProspectorEnabled, VERTAL_PROSPECTOR_ROUTE } from "@/lib/vertalProspector/client";
import { isWebGrowthBuildEnabled, WEB_GROWTH_ROUTE } from "@/lib/webGrowth/client"; // WEB_GROWTH: Crescer na internet (VITE_VERTAL_WEB_GROWTH, desligado por padrão; o servidor libera por conta)
// VertalGrowth Team (aditivo, desligado por padrão: VITE_VERTAL_GROWTH_TEAM=true liga a rota; o servidor libera por usuário).
import { isVertalGrowthEnabled, VERTAL_GROWTH_ROUTE } from "@/lib/vertalGrowth/client";
import { isVertalCodeAiChatAliasesEnabled } from "@/lib/vertalCodeAi/chatAliases";
// VertalCrm (aditivo, desligado por padrão: VITE_VERTAL_CRM=true liga a rota /crm; o servidor libera por usuário; tela carregada sob demanda).
import { isVertalCrmEnabled, VERTAL_CRM_ROUTE } from "@/lib/vertalCrm/client";
import { kycHandoffBuildEnabled } from "@/lib/kyc/flags"; // KYC no celular
import { isMemoryImportEnabled, MEMORY_IMPORT_ROUTE, MEMORY_IMPORT_ROUTE_EN } from "@/lib/memoryImport/client"; // MEMORY_IMPORT: Configurações → Memória (VITE_VERTAL_MEMORY_IMPORT)
const VertalCrmPage = lazy(() => import("./pages/VertalCrmPage"));
const VertalHomePage = lazy(() => import("./pages/VertalHomePage")); // VERTAL_APP_SHELL: layout novo (Início · Chat · Projetos)
import { vertalShellEnabled, SHELL_ROUTES } from "@/lib/vertalShell/flags"; // VERTAL_APP_SHELL (VITE_VERTAL_APP_SHELL=false desliga)

// Lazy loading all pages
const Index = lazy(() => import("./pages/Index"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage"));
const OAuthConsent = lazy(() => import("./pages/OAuthConsent"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const BuilderPage = lazy(() => import("./pages/BuilderPage"));
const CanvasPage = lazy(() => import("./pages/CanvasPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const TermsPage = lazy(() => import("./pages/TermsPage"));
const PrivacyPage = lazy(() => import("./pages/PrivacyPage"));
const CookiesPage = lazy(() => import("./pages/CookiesPage"));
const DataDeletionPage = lazy(() => import("./pages/DataDeletionPage"));
const NotFound = lazy(() => import("./pages/NotFound"));
const PricingPage = lazy(() => import("./pages/PricingPage"));
const AlternativesPage = lazy(() => import("./pages/AlternativesPage"));
const IntegrationsPage = lazy(() => import("./pages/IntegrationsPage"));
const DownloadPage = lazy(() => import("./pages/DownloadPage"));
const SupportPage = lazy(() => import("./pages/SupportPage"));
const ConnectPage = lazy(() => import("./pages/ConnectPage"));
const VertalBankPage = lazy(() => import("./pages/VertalBankPage"));
const VibePayLandingPage = lazy(() => import("./pages/VibePayLandingPage"));

/** Redireciona mantendo query string e hash (aliases do Vertal Vibe Pay). */
function KeepQueryRedirect({ to }: { to: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={`${to}${search}${hash}`} replace />;
}
const ConnectorsHubPage = lazy(() => import("./pages/ConnectorsHubPage"));
const ConnectorDetailPage = lazy(() => import("./pages/ConnectorDetailPage"));
const ConnectorAboutPage = lazy(() => import("./pages/ConnectorAboutPage"));
const ConnectorSetupPage = lazy(() => import("./pages/ConnectorSetupPage"));
const VertalTradePage = lazy(() => import("./pages/VertalTradePage")); // VERTAL Code AI · ação trade_ai (Vertal Trade AI, VITE_VERTAL_TRADE desligado)
import { isVertalTradeEnabled } from "@/lib/vertalTrade/config"; // VERTAL Code AI · ação trade_ai
const VertalChatExtensionConnectPage = lazy(() => import("./pages/VertalChatExtensionConnectPage")); // VERTAL Code AI · ação chat_extension (extensão Vertal Chat, VITE_VERTAL_CHAT_EXTENSION desligado)
import { CHAT_EXTENSION_CONNECT_ROUTE, isVertalChatExtensionEnabled } from "@/lib/vertalChatExtension/config"; // VERTAL Code AI · ação chat_extension
const PicuchoPage = lazy(() => import("./pages/PicuchoPage")); // VERTAL Code AI · ação picucho (Picucho, VITE_VERTAL_PICUCHO desligado)
import { isPicuchoEnabled, PICUCHO_CODE_ROUTE, PICUCHO_ROUTE } from "@/lib/picucho/config"; // VERTAL Code AI · ação picucho
const LoucaPage = lazy(() => import("./pages/LoucaPage")); // VERTAL Code AI · ação louca (LOUCA, VITE_VERTAL_LOUCA desligado)
import { isLoucaEnabled, LOUCA_ROUTE } from "@/lib/louca/config"; // VERTAL Code AI · ação louca
const AgentKitPage = lazy(() => import("./pages/AgentKitPage")); // VERTAL Code AI · Agent Kit (VITE_VERTAL_AGENT_KIT desligado = sem rota)
import { AGENT_KIT_ROUTE, isAgentKitBuildEnabled } from "@/lib/agentKit/client"; // VERTAL Code AI · Agent Kit
const FluxosOAuthCallbackPage = lazy(() => import("./pages/FluxosOAuthCallbackPage"));
const ConnectorWeb3Page = lazy(() => import("./pages/ConnectorWeb3Page"));
const ConnectorWeb3HubPage = lazy(() => import("./pages/ConnectorWeb3HubPage"));
const ConnectorGmailPage = lazy(() => import("./pages/ConnectorGmailPage"));
const ConnectorGitMoonPage = lazy(() => import("./pages/ConnectorGitMoonPage"));
const ConnectorSpotifyPage = lazy(() => import("./pages/ConnectorSpotifyPage"));
const ConnectorSlackPage = lazy(() => import("./pages/ConnectorSlackPage"));
const ConnectorChannelPage = lazy(() => import("./pages/ConnectorChannelPage"));
const ConnectorRenderPage = lazy(() => import("./pages/ConnectorRenderPage"));
const ConnectorEcosystemPage = lazy(() => import("./pages/ConnectorEcosystemPage"));
const EcosystemPage = lazy(() => import("./pages/EcosystemPage"));
const RewardsPage = lazy(() => import("./pages/RewardsPage"));
const LeaderboardPage = lazy(() => import("./pages/LeaderboardPage"));
const PublicAppPage = lazy(() => import("./pages/PublicAppPage"));
const EmailDashboardPage = lazy(() => import("./pages/EmailDashboardPage"));
const VertalMailAccountPage = lazy(() => import("./pages/ConnectorMailAccountPage"));
const PlanPage = lazy(() => import("./pages/PlanPage"));
const SharedAuditPage = lazy(() => import("./pages/SharedAuditPage"));
const GamePage = lazy(() => import("./pages/GamePage"));
const GameEditorPage = lazy(() => import("./pages/GameEditorPage"));
const GameRetroPage = lazy(() => import("./pages/GameRetroPage"));
const GameRpgPage = lazy(() => import("./pages/GameRpgPage"));
const GameMetaversePage = lazy(() => import("./pages/GameMetaversePage"));
const GameSdkPage = lazy(() => import("./pages/GameSdkPage"));
const GameVrPage = lazy(() => import("./pages/GameVrPage"));
const GameAiPage = lazy(() => import("./pages/GameAiPage"));
const GameBuilderPage = lazy(() => import("./pages/GameBuilderPage"));
const AdminCloudPage = lazy(() => import("./pages/AdminCloudPage"));
const AdminAnywherePage = lazy(() => import("./pages/AdminAnywherePage"));
const AdminProjectsPage = lazy(() => import("./pages/AdminProjectsPage"));
const AdminBuildsPage = lazy(() => import("./pages/AdminBuildsPage"));
const AdminBillingPage = lazy(() => import("./pages/AdminBillingPage"));
const AdminAgentPage = lazy(() => import("./pages/AdminAgentPage"));
const AdminIosBuildPage = lazy(() => import("./pages/AdminIosBuildPage"));

const AdminUsersPage = lazy(() => import("./pages/AdminUsersPage"));
const AdminTeamsPage = lazy(() => import("./pages/AdminTeamsPage"));
const AdminSkillsPage = lazy(() => import("./pages/AdminSkillsPage"));
const UniversalInputAdminPage = lazy(() => import("./pages/AdminUniversalConnectorsPage")); // UNIVERSAL_INPUT: área administrativa do Input Universal
const DomainsPage = lazy(() => import("./pages/DomainsPage"));
const CreativePage = lazy(() => import("./pages/CreativePage"));
const VertalStudioPage = lazy(() => import("./pages/creative/VertalStudioPage"));
const InvestigationPage = lazy(() => import("./pages/creative/InvestigationPage"));
const AuditTrailPage = lazy(() => import("./pages/creative/AuditTrailPage"));
const PresetsPage = lazy(() => import("./pages/creative/PresetsPage"));
const NotificationPreferencesPage = lazy(() => import("./pages/creative/NotificationPreferencesPage"));
const ExportDetailsPage = lazy(() => import("./pages/creative/ExportDetailsPage"));
// Dona Maria Pix (flag VITE_DONA_MARIA_PIX; desligada, a rota volta para /creative).
const DonaMariaPixPage = lazy(() => import("./pages/creative/DonaMariaPixPage"));
// Vigia de Mesas (flag VITE_VERTAL_VIGIA_MESAS; desligada, a rota volta para /creative).
const VigiaMesasPage = lazy(() => import("./pages/creative/VigiaMesasPage"));
const CamerasPage = lazy(() => import("./pages/creative/CamerasPage")); // VERTAL_CAMERAS (VITE_VERTAL_CAMERAS, desligada por padrão)
const GamePublishPage = lazy(() => import("./pages/GamePublishPage")); // GAME_PUBLISH (VITE_GAME_PUBLISH; só contas liberadas)
const ChainStudioPage = lazy(() => import("./pages/ChainStudioPage")); // CHAIN_STUDIO: a tela pede liberação ao servidor (fora dela → 404)
const VertalLinuxPage = lazy(() => import("./pages/VertalLinuxPage")); // VERTAL Code AI · Vertal Linux (agente + terminal): a tela pede liberação ao servidor (fora dela → 404)
const TransmitPage = lazy(() => import("./pages/cameras/TransmitPage")); // VERTAL_CAMERAS
const AgentsHubPage = lazy(() => import("./pages/AgentsHubPage"));
const VibeAgentsPage = lazy(() => import("./pages/VibeAgentsPage"));
const AgentDetailPage = lazy(() => import("./pages/AgentDetailPage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
const AdminDeployPage = lazy(() => import("./pages/AdminDeployPage"));
const OrchestratorPage = lazy(() => import("./pages/OrchestratorPage"));
const SecretsVaultPage = lazy(() => import("./pages/SecretsVaultPage"));
const PwaTelemetryPage = lazy(() => import("./pages/PwaTelemetry"));
const PwaExportJobDetailsPage = lazy(() => import("./pages/PwaExportJobDetails"));
const DocsPage = lazy(() => import("./pages/DocsPage"));
const VibeCodePage = lazy(() => import("./pages/VibeCodePage"));
const NavigatorSessionPage = lazy(() => import("./pages/NavigatorSessionPage"));
const KycPhonePage = lazy(() => import("./pages/KycPhonePage")); // KYC no celular (flag VITE_VERTAL_KYC_HANDOFF)
const MemoryImportPage = lazy(() => import("./pages/MemoryImportPage")); // MEMORY_IMPORT: Importar memória (flag VITE_VERTAL_MEMORY_IMPORT)
const MobileAgentPage = lazy(() => import("./pages/MobileAgentPage"));
const AnywherePage = lazy(() => import("./pages/AnywherePage"));
const AffiliateProgramPage = lazy(() => import("./pages/AffiliateProgramPage"));
const DocsMcpPage = lazy(() => import("./pages/DocsMcpPage"));
const McpAccessPage = lazy(() => import("./pages/McpAccessPage"));
const GameManagerPage = lazy(() => import("./pages/GameManagerPage"));
const GameScenePage = lazy(() => import("./pages/GameScenePage"));
const CreativeChatPage = lazy(() => import("./pages/CreativeChatPage"));
const VertalCodeAIPage = lazy(() => import("./pages/VertalCodeAIPage"));
const VertalProspectorPage = lazy(() => import("./pages/VertalProspectorPage"));
const WebGrowthPage = lazy(() => import("./pages/WebGrowthPage")); // WEB_GROWTH
const VertalGrowthPage = lazy(() => import("./pages/VertalGrowthPage"));

// Loading fallback component
const PageLoader = () => (
  <div className="flex items-center justify-center min-h-screen bg-background">
    <div className="flex flex-col items-center gap-4">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      <p className="text-sm text-muted-foreground animate-pulse">Loading {APP_NAME}...</p>
    </div>
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// Canonical-domain redirect
// Redirect logic moved to a separate safety check to prevent loops
if (typeof window !== 'undefined') {
  const host = window.location.hostname
  // Track redirect history in sessionStorage to catch client-side loops
  const REDIRECT_KEY = 'vibe_redirect_count'
  const redirectCount = parseInt(sessionStorage.getItem(REDIRECT_KEY) || '0', 10)
  
  if (redirectCount > 3) {
    console.error('Redirect loop detected. Stopping redirects.')
    sessionStorage.removeItem(REDIRECT_KEY)
  } else if (!shouldRedirect(host)) {
    // Development, internal domains, or canonical domains - no redirect
    sessionStorage.removeItem(REDIRECT_KEY)
  } else {
    sessionStorage.setItem(REDIRECT_KEY, (redirectCount + 1).toString())
    const target = buildTarget(window.location)
    window.location.replace(target)
  }
}

// Global hook to catch navigation loops or unexpected crashes
if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    const errorMsg = event.message || '';
    if (errorMsg.includes('Redirect loop') || errorMsg.includes('Too many redirects')) {
      console.error('Critical navigation error caught globally:', errorMsg);
      
      // Metrics/Logs: Send to a hypothetical logging endpoint or telemetry page
      // In this app, we can use the PwaTelemetry logic if it exists
      const telemetryData = {
        type: 'redirect_loop_error',
        message: errorMsg,
        url: window.location.href,
        userAgent: navigator.userAgent,
        timestamp: new Date().toISOString()
      };
      
      console.info('[Telemetry] Logging redirect loop error:', telemetryData);
      
      // Attempt recovery: Clear redirect counter and reload after a delay
      const REDIRECT_KEY = 'vibe_redirect_count';
      sessionStorage.setItem(REDIRECT_KEY, '0');
    }
  });

  // Also log successful loads in preview for baseline metrics
  const isPreview = window.location.search.includes('mock_preview=true');
  if (isPreview) {
    console.info(`[Metrics] App loaded on preview domain: ${window.location.hostname}`);
    
    // Check if we recovered from a loop recently
    const REDIRECT_KEY = 'vibe_redirect_count';
    const lastCount = sessionStorage.getItem(REDIRECT_KEY);
    if (lastCount && parseInt(lastCount, 10) > 0) {
      console.warn(`[Metrics] App recovered after ${lastCount} redirect attempts.`);
      sessionStorage.removeItem(REDIRECT_KEY);
    }
  }
}

// Marker for hydration verification
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => {
    const root = document.getElementById('root');
    if (root) {
      // Small delay to ensure React starts mounting and attribute is set
      setTimeout(() => {
        root.setAttribute('data-hydrated', 'true');
      }, 200);
    }
  });
}

const App = forwardRef<HTMLDivElement, any>((props, ref) => {
  return (

    <QueryClientProvider client={queryClient}>
      <div ref={ref}>
      <TooltipProvider>
        <AuthProvider>
          <Toaster />
          <Sonner />
          <ClockRinger />
          <WelcomeEmailTrigger />
          <BrowserRouter>
            <AdGate />
            <VrcPresence />
            {/* vertal.js (pixel do Vertal DePIN): desligado por padrão; nunca nos apps dos clientes. */}
            <VertalPixel />
            {/* ?ref= (afiliados): guarda o código e aplica depois do login, inclusive Google. */}
            <ReferralTracker />
            <ErrorBoundary global resourceName="App">
              <Suspense fallback={<PageLoader />}>


              <Routes>
                <Route path="/" element={<Index />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/cookies" element={<CookiesPage />} />
                <Route path="/data-deletion" element={<DataDeletionPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route path="/pricing" element={<PricingPage />} />
                <Route path="/ecossistema" element={<EcosystemPage />} />
                <Route path="/alternativas" element={<AlternativesPage />} />
                <Route path="/alternativas/:slug" element={<AlternativesPage />} />
                <Route path="/integracoes" element={<IntegrationsPage />} />
                <Route path="/integracoes/:slug" element={<IntegrationsPage />} />
                <Route path="/download" element={<DownloadPage />} />
                <Route path="/support" element={<SupportPage />} />
                <Route path="/docs" element={<DocsPage />} />
                <Route path="/anywhere" element={<AnywherePage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/oauth/consent" element={<OAuthConsent />} />
                
                <Route path="/m" element={<ProtectedRoute><MobileAgentPage /></ProtectedRoute>} />
                <Route path="/mobile" element={<ProtectedRoute><MobileAgentPage /></ProtectedRoute>} />
                <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
                {vertalShellEnabled() && <Route path={SHELL_ROUTES.inicio} element={<ProtectedRoute><VertalHomePage tab="inicio" /></ProtectedRoute>} />}{/* VERTAL_APP_SHELL */}
                {vertalShellEnabled() && <Route path={SHELL_ROUTES.chat} element={<ProtectedRoute><VertalHomePage tab="chat" /></ProtectedRoute>} />}{/* VERTAL_APP_SHELL: o Vertal Chat como tela principal */}
                {vertalShellEnabled() && <Route path={SHELL_ROUTES.projetos} element={<ProtectedRoute><VertalHomePage tab="projetos" /></ProtectedRoute>} />}{/* VERTAL_APP_SHELL */}
                <Route path="/builder" element={<ProtectedRoute><BuilderPage /></ProtectedRoute>} />
                <Route path="/builder/:projectId" element={<ProtectedRoute><BuilderPage /></ProtectedRoute>} />
                <Route path="/canvas" element={<ProtectedRoute><CanvasPage /></ProtectedRoute>} />
                <Route path="/canvas/:canvasId" element={<ProtectedRoute><CanvasPage /></ProtectedRoute>} />
                <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
                
                <Route path="/connect" element={<ProtectedRoute><ConnectPage /></ProtectedRoute>} />
                {/* Vertal Vibe Pay: app (/pay) e landing pública (em produção é HTML estático, vite-plugins/vibePay.ts) */}
                <Route path="/pay" element={<ProtectedRoute><VibePayDevGate><VertalBankPage /></VibePayDevGate></ProtectedRoute>} />
                <Route path="/vibe-pay" element={<VibePayLandingPage />} />
                {/* Rotas antigas (Vertal Vibe Bank / VERTAL Bank / Carteira): em produção o Worker responde 301 (worker/legacyRedirects.ts) */}
                <Route path="/vibe-bank" element={<KeepQueryRedirect to="/vibe-pay" />} />
                <Route path="/vertal-vibe-bank" element={<KeepQueryRedirect to="/vibe-pay" />} />
                <Route path="/vertal-vibe-pay" element={<KeepQueryRedirect to="/vibe-pay" />} />
                <Route path="/bank" element={<KeepQueryRedirect to="/pay" />} />
                <Route path="/vertal-bank" element={<KeepQueryRedirect to="/pay" />} />
                <Route path="/wallet" element={<KeepQueryRedirect to="/pay" />} />
                <Route path="/carteira" element={<KeepQueryRedirect to="/pay" />} />
                <Route path="/connectors" element={<ProtectedRoute><ConnectorsHubPage /></ProtectedRoute>} />
                <Route path="/connectors/web3" element={<ProtectedRoute><ConnectorWeb3HubPage /></ProtectedRoute>} />
                <Route path="/connectors/web3/:provider" element={<ProtectedRoute><ConnectorWeb3Page /></ProtectedRoute>} />
                <Route path="/connectors/gitmoon" element={<ProtectedRoute><ConnectorGitMoonPage /></ProtectedRoute>} />
                <Route path="/connectors/gmail" element={<ProtectedRoute><ConnectorGmailPage /></ProtectedRoute>} />
                {/* VertalMail: subpágina de cada conta de e-mail conectada (só com o Vertal Mail liberado; senão volta ao conector) */}
                <Route path="/connectors/gmail/:accountId/inbox" element={<ProtectedRoute><VertalMailAccountPage source="gmail" /></ProtectedRoute>} />
                <Route path="/connectors/microsoft-outlook/inbox" element={<ProtectedRoute><VertalMailAccountPage source="outlook" /></ProtectedRoute>} />
                <Route path="/connectors/spotify" element={<ProtectedRoute><ConnectorSpotifyPage /></ProtectedRoute>} />
                <Route path="/connectors/slack" element={<ProtectedRoute><ConnectorSlackPage /></ProtectedRoute>} />
                <Route path="/connectors/instagram" element={<ProtectedRoute><ConnectorChannelPage channel="instagram" /></ProtectedRoute>} />
                <Route path="/connectors/whatsapp" element={<ProtectedRoute><ConnectorChannelPage channel="whatsapp" /></ProtectedRoute>} />
                <Route path="/connectors/render" element={<ProtectedRoute><ConnectorRenderPage /></ProtectedRoute>} />
                <Route path="/connectors/ecosystem/:product" element={<ProtectedRoute><ConnectorEcosystemPage /></ProtectedRoute>} />
                <Route path="/connectors/itchio/setup" element={<ProtectedRoute><GamePublishPage initialStore="itch" /></ProtectedRoute>} />{/* GAME_PUBLISH */}
                <Route path="/publicar-jogo" element={<ProtectedRoute><GamePublishPage /></ProtectedRoute>} />{/* GAME_PUBLISH */}
                <Route path="/chain-studio" element={<ProtectedRoute><ErrorBoundary resourceName="Chain Studio"><ChainStudioPage /></ErrorBoundary></ProtectedRoute>} />{/* CHAIN_STUDIO */}
                <Route path="/linux" element={<ProtectedRoute><ErrorBoundary resourceName="Vertal Linux"><VertalLinuxPage /></ErrorBoundary></ProtectedRoute>} />{/* VERTAL Code AI · Vertal Linux */}
                <Route path="/connectors/:slug/setup" element={<ProtectedRoute><ConnectorSetupPage /></ProtectedRoute>} />
                {isVertalChatExtensionEnabled() && <Route path={CHAT_EXTENSION_CONNECT_ROUTE} element={<ProtectedRoute><ErrorBoundary resourceName="VertalChatExtension"><VertalChatExtensionConnectPage /></ErrorBoundary></ProtectedRoute>} />}{/* VERTAL Code AI · ação chat_extension: rota só com o flag; o servidor ainda decide quem pode */}
                {isVertalTradeEnabled() && <Route path="/trade" element={<ProtectedRoute><ErrorBoundary resourceName="VertalTrade"><VertalTradePage /></ErrorBoundary></ProtectedRoute>} />}{/* VERTAL Code AI · ação trade_ai: rota só com o flag; a tela ainda pede liberação do servidor */}
                {isPicuchoEnabled() && <Route path={PICUCHO_ROUTE} element={<ProtectedRoute><ErrorBoundary resourceName="Picucho"><PicuchoPage /></ErrorBoundary></ProtectedRoute>} />}{/* VERTAL Code AI · ação picucho: rota só com o flag; a tela ainda pede liberação do servidor */}
                {isPicuchoEnabled() && <Route path={PICUCHO_CODE_ROUTE} element={<ProtectedRoute><ErrorBoundary resourceName="Picucho"><PicuchoPage /></ErrorBoundary></ProtectedRoute>} />}{/* VERTAL Code AI · ação picucho: entrada dentro do Vertal Code */}
                {isLoucaEnabled() && <Route path={LOUCA_ROUTE} element={<ProtectedRoute><ErrorBoundary resourceName="LOUCA"><LoucaPage /></ErrorBoundary></ProtectedRoute>} />}{/* VERTAL Code AI · ação louca: rota só com o flag; a tela ainda pede liberação do servidor */}
                {isAgentKitBuildEnabled() && <Route path={AGENT_KIT_ROUTE} element={<ProtectedRoute><ErrorBoundary resourceName="Agentes"><AgentKitPage /></ErrorBoundary></ProtectedRoute>} />}{/* VERTAL Code AI · Agent Kit: rota só com o flag; a tela ainda pede liberação do servidor */}
                <Route path="/fluxos/oauth/:app" element={<ProtectedRoute><FluxosOAuthCallbackPage /></ProtectedRoute>} />
                <Route path="/connectors/:slug/about" element={<ProtectedRoute><ConnectorAboutPage /></ProtectedRoute>} />
                <Route path="/connectors/:slug" element={<ProtectedRoute><ConnectorDetailPage /></ProtectedRoute>} />
                
                <Route path="/recompensas" element={<ProtectedRoute><RewardsPage /></ProtectedRoute>} />
                {/* O sistema de shortlinks foi desativado; links antigos caem no painel de recompensas. */}
                <Route path="/shortlinks" element={<Navigate to="/recompensas" replace />} />
                <Route path="/leaderboard" element={<ProtectedRoute><LeaderboardPage /></ProtectedRoute>} />
                <Route path="/emails" element={<ProtectedRoute><EmailDashboardPage /></ProtectedRoute>} />
                <Route path="/plan/:id" element={<ProtectedRoute><PlanPage /></ProtectedRoute>} />
                <Route path="/app/:projectId" element={<PublicAppPage />} />
                <Route path="/app/:projectId/:slug" element={<PublicAppPage />} />
                <Route path="/game" element={<ProtectedRoute><GamePage /></ProtectedRoute>} />
                <Route path="/game/builder" element={<ProtectedRoute><GameBuilderPage /></ProtectedRoute>} />
                <Route path="/game/editor" element={<ProtectedRoute><GameEditorPage /></ProtectedRoute>} />
                <Route path="/game/retro" element={<ProtectedRoute><GameRetroPage /></ProtectedRoute>} />
                <Route path="/game/rpg" element={<ProtectedRoute><GameRpgPage /></ProtectedRoute>} />
                <Route path="/game/metaverse" element={<ProtectedRoute><GameMetaversePage /></ProtectedRoute>} />
                <Route path="/game/sdk" element={<ProtectedRoute><GameSdkPage /></ProtectedRoute>} />
                <Route path="/game/vr" element={<ProtectedRoute><GameVrPage /></ProtectedRoute>} />
                <Route path="/game/ai" element={<ProtectedRoute><GameAiPage /></ProtectedRoute>} />
                <Route path="/game/scene" element={<ProtectedRoute><GameScenePage /></ProtectedRoute>} />
                <Route path="/games" element={<ProtectedRoute><GameManagerPage /></ProtectedRoute>} />
                <Route path="/creative/chat" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="VertalChat"><CreativeChatPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/admin/cloud" element={<ProtectedRoute requireRoles={["admin"]}><AdminCloudPage /></ProtectedRoute>} />
                <Route path="/admin/anywhere" element={<ProtectedRoute requireRoles={["admin"]}><AdminAnywherePage /></ProtectedRoute>} />
                <Route path="/admin/projects" element={<ProtectedRoute requireRoles={["admin"]}><AdminProjectsPage /></ProtectedRoute>} />
                <Route path="/admin/builds" element={<ProtectedRoute requireRoles={["admin"]}><AdminBuildsPage /></ProtectedRoute>} />
                <Route path="/admin/billing" element={<ProtectedRoute requireRoles={["admin"]}><AdminBillingPage /></ProtectedRoute>} />
                <Route path="/admin/agent" element={<ProtectedRoute requireRoles={["admin"]}><AdminAgentPage /></ProtectedRoute>} />
                <Route path="/admin/ios-build" element={<ProtectedRoute requireRoles={["admin"]}><AdminIosBuildPage /></ProtectedRoute>} />

                <Route path="/admin/users" element={<ProtectedRoute requireRoles={["admin"]}><AdminUsersPage /></ProtectedRoute>} />
                <Route path="/admin/teams" element={<ProtectedRoute requireRoles={["admin"]}><AdminTeamsPage /></ProtectedRoute>} />
                <Route path="/admin/skills" element={<ProtectedRoute requireRoles={["admin"]}><AdminSkillsPage /></ProtectedRoute>} />
                <Route path="/admin/conectores" element={<ProtectedRoute requireRoles={["admin"]}><UniversalInputAdminPage /></ProtectedRoute>} /> {/* UNIVERSAL_INPUT */}
                <Route path="/domains" element={<ProtectedRoute><DomainsPage /></ProtectedRoute>} />
                <Route path="/vibe-code" element={<ProtectedRoute><VibeCodePage /></ProtectedRoute>} />
                {/* Vertal Navigator em outra tela: só abre pelo botão do cartão ao vivo do projeto. */}
                <Route path="/navegar" element={<ProtectedRoute><NavigatorSessionPage /></ProtectedRoute>} />
                {kycHandoffBuildEnabled() && <Route path="/k/:token" element={<KycPhonePage />} />}
                {isMemoryImportEnabled() && <Route path={MEMORY_IMPORT_ROUTE} element={<ProtectedRoute><MemoryImportPage /></ProtectedRoute>} />}{/* MEMORY_IMPORT */}
                {isMemoryImportEnabled() && <Route path={MEMORY_IMPORT_ROUTE_EN} element={<ProtectedRoute><MemoryImportPage /></ProtectedRoute>} />}{/* MEMORY_IMPORT */}
                <Route path="/navegar/:sessionId" element={<ProtectedRoute><NavigatorSessionPage /></ProtectedRoute>} />
                {isVertalCodeAiEnabled() && <Route path={VERTAL_CODE_AI_ROUTE} element={<ProtectedRoute><VertalCodeAIPage /></ProtectedRoute>} />}
                {isVertalProspectorEnabled() && <Route path={VERTAL_PROSPECTOR_ROUTE} element={<ProtectedRoute><VertalProspectorPage /></ProtectedRoute>} />}
                {isWebGrowthBuildEnabled() && <Route path={WEB_GROWTH_ROUTE} element={<ProtectedRoute><ErrorBoundary resourceName="WebGrowth"><WebGrowthPage /></ErrorBoundary></ProtectedRoute>} />}{/* WEB_GROWTH */}
                {isVertalGrowthEnabled() && <Route path={VERTAL_GROWTH_ROUTE} element={<ProtectedRoute><VertalGrowthPage /></ProtectedRoute>} />}
                {/* VERTAL Code AI · aliases do Vertal Chat (antes 404): /chat e /vertal-chat → /builder. Desligado por padrão (VITE_VERTAL_CHAT_ALIASES). */}
                {isVertalCodeAiChatAliasesEnabled() && <Route path="/chat" element={<KeepQueryRedirect to="/builder" />} />}
                {isVertalCodeAiChatAliasesEnabled() && <Route path="/vertal-chat" element={<KeepQueryRedirect to="/builder" />} />}
                {isVertalCrmEnabled() && <Route path={VERTAL_CRM_ROUTE} element={<ProtectedRoute><VertalCrmPage /></ProtectedRoute>} />}
                <Route path="/affiliate-program" element={<ProtectedRoute><AffiliateProgramPage /></ProtectedRoute>} />
                <Route path="/docs/mcp" element={<DocsMcpPage />} />
                <Route path="/mcp" element={<ProtectedRoute><McpAccessPage /></ProtectedRoute>} />
                <Route path="/secrets" element={<ProtectedRoute><SecretsVaultPage /></ProtectedRoute>} />
                
                <Route path="/creative" element={<ProtectedRoute><CreativeEconomyGate><CreativePage /></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/studio" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="VertalStudio"><VertalStudioPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/investigation" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="InvestigationPage"><InvestigationPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/audit" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="AuditTrailPage"><AuditTrailPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/presets" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="PresetsPage"><PresetsPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/notifications" element={<ProtectedRoute><CreativeEconomyGate><NotificationPreferencesPage /></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/dona-maria-pix" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="DonaMariaPix"><DonaMariaPixPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/cameras" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="VertalCameras"><CamerasPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />{/* VERTAL_CAMERAS */}
                <Route path="/cameras/transmitir" element={<ErrorBoundary resourceName="VertalCamerasTransmit"><TransmitPage /></ErrorBoundary>} />{/* VERTAL_CAMERAS: pública (o aparelho não precisa de login; o dono aprova no Hub) */}
                <Route path="/creative/vigia-mesas" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="VigiaMesas"><VigiaMesasPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/exports/:id" element={<ProtectedRoute><CreativeEconomyGate><ErrorBoundary resourceName="ExportDetailsPage"><ExportDetailsPage /></ErrorBoundary></CreativeEconomyGate></ProtectedRoute>} />
                <Route path="/creative/:tool" element={<ProtectedRoute><CreativeEconomyGate><CreativePage /></CreativeEconomyGate></ProtectedRoute>} />
                
                <Route path="/agents" element={<ProtectedRoute><AgentsHubPage /></ProtectedRoute>} />
                <Route path="/vibe-agents" element={<ProtectedRoute><VibeAgentsPage /></ProtectedRoute>} />
                <Route path="/agents/:slug" element={<ProtectedRoute><AgentDetailPage /></ProtectedRoute>} />
                <Route path="/admin" element={<ProtectedRoute requireRoles={["admin"]}><AdminPage /></ProtectedRoute>} />
                <Route path="/admin/deploy" element={<ProtectedRoute requireRoles={["admin"]}><AdminDeployPage /></ProtectedRoute>} />
                <Route path="/orchestrator" element={<ProtectedRoute requireRoles={["admin"]}><OrchestratorPage /></ProtectedRoute>} />
                <Route path="/pwa/telemetry" element={<ProtectedRoute requireRoles={["admin"]}><PwaTelemetryPage /></ProtectedRoute>} />
                <Route path="/pwa/telemetry/jobs/:jobId" element={<ProtectedRoute requireRoles={["admin"]}><PwaExportJobDetailsPage /></ProtectedRoute>} />

                
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </BrowserRouter>

      </AuthProvider>
    </TooltipProvider>
      </div>
    </QueryClientProvider>
  );
});

export default App;