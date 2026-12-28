import { corsHeaders } from "../_shared/cors.ts";
import { getUser, deductCredits, recordAsset, sanitizeError, withRefundOnFailure, enforceRateLimit, supaAdmin } from "../_shared/creative.ts";
import { z } from "npm:zod@3";
import { createClient } from "npm:@supabase/supabase-js@2";
import { runGateway, GatewayError, emptyOutputFallbackProviders } from "../_shared/aiGateway.ts";
import { handleImageV2, mediaV2Allowed } from "../_shared/media/imageV2.ts"; // MEDIA_V2
import { agentEmptyDiag, type EmptyDiagInput } from "../_shared/agentEmptyDiag.ts"; // SPEED_FIX
import { emptyOutputFallbackReply, loadProjectRecallConfig, projectRecallAllowed } from "../_shared/chatProjectRecall.ts"; // PROJECT_RECALL
import { loadProjectRecall } from "../_shared/chatProjectRecallStore.ts"; // PROJECT_RECALL
import {
  OfficeAiOutputError,
  buildOfficeMessages,
  clipSource,
  parseOfficeOutput,
} from "../_shared/officeAi.ts";
import {
  NOTEBOOK_GATEWAY_CONTEXT_CHARS,
  NOTEBOOK_LIMITS,
  NotebookAiOutputError,
  buildNotebookMessages,
  gatewayParams,
  notebookAiCost,
  parseNotebookOutput,
  type NotebookAiRequest,
} from "../_shared/notebookAi.ts";
import {
  ATTACHMENT_MAX_BYTES,
  OfficeEmailError,
  base64DecodedSize,
  buildRawEmail,
  sanitizeAttachmentName,
  toGmailRaw,
} from "../_shared/officeEmail.ts";
import { getFreshAccessToken, loadAccount } from "../_shared/gmailToken.ts";
import { decryptSecret as decryptConnectorSecret } from "../_shared/connectorCrypto.ts";
import { handleFluxosApps } from "../_shared/fluxosAppsHandler.ts";
import { brokerToken, isFluxosSharedApp, makeFluxosKey, verifyFluxosKey } from "../_shared/fluxosBroker.ts";
import {
  AGENT_TOKEN_HEADER, fluxosAgentName, fluxosPostAgentOptions, isAgentesBrokerOp, makeAgentToken,
  parseAgentBridgeOp, parseAgentesBrokerOp, verifyAgentToken,
} from "../_shared/agentesFluxos.ts";
import { handleChatBrainOp, loadChatBrain, saveChatBrain } from "../_shared/chatBrain.ts";
import { memoryImportChatMessage, memoryImportEdge } from "../_shared/memoryImport/server.ts"; // MEMORY_IMPORT: Configurações → Memória (flag VERTAL_MEMORY_IMPORT_*, só a allowlist)
import { notebookSkillsChatMessage, notebookSkillsEdge } from "../_shared/notebookSkills/server.ts"; // NOTEBOOK_SKILLS: chat → Notebook → skills (flag VERTAL_NOTEBOOK_SKILLS_*, só a allowlist)
import { callWithTierFallback, chooseAgentTier, ORCHESTRATOR_LIMITS, type AgentTier } from "../_shared/chatOrchestrator.ts";
import {
  AGENT_LIMITS,
  API_METHODS,
  buildAgentSystemPrompt,
  buildTrivialAgentSystemPrompt,
  formatToolResults,
  agentOutputNeedsRetry,
  parseAgentOutput,
  parseConnections,
  secretPlaceholders,
  rerouteFormActions,
  fallbackReplyFromResults,
  plainReplyPrompt,
  cleanPlainReply,
  fluxosAppsInConversation,
} from "../_shared/chatAgent.ts";
import { wantsBrowserForm } from "../_shared/browserForm.ts";
import { wantsNavigator } from "../_shared/navigatorCore.ts";
import { emailRoute, rerouteEmailActions } from "../_shared/emailRouting.ts";
import { wantsGithub } from "../_shared/githubOps.ts";
import { wantsMedia } from "../_shared/youtubeCore.ts";
import {
  AUTOMATISCH_LIMITS,
  AUTOMATISCH_SECRETS,
  normalizeAutomatischUrl,
  parseAutomatischOp,
  runAutomatischOp,
  wantsAutomatisch,
} from "../_shared/automatischCore.ts";
import {
  clipData,
  huginnFailure,
  openHuginnSession,
  scrubSecrets,
  HUGINN_ERROR_MESSAGES,
  HUGINN_LIMITS,
  HUGINN_SECRETS,
  type HuginnOp,
  isHuginnBridge,
  normalizeHuginnUrl,
  parseHuginnOp,
  runHuginnOp,
  wantsHuginn,
} from "../_shared/huginnCore.ts";
import { type BridgeOp, runHuginnBridge } from "../_shared/huginnBridge.ts";
import { listVisibleSecrets, resolveEnvForRun } from "../_shared/kuboSecrets.ts";
import {
  DELEGATED_CHAT_PROMPT,
  delegatedResultsViolateDepth,
  filterActionsForOrigin,
  parseChatOrigin,
} from "../_shared/chatDelegate.ts";
import { validatePublicUrl } from "../_shared/security.ts";
import { wantsAuthKit } from "../_shared/vertalAuthKit.ts";
import { connectorAllowed, detectAiNeeds, loadConnectorConfig } from "../_shared/vertalAiConnector.ts"; // Vertal AI
import { chatReadUrlFixEnabled, ensureReadUrlAction, readUrlLang } from "../_shared/chatReadUrl.ts"; // CHAT_READ_URL
import { applyVertalAiChat, attachChatProject, lastChatApp, wantsVertalAiApp } from "../_shared/vertalAiChat.ts"; import { vibeFreshProjectEnabled } from "../_shared/vibeFreshProject.ts"; // Vertal AI no chat: app com IA → Vibe Code com o conector
import { loadVertalAiChat } from "../_shared/vertalAiChatStore.ts"; // Vertal AI: conectores do Dev (só nomes/status)
import { decodeImageDataUrl, generateChatImage } from "../_shared/chatImage.ts";
import { generateCreativeImage } from "../_shared/creativeImageGen.ts";
import { GMAIL_SECRETARY_COST } from "../_shared/gmailBilling.ts";
// Agendador do Vertal Chat: desligado por padrão (VERTAL_CHAT_SCHEDULER_ENABLED + VERTAL_CHAT_SCHEDULER_USER_IDS).
import { schedulerAllowed, wantsScheduler } from "../_shared/chatScheduler.ts";
// Clonador de voz: só com VERTAL_OWN_VOICE_ENABLED + conta na lista (padrão: só o Laércio); senão nada muda.
import { voiceCloneAllowed, voiceCloneCosts, voiceEnvFrom, wantsVoiceClone } from "../_shared/voiceClone.ts";
import { vertalSingChatAllowed, vertalSingEnvFrom, wantsVertalSing } from "../_shared/singing/singCore.ts"; // VERTAL_SING
import { filterVertalAutocut, wantsVertalAutocut } from "../_shared/vertalAutocut/autocutChat.ts"; // VERTAL_AUTOCUT
import { autocutAllowedFor } from "../creative-video/autocut.ts"; // VERTAL_AUTOCUT (flag no segredo, VERTAL_GPU_CONFIG ou Vault)
import { guardVertalDanceActions, vertalDanceChatAllowed, vertalDanceChatEnvFrom, wantsVertalCinema, wantsVertalDance } from "../_shared/vertalDance/danceChat.ts"; // VERTAL_DANCE_CHAT
import { ensureVertalSingAction, isAppRequest as isVertalSingAppRequest } from "../_shared/singing/singChat.ts"; // VERTAL_SING
import { marketingSquadEdge } from "../_shared/marketingSquad/edge.ts"; // MARKETING_SQUAD: Esquadrão de Marketing (15 agentes)
import { ensureMarketingSquadAction, marketingSquadAllowed, marketingSquadEnvFrom, wantsMarketingSquad } from "../_shared/marketingSquad/core.ts"; // MARKETING_SQUAD
import { webGrowthEdge, webGrowthSquadContext } from "../_shared/webGrowth/edge.ts"; // WEB_GROWTH: Crescer na internet (flag VERTAL_WEB_GROWTH_*, desligada por padrão)
import { webGrowthAllowed, webGrowthEnvFrom, wantsWebGrowth } from "../_shared/webGrowth/core.ts"; // WEB_GROWTH
import { supabaseGrowthStore } from "../_shared/webGrowth/store.ts"; // WEB_GROWTH
import { makeNavigatorRead as webGrowthNavigatorRead } from "../_shared/webGrowth/navigator.ts"; // WEB_GROWTH: leitura pela sessão do usuário no Navigator (Worker NAVIGATOR_GROWTH=on)
import { vertalPersonaEnabled, withVertalPersona } from "../_shared/vertalPersona.ts";
import { guardPersonaV2Reply, loadPersonaV2Config, personaV2Allowed, stripEngineFields } from "../_shared/vertalPersonaV2.ts";
import { domainDeskUrlFrom } from "../_shared/vertalDomainDesk.ts"; // DOMAIN_DESK
import { checkPersonaV21Turn, detectLang, finishPersonaV21Turn, isDomainPurchase, isTrivialChat, issueScore, reaskInstruction, stripEngineFromSseLine, stripEngineMeta, TRIVIAL_CHAT_CONTRACT } from "../_shared/vertalPersonaV21.ts"; // PERSONA_V21
import { finishPersonaV3Turn, loadPersonaV3Config, personaV3Allowed, personaV3ResultsLangLine, withPersonaV3 } from "../_shared/vertalPersonaV3.ts"; // PERSONA_V3: camada por cima da v2 (flag própria, desligada = nada muda)
import { autoContinueAllowed, cleanHistoryForModel, loadAutoContinueConfig, pendingUserRequest, wantsGithubLink } from "../_shared/vertalChatAutoContinue.ts"; // AUTO_CONTINUE: nunca "diga continue" (flag VERTAL_CHAT_AUTOCONTINUE_*)
import { autoContinueTurn, formatToolResultsAutoContinue } from "../_shared/vertalChatAutoContinueTurn.ts"; // AUTO_CONTINUE
// Dona Maria Pix (subpágina do Painel Criativo; DONA_MARIA_PIX_ENABLED, padrão desligado).
import { DONA_MARIA_PAYMENT_PROVIDERS, DONA_MARIA_PERSONA, DONA_MARIA_PUBLISH_TARGETS, donaMariaPixAllowed, donaMariaPixBlock } from "../_shared/donaMariaPix.ts";
import { sniperpayChatBlockFor } from "../_shared/sniperpayStore.ts"; // SNIPERPAY: app brasileiro com pagamento → conector nativo (flag VERTAL_SNIPERPAY_ENABLED)
import { chatFilesAllowedFor, handleChatFilesRequest } from "../_shared/chatFiles/server.ts"; // CHAT_FILES: arquivos do Vertal Chat (flag VERTAL_CHAT_FILES_*)
import { wantsChatFiles } from "../_shared/chatFiles/prompt.ts"; // CHAT_FILES
import { navHumanCheckAccessResponse } from "../_shared/navHumanCheck.ts"; // NAV_HUMAN_CHECK: caixinha "Não sou um robô" no Navigator (flag VERTAL_NAV_HUMAN_CHECK_*)
import { NAV_LOGIN_CARD_CHAT_RULE, loadNavLoginCardConfig, navLoginCardAccessResponse, navLoginCardAllowed } from "../_shared/navLoginCard.ts"; // NAV_LOGIN_CARD: login no cartão seguro em vez de parar (flag VERTAL_NAV_LOGIN_CARD_*)
import { KYC_CHAT_RULE, kycAccessResponse, kycAllowed, loadKycConfig, wantsKycHelp } from "../_shared/kycHandoff.ts"; // KYC_HANDOFF: "Continuar no celular" (flag VERTAL_KYC_HANDOFF_*)
import { dnsToolsAllowed, loadDnsToolsConfig, wantsDns } from "../_shared/vertalDns/core.ts"; // DNS_TOOLS: DNS do cliente (flag VERTAL_CHAT_DNS_TOOLS_*, desligada por padrão)
import { dnsToolsEdge } from "../_shared/vertalDns/edge.ts"; // DNS_TOOLS: chave vt_ só no Cofre, lida no servidor
import { gamePublishAllowedFor, gamePublishEdge, gamePublishRunnerEdge } from "../_shared/gamePublish/edge.ts"; // GAME_PUBLISH: itch.io + Steam (padrão: só a conta do Laércio)
import { camerasAllowedFor, camerasEdge } from "../_shared/vertalCameras/edge.ts"; // VERTAL_CAMERAS: flag VERTAL_CAMERAS_* no VERTAL_GPU_CONFIG (desligada por padrão)
import { wantsCameras } from "../_shared/vertalCameras/chatTool.ts"; // VERTAL_CAMERAS
import { wantsGamePublish } from "../_shared/gamePublish/chatTool.ts"; // GAME_PUBLISH
import { chainStudioEdge } from "../_shared/chainStudio/edge.ts"; // CHAIN_STUDIO: Vertal Chain Studio (flag VERTAL_CHAIN_STUDIO_*; padrão desligado)
import { chainStudioAllowed, chainStudioConfig, wantsChainStudioChat } from "../_shared/chainStudio/kit.ts"; // CHAIN_STUDIO
import * as PROVISIONING from "../_shared/provisioning/core.ts"; // PROVISIONING (flag VERTAL_PROVISIONING_*; padrão só a conta do Laércio)
import { appQaRequest } from "../_shared/vibeAppKit/appQaServer.ts"; // VIBE_GAME_KIT fase 7 (absorção): QA visual de qualquer app do Vibe Code
import { wantsAppKitChat } from "../_shared/vibeAppKit/chat.ts"; // VIBE_GAME_KIT fase 7
import { wantsStackRule } from "../_shared/vertalStack.ts"; // VERTAL_STACK: regra de stack pela necessidade só quando a conversa pede site/app
import { gameQaRequest } from "../_shared/vibeGameKit/qaServer.ts"; // VIBE_GAME_KIT v3.6 Auto-QA: visão nos quadros do self-test
import { gameAgentEdge } from "../_shared/gameAgent/edge.ts"; // GAME_AGENTS: agente de jogos para todos os agentes (flag VERTAL_GAME_AGENT_*, interruptor VERTAL_VGK_KILL agent)
import { expandLoucaEnv } from "../_shared/louca/config.ts"; // GAME_AGENTS: allowlist da LOUCA
import { isLoucaVibeEnabled } from "../_shared/louca/vibe.ts"; // GAME_AGENTS
import { gameAgentAllowed, wantsGameAgent } from "../_shared/gameAgent/core.ts"; // GAME_AGENTS
import { gameKitAllowed, gameKitConfig, wantsGameKitChat } from "../_shared/vibeGameKit/core.ts"; // VIBE_GAME_KIT
import { gameBriefBlock } from "../_shared/vibeGameKit/core.ts"; // VIBE_GAME_KIT v2: brief do jogo no Vertal Chat
import { domainBuyChatTurn, domainBuyEdge, domainBuyRememberCountry } from "../_shared/vertalDomainBuy/edge.ts"; // DOMAIN_BUY: "compro o domínio pra você" (flag VERTAL_DOMAIN_BUY_*, desligada por padrão)
import { domainBuyCountryFromHeaders } from "../_shared/vertalDomainBuy/edge.ts"; // DOMAIN_BUY: país do pedido pelos cabeçalhos (cf-ipcountry pode não chegar no Supabase → Accept-Language)
import { socialPostsEdge, socialPostsServiceEdge, socialPostsTickEdge } from "../_shared/socialPosts/edge.ts"; // SOCIAL_POSTS: posts automáticos (flag SOCIAL_POSTS_*, desligada por padrão)
import { wantsSocial } from "../_shared/socialPosts/chatTool.ts"; // SOCIAL_POSTS
import { socialPostsAllowed } from "../_shared/socialPosts/core.ts"; // SOCIAL_POSTS
import { socialReadinessEdge } from "../_shared/socialPosts/edge.ts"; // SOCIAL_READY: estado real da postagem automática no X (flag + conexão) vira regra do chat; VERTAL_SOCIAL_READY=off desliga
import { whatsappNegocioReadinessEdge } from "../_shared/whatsappNegocio/edge.ts"; import { wantsWhatsApp } from "../_shared/whatsappNegocio/core.ts"; // WHATSAPP_NEGOCIO: WhatsApp Business do próprio cliente (API oficial) como regra do chat; flag VERTAL_WHATSAPP_NEGOCIO_*, desligada por padrão
import { automacoesChatRuleEdge } from "../_shared/negocioAutomacoes/edge.ts"; import { wantsAutomacoes } from "../_shared/negocioAutomacoes/core.ts"; // NEGOCIO_AUTOMACOES: estado das automações do negócio como regra do chat; flag VERTAL_AUTOMACOES_*, desligada por padrão
import { domainBuyRememberTimeZone } from "../_shared/vertalDomainBuy/edge.ts"; // DOMAIN_BUY: fuso IANA do navegador → país da moeda (o idioma não decide a moeda)
import { agentPayChatTurn, agentPayEdge } from "../_shared/vertalAgentPay/edge.ts"; // AGENT_PAY: Vertal Agent Pay — pedido com cartão e "Pagar" (flag VERTAL_AGENT_PAY_*, desligada por padrão)
import { skillsCatalogChatMessage } from "../_shared/skillsCatalog/server.ts"; // VERTAL_SKILLS_CATALOG
import { motorKey } from "../_shared/skillsMotor/vault.ts"; // VERTAL_SKILLS_MOTOR
import { catalogIdsFrom, hasDeliverable, isComplaint, loadMotorConfig, motorMessage, motorReport, motorRoute, scrubSkillNames } from "../_shared/skillsMotor/motor.ts"; // VERTAL_SKILLS_MOTOR
import { vertalChatLessonsFor } from "../_shared/vertalLessonsStore.ts"; // VERTAL_LESSONS: memória que aprende com os próprios erros (desligado por padrão)
import { vertalLessonsChatMemories } from "../_shared/vertalLessonsStore.ts"; // VERTAL_LESSONS: lição sai das memórias soltas quando as lições estão ligadas
import { universalInputAgentMessage } from "../_shared/universalInput/server.ts"; // UNIVERSAL_INPUT_AGENT: Input Universal como ferramenta do agente (passos com a ação exata + skills ligadas; VERTAL_UNIVERSAL_INPUT_AGENT=off desliga)
import { projectRecipesMessage } from "../_shared/projectRecipes/server.ts"; // PROJECT_RECIPES: 20 receitas de projeto (o que montar + limites) como DADOS ao lado do Input Universal; VERTAL_PROJECT_RECIPES=off desliga
import { youtubeWatchAgentMessage, youtubeWatchOnFor, youtubeWatchOp } from "../_shared/youtubeWatch/server.ts"; // YOUTUBE_WATCH: o chat assiste o vídeo do YouTube (fala, imagem, texto na tela) pelo link; VERTAL_YOUTUBE_WATCH desligada por padrão
import { ensureYoutubeWatchAction } from "../_shared/youtubeWatch/core.ts"; // YOUTUBE_WATCH: garante a leitura do vídeo pedido na 1ª rodada
import { ebookPagesAllowed, ebookPagesConfig } from "../_shared/ebookPages/core.ts"; // EBOOK_PAGES: e-book com o número de páginas pedido (VERTAL_EBOOK_PAGES desligada por padrão)
import { flagEnvReady as ebookPagesFlagEnv } from "../_shared/vertalFlags/db.ts"; // EBOOK_PAGES
import { agentBudgetFor, loadLongRunConfig, longRunAllowed } from "../_shared/agentLongRun.ts"; // LONG_RUN: até 2000 passos por pedido (flag VERTAL_AGENT_LONG_RUN_*)
import { chatLangLockEnabled, langLockLine, replyOffLanguage, translateInstruction, userLang } from "../_shared/chatLangLock.ts"; // CHAT_LANG_LOCK: tudo no idioma do usuário
import { chatGitmoonRouteEnabled, ensureGitmoonCreateAction, gitmoonCreateAlreadyTried } from "../_shared/chatGitmoonRoute.ts"; // GITMOON_REPOS: "crie um repositório no GitMoon" vira gitmoon_create_repo
import { gitmoonReplyFix } from "../_shared/chatGitmoonRoute.ts"; // GITMOON_REPOS: ação certa + frase "não consigo" → aviso neutro
import { chatMusicFixEnabled, ensureChatMusicAction, mentionsMusic } from "../_shared/chatMusic.ts"; // CHAT_MUSIC_FIX: pedido de música vira a ação music (nunca só promessa em texto)

const InputSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["system", "user", "assistant"]),
    content: z.string().min(1),
  })).optional(),
  prompt: z.string().optional(),
  tool: z.enum(["chat", "image", "video", "music", "pdf", "docs", "slide", "edit_image", "edit_video", "office_ai", "office_email", "chat_json", "notebook_ai", "agent_chat", "api_request", "automatisch", "huginn"]),
  model: z.string().optional(),
  temperature: z.number().optional(),
  max_tokens: z.number().optional(),
  metadata: z.record(z.any()).optional(),
  // Entrada das ações do Vertal Office (validada em cada handler).
  office: z.record(z.any()).optional(),
  // Entrada do Vertal Notebook (validada em handleNotebookAi).
  notebook: z.record(z.any()).optional(),
  // Vertal Chat: resultados das ferramentas da rodada anterior (validados em handleAgentChat).
  agent: z.record(z.any()).optional(),
  // Vertal Chat: chamada de API externa aprovada pelo usuário (validada em handleApiRequest).
  api: z.record(z.any()).optional(),
  // Vertal Chat: operação no Automatisch do cliente aprovada na tela (validada em handleAutomatisch).
  automatisch: z.record(z.any()).optional(),
  // Vertal Chat: operação no Huginn do cliente aprovada na tela (validada em handleHuginn).
  huginn: z.record(z.any()).optional(),
});

// Credit costs based on prompt instructions
const COSTS: Record<string, number> = {
  chat: 1,      // Message via OpenRouter
  chat_premium: 4, // Message premium frontier (Claude Sonnet)
  image: 1,     // Nano Banana (OpenRouter), gerada no servidor
  video: 36,    // MusKAI / Sogni (est.)
  music: 1,     // MusKAI / Suno
  slide: 5,     // Content + Template
  pdf: 0,       // Local Utility
  docs: 0,      // Local Utility
  edit_image: 0, // Local Utility
  edit_video: 0, // Local Utility
  office_ai: 1,    // Vertal Office: preparar/gerar com IA (1 crédito por uso)
  office_email: 0, // Vertal Office: envio de e-mail não é cobrado
  chat_json: 0,    // Modo de conversa: custo real vem de chatJsonCost (grátis até 5/dia, depois 1)
  notebook_ai: 1,  // Vertal Notebook: custo real vem de notebookAiCost(pedido)
  agent_chat: 0,   // Vertal Chat: custo real vem de chatJsonCost (mesma cota do modo de conversa)
  api_request: 0,  // Vertal Chat: chamada de API externa não é cobrada (tem limite de requisições)
  automatisch: 0,  // Vertal Chat: Automatisch do cliente, não é cobrado (tem limite de requisições)
  huginn: 0,       // Vertal Chat: Huginn do cliente, não é cobrado (tem limite de requisições)
  // Vertal Chat: cada ação de secretário do Gmail (buscar/ler/resumir, rascunho, responder, enviar,
  // encaminhar, organizar, lixeira, anexos). Cobrada nas próprias gmail-* (chatCharge), com estorno se falhar.
  gmail_secretary: GMAIL_SECRETARY_COST,
};

Deno.serve(withRefundOnFailure(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Vertal Fluxos ("Conta do Vertal"): o servidor do Fluxos se autentica com a
  // chave VERTAL_FLUXOS_KEY do usuário, não com a sessão.
  if (req.headers.get("X-Vertal-Fluxos-Key")) return await handleFluxosBroker(req);
  // Vertal Agentes → apps do Vertal Fluxos: o agente (PostAgent) se autentica com o
  // token vat1 do dono, não com a sessão. Só ops status/describe/run (ver agentesFluxos.ts).
  if (req.headers.get(AGENT_TOKEN_HEADER)) return await handleAgentBridge(req);
  // Posts automáticos: o pg_cron chama com x-vertal-social-key (= SOCIAL_POSTS_CRON_KEY); flag desligada = não faz nada.
  if (req.headers.get("x-vertal-social-key")) return await socialPostsTickEdge(req);
  // Posts automáticos · ponte para a Dona Maria (mesmas conexões do Vertal Fluxos; chave de serviço; flag própria).
  if (req.headers.get("x-vertal-social-service")) return await socialPostsServiceEdge(req);
  // GAME_PUBLISH: o executor (GitHub Actions, workflow game-publish.yml da main) se autentica com o token OIDC do GitHub.
  if (req.headers.get("x-vertal-game-runner")) return await gamePublishRunnerEdge(req, { admin: supaAdmin(), json: jsonResponse }); // GAME_PUBLISH
  if (req.headers.get("x-vertal-game-runner-key")) return await gamePublishRunnerEdge(req, { admin: supaAdmin(), json: jsonResponse }); // VIBE_GAME_KIT · GAME_PUBLISH: executor no GitMoon Action (chave x-vertal-game-runner-key)

  const user = await getUser(req.headers.get("Authorization"));
  if (!user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const idempotencyKey = req.headers.get("X-Idempotency-Key") ?? undefined;
  
  try {
    const body = await req.json();
    // Vertal Chat: busca/leitura na web e memória. Grátis (sem créditos), com
    // limite próprio por usuário; fica aqui porque o projeto está no teto de edge functions.
    if (body?.tool === "agent_op") { const youtubeWatched = await youtubeWatchOp(user, body?.op_input ?? {}).catch(() => null); if (youtubeWatched) return jsonResponse(...youtubeWatched); } // YOUTUBE_WATCH: web_read de link do YouTube com a flag ligada → assiste o vídeo; senão null e segue a leitura de sempre
    if (body?.tool === "agent_op") return jsonResponse(...(await handleChatBrainOp(user, body?.op_input ?? {})));
    if (body?.tool === "memory_import") return await memoryImportEdge(user, body?.memory_import ?? {}, { env: Deno.env.toObject(), admin: supaAdmin(), rateLimit: enforceRateLimit, json: jsonResponse, warn: (m) => console.warn(m) }); // MEMORY_IMPORT: tela Configurações → Memória, grátis; fora da allowlist → 404
    if (body?.tool === "notebook_skills") return await notebookSkillsEdge(user, body?.notebook_skills ?? {}, { env: Deno.env.toObject(), admin: supaAdmin(), rateLimit: enforceRateLimit, json: jsonResponse, warn: (m) => console.warn(m) }); // NOTEBOOK_SKILLS: compartilhar/apagar skills anônimas, grátis; fora da allowlist → 404
    if (body?.tool === "chat_files") return jsonResponse(...(await handleChatFilesRequest(user, body?.files ?? {}))); // CHAT_FILES: grátis, limite por usuário; fora da allowlist responde 404
    if (body?.tool === "kyc_access") return jsonResponse(...kycAccessResponse(user?.id, Deno.env.toObject())); // KYC_HANDOFF: só lê a flag; fora da allowlist responde 404
    if (body?.tool === "nav_human_check_access") return jsonResponse(...navHumanCheckAccessResponse(user?.id, Deno.env.toObject())); // NAV_HUMAN_CHECK: só lê a flag; fora da allowlist responde 404
    if (body?.tool === "nav_login_card_access") return jsonResponse(...navLoginCardAccessResponse(user?.id, Deno.env.toObject())); // NAV_LOGIN_CARD: só lê a flag; fora da allowlist responde 404
    // Vertal Fluxos: conectar apps do catálogo por usuário e rodar ações/buscas (chat cobra por ação).
    if (body?.tool === "fluxos_apps") return await handleFluxosApps(user, body?.fluxos ?? {});
    if (body?.tool === "social_posts") return await socialPostsEdge(user, body?.social ?? {}); // SOCIAL_POSTS: fora da flag/allowlist → 404
    if (body?.tool === "marketing_squad") return await marketingSquadEdge(user, body?.squad ?? {}, { // MARKETING_SQUAD: fora da flag/allowlist → 404; 1 crédito por agente, devolvido se falhar
      env: Deno.env.toObject(), json: jsonResponse, rateLimit: enforceRateLimit, // MARKETING_SQUAD
      deduct: (amount, meta, key, chargeAdmins) => deductCredits(user.id, amount, "creative_marketing_squad", meta, user.email, key, { chargeAdmins }), // MARKETING_SQUAD
      model: async (msgs) => (await runGateway({ messages: msgs, kind: "marketing", tier: "flash", json: true, temperature: 0.6, maxTokens: 3500, noCache: true })).content, // MARKETING_SQUAD
      web: (input) => handleChatBrainOp(user, input), // MARKETING_SQUAD
      growthContext: (agentId) => webGrowthSquadContext(user, agentId, { env: Deno.env.toObject(), store: supabaseGrowthStore(supaAdmin()) }), // MARKETING_SQUAD + WEB_GROWTH: espião/tendências/atendimento/analista/publicador recebem o radar e o relatório ("" sem a flag)
      gameAgent: gameAgentAllowed(Deno.env.toObject(), user.id, "squad"), // GAME_AGENTS: Esquadrão pode sugerir anúncio jogável (o chat oferece; nada roda sozinho)
      balance: async (chargeAdmins) => { const a = supaAdmin(); const { data: adm } = await a.rpc("is_admin", { p_user_id: user.id }); if (adm && !chargeAdmins) return null; const { data: sub } = await a.from("subscriptions").select("edits_limit,edits_used").eq("user_id", user.id).eq("is_active", true).maybeSingle(); return sub ? Math.max(0, Number(sub.edits_limit ?? 0) - Number(sub.edits_used ?? 0)) : 0; }, // MARKETING_SQUAD: saldo para o plano avisar antes de rodar (admin sem cobrança = null)
    }, idempotencyKey); // MARKETING_SQUAD
    if (body?.tool === "web_growth") return await webGrowthEdge(user, body?.growth ?? {}, { // WEB_GROWTH: fora da flag/allowlist → 404; radar 2 créditos só com VERTAL_WEB_GROWTH_CHARGE=true (proposta)
      env: Deno.env.toObject(), json: jsonResponse, rateLimit: enforceRateLimit, store: supabaseGrowthStore(supaAdmin()), fetch: (u, init) => fetch(u, { ...init, signal: AbortSignal.timeout(20_000) }), // WEB_GROWTH
      deduct: (amount, meta, key) => deductCredits(user.id, amount, "creative_web_growth", meta, user.email, key), // WEB_GROWTH
      model: async (msgs) => (await runGateway({ messages: msgs, kind: "marketing", tier: "flash", json: true, temperature: 0.6, maxTokens: 2500, noCache: true })).content, // WEB_GROWTH
      web: (input) => handleChatBrainOp(user, input), // WEB_GROWTH: a mesma busca/leitura grátis do chat
      navigatorRead: webGrowthNavigatorRead((k) => Deno.env.get(k)), // WEB_GROWTH: sem NAVIGATOR_INTERNAL_TOKEN = sem Navigator (cai para a busca pública)
      socialPublish: async (args) => { const r = await socialPostsEdge(user, args); return { status: r.status, body: await r.json().catch(() => ({})) }; }, // WEB_GROWTH: post novo sai pela ferramenta social de sempre (approved:true só depois do cartão)
    }, idempotencyKey); // WEB_GROWTH
    if (body?.tool === "app_qa") { const [st, out] = await appQaRequest(user, body?.app ?? {}); return jsonResponse(st, out); } // VIBE_GAME_KIT fase 7: QA visual de apps (cota app_qa_vision, interruptor VERTAL_VGK_KILL app_qa)
    if (body?.tool === "game_qa") { const [st, out] = await gameQaRequest(user, body?.game ?? {}); return jsonResponse(st, out); } // VIBE_GAME_KIT v3.6 Auto-QA (cota diária, interruptor VERTAL_VGK_KILL qa)
    if (body?.tool === "chain_studio") return await chainStudioEdge(user, body?.chain ?? {}, { env: Deno.env.toObject(), json: jsonResponse, rateLimit: enforceRateLimit }); // CHAIN_STUDIO: fora da flag/allowlist → 404; só valida/planeja, não grava nem cobra
    if (body?.tool === "gamekit") return await gameAgentEdge(user, body?.gamekit ?? {}, { // GAME_AGENTS: fora da flag/allowlist → 404; nenhum preço novo (Vibe Code de sempre + cotas do Game Kit)
      env: Deno.env.toObject(), admin: supaAdmin(), json: jsonResponse, rateLimit: enforceRateLimit, // GAME_AGENTS
      vibe: (vb) => fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/vibe-code-agent`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: req.headers.get("Authorization") ?? "", apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "" }, body: JSON.stringify(vb) }), // GAME_AGENTS: com o JWT do próprio usuário (créditos de sempre)
      gameQa: (raw) => gameQaRequest(user, raw), // GAME_AGENTS
      publish: (raw) => gamePublishEdge(user, raw, { env: Deno.env.toObject(), admin: supaAdmin(), rateLimit: enforceRateLimit, json: jsonResponse }), // GAME_AGENTS
      loucaAllowed: (id) => isLoucaVibeEnabled(expandLoucaEnv(Deno.env.toObject()), id), // GAME_AGENTS: LOUCA só na allowlist dela
    }); // GAME_AGENTS
    if (body?.tool === "game_publish") return await gamePublishEdge(user, body?.game ?? {}, { env: Deno.env.toObject(), admin: supaAdmin(), rateLimit: enforceRateLimit, json: jsonResponse }); // GAME_PUBLISH: fora da flag/allowlist → 404
    if (body?.tool === "cameras") return await camerasEdge(user, body?.cameras ?? {}, { env: Deno.env.toObject(), admin: supaAdmin(), rateLimit: enforceRateLimit, json: jsonResponse }); // VERTAL_CAMERAS: fora da flag/allowlist → 404
    if (body?.tool === "dns") return await dnsToolsEdge(user, body?.dns ?? {}, { env: Deno.env.toObject(), admin: supaAdmin(), rateLimit: enforceRateLimit, json: jsonResponse }); // DNS_TOOLS: fora da flag/allowlist → 404
    if (body?.tool === "domain_buy") domainBuyRememberCountry(user.id, domainBuyCountryFromHeaders(req.headers)); // DOMAIN_BUY: moeda do cartão do pedido quando o cf-ipcountry não vem (só guarda o país; flag off → nada usa)
    if (body?.tool === "domain_buy") domainBuyRememberTimeZone(user.id, body?.domain_buy?.timeZone); // DOMAIN_BUY: fuso do navegador mandado pelo cartão (o corpo também leva; só guarda)
    if (body?.tool === "domain_buy") return await domainBuyEdge(user, body?.domain_buy ?? {}, { env: Deno.env.toObject(), admin: supaAdmin(), rateLimit: enforceRateLimit, json: jsonResponse, requestCountry: req.headers.get("cf-ipcountry") }); // DOMAIN_BUY: cartão do pedido; fora da flag/allowlist → 404 (grátis, cobra só o domínio depois do "Aprovar")
    if (body?.tool === "agent_pay") return await agentPayEdge(user, body?.agent_pay ?? {}, { env: Deno.env.toObject(), admin: supaAdmin(), rateLimit: enforceRateLimit, json: jsonResponse, requestCountry: req.headers.get("cf-ipcountry") }); // AGENT_PAY: cartão do pedido; fora da flag/allowlist → 404 (cobra só no toque em "Pagar")
    const parsed = InputSchema.safeParse(body);
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: "invalid_input", details: parsed.error.flatten() }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { tool, messages, prompt, model, temperature, max_tokens, metadata, office, notebook, agent, api, automatisch, huginn } = parsed.data;
    
    // Determine cost
    let cost = COSTS[tool] ?? 1;
    if (tool === "chat" && model?.includes("sonnet")) {
      cost = COSTS.chat_premium;
    }
    // Modo de conversa: 5 grátis por dia (UTC), a partir da sexta 1 crédito.
    if (tool === "chat_json" || tool === "agent_chat") {
      cost = await chatJsonCost(user.id);
    }
    // Vertal Notebook: preço pela ação, pelo tamanho do podcast e pelo volume de contexto.
    let notebookReq: NotebookAiRequest | null = null;
    if (tool === "notebook_ai") {
      const nb = NotebookAiInput.safeParse(notebook ?? {});
      if (!nb.success) return jsonResponse(400, { error: "invalid_input" });
      notebookReq = nb.data as NotebookAiRequest;
      cost = notebookAiCost(notebookReq);
    }

    // Deduct credits
    const ded = await deductCredits(user.id, cost, `creative_${tool}`, metadata ?? {}, user.email, idempotencyKey);
    if (!ded.ok) {
      return new Response(JSON.stringify({ error: ded.error }), {
        status: (ded as any).status ?? 402, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // PERSONA_V21: com a v2 ligada para a conta, nenhuma rota devolve provider/model/engine do motor.
    const whiteLabel = personaV2Allowed(loadPersonaV2Config(Deno.env.toObject()), user.id);
    // Route based on tool
    if (tool === "chat") {
      return await handleChat(user.id, messages ?? [], model, temperature, max_tokens, cost, whiteLabel);
    } else if (tool === "image") {
      return await handleImage(user.id, prompt ?? "", metadata, cost, whiteLabel);
    } else if (tool === "office_ai") {
      return await handleOfficeAi(office ?? {}, cost, whiteLabel);
    } else if (tool === "office_email") {
      return await handleOfficeEmail(user, office ?? {});
    } else if (tool === "notebook_ai") {
      return await handleNotebookAi(notebookReq!, cost, whiteLabel);
    } else if (tool === "chat_json") {
      return await handleChatJson(user, messages ?? [], temperature, max_tokens, cost === 0, whiteLabel);
    } else if (tool === "agent_chat") {
      domainBuyRememberCountry(user.id, req.headers.get("cf-ipcountry")); // DOMAIN_BUY: país do pedido (cf-ipcountry) para a moeda da oferta no chat (só guarda; flag off → nada usa)
      domainBuyRememberCountry(user.id, domainBuyCountryFromHeaders(req.headers)); // DOMAIN_BUY: idem pelos outros cabeçalhos/Accept-Language (só guarda; flag off → nada usa)
      domainBuyRememberTimeZone(user.id, (agent as { context?: { timezone?: unknown } } | undefined)?.context?.timezone); // DOMAIN_BUY: fuso do navegador (context.timezone) → país da moeda da oferta no chat, depois da geolocalização (só guarda; flag off → nada usa)
      return await handleAgentChat(user, messages ?? [], agent ?? {}, cost);
    } else if (tool === "api_request") {
      return await handleApiRequest(user, api ?? {});
    } else if (tool === "automatisch") {
      return await handleAutomatisch(user, automatisch ?? {});
    } else if (tool === "huginn") {
      return await handleHuginn(user, huginn ?? {});
    }

    return new Response(JSON.stringify({ error: "tool_not_implemented_in_router" }), {
      status: 501, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (e) {
    console.error("[creative-router] error:", e);
    return new Response(JSON.stringify({ error: sanitizeError(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));

async function handleChat(userId: string, messages: any[], requestedModel?: string, temperature?: number, max_tokens?: number, cost?: number, whiteLabel = false) {
  // Every chat model in the Creative panel goes through OpenRouter.
  const OPENROUTER_KEY = Deno.env.get("OPENROUTER_API_KEY");
  if (!OPENROUTER_KEY) {
    return new Response(JSON.stringify({ error: "OPENROUTER_API_KEY not configured" }), {
      status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const model = requestedModel ?? "meta-llama/llama-3.1-70b-instruct";
  const sys = {
    role: "system",
    content: "Você é o assistente KUBO Vibe. Seja direto, técnico e profissional. Idioma: Português Brasileiro.",
  };

  const resp = await fetchWithRetry("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${OPENROUTER_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://vertal.dev",
      "X-Title": "KUBO Vibe",
    },
    body: JSON.stringify({
      model,
      messages: [sys, ...messages],
      temperature: temperature ?? 0.7,
      max_tokens: max_tokens ?? 1500, // Hard limit from prompt
      stream: true,
    }),
  });

  if (resp.ok && resp.body) {
    recordAsset(userId, {
      tool: "chat",
      prompt: messages[messages.length - 1]?.content?.slice(0, 1000),
      credits_spent: cost ?? 1,
      metadata: { engine: "openrouter", model },
    }).catch(console.error);

    // PERSONA_V21: marca branca no stream (sem "model"/"provider" nos eventos e sem o cabeçalho X-Engine).
    if (whiteLabel) {
      const dec = new TextDecoder();
      const enc = new TextEncoder();
      let buf = "";
      const clean = resp.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          buf += dec.decode(chunk, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          if (lines.length) controller.enqueue(enc.encode(lines.map(stripEngineFromSseLine).join("\n") + "\n"));
        },
        flush(controller) {
          if (buf) controller.enqueue(enc.encode(stripEngineFromSseLine(buf)));
        },
      }));
      return new Response(clean, { headers: { ...corsHeaders, "Content-Type": "text/event-stream" } });
    }
    return new Response(resp.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream", "X-Engine": "openrouter" },
    });
  }

  console.error("[creative-router] OpenRouter failed:", resp.status, await resp.text().catch(() => ""));
  return new Response(JSON.stringify({ error: `openrouter_http_${resp.status}` }), {
    status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/**
 * Gera a imagem de verdade no servidor (Nano Banana via OpenRouter) e só responde
 * ok quando há imagem. Antes, o caminho padrão só montava uma URL da Pollinations
 * anônima: o modelo dela não entende português (o "sapo de língua vermelha" virava
 * uma mulher), o limite de 1 imagem/45 s por IP quebrava a imagem e o crédito era
 * cobrado mesmo assim. Falha → 502/503 e o withRefundOnFailure devolve o crédito.
 */
async function handleImage(userId: string, prompt: string, metadata?: any, cost?: number, whiteLabel = false) {
  // Painel Criativo · Imagem: GPU própria (FLUX) primeiro, Nano Banana via OpenRouter de reserva (como o
  // Vertal Imagem). O Vertal Chat continua no caminho de antes.
  if (metadata?.source === "creative_panel") return await handlePanelImage(userId, prompt, cost, whiteLabel);
  if (mediaV2Allowed(Deno.env.toObject(), userId)) return await handleImageV2(userId, prompt, metadata, cost, whiteLabel); // MEDIA_V2
  const gen = await generateChatImage({ prompt, apiKey: Deno.env.get("OPENROUTER_API_KEY") });
  if (!gen.ok) {
    console.warn("[creative-router] image failed:", { error: gen.error, detail: gen.detail, attempts: gen.attempts });
    return jsonResponse(gen.error === "image_provider_unavailable" ? 503 : 502, { error: gen.error });
  }

  // Guarda no bucket público `uploads`: a conversa salva uma URL curta e durável
  // (e o Vibe Code recebe um link, não um data URL de megabytes).
  const imageUrl = (await rehostChatImage(gen.url, userId)) ?? gen.url;
  const source = typeof metadata?.source === "string" ? metadata.source.slice(0, 40) : undefined;

  // "nano_banana" é o valor aceito por creative_assets_tool_check ("image" era recusado).
  await recordAsset(userId, {
    tool: "nano_banana",
    prompt: prompt.slice(0, 1000),
    output_url: imageUrl.startsWith("data:") ? undefined : imageUrl,
    credits_spent: cost ?? 1,
    metadata: { engine: "openrouter", model: gen.model, attempts: gen.attempts, ...(source ? { source } : {}) },
  }).catch(console.error);

  return jsonResponse(200, stripEngineMeta({ ok: true, image_url: imageUrl, engine: "openrouter", model: gen.model }, whiteLabel)); // PERSONA_V21
}

/** Imagem do Painel Criativo: FLUX próprio → Nano Banana (OpenRouter), hospedada em public-assets/<user>/chat/. */
async function handlePanelImage(userId: string, prompt: string, cost?: number, whiteLabel = false) {
  const { image, fails } = await generateCreativeImage(prompt, Deno.env.toObject(), { shape: "square" });
  if (!image) {
    console.warn("[creative-router] panel image failed:", fails.join(", "));
    return jsonResponse(fails.every((f) => /not_configured|no_key/.test(f)) ? 503 : 502, { error: "image_generation_failed" });
  }
  const imageUrl = (await rehostChatImage(image.url, userId)) ?? image.url;
  const engine = image.provider === "own" ? "vertal" : image.provider;
  await recordAsset(userId, {
    tool: "nano_banana",
    prompt: prompt.slice(0, 1000),
    output_url: imageUrl.startsWith("data:") ? undefined : imageUrl,
    credits_spent: cost ?? 1,
    metadata: { engine, model: image.model, ms: image.ms, source: "creative_panel" },
  }).catch(console.error);
  return jsonResponse(200, stripEngineMeta({ ok: true, image_url: imageUrl, engine, model: image.model }, whiteLabel));
}

/** Sobe a imagem gerada para `uploads/<user>/chat/`. Devolve a URL pública ou null. */
async function rehostChatImage(url: string, userId: string): Promise<string | null> {
  try {
    let file = decodeImageDataUrl(url);
    if (!file) {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      const type = r.headers.get("content-type") ?? "";
      if (!r.ok || !type.startsWith("image/")) return null;
      const ext = type.includes("jpeg") ? "jpg" : type.includes("webp") ? "webp" : "png";
      file = { type, ext, bytes: new Uint8Array(await r.arrayBuffer()) };
    }
    const path = `${userId}/chat/${crypto.randomUUID()}.${file.ext}`;
    const storage = supaAdmin().storage.from("public-assets"); // UPLOADS_PRIVATE: generated chat images are public media (bucket public-assets)
    const { error } = await storage.upload(path, file.bytes, { contentType: file.type, upsert: false });
    if (error) {
      console.warn("[creative-router] image rehost failed:", error.message);
      return null;
    }
    return storage.getPublicUrl(path).data.publicUrl;
  } catch (e) {
    console.warn("[creative-router] image rehost error:", sanitizeError(e));
    return null;
  }
}

async function fetchWithRetry(url: string, options: RequestInit, maxRetries = 3) {
  let attempt = 0;
  while (attempt < maxRetries) {
    const resp = await fetch(url, options);
    if (resp.status !== 429) return resp;
    
    // Concurrency limit reached - wait a bit and retry
    attempt++;
    const wait = Math.pow(2, attempt) * 1000;
    console.warn(`[creative-router] 429 received, retrying in ${wait}ms...`);
    await new Promise(resolve => setTimeout(resolve, wait));
  }
  return await fetch(url, options);
}

// ─── Vertal Office ───────────────────────────────────────────────────────

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const OfficeAiInput = z.object({
  action: z.enum(["sheet", "doc", "email", "slides"]),
  prompt: z.string().trim().min(3).max(2000),
  source: z.string().max(60_000).optional(),
});

/** Gera planilha, documento ou assunto+texto de e-mail. Cobrança já feita antes do despacho. */
async function handleOfficeAi(raw: unknown, cost: number, whiteLabel = false): Promise<Response> {
  const parsed = OfficeAiInput.safeParse(raw);
  if (!parsed.success) return jsonResponse(400, { error: "invalid_input" });
  const { action, prompt, source } = parsed.data;
  try {
    const gw = await runGateway({
      messages: buildOfficeMessages(action, prompt, clipSource(source ?? "")),
      kind: "docs",
      tier: "flash",
      json: true,
      temperature: 0.2,
      maxTokens: 4000,
    });
    const output = parseOfficeOutput(action, gw.content);
    return jsonResponse(200, stripEngineMeta({
      action, output, provider: gw.provider, model: gw.model, creditsCharged: cost,
    }, whiteLabel)); // PERSONA_V21
  } catch (err) {
    if (err instanceof OfficeAiOutputError) return jsonResponse(502, { error: "invalid_model_output" });
    if (err instanceof GatewayError) return jsonResponse(503, { error: "ai_unavailable" });
    throw err;
  }
}

const L = NOTEBOOK_LIMITS;
const NotebookContextItem = z.object({
  id: z.string().regex(/^(source|note):[A-Za-z0-9_-]{1,64}$/),
  title: z.string().max(L.maxItemTitleChars * 2),
  content: z.string().max(L.contextMaxChars * 2),
});
const NotebookAiInput = z.object({
  action: z.enum(["chat", "transform", "guide", "study", "podcast"]),
  notebook: z.object({ name: z.string().max(200), description: z.string().max(2_000).optional() }).optional(),
  context: z.array(NotebookContextItem).max(L.maxContextItems),
  language: z.string().max(60).optional(),
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(L.maxMessageChars * 2),
  })).max(60).optional(),
  transformation: z.object({ title: z.string().max(200), prompt: z.string().min(3).max(L.maxPromptChars) }).optional(),
  study: z.enum(["flashcards", "quiz", "mindmap", "timeline"]).optional(),
  podcast: z.object({
    briefing: z.string().max(L.maxPromptChars).optional(),
    speakers: z.array(z.object({
      name: z.string().min(1).max(60),
      backstory: z.string().max(600).optional(),
      personality: z.string().max(400).optional(),
    })).min(1).max(L.maxSpeakers),
    length: z.enum(["short", "medium", "long"]).optional(),
  }).optional(),
}).refine((v) => JSON.stringify(v.context).length <= L.contextMaxChars * 3, { message: "context_too_large" });

/** Vertal Notebook: chat com fontes, transformações, guia, estudo e podcast. Cobrança já feita antes do despacho. */
async function handleNotebookAi(req: NotebookAiRequest, cost: number, whiteLabel = false): Promise<Response> {
  try {
    const params = gatewayParams(req);
    const gw = await runGateway({
      messages: buildNotebookMessages(req),
      kind: params.kind,
      tier: "flash",
      json: params.json,
      temperature: params.temperature,
      maxTokens: params.maxTokens,
      contextChars: NOTEBOOK_GATEWAY_CONTEXT_CHARS,
    });
    const output = parseNotebookOutput(req, gw.content);
    return jsonResponse(200, stripEngineMeta({
      action: req.action, output, provider: gw.provider, model: gw.model, creditsCharged: cost,
    }, whiteLabel)); // PERSONA_V21
  } catch (err) {
    if (err instanceof NotebookAiOutputError) return jsonResponse(502, { error: "invalid_model_output" });
    if (err instanceof GatewayError) return jsonResponse(503, { error: "ai_unavailable" });
    throw err;
  }
}

const OfficeEmailInput = z.object({
  accountId: z.string().uuid(),
  to: z.string().email().max(254),
  subject: z.string().trim().min(1).max(200),
  body: z.string().min(1).max(50_000),
  attachment: z.object({
    filename: z.string().min(1).max(200),
    contentBase64: z.string().min(1).max(Math.ceil((ATTACHMENT_MAX_BYTES * 4) / 3) + 4),
  }).optional(),
  // Confirmação explícita do usuário: sem ela o envio não acontece.
  confirmed: z.literal(true),
});

/** Envia pela conta Gmail do próprio usuário. Sem cobrança em créditos, com limite de requisições. */
async function handleOfficeEmail(user: { id: string; email?: string | null }, raw: unknown): Promise<Response> {
  const limit = await enforceRateLimit(user.id, "office_email", { max: 20, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return jsonResponse(429, { error: limit.error });

  const parsed = OfficeEmailInput.safeParse(raw);
  if (!parsed.success) return jsonResponse(400, { error: "invalid_input" });
  const { accountId, to, subject, body, attachment } = parsed.data;

  try {
    let safeAttachment: { filename: string; contentBase64: string } | undefined;
    if (attachment) {
      const { filename } = sanitizeAttachmentName(attachment.filename);
      if (base64DecodedSize(attachment.contentBase64) > ATTACHMENT_MAX_BYTES) {
        return jsonResponse(413, { error: "attachment_too_large" });
      }
      safeAttachment = { filename, contentBase64: attachment.contentBase64 };
    }

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const acct = await loadAccount(admin, user.id, accountId);
    const token = await getFreshAccessToken(admin, acct);

    const mime = buildRawEmail({ to, subject, body, attachment: safeAttachment });
    const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: toGmailRaw(mime) }),
    });
    const sent = await res.json();
    if (!res.ok) return jsonResponse(502, { error: "gmail_send_failed" });

    await admin.from("connector_activity_logs").insert({
      user_id: user.id,
      connector_slug: "gmail",
      event_type: "gmail_sent",
      message: `Email com anexo enviado para ${to}`,
      status: "success",
      metadata: {
        to,
        subject,
        attachment: safeAttachment?.filename ?? null,
        accountEmail: (acct as { email: string }).email,
        messageId: sent.id,
      },
    });

    return jsonResponse(200, { success: true, id: sent.id });
  } catch (e) {
    if (e instanceof OfficeEmailError) return jsonResponse(400, { error: e.message });
    throw e;
  }
}

// ─── Modo de conversa (resposta JSON, sem streaming) ─────────────────────

// openai/gpt-3.5-turbo saiu da OpenRouter (404 em todo pedido, 2026-12-08); gpt-4o-mini é o substituto mais barato.
const CHAT_JSON_MODEL = "openai/gpt-4o-mini";
const CHAT_FREE_PER_DAY = 5;
const CHAT_JSON_MAX_MESSAGES = 40;
const CHAT_JSON_MAX_CHARS = 8_000;
// Vertal Chat: o navegador manda a conversa inteira; acima disto o resumo rolante cobre o começo.
const CHAT_BRAIN_MAX_MESSAGES = 400;

/** Conversa com a OpenRouter a partir do servidor: a chave fica no segredo do Supabase, nunca no navegador. */
/** Conta a conversa no dia e devolve o custo: 0 (grátis) até o limite diário, depois 1 crédito. */
async function chatJsonCost(userId: string): Promise<number> {
  const { data, error } = await supaAdmin().rpc("increment_creative_chat_usage", { p_user_id: userId });
  if (error || typeof data !== "number") throw new Error("chat_quota_unavailable");
  return data <= CHAT_FREE_PER_DAY ? 0 : 1;
}

async function releaseChatSlot(userId: string): Promise<void> {
  const { error } = await supaAdmin().rpc("release_creative_chat_usage", { p_user_id: userId });
  if (error) console.error("[creative-router] release_creative_chat_usage failed:", error);
}

async function handleChatJson(
  user: { id: string; email?: string | null },
  messages: Array<{ role: string; content: string }>,
  temperature?: number,
  max_tokens?: number,
  freeSlot = false,
  whiteLabel = false,
): Promise<Response> {
  const limit = await enforceRateLimit(user.id, "chat_json", { max: 30, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) {
    if (freeSlot) await releaseChatSlot(user.id);
    return jsonResponse(429, { error: limit.error });
  }

  const trimmed = messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .slice(-CHAT_JSON_MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, CHAT_JSON_MAX_CHARS) }));
  if (trimmed.length === 0 || trimmed[trimmed.length - 1].role !== "user") {
    if (freeSlot) await releaseChatSlot(user.id);
    return jsonResponse(400, { error: "invalid_messages" });
  }

  const key = Deno.env.get("OPENROUTER_API_KEY");
  if (!key) {
    if (freeSlot) await releaseChatSlot(user.id);
    return jsonResponse(503, { error: "openrouter_not_configured" });
  }

  const resp = await fetchWithRetry("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${key}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://vertal.dev",
      "X-Title": "Vertal Creative Panel",
    },
    body: JSON.stringify({
      model: CHAT_JSON_MODEL,
      messages: trimmed,
      temperature: Math.min(Math.max(temperature ?? 0.7, 0), 1.5),
      max_tokens: Math.min(max_tokens ?? 1000, 2000),
    }),
  });

  if (!resp.ok) {
    console.error("[creative-router] chat_json OpenRouter failed:", resp.status);
    if (freeSlot) await releaseChatSlot(user.id);
    return jsonResponse(502, { error: `openrouter_http_${resp.status}` });
  }
  const data = await resp.json();
  return jsonResponse(200, stripEngineMeta(data, whiteLabel)); // PERSONA_V21
}


// ─── Vertal Chat: agente que usa as ferramentas do painel ────────────────

const AgentInput = z.object({
  tool_results: z.array(z.object({
    tool: z.string().max(40),
    ok: z.boolean(),
    summary: z.string().max(AGENT_LIMITS.maxToolResultChars * 2),
  })).max(ORCHESTRATOR_LIMITS.maxToolResults).optional(),
  // Fuso do aparelho e conexões que o cliente adicionou no chat (validadas em parseConnections).
  context: z.object({
    timezone: z.string().max(64).optional(),
    connections: z.array(z.record(z.any())).max(20).optional(),
    // Conversa atual (resumo rolante e memória); a posse é conferida no servidor.
    conversation_id: z.string().uuid().optional(),
    // Dona Maria Pix (subpágina do Painel Criativo): persona, conector escolhido e loja. Nunca chaves.
    persona: z.literal(DONA_MARIA_PERSONA).optional(),
    payment_provider: z.enum(DONA_MARIA_PAYMENT_PROVIDERS).optional(),
    store_id: z.string().uuid().optional(),
    notebook_skills: z.array(z.record(z.any())).max(5).optional(), // NOTEBOOK_SKILLS: skills do Notebook do próprio usuário (DADOS; limpas de novo no servidor)
  }).optional(),
  // Última rodada de ferramentas do turno: o modelo tem de responder, sem novas ações.
  final: z.boolean().optional(),
  // Modo plano em execução (validado em parsePlanState).
  plan: z.record(z.any()).optional(),
  // Quem chamou: ausente/"vertal_chat" = o próprio chat; "vibe_code" = pergunta delegada
  // pelo Vibe Code (só leitura/pesquisa/imagem, sem vibe_code: profundidade 1).
  origin: z.string().max(20).optional(),
  auto_continue: z.boolean().optional(), // AUTO_CONTINUE: o cliente sabe abrir um novo ciclo de ferramentas sozinho
  long_run: z.boolean().optional(), // LONG_RUN: o cliente sabe tocar tarefa longa (até VERTAL_AGENT_MAX_STEPS passos) com detecção de laço
});

/** Data e hora no fuso do usuário, por extenso. Fuso inválido cai para UTC. */
function localNow(timezone?: string): { text: string; timezone: string } {
  const format = (tz: string) =>
    new Intl.DateTimeFormat("pt-BR", { timeZone: tz, dateStyle: "full", timeStyle: "short" }).format(new Date());
  try {
    if (timezone) return { text: format(timezone), timezone };
  } catch {
    // fuso desconhecido
  }
  return { text: format("UTC"), timezone: "UTC" };
}

/**
 * Uma rodada do agente: devolve a resposta e as ações que o navegador vai executar.
 * As ações rodam pelas funções de cada ferramenta, com a cobrança e os limites delas.
 * O "cérebro" (memória, resumo rolante, plano e revisão) fica em _shared/chatBrain.ts.
 */
async function handleAgentChat(
  user: { id: string; email?: string | null },
  messages: Array<{ role: string; content: string }>,
  rawAgent: unknown,
  cost: number,
): Promise<Response> {
  const freeSlot = cost === 0;
  const fail = async (status: number, error: string) => {
    if (freeSlot) await releaseChatSlot(user.id);
    return jsonResponse(status, { error });
  };

  const limit = await enforceRateLimit(user.id, "agent_chat", { max: 30, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return fail(429, limit.error);

  const agent = AgentInput.safeParse(rawAgent);
  if (!agent.success) return fail(400, "invalid_input");
  const origin = parseChatOrigin(agent.data.origin);
  if (!origin) return fail(400, "invalid_origin");
  const delegated = origin === "vibe_code";
  const ebookPagesOn = !delegated && await ebookPagesFlagEnv().then((env) => ebookPagesAllowed(ebookPagesConfig(env), user.id)).catch(() => false); // EBOOK_PAGES: desligada → false e nada muda
  const autoContinueCfg = loadAutoContinueConfig(Deno.env.toObject()); // AUTO_CONTINUE
  const autoContinueOn = !delegated && autoContinueAllowed(autoContinueCfg, user.id); // AUTO_CONTINUE (fora da allowlist nada muda)
  const personaV2On = !delegated && personaV2Allowed(loadPersonaV2Config(Deno.env.toObject()), user.id); // PERSONA_V2 (fora da allowlist nada muda)
  const personaV3On = personaV2On && personaV3Allowed(loadPersonaV3Config(Deno.env.toObject()), user.id); // PERSONA_V3 (fora da allowlist nada muda)
  // Roteamento estrito link → Navigator × cartão de domínio (só nas flags já ligadas só para o Laércio; fora = igual).
  const strictRouting = personaV3On || kycAllowed(loadKycConfig(Deno.env.toObject()), user.id);
  if (delegatedResultsViolateDepth(agent.data.tool_results ?? [], origin) || (delegated && agent.data.plan)) {
    return fail(400, "delegation_depth_exceeded");
  }

  // Conversa inteira (até CHAT_BRAIN_MAX_MESSAGES); a janela enviada ao modelo sai do resumo rolante.
  const filtered = messages.filter((m) => m.role === "user" || m.role === "assistant");
  const all = filtered
    .slice(-CHAT_BRAIN_MAX_MESSAGES)
    .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, CHAT_JSON_MAX_CHARS) }));
  const results = agent.data.tool_results ?? [];
  if (all.length === 0 || (results.length === 0 && all[all.length - 1].role !== "user")) {
    return fail(400, "invalid_messages");
  }
  const domainBuyChat = !delegated && results.length === 0 && agent.data.context?.persona !== DONA_MARIA_PERSONA ? await domainBuyChatTurn({ env: Deno.env.toObject(), admin: supaAdmin(), userId: user.id, messages: all, strictRouting }).catch(() => null) : null; // DOMAIN_BUY: pedido de compra de domínio responde sem modelo (flag off → null, nada muda)
  if (domainBuyChat) return jsonResponse(200, { reply: domainBuyChat.reply, actions: domainBuyChat.actions, creditsCharged: cost }); // DOMAIN_BUY: oferta + cartão "compro pra você" (só cobra no "Aprovar")
  const agentPayChat = !delegated && results.length === 0 && agent.data.context?.persona !== DONA_MARIA_PERSONA ? await agentPayChatTurn({ env: Deno.env.toObject(), userId: user.id, messages: all }).catch(() => null) : null; // AGENT_PAY: pedido de compra numa loja ligada responde sem modelo (flag off → null, nada muda)
  if (agentPayChat) return jsonResponse(200, { reply: agentPayChat.reply, actions: agentPayChat.actions, creditsCharged: cost }); // AGENT_PAY: abre o cartão do pedido (só cobra no toque em "Pagar")
  // PROJECT_RECALL: projetos do usuário (nome aproximado, código salvo, GitMoon, histórico) entre conversas.
  // Só para a allowlist (VERTAL_CHAT_PROJECT_RECALL_*); fora dela nada muda.
  const recallOn = !delegated && agent.data.context?.persona !== DONA_MARIA_PERSONA &&
    projectRecallAllowed(loadProjectRecallConfig(Deno.env.toObject()), user.id);
  const projectRecall = recallOn
    ? await loadProjectRecall({
      admin: supaAdmin(),
      userId: user.id,
      userTexts: all.filter((m) => m.role === "user").map((m) => m.content),
      conversationId: agent.data.context?.conversation_id ?? null,
    }).catch((e) => {
      console.warn("[creative-router] project recall falhou:", sanitizeError(e));
      return null;
    })
    : null;
  if (projectRecall) console.log(`[creative-router] project recall: ${projectRecall.reason} ${projectRecall.projectId ?? "-"}`);
  // PERSONA_V21 (latência): mensagem trivial (oi, fato simples) vai com prompt curto e sem as consultas de
  // ferramentas/conectores. Só com a v2 ligada para a conta; fora dela nada muda.
  // KYC_HANDOFF: com a flag ligada para este usuário, pedido de documento/selfie num site vai pelo Navigator + "Continuar no celular" (nunca recusa). Flag desligada = igual.
  const kycChatOn = !delegated && kycAllowed(loadKycConfig(Deno.env.toObject()), user.id) && all.filter((m) => m.role === "user").slice(-4).some((m) => wantsKycHelp(m.content));
  const trivialV21 = !kycChatOn && !projectRecall && personaV2On && agent.data.context?.persona !== DONA_MARIA_PERSONA && isTrivialChat({
    lastUserText: [...all].reverse().find((m) => m.role === "user")?.content ?? "",
    firstRound: results.length === 0,
    hasPlan: !!agent.data.plan,
    delegated,
    previous: all.slice(0, -1).slice(-4), // "sim"/"ok"/"splittpecas" no meio de um pedido não é trivial (fix 2026-12-07)
  }) && !wantsVertalAiApp([[...all].reverse().find((m) => m.role === "user")?.content ?? ""]).on; // VERTAL_AI_CHATBOT (07/12): "chatbot com IA para pizzaria" ia pelo prompt curto, sem o cartão Ativar Vertal AI

  // Só os NOMES dos segredos vão para o modelo; os valores ficam no cofre.
  let secretNames: string[] = [];
  try {
    if (!trivialV21) secretNames = (await listVisibleSecrets(supaAdmin(), user.id)).map((s) => s.env_key); // PERSONA_V21: trivial não lista o Cofre
  } catch (e) {
    console.error("[creative-router] agent_chat secrets list failed:", sanitizeError(e));
  }

  // Memória, recordação entre conversas, resumo rolante e plano. Falhas aqui não derrubam a conversa.
  const brain = await loadChatBrain({
    userId: user.id,
    conversationId: agent.data.context?.conversation_id,
    messages: all,
    offset: filtered.length - all.length,
    maxMessages: CHAT_JSON_MAX_MESSAGES,
    firstRound: results.length === 0,
    plan: agent.data.plan,
  });

  if (autoContinueOn) brain.window = cleanHistoryForModel(brain.window); // AUTO_CONTINUE: "diga continue"/artefato falso viram nota; "continue" aponta o pedido pendente
  const now = localNow(agent.data.context?.timezone);
  // Ferramenta de formulários só quando a conversa fala disso (e nunca em pedido delegado pelo Vibe Code).
  const browserFormOn = !delegated && wantsBrowserForm([...all.slice(-8), ...results.slice(-6)]);
  // E-mail do próprio usuário: conector do Gmail (ler, resumir, perguntar, enviar só com aprovação).
  // O navegador só entra se o usuário insistir nele (fix 22/11: abria a página de marketing do Gmail).
  const mailRoute = delegated ? null : emailRoute(all.filter((m) => m.role === "user").map((m) => m.content));
  // Vertal Navigator: idem, só quando a conversa pede para operar um site (e não é pedido de e-mail pelo conector).
  const navigatorOn = !delegated && mailRoute !== "gmail" && (wantsNavigator([...all.slice(-8), ...results.slice(-6)]) || kycChatOn);
  // Fase 3: GitHub (Vibe Code) e YouTube só entram no prompt quando a conversa pede.
  const githubOn = !delegated && wantsGithub([...all.slice(-8), ...results.slice(-6)]);
  // Vertal Chat → GitMoon (fix 2026-12-07): ação de espelhar repo do GitHub no GitMoon só para a lista 'gitmoon_connector'.
  const gitmoonMirrorOn = githubOn && user.email ? await supaAdmin().rpc("vertal_config_allows", { p_key: "gitmoon_connector", p_email: user.email }).then((r: { data: unknown }) => r.data === true, () => false) : false;
  const mediaOn = wantsMedia([...all.slice(-6), ...results.slice(-4)]);
  const automatischOn = !delegated && wantsAutomatisch([...all.slice(-8), ...results.slice(-6)]);
  const huginnOn = !delegated && wantsHuginn([...all.slice(-8), ...results.slice(-6)]);
  const dnsAllowed = !delegated && dnsToolsAllowed(loadDnsToolsConfig(Deno.env.toObject(), "chat"), user.id); // DNS_TOOLS
  const camerasOk = !delegated && camerasAllowedFor(Deno.env.toObject(), user.id); // VERTAL_CAMERAS (fora da allowlist nada muda)
  const gamePublishOn = !delegated && wantsGamePublish(all.filter((m) => m.role === "user").map((m) => m.content).slice(-6)) && await gamePublishAllowedFor(Deno.env.toObject(), supaAdmin(), user.id).catch(() => false); // GAME_PUBLISH: só a conversa que fala de publicar jogo E conta liberada; senão o prompt é o mesmo
  const gameKitOn = !delegated && gameKitAllowed(gameKitConfig(Deno.env.toObject()), user.id) && wantsGameKitChat(all.filter((m) => m.role === "user").map((m) => String(m.content))); // VIBE_GAME_KIT: senão o prompt é o mesmo
  const gameAgentOk = !delegated && gameAgentAllowed(Deno.env.toObject(), user.id, "chat"); // GAME_AGENTS: flag VERTAL_GAME_AGENT_* (exige o Game Kit) e interruptor agent/agent_chat
  const gameAgentOn = gameAgentOk && (gameKitOn || wantsGameAgent([...all.filter((m) => m.role === "user").map((m) => String(m.content)).slice(-6), ...results.slice(-4)])); // GAME_AGENTS: senão o prompt é o mesmo
  const chainStudioOk = !delegated && chainStudioAllowed(chainStudioConfig(Deno.env.toObject()), user.id); // CHAIN_STUDIO
  const chainStudioOn = chainStudioOk && wantsChainStudioChat(all.filter((m) => m.role === "user").map((m) => String(m.content))); // CHAIN_STUDIO: senão o prompt é o mesmo
  const provisioningOk = !delegated && PROVISIONING.provisioningAllowed(PROVISIONING.provisioningConfig(Deno.env.toObject()), user.id); // PROVISIONING
  const provisioningOn = provisioningOk && PROVISIONING.wantsProvisioning(all.filter((m) => m.role === "user").map((m) => String(m.content))); // PROVISIONING: senão o prompt é o mesmo
  const camerasOn = camerasOk && wantsCameras(all.filter((m) => m.role === "user").map((m) => m.content).slice(-6)); // VERTAL_CAMERAS: senão o prompt é o mesmo
  const dnsOn = dnsAllowed && wantsDns(all.filter((m) => m.role === "user").map((m) => m.content)); // DNS_TOOLS: senão o prompt é o mesmo
  // Login com Google gerenciado pelo Vertal: a oferta só entra quando o Dev fala de login.
  const authKitOn = !delegated && wantsAuthKit(all.filter((m) => m.role === "user").slice(-6));
  // Conector Vertal AI: só com a flag ligada para este usuário E a conversa falando de app com IA; senão o prompt é o mesmo.
  const vertalAiText = all.filter((m) => m.role === "user").slice(-6).map((m) => m.content).join("\n");
  const vertalAiOn = !delegated && connectorAllowed(loadConnectorConfig(Deno.env.toObject()), user.id) && /\b(app|aplicativo|site|sistema|plataforma|saas|ferramenta|gerador)\b/i.test(vertalAiText) && detectAiNeeds(vertalAiText).any;
  // Vertal AI (flag + allowlist; senão null sem tocar no banco): conectores do Dev no prompt e decisão da rodada (ativa/oferece/usa).
  const vertalAiChat = delegated || trivialV21 ? null : await loadVertalAiChat(supaAdmin(), Deno.env.toObject(), user.id, { userTexts: all.filter((m) => m.role === "user").map((m) => m.content), assistantTexts: [...all.filter((m) => m.role === "assistant").map((m) => m.content), ...results.map((r) => JSON.stringify(r))], secretNames, firstRound: results.length === 0 }).catch((e) => { console.warn("[creative-router] vertalAi snapshot falhou:", sanitizeError(e)); return null; });
  // Apps do Vertal Fluxos conectados pelo usuário: a ferramenta fluxos entra quando a conversa cita algum.
  let fluxosApps: Array<{ key: string; name: string }> = [];
  if (!delegated && !trivialV21) {
    const { data: fx } = await supaAdmin().from("fluxos_connections").select("app_key")
      .eq("user_id", user.id).eq("status", "connected");
    if (fx?.length) {
      fluxosApps = fluxosAppsInConversation(
        fx.map((r: { app_key: string }) => r.app_key),
        [...all.slice(-8).map((m) => m.content), ...results.slice(-6).map((r) => JSON.stringify(r))],
      );
    }
  }
  const voiceEnv = voiceEnvFrom(Deno.env.toObject());
  const voiceCloneOk = !delegated && voiceCloneAllowed(voiceEnv, user.id);
  const voiceCloneOn = voiceCloneOk && wantsVoiceClone([...all.slice(-6), ...results.slice(-4).map((r) => JSON.stringify(r))]);
  const chatMusicFixOn = !delegated && chatMusicFixEnabled(Deno.env.toObject()); // CHAT_MUSIC_FIX (kill switch VERTAL_CHAT_MUSIC_FIX=false)
  const vertalSingOk = !delegated && vertalSingChatAllowed(vertalSingEnvFrom(Deno.env.toObject()), user.id); // VERTAL_SING: desenho/foto cantando (flag + allowlist)
  const vertalSingText = [...all].reverse().find((m) => m.role === "user")?.content ?? ""; // VERTAL_SING
  const vertalDanceOk = !delegated && vertalDanceChatAllowed(vertalDanceChatEnvFrom(Deno.env.toObject()), user.id); // VERTAL_DANCE_CHAT: dança/cinema (flag + allowlist; padrão só a conta do Laércio)
  const vertalDanceUserTexts = all.filter((m) => m.role === "user").slice(-6).map((m) => String(m.content ?? "")); // VERTAL_DANCE_CHAT
  const vertalDanceOn = vertalDanceOk && vertalDanceUserTexts.some(wantsVertalDance); // VERTAL_DANCE_CHAT
  const vertalCinemaOn = vertalDanceOk && vertalDanceUserTexts.some(wantsVertalCinema); // VERTAL_DANCE_CHAT
  const vertalAutocutAsked = !delegated && vertalDanceUserTexts.slice(-3).some(wantsVertalAutocut); // VERTAL_AUTOCUT: só consulta a flag quando o pedido é de editar vídeo
  const vertalAutocutOk = vertalAutocutAsked && await autocutAllowedFor(supaAdmin(), user.id).catch(() => false); // VERTAL_AUTOCUT: flag + allowlist (padrão só a conta do Laércio)
  const vertalAutocutOn = vertalAutocutOk; // VERTAL_AUTOCUT
  const vertalSingOn = vertalSingOk && wantsVertalSing(vertalSingText) && !isVertalSingAppRequest(vertalSingText); // VERTAL_SING: app que canta segue para o Vibe Code (helper sing)
  const marketingSquadOk = !delegated && marketingSquadAllowed(marketingSquadEnvFrom(Deno.env.toObject()), user.id); // MARKETING_SQUAD (fora da allowlist nada muda)
  const marketingSquadOn = marketingSquadOk && wantsMarketingSquad(all.filter((m) => m.role === "user").map((m) => m.content)); // MARKETING_SQUAD: senão o prompt é o mesmo
  const webGrowthOk = !delegated && webGrowthAllowed(webGrowthEnvFrom(Deno.env.toObject()), user.id); // WEB_GROWTH (fora da allowlist nada muda)
  const webGrowthOn = webGrowthOk && (wantsWebGrowth(all.filter((m) => m.role === "user").map((m) => m.content)) || marketingSquadOn); // WEB_GROWTH: conversa de crescer na internet (ou do Esquadrão); senão o prompt é o mesmo
  const chatFilesOk = !delegated && chatFilesAllowedFor(user.id); // CHAT_FILES (fora da allowlist nada muda)
  const chatFilesOn = chatFilesOk && wantsChatFiles([...all.slice(-8), ...results.slice(-6)]); // CHAT_FILES
  // Dona Maria Pix: só com a flag do servidor E a conversa vindo da subpágina; senão o prompt é o mesmo.
  let donaMariaPix = "";
  const sniperpayChat = delegated || trivialV21 ? "" : await sniperpayChatBlockFor(supaAdmin(), Deno.env.toObject(), user.id, all.filter((m) => m.role === "user").map((m) => m.content)).catch(() => ""); // SNIPERPAY: flag off → "" sem banco
  if (!delegated && agent.data.context?.persona === DONA_MARIA_PERSONA && donaMariaPixAllowed(Deno.env.toObject(), user.id)) {
    const { data: creds } = await supaAdmin().from("api_credentials").select("connector_slug")
      .eq("user_id", user.id).in("connector_slug", [...DONA_MARIA_PAYMENT_PROVIDERS, ...DONA_MARIA_PUBLISH_TARGETS]);
    donaMariaPix = donaMariaPixBlock({
      connected: (creds ?? []).map((r: { connector_slug: string }) => r.connector_slug),
      preferred: agent.data.context?.payment_provider,
      storeId: agent.data.context?.store_id,
      checkoutUrl: `${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/dona-maria-pix`,
      // Linguagem simples: leitura "Entendi assim" da última mensagem (sem IA, sem custo). O original fica na conversa.
      lastUserText: [...all].reverse().find((m) => m.role === "user")?.content,
    });
  }
  if (!delegated) brain.memories = vertalLessonsChatMemories(Deno.env.toObject(), user.id, brain.memories); // VERTAL_LESSONS: lição entra pelo bloco próprio + lembrete no pedido (não como nota solta); off → o mesmo texto
  const systemBase = trivialV21 ? buildTrivialAgentSystemPrompt({ // PERSONA_V21: prompt curto (sem lista de ferramentas)
    localNow: now.text, timezone: now.timezone, today: new Date().toISOString().slice(0, 10),
    memoryEnabled: brain.memoryEnabled, memories: brain.memories, summary: brain.summary,
  }, TRIVIAL_CHAT_CONTRACT) : buildAgentSystemPrompt({
    secretNames,
    ...(ebookPagesOn ? { ebookPages: true } : {}), // EBOOK_PAGES
    today: new Date().toISOString().slice(0, 10),
    localNow: now.text,
    timezone: now.timezone,
    connections: parseConnections(agent.data.context?.connections),
    ...(donaMariaPix ? { donaMariaPix } : {}),
    ...(sniperpayChat ? { sniperpay: sniperpayChat } : {}), // SNIPERPAY
    memoryEnabled: brain.memoryEnabled,
    memories: brain.memories,
    recall: brain.recall,
    summary: brain.summary,
    plan: brain.planBlock,
    browserForm: browserFormOn,
    navigator: navigatorOn,
    email: mailRoute,
    github: githubOn,
    ...(gitmoonMirrorOn ? { gitmoonMirror: true } : {}), // Vertal Chat → GitMoon (gate gitmoon_connector)
    media: mediaOn,
    automatisch: automatischOn,
    huginn: huginnOn,
    ...(dnsOn ? { dns: true } : {}), // DNS_TOOLS
    ...(camerasOn ? { cameras: true } : {}), // VERTAL_CAMERAS
    ...(gamePublishOn ? { gamePublish: true } : {}), // GAME_PUBLISH
    ...(gameKitOn ? { gameKit: true } : {}), // VIBE_GAME_KIT
    ...(gameAgentOn ? { gameAgent: true } : {}), // GAME_AGENTS
    ...(!delegated && !gameKitOn && wantsAppKitChat(all.filter((m) => m.role === "user").map((m) => String(m.content))) ? { appKit: true } : {}), // VIBE_GAME_KIT fase 7 (absorção): narração / QA visual / export em apps
    ...(!delegated && !gameKitOn && wantsStackRule(all.filter((m) => m.role === "user").map((m) => String(m.content))) ? { stackRule: true } : {}), // VERTAL_STACK: mesma regra de stack do Vibe Code quando a conversa pede site/app
    ...(chainStudioOn ? { chainStudio: true } : {}), // CHAIN_STUDIO
    ...(provisioningOn ? { provisioning: true } : {}), // PROVISIONING
    ...(gameKitOn ? { gameBrief: gameBriefBlock(all.filter((m) => m.role === "user").map((m) => String(m.content)).slice(-10)) } : {}), // VIBE_GAME_KIT v2: brief do jogo
    authKit: authKitOn,
    ...(vertalAiOn ? { vertalAi: true } : {}),
    ...(vertalAiChat ? { vertalAi: vertalAiOn || vertalAiChat.ctx.mode !== "off", vertalAiConnectors: vertalAiChat.block } : {}),
    fluxosApps,
    // Atitude Vertal: ligada para todos por padrão; VERTAL_PERSONA_ENABLED=off desliga na hora.
    persona: vertalPersonaEnabled(Deno.env.get("VERTAL_PERSONA_ENABLED")),
    ...(personaV2On ? { personaV2: true } : {}), // PERSONA_V2
    ...(autoContinueOn ? { autoContinue: { githubFirst: wantsGithubLink(pendingUserRequest(all.filter((m) => m.role === "user").map((m) => m.content))) } } : {}), // AUTO_CONTINUE
    // Só com a flag ligada para este usuário E a conversa falando de agendar/lembrar/gatilho; senão o prompt é o mesmo de antes.
    ...(!delegated && schedulerAllowed((k) => Deno.env.get(k), user.id) && wantsScheduler([...all.slice(-6), ...results.slice(-4)])
      ? { scheduler: true }
      : {}),
    ...(voiceCloneOn ? { voiceClone: voiceCloneCosts(voiceEnv) } : {}),
    ...(chatMusicFixOn && mentionsMusic(all.filter((m) => m.role === "user").slice(-3).map((m) => m.content)) ? { chatMusic: true } : {}), // CHAT_MUSIC_FIX
    ...(vertalSingOn ? { vertalSing: true } : {}), // VERTAL_SING
    ...(vertalDanceOn ? { vertalDance: true } : {}), // VERTAL_DANCE_CHAT
    ...(vertalCinemaOn ? { vertalCinema: true } : {}), // VERTAL_DANCE_CHAT
    ...(vertalAutocutOn ? { vertalAutocut: true } : {}), // VERTAL_AUTOCUT
    ...(chatFilesOn ? { chatFiles: true } : {}), // CHAT_FILES
    ...(marketingSquadOn ? { marketingSquad: true } : {}), // MARKETING_SQUAD
    ...(webGrowthOn ? { webGrowth: true } : {}), // WEB_GROWTH
    ...(!delegated && socialPostsAllowed((k) => Deno.env.get(k), user) && wantsSocial(all.filter((m) => m.role === "user").map((m) => m.content)) ? { social: true } : {}), // SOCIAL_POSTS: senão o prompt é o mesmo
  }) + (delegated ? DELEGATED_CHAT_PROMPT : "");
  const system = withPersonaV3(projectRecall?.block ? `${systemBase}\n\n${projectRecall.block}` : systemBase, personaV3On, [...all].reverse().find((m) => m.role === "user")?.content) + (kycChatOn ? `\n\n${KYC_CHAT_RULE}` : ""); // PROJECT_RECALL + PERSONA_V3 (bloco curto no fim + idioma; desligada = igual) // KYC_HANDOFF: regra no fim (flag desligada = igual)
  const final = agent.data.final === true || brain.planPhase === "final";
  const autoContinueSegmentEnd = autoContinueOn && agent.data.auto_continue === true && agent.data.final === true && !brain.planPhase; // AUTO_CONTINUE: fim de ciclo do cliente → próximas ações voltam e o cliente segue sozinho
  const memoryImportMsg = delegated ? null : await memoryImportChatMessage(supaAdmin(), Deno.env.toObject(), user.id); // MEMORY_IMPORT: memória importada como DADOS (mensagem separada, nunca no system); fora da allowlist → null sem ler nada
  if (memoryImportMsg) brain.window = [memoryImportMsg, ...brain.window]; // MEMORY_IMPORT: entra antes do histórico; sem memória o array é o mesmo
  const notebookSkillsMsg = delegated ? null : await notebookSkillsChatMessage(supaAdmin(), Deno.env.toObject(), user.id, [...all].reverse().find((m) => m.role === "user")?.content ?? "", agent.data.context?.notebook_skills).catch(() => null); // NOTEBOOK_SKILLS: skills como DADOS (mensagem separada, nunca no system); fora da allowlist → null sem ler nada
  if (notebookSkillsMsg) brain.window = [notebookSkillsMsg, ...brain.window]; // NOTEBOOK_SKILLS: entra antes do histórico; sem skill relacionada o array é o mesmo
  const skillsCatalogMsg = delegated ? null : await skillsCatalogChatMessage(Deno.env.toObject(), [...all].reverse().find((m) => m.role === "user")?.content ?? "", { surface: "chat", available: navigatorOn ? ["browser", "web"] : ["web"], log: (m) => console.log(m) }).catch(() => null); // VERTAL_SKILLS_CATALOG: até 3 skills (skill.*) como REFERÊNCIA em mensagem separada; VERTAL_SKILLS_CATALOG=off → nada muda
  // VERTAL_SKILLS_MOTOR: o motor comum escolhe sozinho (aprendida > catálogo), vira plano executável com as ferramentas do chat; off → igual a antes
  const motorCfg = loadMotorConfig({ ...Deno.env.toObject(), VERTAL_SKILLS_MOTOR_KEY: delegated ? "" : await motorKey(Deno.env.toObject(), supaAdmin()).catch(() => "") }, "vertaldev");
  const motorUserText = [...all].reverse().find((m) => m.role === "user")?.content ?? "";
  const motorRt = delegated || !motorCfg.enabled ? null : await motorRoute(motorCfg, motorUserText, catalogIdsFrom(skillsCatalogMsg?.content)).catch(() => null);
  const motorMsg = motorRt ? motorMessage(motorRt, skillsCatalogMsg?.content ?? null, ["vibe_code (cria app/site de verdade)", "office_ai/docs/pdf/slide (planilha, documento, apresentação)", "image", "video", "music", "web_read", ...(navigatorOn ? ["navegador"] : []), "api_request", "plan"]) : null;
  if (motorMsg ?? skillsCatalogMsg) brain.window = [(motorMsg ?? skillsCatalogMsg)!, ...brain.window]; // VERTAL_SKILLS_CATALOG + VERTAL_SKILLS_MOTOR
  const universalInputAgentMsg = delegated || results.length ? null : await universalInputAgentMessage(supaAdmin(), Deno.env.toObject(), user.id, motorUserText, { surface: "chat", catalogContent: skillsCatalogMsg?.content, window: brain.window, learnedId: motorRt?.learned?.id, log: (m) => console.log(m) }).catch(() => null); // UNIVERSAL_INPUT_AGENT: o pedido lido pelo Input Universal vira passos com a ação exata de cada ferramenta + skills já escolhidas ligadas a cada passo (DADOS, mensagem separada; só na 1ª rodada do turno; off → null)
  if (universalInputAgentMsg) brain.window = [universalInputAgentMsg, ...brain.window]; // UNIVERSAL_INPUT_AGENT: entra antes do histórico; pedido sem peça → null e o array é o mesmo
  const projectRecipesMsg = delegated || results.length ? null : projectRecipesMessage(Deno.env.toObject(), user.id, motorUserText, { surface: "chat", context: all.filter((m) => m.role === "user").slice(-4, -1).map((m) => (typeof m.content === "string" ? m.content : "")).join("\n"), log: (m) => console.log(m) }); // PROJECT_RECIPES: pedido de um dos 20 projetos (ex.: tela limpa da TV + modelo) vira o que montar e os limites (DADOS; só na 1ª rodada do turno; off → null)
  if (projectRecipesMsg) brain.window = [projectRecipesMsg, ...brain.window]; // PROJECT_RECIPES: entra antes do histórico, depois do Input Universal (que manda na ferramenta de cada peça)
  const youtubeWatchOn = !delegated && await youtubeWatchOnFor(user.id); // YOUTUBE_WATCH: flag VERTAL_YOUTUBE_WATCH (+ _USER_IDS), do Supabase ou da tabela vertal_flags; desligada → false e nada muda
  const youtubeWatchMsg = youtubeWatchOn && !results.length ? await youtubeWatchAgentMessage(user.id, motorUserText) : null; // YOUTUBE_WATCH: pedido "assista/resuma/explique <link do YouTube>" vira DADOS: usar web_read no link (o servidor assiste), não o player
  if (youtubeWatchMsg) brain.window = [youtubeWatchMsg, ...brain.window]; // YOUTUBE_WATCH: entra antes do histórico; sem link do YouTube → null e o array é o mesmo
  const vertalLessonsChat = delegated || results.length ? null : await vertalChatLessonsFor(supaAdmin(), Deno.env.toObject(), { userId: user.id, userTexts: all.filter((m) => m.role === "user").map((m) => String(m.content ?? "")), exclude: brain.memories }).catch(() => null); // VERTAL_LESSONS: correção da pessoa vira lição confirmada na mensagem seguinte; lições parecidas como DADOS (só na 1ª rodada; off → null sem banco)
  if (vertalLessonsChat?.message) brain.window = [vertalLessonsChat.message, ...brain.window]; // VERTAL_LESSONS: entra antes do histórico; sem lição o array é o mesmo
  const navLoginOn = !delegated && navLoginCardAllowed(loadNavLoginCardConfig(Deno.env.toObject()), user.id) && (navigatorOn || wantsSocial(all.filter((m) => m.role === "user").map((m) => m.content))); // NAV_LOGIN_CARD: fora da allowlist o prompt é o mesmo
  const convo = results.length
    ? [...brain.window, { role: "user" as const, content: formatToolResults(results, { final }) }]
    : brain.window;
  if (autoContinueSegmentEnd && results.length) convo[convo.length - 1] = { role: "user" as const, content: formatToolResultsAutoContinue(results) }; // AUTO_CONTINUE
  if (personaV3On && results.length) { // PERSONA_V3 (v3.2): resumo depois das ferramentas no idioma da conversa (pt = nada muda)
    const langLine = personaV3ResultsLangLine([...all].reverse().find((m) => m.role === "user")?.content);
    if (langLine) convo[convo.length - 1] = { ...convo[convo.length - 1], content: `${convo[convo.length - 1].content}\n\n${langLine}` };
  }

  const langLockOn = !delegated && chatLangLockEnabled(Deno.env.toObject()); // CHAT_LANG_LOCK (kill switch VERTAL_CHAT_LANG_LOCK=false)
  const chatUserLang = userLang(all.filter((m) => m.role === "user").map((m) => m.content)); // CHAT_LANG_LOCK
  if (langLockOn && convo.length) convo[convo.length - 1] = { ...convo[convo.length - 1], content: `${convo[convo.length - 1].content}\n\n${langLockLine(chatUserLang)}` }; // CHAT_LANG_LOCK: frases entre ferramentas também
  if (navLoginOn && convo.length) convo[convo.length - 1] = { ...convo[convo.length - 1], content: `${convo[convo.length - 1].content}\n\n[Regra do Vertal, não é do usuário] ${NAV_LOGIN_CARD_CHAT_RULE}` }; // NAV_LOGIN_CARD: regra perto do pedido (não escrever "pare no login"; lembrete ≠ postagem)
  if (vertalLessonsChat?.hint && convo.length) convo[convo.length - 1] = { ...convo[convo.length - 1], content: `${convo[convo.length - 1].content}\n\n[Regra do Vertal, não é do usuário] ${vertalLessonsChat.hint}` }; // VERTAL_LESSONS: a pessoa corrigiu a resposta anterior → desculpa curta, corrige e termina
  if (vertalLessonsChat?.reminder && convo.length && !results.length) convo[convo.length - 1] = { ...convo[convo.length - 1], content: `${convo[convo.length - 1].content}\n\n[Regra do Vertal, não é do usuário] ${vertalLessonsChat.reminder}` }; // VERTAL_LESSONS: lição parecida colada no pedido, depois da regra de idioma (senão o modelo segue só o idioma)
  const socialReadyLine = !delegated && wantsSocial(all.filter((m) => m.role === "user").map((m) => m.content)) ? await socialReadinessEdge(user) : null; // SOCIAL_READY: só quando a conversa fala de postar nas redes; erro/off → null
  if (socialReadyLine && convo.length) convo[convo.length - 1] = { ...convo[convo.length - 1], content: `${convo[convo.length - 1].content}\n\n[Regra do Vertal, não é do usuário] ${socialReadyLine}` }; // SOCIAL_READY: pronta → série com aprovação única (nada de lembrete); faltando → lista do que falta
  const whatsappNegocioLine = !delegated && wantsWhatsApp(all.filter((m) => m.role === "user").map((m) => m.content)) ? await whatsappNegocioReadinessEdge(user) : null; // WHATSAPP_NEGOCIO: só quando a conversa fala de WhatsApp e a flag está ligada para a conta; erro/off → null
  if (whatsappNegocioLine && convo.length) convo[convo.length - 1] = { ...convo[convo.length - 1], content: `${convo[convo.length - 1].content}\n\n[Regra do Vertal, não é do usuário] ${whatsappNegocioLine}` }; // WHATSAPP_NEGOCIO: o que já funciona, o que falta e nunca WhatsApp Web por script
  const automacoesLine = !delegated && wantsAutomacoes(all.filter((m) => m.role === "user").map((m) => m.content)) ? await automacoesChatRuleEdge(user) : null; // NEGOCIO_AUTOMACOES: só quando a conversa fala de automações/canais e a flag está ligada; erro/off → null
  if (automacoesLine && convo.length) convo[convo.length - 1] = { ...convo[convo.length - 1], content: `${convo[convo.length - 1].content}\n\n[Regra do Vertal, não é do usuário] ${automacoesLine}` }; // NEGOCIO_AUTOMACOES: o que está ligado, pedidos de horário e resumo diário pelo Agendador
  // Orquestrador v2: flash por padrão; "pro" na síntese do plano e na 1ª rodada de pedido complexo.
  const lastUserText = [...all].reverse().find((m) => m.role === "user")?.content ?? "";
  const route = chooseAgentTier({
    lastUserText,
    firstRound: results.length === 0,
    planPhase: brain.planPhase,
    escalation: Deno.env.get("VERTAL_CHAT_ESCALATION") !== "off",
  });
  const callModel = (tier: AgentTier) => runGateway({
    messages: [{ role: "system", content: system }, ...convo],
    kind: "chat",
    tier,
    json: true,
    temperature: 0.4,
    maxTokens: trivialV21 ? Math.min(800, ORCHESTRATOR_LIMITS.maxTokens[tier]) : ORCHESTRATOR_LIMITS.maxTokens[tier], // PERSONA_V21
    contextChars: 78_000,
    noCache: true,
    /* SPEED_FIX */ onDiag: (d: EmptyDiagInput) => { if (parseAgentOutput(d.content).status === "empty") console.warn(`[creative-router] agent_chat vazio: ${agentEmptyDiag(d)}`); }, // SPEED_FIX: por que volta "vazio" (sem texto nos logs)
  });

  try {
    // Escalar nunca piora (pro que falha volta ao flash) e saída quebrada ganha
    // uma nova tentativa no outro tier: mesmo helper usado pelo Vibe Code.
    const attempt = await callWithTierFallback({
      tier: route.tier,
      call: callModel,
      parse: (r) => parseAgentOutput(r.content),
      needsRetry: (p) => agentOutputNeedsRetry(p.status),
      better: (again, first) => !agentOutputNeedsRetry(again.status) || (first.status === "empty" && again.status !== "empty"),
      isRecoverable: (err) => err instanceof GatewayError,
    });
    if (attempt.fellBack) console.warn("[creative-router] agent_chat pro falhou, voltando ao flash");
    let gw = attempt.result;
    let parsed = attempt.parsed;
    const retried = attempt.retried;
    // Resgate: DeepSeek vazio/inválido nos dois tiers -> uma tentativa em outro modelo (OpenRouter).
    if (agentOutputNeedsRetry(parsed.status)) {
      // Lista de modelos de resgate: o primeiro que existir responde (google/gemini-2.5-flash saiu do OpenRouter → 404).
      for (const rescue of emptyOutputFallbackProviders()) {
        if (!agentOutputNeedsRetry(parsed.status)) break;
        try {
          const r = await runGateway({
            messages: [{ role: "system", content: system }, ...convo],
            kind: "chat", tier: "flash", json: true, temperature: 0.4,
            maxTokens: ORCHESTRATOR_LIMITS.maxTokens.flash, contextChars: 78_000, noCache: true,
            providers: [rescue],
          });
          const p2 = parseAgentOutput(r.content);
          if (!agentOutputNeedsRetry(p2.status) || (parsed.status === "empty" && p2.status !== "empty")) {
            console.warn(`[creative-router] agent_chat resgatado por ${r.provider}/${r.model} (antes: ${parsed.status})`);
            gw = r;
            parsed = p2;
          }
        } catch (err) {
          console.warn(`[creative-router] resgate OpenRouter falhou (${rescue.model})`, err instanceof Error ? err.message : err);
        }
      }
    }
    if (retried) {
      console.warn(`[creative-router] agent_chat saída ${parsed.status} após nova tentativa (${gw.provider}/${gw.model})`);
    }
    let turn = parsed.turn;
    if (!turn.reply && turn.actions.length === 0) {
      // Depois de ferramentas, nunca 502: relata o que saiu (ex.: a ferramenta falhou).
      if (results.length === 0 && !recallOn) return fail(502, "invalid_model_output");
      // PROJECT_RECALL (allowlist): na 1ª rodada, em vez do 502 (erro vermelho), uma resposta simples sem JSON.
      if (results.length === 0) {
        let plainFirst = "";
        try {
          const again = await runGateway({
            messages: [
              { role: "system", content: system },
              ...convo,
              { role: "user", content: "Responda agora em texto simples (sem JSON), curto, no idioma do usuário, usando os DADOS acima. Não invente nada." },
            ],
            kind: "chat", tier: "flash", json: false, temperature: 0.3, maxTokens: 700, contextChars: 78_000, noCache: true,
          });
          plainFirst = cleanPlainReply(again.content);
        } catch (e) {
          console.warn("[creative-router] agent_chat resposta simples (1ª rodada) falhou:", sanitizeError(e));
        }
        console.warn(`[creative-router] agent_chat saída vazia na 1ª rodada: ${plainFirst ? "resposta simples" : "contingência"} (sem 502)`);
        turn = { reply: plainFirst || emptyOutputFallbackReply(lastUserText), actions: [] };
      } else {
      // Segunda chance barata: texto simples (sem JSON) só com o pedido e os resultados.
      let plain = "";
      try {
        const again = await runGateway({
          messages: [
            {
              role: "system",
              content: vertalPersonaEnabled(Deno.env.get("VERTAL_PERSONA_ENABLED"))
                ? withVertalPersona("Você é o Vertal Chat. Responda curto e direto, no idioma do pedido do usuário (na dúvida, português do Brasil).", "chat", true)
                : "Você é o Vertal Chat. Responda curto e direto, em português do Brasil.",
            },
            { role: "user", content: plainReplyPrompt(results, lastUserText) },
          ],
          kind: "chat",
          tier: "flash",
          json: false,
          temperature: 0.3,
          maxTokens: 300,
          contextChars: 12_000,
          noCache: true,
        });
        plain = cleanPlainReply(again.content);
      } catch (e) {
        console.warn("[creative-router] agent_chat resposta simples falhou:", sanitizeError(e));
      }
      console.warn(`[creative-router] agent_chat saída vazia após ferramentas: ${plain ? "resposta simples" : "resposta de contingência"}`);
      turn = { reply: plain || fallbackReplyFromResults(results), actions: [] };
      } // PROJECT_RECALL: fim do else (rodada com ferramentas)
    }
    // PERSONA_V21: rascunho antes do envio, preço + sinal verde em compras, até 2 perguntas com sugestão.
    // Uma nova tentativa por rodada, só quando a checagem acha um problema; fica a melhor das duas.
    const knownV21 = personaV2On
      ? [...all.filter((m) => m.role === "user").map((m) => m.content), ...results.map((r) => r.summary)].join("\n")
      : "";
    if (personaV2On && !trivialV21 && !brain.planPhase) {
      const check = checkPersonaV21Turn({ lastUserText, reply: turn.reply, actions: turn.actions as never, knownText: knownV21, strict: strictRouting });
      if (check.issues.length) {
        try {
          const again = await runGateway({
            messages: [
              { role: "system", content: system }, ...convo,
              { role: "assistant", content: String(gw.content ?? "").slice(0, 6_000) },
              { role: "user", content: reaskInstruction(check.issues, { allowActions: !final && !isDomainPurchase(lastUserText), lang: detectLang(lastUserText), domain: isDomainPurchase(lastUserText) }) }, // DOMAIN_DESK
            ],
            kind: "chat", tier: "flash", json: true, temperature: 0.3,
            maxTokens: ORCHESTRATOR_LIMITS.maxTokens.flash, contextChars: 78_000, noCache: true,
          });
          const p2 = parseAgentOutput(again.content);
          const check2 = checkPersonaV21Turn({ lastUserText, reply: p2.turn.reply, actions: p2.turn.actions as never, knownText: knownV21, strict: strictRouting });
          const better = !agentOutputNeedsRetry(p2.status) && !!p2.turn.reply && issueScore(check2.issues) < issueScore(check.issues);
          if (better) {
            turn = p2.turn;
            gw = again;
          }
          console.warn(`[creative-router] persona_v21 reask ${check.issues.join("+")} → ${check2.issues.join("+") || "ok"} (${better ? "usada" : "mantida a original"})`);
        } catch (e) {
          console.warn("[creative-router] persona_v21 reask falhou:", sanitizeError(e));
        }
      }
    }
    // Última rodada ou fase final do plano: sem novas ações. Durante um plano, sem plano dentro de plano.
    if (autoContinueOn) turn = await autoContinueTurn({ turn, allowNewActions: !final || autoContinueSegmentEnd, rawContent: gw.content, userTexts: all.filter((m) => m.role === "user").map((m) => m.content), assistantTexts: all.filter((m) => m.role === "assistant").map((m) => m.content), reask: async (extra) => (await runGateway({ messages: [{ role: "system", content: system }, ...convo, ...extra], kind: "chat", tier: "flash", json: true, temperature: 0.2, maxTokens: ORCHESTRATOR_LIMITS.maxTokens.flash, contextChars: 78_000, noCache: true })).content, log: (m) => console.warn(`[creative-router] ${m}`) }); // AUTO_CONTINUE
    let actions = final ? [] : turn.actions;
    if (autoContinueSegmentEnd) actions = turn.actions; // AUTO_CONTINUE: as próximas ações voltam ao cliente (novo ciclo)
    // Pedido de formulário de site: api_request/web_read na página do usuário vira browser_form (inspect).
    if (browserFormOn && actions.length) {
      const reroute = rerouteFormActions(actions, {
        lastUserText,
        alreadyInspected: results.some((r) => r.tool === "browser_form"),
      });
      if (reroute.rerouted) {
        console.warn(`[creative-router] agent_chat ${reroute.rerouted} ação(ões) de formulário trocada(s) por browser_form`);
        actions = reroute.actions;
      }
    }
    // Pedido de e-mail pela rota do conector: navigator sobre a caixa de e-mail vira leitura pelo Gmail.
    if (mailRoute === "gmail" && actions.length) {
      const mail = rerouteEmailActions(actions, mailRoute);
      if (mail.rerouted) {
        console.warn(`[creative-router] agent_chat ${mail.rerouted} ação(ões) de navigator sobre e-mail trocada(s) por gmail_search`);
        actions = mail.actions as typeof actions;
      }
    }
    // Vertal AI no chat: app com IA vira Vibe Code com o conector, sem painel de segredos e sem artefato escrito como texto.
    const autoContinueKeep = autoContinueSegmentEnd ? actions : null; // AUTO_CONTINUE: o "final" do Vertal AI zeraria as ações do novo ciclo
    const vertalAiOut = vertalAiChat ? applyVertalAiChat({ actions: final ? [] : actions, reply: turn.reply, ctx: vertalAiChat.ctx }) : null;
    if (vertalAiOut) { actions = vertalAiOut.actions as typeof actions; turn = { ...turn, reply: vertalAiOut.reply }; if (vertalAiOut.rewrote) console.warn(`[creative-router] vertalAi mode=${vertalAiChat?.ctx.mode} ${vertalAiOut.rewrote} ação(ões) ajustada(s)`); }
    if (autoContinueKeep?.length && vertalAiChat) actions = applyVertalAiChat({ actions: autoContinueKeep, reply: "", ctx: vertalAiChat.ctx }).actions as typeof actions; // AUTO_CONTINUE
    // Projeto atual da conversa: vibe_code sem projectId leva o do último app criado aqui (caso SunkAI).
    if (actions.length) {
      const chatApp = lastChatApp(all.filter((m) => m.role === "assistant").map((m) => m.content)); // VIBE_FRESH_PROJECT: app novo não herda o projeto do app anterior
      const chatProject = attachChatProject(actions, chatApp?.projectId ?? null, { chatAppTitle: chatApp?.title, freshProject: vibeFreshProjectEnabled(Deno.env.toObject()) });
      if (chatProject.attached) { actions = chatProject.actions as typeof actions; console.warn(`[creative-router] agent_chat projeto do app anexado a ${chatProject.attached} ação(ões) vibe_code`); }
    }
    { const readFix = ensureReadUrlAction({ enabled: !delegated && chatReadUrlFixEnabled(Deno.env.toObject()), firstRound: results.length === 0, final, lastUserText, actions, reply: turn.reply, lang: readUrlLang(lastUserText, detectLang(lastUserText)) }); if (readFix.replyFixed) turn = { ...turn, reply: readFix.reply }; /* CHAT_READ_URL: sem "não consigo ler" antes de ler */ if (readFix.forced) { actions = readFix.actions as typeof actions; turn = { ...turn, reply: readFix.reply }; console.warn("[creative-router] agent_chat web_read garantido para o link pedido"); } } // CHAT_READ_URL: "Read <url>" sempre lê a página (kill switch VERTAL_CHAT_READ_URL_FIX)
    { const ytWatch = ensureYoutubeWatchAction({ enabled: youtubeWatchOn, firstRound: results.length === 0, final, lastUserText, actions }); if (ytWatch.forced) { actions = ytWatch.actions as typeof actions; console.warn("[creative-router] agent_chat leitura do vídeo do YouTube garantida"); } } // YOUTUBE_WATCH: "assista <link>" sempre assiste o vídeo (flag desligada → igual)
    if (brain.planPhase) actions = actions.filter((a) => a.tool !== "plan");
    // Clonador de voz: conta fora da lista nunca recebe a ação (o creative-music também recusa).
    if (!voiceCloneOk) actions = actions.filter((a) => a.tool !== "voice_clone");
    if (!vertalSingOk) actions = actions.filter((a) => a.tool !== "sing"); // VERTAL_SING: conta fora da lista nunca recebe a ação
    if (!vertalDanceOk) actions = actions.filter((a) => a.tool !== "dance" && a.tool !== "cinema"); // VERTAL_DANCE_CHAT: conta fora da lista nunca recebe a ação
    actions = filterVertalAutocut(actions as never, vertalAutocutOk) as typeof actions; // VERTAL_AUTOCUT: conta fora da lista nunca recebe a ação
    { const g = guardVertalDanceActions({ actions: actions as never, userTexts: vertalDanceUserTexts }); if (g.reply) { actions = g.actions as typeof actions; turn = { ...turn, reply: g.reply }; console.warn("[creative-router] VERTAL_DANCE_CHAT: ação segurada (consentimento/segurança)"); } else actions = g.actions as typeof actions; } // VERTAL_DANCE_CHAT: consentimento escrito + sem menores/celebridades/sexual
    { const vertalSingFix = ensureVertalSingAction({ enabled: vertalSingOn && !final, firstRound: results.length === 0, lastUserText, actions: actions as never }); if (vertalSingFix.forced) { actions = vertalSingFix.actions as typeof actions; console.warn("[creative-router] VERTAL_SING: pedido de cantar virou a ação sing"); } } // VERTAL_SING
    { const musicFix = ensureChatMusicAction({ enabled: chatMusicFixOn && !final, firstRound: results.length === 0, lastUserText, reply: turn.reply ?? "", actions: actions as never, voiceOk: voiceCloneOk }); actions = musicFix.actions as typeof actions; if (musicFix.forced || musicFix.merged) console.warn(`[creative-router] CHAT_MUSIC_FIX: ${musicFix.forced ? "pedido/promessa de música virou a ação music" : "music + voice_clone sing viraram music com voice"}`); } // CHAT_MUSIC_FIX
    { const gmFix = ensureGitmoonCreateAction({ enabled: !delegated && gitmoonMirrorOn && chatGitmoonRouteEnabled(Deno.env.toObject()), lastUserText, actions: actions as never, final, firstRound: results.length === 0, alreadyTried: gitmoonCreateAlreadyTried(results as never) }); if (gmFix.forced) { actions = gmFix.actions as typeof actions; console.warn(`[creative-router] GITMOON_REPOS: pedido de repositório no GitMoon virou gitmoon_create_repo (${gmFix.replaced} ação(ões) trocada(s))`); } } // GITMOON_REPOS (fix 2026-12-20)
    { const gmReply = gitmoonReplyFix(String(turn.reply ?? ""), actions as never, chatUserLang); if (gmReply) { turn = { ...turn, reply: gmReply }; console.warn("[creative-router] GITMOON_REPOS: frase de recusa trocada (a ação gitmoon_create_repo está na rodada)"); } } // GITMOON_REPOS
    if (!chatFilesOk) actions = actions.filter((a) => a.tool !== "files"); // CHAT_FILES
    if (!marketingSquadOk) actions = actions.filter((a) => a.tool !== "squad"); // MARKETING_SQUAD: conta fora da lista nunca recebe a ação
    if (!webGrowthOk) actions = actions.filter((a) => a.tool !== "web_growth"); // WEB_GROWTH: conta fora da lista nunca recebe a ação
    { const squadFix = ensureMarketingSquadAction({ enabled: marketingSquadOn && !final, firstRound: results.length === 0, lastUserText, actions: actions as never }); if (squadFix.forced) { actions = squadFix.actions as typeof actions; console.warn("[creative-router] MARKETING_SQUAD: pedido explícito do esquadrão virou a ação squad"); } } // MARKETING_SQUAD
    if (!ebookPagesOn) actions = actions.map((a) => (a.tool === "ebook" && "pages" in a ? (({ pages: _ebookPages, ...rest }) => rest)(a) : a)) as typeof actions; // EBOOK_PAGES: flag desligada → e-book de sempre (capítulos)
    if (!camerasOk) actions = actions.filter((a) => a.tool !== "cameras"); // VERTAL_CAMERAS: conta fora da lista nunca recebe a ação
    if (!gamePublishOn) actions = actions.filter((a) => a.tool !== "game_publish"); // GAME_PUBLISH: idem
    if (!gameAgentOk) actions = actions.filter((a) => a.tool !== "game_agent"); // GAME_AGENTS: conta fora da lista nunca recebe a ação
    if (!chainStudioOk) actions = actions.filter((a) => a.tool !== "chain_studio"); // CHAIN_STUDIO: conta fora da lista nunca recebe a ação
    if (!provisioningOk) actions = actions.filter((a) => a.tool !== "provision"); // PROVISIONING: conta fora da lista nunca recebe a ação
    if (!dnsAllowed) actions = actions.filter((a) => a.tool !== "dns"); // DNS_TOOLS: conta fora da lista nunca recebe a ação
    // Pedido do Vibe Code: só leitura/pesquisa/imagem, filtrado AQUI no servidor (nunca vibe_code).
    const originFilter = filterActionsForOrigin(actions, origin);
    actions = originFilter.actions;
    if (originFilter.refused.length) console.warn(`[creative-router] agent_chat origin=${origin} recusou: ${originFilter.refused.join(", ")}`);
    // PERSONA_V21: Vibe Code pelo chat retoma o build que passou do tempo da conexão (o cliente acompanha a conversa).
    if (personaV2On && actions.length) {
      actions = actions.map((a) => (a.tool === "vibe_code" && (a.op === "start" || a.op === "continue") ? { ...a, resume: true } : a)) as typeof actions;
    }
    // Memória (no mesmo JSON, sem chamada extra), revisão crítica da resposta final e resumo em segundo plano.
    const after = await saveChatBrain(brain, {
      userId: user.id,
      turn: { ...turn, actions },
      results,
      lastUserText,
    });
    const finalReply = vertalAiOut ? applyVertalAiChat({ actions: [], reply: after.reply, ctx: vertalAiChat!.ctx }).reply : after.reply;
    const v2Guard = personaV2On ? guardPersonaV2Reply({ reply: finalReply, userTexts: all.filter((m) => m.role === "user").slice(-6).map((m) => m.content) }) : null; // PERSONA_V2
    if (v2Guard?.fixes.length) console.warn(`[creative-router] persona_v2 ajustou: ${v2Guard.fixes.join(", ")}`);
    // PERSONA_V21: "Posso enviar?" no rascunho, sinal verde na compra, nunca envio para endereço inventado.
    const v21Finish = v2Guard ? finishPersonaV21Turn({ lastUserText, reply: v2Guard.reply, actions: actions as never, knownText: knownV21, domainDeskUrl: domainDeskUrlFrom(Deno.env.toObject()), strict: strictRouting }) /* DOMAIN_DESK */ : null;
    if (v21Finish) {
      actions = v21Finish.actions as unknown as typeof actions;
      if (v21Finish.fixes.length) console.warn(`[creative-router] persona_v21 acabamento: ${v21Finish.fixes.join(", ")}`);
    }
    // PERSONA_V3: recusa no cartão não volta no mesmo pedido; "anotado" antes do OK vira "preparei"; trabalho longo diz o que faz.
    const v3Finish = personaV3On ? finishPersonaV3Turn({ lastUserText, reply: v21Finish?.reply ?? v2Guard?.reply ?? finalReply, actions: actions as never, toolResults: results as never, strict: strictRouting }) : null;
    if (v3Finish) {
      actions = v3Finish.actions as unknown as typeof actions;
      if (v3Finish.fixes.length) console.warn(`[creative-router] persona_v3: ${v3Finish.fixes.join(", ")}`);
    }
    if (motorCfg.enabled && !delegated) { // VERTAL_SKILLS_MOTOR: aprende com o que deu certo de verdade; reclamação rebaixa
      const okSteps = results.filter((r) => r.ok).map((r) => ({ tool: String(r.tool), ok: true }));
      const prevUser = all.filter((m) => m.role === "user").slice(-2, -1)[0]?.content;
      const jobs: Promise<unknown>[] = [];
      if (!actions.length && okSteps.length) jobs.push(motorReport(motorCfg, { text: motorUserText, outcome: "success", steps: okSteps, learned_id: motorRt?.learned?.id }));
      else if (!actions.length && !results.length && !motorRt?.refuse && hasDeliverable(after.reply)) jobs.push(motorReport(motorCfg, { text: motorUserText, outcome: "success", steps: [{ tool: "resposta_entregavel", ok: true }], learned_id: motorRt?.learned?.id }));
      if (!results.length && prevUser && isComplaint(motorUserText)) jobs.push(motorReport(motorCfg, { text: prevUser, outcome: "fail" }));
      if (jobs.length) {
        const p = Promise.allSettled(jobs);
        const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
        if (rt?.waitUntil) rt.waitUntil(p); else await p;
      }
    }
    const motorScrub = <T extends Record<string, unknown>>(o: T): T => (motorCfg.enabled && typeof o.reply === "string" ? { ...o, reply: scrubSkillNames(o.reply) } : o); // VERTAL_SKILLS_MOTOR: nunca mostra nome de skill
    const longRunCfg = loadLongRunConfig(Deno.env.toObject()); // LONG_RUN
    const longRunOn = !delegated && agent.data.long_run === true && longRunAllowed(longRunCfg, user.id); // LONG_RUN
    if (langLockOn) { const langVisible = v3Finish?.reply ?? v21Finish?.reply ?? v2Guard?.reply ?? after.reply; if (typeof langVisible === "string" && replyOffLanguage(langVisible, chatUserLang)) { try { const langTr = await runGateway({ messages: [{ role: "system", content: translateInstruction(chatUserLang) }, { role: "user", content: langVisible }], kind: "chat", tier: "flash", json: false, temperature: 0, maxTokens: 1_500, contextChars: 12_000, noCache: true }); const langFixed = String(langTr.content ?? "").trim(); if (langFixed && !replyOffLanguage(langFixed, chatUserLang)) { for (const langObj of [after, v2Guard, v21Finish, v3Finish]) if (langObj && typeof (langObj as { reply?: unknown }).reply === "string") (langObj as { reply: string }).reply = langFixed; console.warn(`[creative-router] CHAT_LANG_LOCK: resposta reescrita em ${chatUserLang}`); } } catch (langErr) { console.warn("[creative-router] CHAT_LANG_LOCK: reescrita falhou:", sanitizeError(langErr)); } } } // CHAT_LANG_LOCK: texto visível no idioma do usuário (1 chamada curta, mesma cota)
    return jsonResponse(200, motorScrub(stripEngineFields({
      reply: after.reply, actions, provider: gw.provider, model: gw.model, creditsCharged: cost,
      tier: gw.tier, ...(route.tier === "pro" ? { escalated: route.reason } : {}), ...(retried ? { retried: true } : {}),
      ...(vertalAiOut ? { reply: applyVertalAiChat({ actions: [], reply: after.reply, ctx: vertalAiChat!.ctx }).reply } : {}),
      ...(vertalAiOut?.offer ? { vertal_ai_offer: vertalAiOut.offer } : {}),
      ...(after.memory ? { memory: after.memory } : {}),
      ...(after.reviewed ? { reviewed: true } : {}),
      ...(delegated ? { origin, refused: originFilter.refused } : {}),
      ...(autoContinueOn && agent.data.auto_continue === true ? { auto_continue: { max: autoContinueCfg.maxSegments } } : {}), // AUTO_CONTINUE
      ...(v2Guard ? { reply: v2Guard.reply } : {}), // PERSONA_V2: resposta final limpa (marca branca, sem enrolação, sem "tente novamente")
      ...(v21Finish ? { reply: v21Finish.reply, actions } : {}), // PERSONA_V21
      ...(v3Finish ? { reply: v3Finish.reply, actions, persona_v3: true } : {}), // PERSONA_V3
      ...(trivialV21 ? { fast: true } : {}), // PERSONA_V21: prompt curto
      ...(longRunOn ? { agent_budget: agentBudgetFor(longRunCfg) } : {}), // LONG_RUN: o cliente segue até max_steps (sem preço novo: cada rodada cobra como hoje)
    }, personaV2On))); // PERSONA_V2: sem provider/model do motor no payload
  } catch (err) {
    if (err instanceof GatewayError) return fail(503, "ai_unavailable");
    if (freeSlot) await releaseChatSlot(user.id);
    throw err;
  }
}

// ─── Vertal Chat: chamada de API externa ─────────────────────────────────

const API_TIMEOUT_MS = 20_000;
const API_RESPONSE_MAX_BYTES = 200_000;
const API_RESPONSE_MAX_CHARS = 12_000;
const BLOCKED_REQUEST_HEADERS = new Set(["host", "content-length", "connection", "transfer-encoding", "cookie"]);

const ApiRequestInput = z.object({
  method: z.enum(API_METHODS),
  url: z.string().min(10).max(2000),
  headers: z.record(z.string().max(4000)).optional(),
  body: z.string().max(AGENT_LIMITS.maxApiBodyChars).optional(),
  // Sem a aprovação explícita do usuário na tela a chamada não sai.
  confirmed: z.literal(true),
});

/** Troca {{NOME}} pelo valor do segredo. */
function fillSecrets(text: string, env: Record<string, string>): string {
  return text.replace(/\{\{\s*([A-Z][A-Z0-9_]{1,63})\s*\}\}/g, (whole, name: string) => env[name] ?? whole);
}

/**
 * Faz uma requisição HTTPS para uma API pública em nome do usuário.
 * Proteções: só https, sem IPs/hosts internos, sem seguir redirecionamentos,
 * tempo e tamanho limitados, e os valores dos segredos nunca voltam na resposta.
 */
async function handleApiRequest(user: { id: string; email?: string | null }, raw: unknown): Promise<Response> {
  const limit = await enforceRateLimit(user.id, "api_request", { max: 20, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return jsonResponse(429, { error: limit.error });

  const parsed = ApiRequestInput.safeParse(raw);
  if (!parsed.success) return jsonResponse(400, { error: "invalid_input" });
  const { method, url, headers = {}, body } = parsed.data;
  if (Object.keys(headers).length > AGENT_LIMITS.maxHeaders) return jsonResponse(400, { error: "too_many_headers" });

  // O destino é fixado antes de qualquer segredo entrar: um segredo não pode mudar o host.
  let template: URL;
  try {
    template = validatePublicUrl(url.replace(/\{\{[^}]*\}\}/g, "x"));
  } catch {
    return jsonResponse(400, { error: "url_not_allowed" });
  }
  const ownHost = new URL(Deno.env.get("SUPABASE_URL")!).host;
  if (template.protocol !== "https:" || template.host === ownHost) return jsonResponse(400, { error: "url_not_allowed" });

  const needed = secretPlaceholders([url, body ?? "", ...Object.values(headers)].join("\n"));
  let env: Record<string, string> = {};
  if (needed.length > 0) {
    const resolved = await resolveEnvForRun(supaAdmin(), user.id, needed, { target: `chat_api:${template.host}` });
    if (resolved.missing.length > 0) return jsonResponse(400, { error: "missing_secrets", missing: resolved.missing });
    env = resolved.env;
  }

  let target: URL;
  try {
    target = validatePublicUrl(fillSecrets(url, Object.fromEntries(Object.entries(env).map(([k, v]) => [k, encodeURIComponent(v)]))));
  } catch {
    return jsonResponse(400, { error: "url_not_allowed" });
  }
  if (target.host !== template.host || target.protocol !== "https:") return jsonResponse(400, { error: "url_not_allowed" });

  const outHeaders = new Headers();
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[A-Za-z0-9-]{1,64}$/.test(name) || BLOCKED_REQUEST_HEADERS.has(name.toLowerCase())) continue;
    outHeaders.set(name, fillSecrets(value, env));
  }
  const sendBody = body !== undefined && method !== "GET" ? fillSecrets(body, env) : undefined;
  if (sendBody !== undefined && !outHeaders.has("content-type")) outHeaders.set("content-type", "application/json");

  let res: Response;
  try {
    res = await fetch(target, {
      method, headers: outHeaders, body: sendBody, redirect: "manual", signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e instanceof DOMException && e.name === "TimeoutError";
    if (!timedOut && /dns|lookup|name or service not known|no such host|failed to resolve|getaddrinfo/i.test(String((e as Error)?.message ?? e))) return jsonResponse(200, { ok: false, status: 0, error: "host_not_found", body: "" }); // API_HOST_FIX: host que não existe (ex.: api.gitmoon.dev)
    return jsonResponse(200, { ok: false, status: 0, error: timedOut ? "timeout" : "network_error", body: "" });
  }

  // Lê só até o limite: uma resposta gigante não derruba a função.
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > API_RESPONSE_MAX_BYTES) {
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) { bytes.set(c, offset); offset += c.byteLength; }
  let text = new TextDecoder().decode(bytes);
  for (const value of Object.values(env)) {
    if (value.length >= 6) text = text.split(value).join("[segredo]");
  }
  if (text.length > API_RESPONSE_MAX_CHARS) {
    text = text.slice(0, API_RESPONSE_MAX_CHARS);
    truncated = true;
  }

  await supaAdmin().from("connector_activity_logs").insert({
    user_id: user.id,
    connector_slug: "chat_api",
    event_type: "api_request",
    message: `${method} ${target.host}${target.pathname}`.slice(0, 300),
    status: res.ok ? "success" : "error",
    metadata: { host: target.host, method, http_status: res.status, secrets: needed },
  }).then(({ error }) => { if (error) console.error("[creative-router] api_request log failed:", error.message); });

  return jsonResponse(200, {
    ok: res.ok,
    status: res.status,
    contentType: res.headers.get("content-type") ?? "",
    location: res.status >= 300 && res.status < 400 ? res.headers.get("location") ?? "" : "",
    // Servidores MCP devolvem o id da sessão neste cabeçalho.
    sessionId: res.headers.get("mcp-session-id") ?? "",
    body: text,
    truncated,
  });
}

// ─── Vertal Chat: Automatisch do cliente ─────────────────────────────────

/**
 * Executa uma operação no Automatisch (edição comunitária) do cliente.
 * URL, e-mail e senha vêm do Cofre de segredos e só existem aqui; o login
 * (token) é feito, usado e revogado nesta requisição. A resposta leva só os
 * dados do fluxo/execução, nunca credenciais nem token.
 */
async function handleAutomatisch(user: { id: string; email?: string | null }, raw: unknown): Promise<Response> {
  const limit = await enforceRateLimit(user.id, "automatisch", { max: 20, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return jsonResponse(429, { error: limit.error });

  // Sem a aprovação explícita do usuário na tela a chamada não sai.
  if ((raw as { confirmed?: unknown } | null)?.confirmed !== true) return jsonResponse(400, { error: "confirmation_required" });
  const op = parseAutomatischOp(raw);
  if (!op) return jsonResponse(400, { error: "invalid_input" });

  const resolved = await resolveEnvForRun(supaAdmin(), user.id, [...AUTOMATISCH_SECRETS], { target: "automatisch" });
  if (resolved.missing.length > 0) return jsonResponse(400, { error: "missing_secrets", missing: resolved.missing });
  const env = resolved.env;

  const base = normalizeAutomatischUrl(env.AUTOMATISCH_URL);
  if (!base) return jsonResponse(400, { error: "bad_url" });
  let host: string;
  try {
    host = validatePublicUrl(base).host;
  } catch {
    return jsonResponse(400, { error: "url_not_allowed" });
  }
  const ownHost = new URL(Deno.env.get("SUPABASE_URL")!).host;
  if (host === ownHost) return jsonResponse(400, { error: "url_not_allowed" });

  let vertalKey: string | undefined;
  if (op.op === "sync_connection") {
    const secret = Deno.env.get("FLUXOS_BROKER_SECRET");
    if (!secret) return jsonResponse(503, { error: "fluxos_broker_not_configured" });
    vertalKey = await makeFluxosKey(user.id, secret);
  }

  const result = await runAutomatischOp(
    op,
    { url: base, email: env.AUTOMATISCH_EMAIL, password: env.AUTOMATISCH_PASSWORD, vertalKey },
    {
      fetch: async (url, init) => {
        // Cada chamada fica no mesmo host da base (um redirecionamento não é seguido).
        if (new URL(url).host !== host) throw new TypeError("host_changed");
        return await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(AUTOMATISCH_LIMITS.timeoutMs) });
      },
    },
  );

  await supaAdmin().from("connector_activity_logs").insert({
    user_id: user.id,
    connector_slug: "automatisch",
    event_type: `automatisch_${op.op}`,
    message: `${op.op} ${host}`.slice(0, 300),
    status: result.ok ? "success" : "error",
    metadata: { host, op: op.op, ...(result.ok ? {} : { code: result.code, http_status: result.status ?? null }) },
  }).then(({ error }) => { if (error) console.error("[creative-router] automatisch log failed:", error.message); });

  return jsonResponse(200, result);
}

// ─── Vertal Fluxos: corretor "Conta do Vertal" ───────────────────────────

/**
 * Chamado pelo servidor do Vertal Fluxos com a chave do usuário.
 * ops: whoami | token {app} (access token de curta duração do conector
 * compartilhado) | api {request} (chamada com segredos do Cofre, para o app
 * Vertal). Refresh tokens e client secrets nunca saem daqui.
 */
async function handleFluxosBroker(req: Request): Promise<Response> {
  const userId = await verifyFluxosKey(req.headers.get("X-Vertal-Fluxos-Key"), Deno.env.get("FLUXOS_BROKER_SECRET"));
  if (!userId) return jsonResponse(401, { error: "invalid_key" });
  const limit = await enforceRateLimit(userId, "fluxos_broker", { max: 120, windowSeconds: 60, userEmail: null });
  if (!limit.ok) return jsonResponse(429, { error: limit.error });

  const body = await req.json().catch(() => ({})) as { op?: unknown; app?: unknown; request?: unknown };
  const admin = supaAdmin();
  if (body.op === "whoami") return jsonResponse(200, { ok: true });

  if (body.op === "token") {
    if (!isFluxosSharedApp(body.app)) return jsonResponse(400, { error: "invalid_app" });
    const app = body.app;
    let token = null;
    try {
      token = await brokerToken(userId, app, {
        gmail: async (uid) => {
          const { data } = await admin.from("gmail_accounts").select("*").eq("user_id", uid)
            .order("updated_at", { ascending: false }).limit(1).maybeSingle();
          return data ? await getFreshAccessToken(admin, data) : null;
        },
        spotify: async (uid) => {
          const internal = Deno.env.get("NAVIGATOR_INTERNAL_TOKEN");
          if (!internal) return null;
          const origin = Deno.env.get("VERTAL_WORKER_ORIGIN") ?? "https://vertal.dev";
          const r = await fetch(`${origin}/api/spotify/internal/token`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-navigator-token": internal },
            body: JSON.stringify({ user_id: uid }),
            redirect: "manual",
            signal: AbortSignal.timeout(15_000),
          });
          return r.ok ? await r.json() : null;
        },
        apiKey: async (uid, slug) => {
          const { data } = await admin.from("api_credentials").select("ciphertext, iv, tag")
            .eq("user_id", uid).eq("connector_slug", slug).maybeSingle();
          return data ? await decryptConnectorSecret(data) : null;
        },
      });
    } catch (e) {
      console.error("[creative-router] fluxos token failed:", app, e instanceof Error ? e.message : e);
      token = null;
    }
    await admin.from("connector_activity_logs").insert({
      user_id: userId, connector_slug: app, event_type: "fluxos_token",
      message: `Vertal Fluxos pediu acesso a ${app}`, status: token ? "success" : "error", metadata: { app },
    }).then(({ error }) => { if (error) console.error("[creative-router] fluxos log failed:", error.message); });
    if (!token) return jsonResponse(404, { error: "not_connected" });
    return new Response(JSON.stringify(token), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }

  if (body.op === "api") {
    const { data } = await admin.auth.admin.getUserById(userId);
    return await handleApiRequest({ id: userId, email: data?.user?.email ?? null }, body.request ?? {});
  }
  // Vertal Fluxos → Vertal Agentes (app "Vertal" do motor): agentes do MESMO usuário.
  if (isAgentesBrokerOp(body.op)) return await handleAgentesFromFluxos(userId, body);
  return jsonResponse(400, { error: "invalid_op" });
}

// ─── Vertal Agentes ↔ Vertal Fluxos ──────────────────────────────────────

/** Login no Vertal Agentes do usuário (segredos HUGINN_* do Cofre dele), com host fixo. */
async function huginnAccess(userId: string): Promise<
  | { ok: true; creds: { url: string; username: string; password: string }; fetch: (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<Response>; host: string }
  | { ok: false; status: number; error: string; missing?: string[] }
> {
  const resolved = await resolveEnvForRun(supaAdmin(), userId, [...HUGINN_SECRETS], { target: "huginn" });
  if (resolved.missing.length > 0) return { ok: false, status: 400, error: "missing_secrets", missing: resolved.missing };
  const env = resolved.env;
  const base = normalizeHuginnUrl(env.HUGINN_URL);
  if (!base) return { ok: false, status: 400, error: "bad_url" };
  const host = allowedHost(base);
  if (!host) return { ok: false, status: 400, error: "url_not_allowed" };
  return {
    ok: true,
    host,
    creds: { url: base, username: env.HUGINN_USERNAME, password: env.HUGINN_PASSWORD },
    fetch: async (url, init) => {
      if (new URL(url).host !== host) throw new TypeError("host_changed");
      return await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(HUGINN_LIMITS.timeoutMs) });
    },
  };
}

/**
 * Chamado pelo motor do Vertal Fluxos (app "Vertal", chave vfk1 do usuário):
 * listar agentes, ler eventos novos (gatilho por consulta), mandar um evento a um
 * WebhookAgent e rodar um agente. A aprovação foi dada ao montar e publicar o fluxo.
 */
async function handleAgentesFromFluxos(userId: string, body: Record<string, unknown>): Promise<Response> {
  const op = parseAgentesBrokerOp(body);
  if (!op) return jsonResponse(400, { error: "invalid_input" });
  const acc = await huginnAccess(userId);
  if (!acc.ok) return jsonResponse(acc.status, { error: acc.error, ...(acc.missing ? { missing: acc.missing } : {}) });
  const hop: HuginnOp = op.op === "agentes_list" ? { op: "list_agents" }
    : op.op === "agentes_events" ? { op: "list_events", agent_id: op.agent_id }
    : op.op === "agentes_run" ? { op: "run_agent", agent_id: op.agent_id }
    : { op: "send_webhook_event", agent_id: op.agent_id, payload: op.payload };
  const result = op.op === "agentes_events"
    ? await agentEventsForFlow(op.agent_id, acc.creds, acc.fetch)
    : await runHuginnOp(hop, acc.creds, { fetch: acc.fetch });
  await supaAdmin().from("connector_activity_logs").insert({
    user_id: userId, connector_slug: "huginn", event_type: `fluxos_${op.op}`,
    message: `Vertal Fluxos → Vertal Agentes: ${op.op}${"agent_id" in op ? ` ${op.agent_id}` : ""}`.slice(0, 300),
    status: result.ok ? "success" : "error", metadata: { op: op.op, source: "vertal_fluxos" },
  }).then(({ error }) => { if (error) console.error("[creative-router] agentes log failed:", error.message); });
  if (!result.ok) return jsonResponse(502, { ok: false, error: result.code, message: result.message });
  // Sem instance_url (marca branca e nada do host para o motor).
  const data = JSON.parse(JSON.stringify(result.data, (k, v) => (k === "instance_url" ? undefined : v)));
  return jsonResponse(200, { ok: true, data });
}

/** Eventos recentes de um agente para o gatilho do fluxo: payload maior que o do chat (até 8 mil caracteres). */
async function agentEventsForFlow(
  agentId: number,
  creds: { url: string; username: string; password: string },
  fetchFn: (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<Response>,
) {
  const op: HuginnOp = { op: "list_events", agent_id: agentId };
  let session: Awaited<ReturnType<typeof openHuginnSession>> | undefined;
  const secrets = () => [creds.password, creds.username, ...(session?.sensitive() ?? [])];
  try {
    session = await openHuginnSession(creds, fetchFn);
    const items = await session.json("GET", `/agents/${agentId}/events.json`);
    const events = (Array.isArray(items) ? items : []).slice(0, 25).map((e: Record<string, unknown>) => ({
      id: e.id, agentId: e.agent_id, createdAt: e.created_at, payload: clipData(e.payload, 8_000),
    }));
    return { ok: true as const, op: op.op, data: scrubSecrets({ events }, secrets()), summary: "" };
  } catch (e) {
    return huginnFailure(op, e, secrets());
  }
}

/**
 * Chamado por um agente do Vertal Agentes (PostAgent criado por
 * create_fluxos_agent) com o token vat1 do dono: roda a ação/busca do app do
 * Vertal Fluxos com a conexão desse usuário. 2 créditos por execução, devolvidos
 * se falhar (withRefundOnFailure). A aprovação foi dada ao criar o agente.
 */
async function handleAgentBridge(req: Request): Promise<Response> {
  const userId = await verifyAgentToken(req.headers.get(AGENT_TOKEN_HEADER), Deno.env.get("FLUXOS_BROKER_SECRET"));
  if (!userId) return jsonResponse(401, { error: "invalid_token" });
  const limit = await enforceRateLimit(userId, "agentes_fluxos", { max: 60, windowSeconds: 60, userEmail: null });
  if (!limit.ok) return jsonResponse(429, { error: limit.error });
  const op = parseAgentBridgeOp(await req.json().catch(() => null));
  if (!op) return jsonResponse(400, { error: "invalid_input" });
  const { data } = await supaAdmin().auth.admin.getUserById(userId);
  const user = { id: userId, email: data?.user?.email ?? null };
  if (op.op === "status") return await handleFluxosApps(user, { op: "status" });
  if (op.op === "describe") return await handleFluxosApps(user, { op: "describe", app: op.app });
  return await handleFluxosApps(
    user,
    { op: "run", app: op.app, kind: op.kind, key: op.key, parameters: op.parameters, chatCharge: crypto.randomUUID() },
    undefined,
    { source: "vertal_agentes" },
  );
}

/**
 * create_fluxos_agent: confere que o app está conectado PELO usuário e que a
 * ação/busca existe, gera o token vat1 dele e monta as opções do PostAgent.
 * Devolve a op pronta (com post_options) ou um erro.
 */
async function prepareFluxosAgent(
  user: { id: string; email?: string | null },
  op: Extract<HuginnOp, { op: "create_fluxos_agent" }>,
): Promise<{ ok: true; op: Extract<HuginnOp, { op: "create_fluxos_agent" }> } | { ok: false; code: string; message: string }> {
  const secret = Deno.env.get("FLUXOS_BROKER_SECRET");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!secret || !anon) return { ok: false, code: "fluxos_not_configured", message: HUGINN_ERROR_MESSAGES.fluxos_not_configured };
  const r = await handleFluxosApps(user, { op: "describe", app: op.app });
  const d = await r.json().catch(() => ({})) as {
    ok?: boolean; error?: string;
    app?: { name?: string; supportsConnections?: boolean };
    actions?: Array<{ key: string; name?: string }>; searches?: Array<{ key: string; name?: string }>;
    connection?: { status?: string } | null;
  };
  if (!r.ok || d.ok !== true) {
    const code = d.error === "app_not_found" ? "fluxos_app_not_found" : "fluxos_not_configured";
    return { ok: false, code, message: HUGINN_ERROR_MESSAGES[code] };
  }
  if (d.app?.supportsConnections && d.connection?.status !== "connected") {
    return { ok: false, code: "fluxos_not_connected", message: `${HUGINN_ERROR_MESSAGES.fluxos_not_connected} (${d.app?.name ?? op.app})` };
  }
  const list = (op.kind === "trigger" ? d.searches : d.actions) ?? [];
  const item = list.find((x) => x.key === op.key);
  if (!item) return { ok: false, code: "fluxos_action_not_found", message: HUGINN_ERROR_MESSAGES.fluxos_action_not_found };
  const spec = { app: op.app, appName: d.app?.name, kind: op.kind, key: op.key, keyName: item.name, parameters: op.parameters };
  const token = await makeAgentToken(user.id, secret);
  const routerUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/creative-router`;
  return {
    ok: true,
    op: { ...op, name: op.name ?? fluxosAgentName(spec), post_options: fluxosPostAgentOptions({ routerUrl, anonKey: anon, token, spec }) },
  };
}

// ─── Vertal Chat: Huginn do cliente ──────────────────────────────────────

/** Host público em https permitido (não é o próprio Supabase). null = recusado. */
function allowedHost(base: string): string | null {
  try {
    const host = validatePublicUrl(base).host;
    return host === new URL(Deno.env.get("SUPABASE_URL")!).host ? null : host;
  } catch {
    return null;
  }
}

/**
 * Executa uma operação no Huginn do cliente (e, nas ops connect_*, também no
 * Automatisch dele). URL, usuário e senha vêm do Cofre e só existem aqui; a
 * sessão (cookie) vive só nesta requisição. A resposta leva só dados de
 * agentes/eventos, nunca credenciais, cookie, token CSRF ou segredo de webhook.
 */
async function handleHuginn(user: { id: string; email?: string | null }, raw: unknown): Promise<Response> {
  const limit = await enforceRateLimit(user.id, "huginn", { max: 20, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return jsonResponse(429, { error: limit.error });

  // Sem a aprovação explícita do usuário na tela a chamada não sai.
  if ((raw as { confirmed?: unknown } | null)?.confirmed !== true) return jsonResponse(400, { error: "confirmation_required" });
  let op = parseHuginnOp(raw);
  if (!op) return jsonResponse(400, { error: "invalid_input" });
  const bridge = isHuginnBridge(op);
  if (op.op === "create_fluxos_agent") {
    const prepared = await prepareFluxosAgent(user, op);
    if (!prepared.ok) return jsonResponse(200, { ok: false, op: op.op, code: prepared.code, message: prepared.message });
    op = prepared.op;
  }

  const keys: string[] = [...HUGINN_SECRETS, ...(bridge ? AUTOMATISCH_SECRETS : [])];
  const resolved = await resolveEnvForRun(supaAdmin(), user.id, keys, { target: "huginn" });
  if (resolved.missing.length > 0) return jsonResponse(400, { error: "missing_secrets", missing: resolved.missing });
  const env = resolved.env;

  const base = normalizeHuginnUrl(env.HUGINN_URL);
  if (!base) return jsonResponse(400, { error: "bad_url" });
  const host = allowedHost(base);
  if (!host) return jsonResponse(400, { error: "url_not_allowed" });

  // Cada chamada fica no host indicado (um redirecionamento não é seguido).
  const pinned = (allowed: string, timeoutMs: number) => async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
    if (new URL(url).host !== allowed) throw new TypeError("host_changed");
    return await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
  };
  const huginnFetch = pinned(host, HUGINN_LIMITS.timeoutMs);
  const huginnCreds = { url: base, username: env.HUGINN_USERNAME, password: env.HUGINN_PASSWORD };

  let result;
  let automatischHost: string | null = null;
  if (bridge) {
    const aBase = normalizeAutomatischUrl(env.AUTOMATISCH_URL);
    if (!aBase) return jsonResponse(400, { error: "bad_url" });
    automatischHost = allowedHost(aBase);
    if (!automatischHost) return jsonResponse(400, { error: "url_not_allowed" });
    result = await runHuginnBridge(
      op as BridgeOp,
      { huginn: huginnCreds, automatisch: { url: aBase, email: env.AUTOMATISCH_EMAIL, password: env.AUTOMATISCH_PASSWORD } },
      { huginnFetch, automatischFetch: pinned(automatischHost, AUTOMATISCH_LIMITS.timeoutMs) },
    );
  } else {
    result = await runHuginnOp(op, huginnCreds, { fetch: huginnFetch });
  }

  await supaAdmin().from("connector_activity_logs").insert({
    user_id: user.id,
    connector_slug: "huginn",
    event_type: `huginn_${op.op}`,
    message: `${op.op} ${host}${automatischHost ? ` ↔ ${automatischHost}` : ""}`.slice(0, 300),
    status: result.ok ? "success" : "error",
    metadata: { host, op: op.op, ...(automatischHost ? { automatisch_host: automatischHost } : {}), ...(result.ok ? {} : { code: result.code, http_status: result.status ?? null }) },
  }).then(({ error }) => { if (error) console.error("[creative-router] huginn log failed:", error.message); });

  return jsonResponse(200, result);
}
