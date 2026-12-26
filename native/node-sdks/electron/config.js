// Configuração do Vertal Node (desktop). Nada de segredo no repositório: tudo vem do ambiente
// no build/execução. As chaves NUNCA são impressas em log (só o nome da variável que falta).
"use strict";

// Cash Raven por padrão. Honeygain: código intacto, aguardando aprovação do parceiro — religar
// com NODE_SDK_PROVIDER=honeygain quando aprovarem.
const DEFAULT_PROVIDER = "cashraven";

/** Variável da chave DESKTOP de cada provedor (o Android usa outra chave). */
const API_KEY_ENV = Object.freeze({
  honeygain: "HONEYGAIN_API_KEY",
  cashraven: "CASHRAVEN_API_KEY_DESKTOP",
  pawns: "PAWNS_API_KEY_DESKTOP",
  bright: "BRIGHT_API_KEY_DESKTOP",
  infatica: "INFATICA_API_KEY_DESKTOP",
  earnfm: "EARNFM_API_KEY_DESKTOP",
});

/** Trava de aprovação por provedor (desligado por padrão). */
const APPROVAL_ENV = Object.freeze({ earnfm: "NODE_SDK_EARNFM_APPROVED" });

function required(env, name) {
  const v = env[name];
  if (!v || !String(v).trim()) throw new Error(`[vertal-node] variável de ambiente ausente: ${name}`);
  return String(v).trim();
}

/**
 * Chaves gravadas NO BUILD por scripts/inject-build-config.js (build-config.json, gitignored, vai
 * dentro do pacote do app). No app instalado não há variável de ambiente: a chave vem daqui.
 */
const BUILD_CONFIG_FILE = require("node:path").join(__dirname, "build-config.json");
function loadBuildConfig(file = BUILD_CONFIG_FILE) {
  try {
    const data = JSON.parse(require("node:fs").readFileSync(file, "utf8"));
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

function makeConfig(env = process.env, build = loadBuildConfig()) {
  // Variável de ambiente (desenvolvimento) tem prioridade; no app empacotado vale o build-config.json.
  env = { ...build, ...Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== "")) };
  return {
    /** Provedor ativo neste dispositivo (só um por vez). */
    provider: () => String(env.NODE_SDK_PROVIDER || DEFAULT_PROVIDER).trim().toLowerCase(),
    apiKeyEnvName: (provider) => API_KEY_ENV[provider] || `${String(provider).toUpperCase()}_API_KEY_DESKTOP`,
    apiKey(provider) {
      return required(env, this.apiKeyEnvName(provider));
    },
    // Projeto Supabase do Vertal Dev (o mesmo da web). A chave anon é pública.
    supabaseUrl: () => required(env, "VERTAL_SUPABASE_URL"),
    // Application ID do app desktop registrado no portal do provedor (opcional, não é segredo).
    appId: () => (env.VERTAL_NODE_APP_ID ? String(env.VERTAL_NODE_APP_ID).trim() : undefined),
    supabaseAnonKey: () => required(env, "VERTAL_SUPABASE_ANON_KEY"),
    /**
     * Provedor liberado para rodar de verdade? Só EarnFM tem trava extra: NODE_SDK_EARNFM_APPROVED=1
     * depois da verificação de identidade e do contrato na EarnFM. Os outros: sempre true aqui.
     */
    providerApproved: (provider) => {
      const envName = APPROVAL_ENV[provider];
      return envName ? String(env[envName] || "").trim() === "1" : true;
    },
    /**
     * Aceite único do Dephin: com NODE_SDK_REQUIRE_DEPHIN_CONSENT=1 o parceiro só inicia com o aceite
     * "Dephin e parceiros" registrado no gateway (VERTAL_DEPHIN_GATEWAY_URL, https). Padrão: desligado.
     */
    requireDephinConsent: () => String(env.NODE_SDK_REQUIRE_DEPHIN_CONSENT || "").trim() === "1",
    dephinGatewayUrl: () => required(env, "VERTAL_DEPHIN_GATEWAY_URL"),
    // Intervalo do heartbeat. O crédito é 1x por dia; o heartbeat só mantém o status em dia.
    heartbeatIntervalMs: Number(env.VERTAL_NODE_HEARTBEAT_MS || 30 * 60 * 1000),
    appVersion: env.npm_package_version || null,
    enableLogging: env.NODE_SDK_LOGGING === "1" || env.HONEYGAIN_LOGGING === "1",
  };
}

module.exports = { ...makeConfig(), makeConfig, loadBuildConfig, API_KEY_ENV, APPROVAL_ENV, DEFAULT_PROVIDER, BUILD_CONFIG_FILE };
