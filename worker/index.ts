// Worker do vertal.dev: serve o build estático (env.ASSETS) e liga a
// monetização da Cloudflare — Pay Per Crawl (crawlers de IA pagam por
// página) e Monetization Gateway (agentes pagam via x402 nas rotas pagas).
// Configuração no painel: docs/CLOUDFLARE_MONETIZATION.md.
// Também atende a API do conector Spotify em /api/spotify/* (docs/SPOTIFY_CONNECTOR.md)
// e o navegador na nuvem do Vertal Chat em /api/browser/* (docs/BROWSER_FORM_AGENT.md)
// e o Vertal Navigator em /api/navigator/* (docs/VERTAL_NAVIGATOR.md)
// e a busca de vídeos do YouTube do chat em /api/media/* (docs/VERTAL_NAVIGATOR.md, fase 3)
// e o callback OAuth do conector Gmail em /oauth/gmail/callback (worker/gmailOAuthCallback.ts)
// e o recebimento do Vertal Mail (handler `email`, worker/mailboxInbound.ts; só com Email Routing apontado para cá).
// e o "KYC no celular" do Navigator em /api/kyc/* + página /k/<token> (docs/VERTAL-KYC-CELULAR.md; flag VERTAL_KYC_HANDOFF_*).
// e as imagens dos Games de /recompensas em /api/games/img/<id> (worker/gamesImageRoutes.ts).
// e a API do agente de jogos em /api/gamekit/<op> (worker/gamekitRoutes.ts, docs/GAME-AGENTS.md).
import { crawlPriceFor, formatCrawlerPrice, isInBandPricing } from './payPerCrawl';
import { isPaidPath, parsePaidPrefixes, verifyPaymentContext } from './monetizationGateway';
import { siteVerificationResponse } from './siteVerification';
import { legacyRedirect } from './legacyRedirects';
import { handleSpotify, SPOTIFY_API_PREFIX, type SpotifyRoutesEnv } from './spotifyRoutes';
import { BROWSER_API_PREFIX, handleBrowserForm, type BrowserFormEnv } from './browserFormRoutes';
import { NAVIGATOR_API_PREFIX, handleNavigator, type NavigatorEnv } from './navigatorRoutes';
import { MEDIA_API_PREFIX, handleMedia, type MediaEnv } from './mediaRoutes';
import { FRAME_ANCESTORS, frameAncestorsFor, isEmbedPath } from './embedPolicy';
import { EMBED_SESSION_PATH, handleEmbedSession, type EmbedSessionEnv } from './embedSession';
import { handleGmailOAuthCallback, isGmailOAuthCallback, type GmailOAuthEnv } from './gmailOAuthCallback';
import { handleInboundEmail, type InboundEmail, type MailboxInboundEnv } from './mailboxInbound';
import { handleVertalPixelConfig, vertalGatewayOrigin, VERTAL_PIXEL_CONFIG_PATH, type VertalPixelEnv } from './vertalPixel';
import { isVertalProxyPath, proxyVertal } from './vertalProxy';
import { KYC_API_PREFIX, KYC_PHONE_PATH, handleKyc } from './kycRoutes';
import { GAMES_IMAGE_PREFIX, handleGamesImage } from './gamesImageRoutes';
// Game Agents: API do agente de jogos para agentes de fora (MABUX, Picucho) — docs/GAME-AGENTS.md.
import { GAMEKIT_API_PREFIX, handleGamekit } from './gamekitRoutes';
// Vertal Apps · "Instalar como app" (docs/VERTAL-APPS-INSTALAR.md): desligado sem VERTAL_APPS_INSTALL_ENABLED.
import { handleVertalApps, isVertalAppPage, vertalAppsEnabled, vertalAppsPermissionsPolicy, type VertalAppsEnv } from './vertalAppsRoutes';
// Vertal Apps · notificações com o app fechado (Web Push): desligado sem VERTAL_APPS_PUSH_ENABLED.
import { handleVertalAppsPush, type VertalAppsPushEnv } from './vertalAppsPush';
// Isolamento dos apps publicados /app/<id> (docs/VERTAL-APP-ISOLATION.md): CSP reforçada só com VERTAL_APP_ISOLATION_CSP.
import { isPublicAppPath, PUBLIC_APP_CSP, vertalAppIsolationCspEnabled, type VertalAppIsolationEnv } from './vertalAppIsolation';

export interface Env extends SpotifyRoutesEnv, BrowserFormEnv, NavigatorEnv, MediaEnv, GmailOAuthEnv, EmbedSessionEnv, VertalPixelEnv, MailboxInboundEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Prefixos protegidos pelo Monetization Gateway, separados por vírgula. */
  MONETIZATION_GATEWAY_PATHS?: string;
}

// Com o Worker rodando antes dos assets, o public/_headers não vale para as
// respostas dele — repetimos aqui os headers de segurança.
// Em vez de X-Frame-Options (que só aceita SAMEORIGIN), o CSP frame-ancestors
// libera o iframe apenas para os apps do Ecossistema Vertal (vertal.app e
// vertalrun.com), que abrem o Vertal Dev pelo botão "Abrir aqui".
// Exceção: /embed (worker/embedPolicy.ts) pode ser emoldurado por qualquer site;
// o login dele abre em popup e as páginas de login continuam protegidas.
export { FRAME_ANCESTORS, EMBED_FRAME_ANCESTORS } from './embedPolicy';

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': FRAME_ANCESTORS,
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Microfone: o site e o app da Dona Maria Pix (iframe em /creative/dona-maria-pix, allow="microphone").
  'Permissions-Policy': 'camera=(), microphone=(self "https://donamariapix.app"), geolocation=(self), payment=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
};

/** Mesmo Permissions-Policy do site, só com a câmera liberada para a própria origem. */
export function kycPermissionsPolicy(base = SECURITY_HEADERS['Permissions-Policy']): string {
  return base.replace('camera=()', 'camera=(self)');
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    const verification = siteVerificationResponse(url.pathname);
    if (verification) return verification;

    // Rotas antigas do Vertal Vibe Pay (/vibe-bank, /<idioma>/vibe-bank, /bank…) → 301.
    const moved = legacyRedirect(url);
    if (moved) return moved;

    // Callback OAuth do conector Gmail (redirect_uri no domínio vertal.dev).
    if (isGmailOAuthCallback(url.pathname)) {
      return handleGmailOAuthCallback(request, env, url);
    }

    // vertal.js (pixel do Vertal DePIN): config pública, desligada por padrão (worker/vertalPixel.ts).
    if (url.pathname === VERTAL_PIXEL_CONFIG_PATH) {
      return handleVertalPixelConfig(env, url);
    }

    // Caminho primário do pixel (/vt/* → gateway DePIN), estilo Conversions API Gateway da Meta.
    if (isVertalProxyPath(url.pathname)) {
      const res = await proxyVertal(request, vertalGatewayOrigin(env), url);
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        if (name !== 'Content-Security-Policy' && !res.headers.has(name)) res.headers.set(name, value);
      }
      return res;
    }

    // Embed sign-in handoff (worker/embedSession.ts).
    if (url.pathname === EMBED_SESSION_PATH) {
      return handleEmbedSession(request, env);
    }

    if (url.pathname === SPOTIFY_API_PREFIX || url.pathname.startsWith(`${SPOTIFY_API_PREFIX}/`)) {
      const res = await handleSpotify(request, env, url);
      res.headers.set('X-Robots-Tag', 'noindex');
      return res;
    }

    if (url.pathname === BROWSER_API_PREFIX || url.pathname.startsWith(`${BROWSER_API_PREFIX}/`)) {
      return handleBrowserForm(request, env, url);
    }

    if (url.pathname === NAVIGATOR_API_PREFIX || url.pathname.startsWith(`${NAVIGATOR_API_PREFIX}/`)) {
      return handleNavigator(request, env, url);
    }

    if (url.pathname === MEDIA_API_PREFIX || url.pathname.startsWith(`${MEDIA_API_PREFIX}/`)) {
      return handleMedia(request, env, url);
    }

    if (url.pathname === KYC_API_PREFIX || url.pathname.startsWith(`${KYC_API_PREFIX}/`)) {
      return handleKyc(request, env, url);
    }

    if (url.pathname === GAMEKIT_API_PREFIX || url.pathname.startsWith(`${GAMEKIT_API_PREFIX}/`)) {
      return handleGamekit(request, env as Env & { SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string }, url);
    }

    // Imagens dos Games (/recompensas): servidas pelo vertal.dev, nunca pelo host da rede.
    if (url.pathname.startsWith(`${GAMES_IMAGE_PREFIX}/`)) {
      return handleGamesImage(request, env, url);
    }

    // Vertal Apps: manifesto, service worker, ícones e QR de cada app instalável (/apps/<id>/…). Desligado = null.
    const vertalAppsPush = await handleVertalAppsPush(request, env as Env & VertalAppsPushEnv, url);
    if (vertalAppsPush) return vertalAppsPush;

    const vertalApp = await handleVertalApps(request, env as Env & VertalAppsEnv, url);
    if (vertalApp) return vertalApp;

    const paid = isPaidPath(url.pathname, parsePaidPrefixes(env.MONETIZATION_GATEWAY_PATHS));
    if (paid) {
      const check = await verifyPaymentContext(request);
      // Sem contexto válido a requisição não passou pelo Gateway (ou o JWT é
      // forjado/expirado): nunca servir o conteúdo pago.
      if (!check.ok) return json(402, { error: 'payment_required', reason: check.reason });
    }

    const assetResponse = await env.ASSETS.fetch(request);
    const response = new Response(assetResponse.body, assetResponse);
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      if (!response.headers.has(name)) response.headers.set(name, value);
    }
    if (isEmbedPath(url.pathname)) {
      // /embed: any site may frame it. Overwrite whatever _headers added.
      response.headers.set('Content-Security-Policy', frameAncestorsFor(url.pathname));
      response.headers.delete('X-Frame-Options');
    }
    if (paid) response.headers.set('Cache-Control', 'private, no-store');
    if (url.pathname.startsWith(KYC_PHONE_PATH)) {
      // Página do celular do "KYC no celular": a câmera do PRÓPRIO aparelho (selfie/documento) só aqui.
      // O resto do site continua com camera=(). O token fica fora de qualquer Referer.
      response.headers.set('Permissions-Policy', kycPermissionsPolicy());
      response.headers.set('Referrer-Policy', 'no-referrer');
      response.headers.set('Cache-Control', 'no-store');
      response.headers.set('X-Robots-Tag', 'noindex');
    }
    if (vertalAppsEnabled(env as Env & VertalAppsEnv) && isVertalAppPage(url.pathname)) {
      // Vertal Apps: o app roda num iframe isolado; câmera/microfone/local só chegam a ele se o dono liberar (allow do iframe).
      response.headers.set('Permissions-Policy', vertalAppsPermissionsPolicy());
      response.headers.set('X-Robots-Tag', 'noindex');
    }

    if (vertalAppIsolationCspEnabled(env as Env & VertalAppIsolationEnv) && isPublicAppPath(url.pathname)) {
      // App publicado: sem plugins, <base> só https e http:// → https:// (vale também dentro do iframe srcdoc do app).
      response.headers.set('Content-Security-Policy', PUBLIC_APP_CSP);
    }

    if (isInBandPricing(request)) {
      const price = crawlPriceFor(url.pathname);
      if (price !== null) response.headers.set('Crawler-Price', formatCrawlerPrice(price));
    }
    return response;
  },

  // Vertal Mail: e-mail recebido pelo Cloudflare Email Routing (só quando uma regra aponta para este Worker).
  async email(message: InboundEmail, env: Env): Promise<void> {
    await handleInboundEmail(message, env);
  },
};
