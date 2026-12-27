// Adapter EarnFM (Fleetshare SDK) para Electron / Node.js — DESLIGADO por padrão.
//
// Só é criado com NODE_SDK_EARNFM_APPROVED=1 (adapters/index.js). Sem isso, o provedor "earnfm" é o
// stub desligado. Motivo: o SDK só conecta aparelhos depois que a conta de fornecedor da EarnFM passa
// na verificação de identidade (KYC/KYB na Didit) e o contrato de fornecedor é assinado no Supplier
// Portal (suppliers.earn.fm). Até lá, nada aqui roda.
//
// Guia oficial (lido em 2026-12-24): https://sdk-docs.earn.fm/integration-guides/nodejs/ e
// https://sdk-docs.earn.fm/get-started/consent-api/
//   npm install ./vendor/earnfm-nodejs-sdk.tgz   (tarball entregue pela FleetShare; NUNCA commitar)
//   const FleetSdk = require("earnfm-nodejs-sdk");
//   const sdk = new FleetSdk(apiKey, deviceName, showLogs = false, baseDir = null);
//   await sdk.initialize()                    -> Promise<boolean> (baixa a lib nativa da CDN da EarnFM)
//   await sdk.storeConsent(text, hash, "grant" | "revoke", metadata)  -> Promise<boolean>
//        (entre initialize() e startSdk(); usa o device id do próprio SDK; texto OU hash, o outro null)
//   await sdk.startSdk() / await sdk.stopSdk() -> Promise<boolean>
//   sdk.getStatus()   -> { current_status, error }  (2 conectado, 1 conectando, 0 desconectado, -1 erro)
//   sdk.getDeviceId() / sdk.destroyServer()
// Requisitos: Node 18+, saída HTTPS/WSS para *.earn.fm (o domínio inteiro), Linux só glibc.
//
// Regras da EarnFM para o consentimento:
//   * opt-in: nada compartilha antes do aceite explícito; aparelho sem consentimento registrado na
//     EarnFM não conecta (o servidor recusa);
//   * o texto EXATO mostrado vai em cada decisão (grant ao aceitar, revoke ao recusar ou desligar);
//   * desligar sempre fácil, e o desligamento manda revoke.
// A EarnFM não tem tela de consentimento própria no SDK: quem mostra é o app (diálogo nativo do Electron).
//   * com o aceite único do Dephin (setHostConsentScreen, chamado pelo main.js): a tela mostra o texto do
//     gateway do Dephin (título, texto, "Aceitar e ativar" / "Agora não"). É UM toque só: não há segunda tela;
//   * sem o Dephin: o texto de ../../consent/earnfm-consent.json, que nomeia a EarnFM e a TeraShift GmbH.
//
// Registro do consentimento (suporte EarnFM, chamado 2647, 2026-12-27: aparelhos com o SDK e a chave
// eram recusados porque "no user consent is on record"): a ordem é SEMPRE
//   initialize() → storeConsent(texto exato, null, "grant", metadata) === true → startSdk()
// em CADA início (não só no primeiro aceite), e storeConsent(..., "revoke") ao recusar ou desligar.
// Texto enviado:
//   * com o aceite único do Dephin (setConsentSource, ligado pelo main.js com
//     NODE_SDK_REQUIRE_DEPHIN_CONSENT=1): o texto do aceite registrado no gateway do Dephin
//     (dephin-consent.js → grantedText()). Sem aceite valendo no gateway, não chama startSdk();
//   * sem o Dephin: o texto exato do diálogo da EarnFM (consent/earnfm-consent.json).
// Se o SDK carregado não tiver storeConsent (versão antiga), nada inicia e o erro fica claro em
// status().authCode = "earnfm_store_consent_missing".
"use strict";

const path = require("node:path");
const crypto = require("node:crypto");
const consentFile = require("../../consent/earnfm-consent.json");

const STORE_KEY = "earnfm.consent";
const STATUS_LABEL = Object.freeze({ 2: "CONNECTED", 1: "CONNECTING", 0: "STOPPED", "-1": "ERROR" });

/** Idioma do texto: português para pt*, inglês para o resto. */
function pickLocale(locale) {
  return String(locale || "pt-BR").toLowerCase().startsWith("pt") ? "pt-BR" : "en";
}

/**
 * Texto de consentimento pronto para mostrar e para enviar. `full` é exatamente o que aparece na tela
 * (título, parágrafos e os dois botões) e é o que vai para a EarnFM; `hash` é o SHA-256 em hex minúsculo.
 * O Android monta o mesmo `full` a partir do mesmo arquivo.
 */
function consentText(locale, source = consentFile) {
  const lang = pickLocale(locale);
  const t = source.texts[lang];
  const full = `${t.title}\n\n${t.body.join("\n\n")}\n\n[${t.accept}] [${t.decline}]`;
  const hash = crypto.createHash("sha256").update(full, "utf8").digest("hex");
  return { lang, version: source.version, title: t.title, body: t.body, accept: t.accept, decline: t.decline, full, hash };
}

/** Diálogo nativo do Electron. Botão padrão e Esc = recusar (nada pré-selecionado no aceite). */
async function electronConsentDialog({ parent, text, loadModule }) {
  const { dialog } = loadModule("electron");
  const opts = {
    type: "question",
    title: "Vertal Node",
    message: text.title,
    detail: text.body.join("\n\n"),
    buttons: [text.accept, text.decline],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const { response } = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
  return response === 0;
}

function statusCode(raw) {
  if (typeof raw === "number") return raw;
  if (raw && typeof raw === "object") {
    const v = raw.current_status ?? raw.status ?? raw.code;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function createEarnFmAdapter({ loadModule = require, showConsentDialog = electronConsentDialog } = {}) {
  let sdk = null;
  let store = null;
  let uid = null;
  let text = null;
  let runningFlag = false;
  let consentSource = null;
  let hostScreen = null;
  // Quem mostra a tela: diálogo nativo por padrão; o main.js pode trocar pelo aceite dentro da janela.
  let dialogImpl = showConsentDialog;
  let lastSentText = null;
  let lastError = null;
  const listeners = new Set();

  const need = () => {
    if (!sdk) throw new Error("[vertal-node] earnfm: chame init() antes");
    return sdk;
  };
  const saved = () => (store && store.get(STORE_KEY)) || null;
  const save = (v) => store && store.set(STORE_KEY, v);
  /** Aceitou ESTE texto (texto novo = pedir de novo). */
  const optedIn = () => {
    const s = saved();
    return Boolean(s && s.status === "granted" && s.hash === text.hash);
  };
  const metadata = () => ({ vertal_device: uid, consent_version: text.version, lang: text.lang });
  /** O SDK carregado tem storeConsent? Sem ele a EarnFM recusa o aparelho: nunca inicia. */
  const hasStoreConsent = () => Boolean(sdk) && typeof sdk.storeConsent === "function";
  const MISSING = "earnfm_store_consent_missing";
  function requireStoreConsent() {
    if (hasStoreConsent()) return;
    lastError = MISSING;
    throw new Error(`[vertal-node] earnfm: o SDK carregado não tem storeConsent() (${MISSING}); compartilhamento não iniciado. Instale o SDK da EarnFM com a API de consentimento.`);
  }
  /** storeConsent seguro: só true conta como registrado (exceção ou outro valor = não registrado). */
  async function storeConsent(consent, action, meta) {
    if (!hasStoreConsent()) return false;
    try {
      return (await sdk.storeConsent(consent, null, action, meta)) === true;
    } catch {
      return false;
    }
  }

  async function rawStatus() {
    const s = need();
    if (typeof s.getStatus !== "function") return null;
    try {
      return await s.getStatus();
    } catch {
      return null;
    }
  }
  async function running() {
    const code = statusCode(await rawStatus());
    if (code === null) return runningFlag;
    return code === 1 || code === 2;
  }
  async function emit() {
    if (!sdk) return;
    const state = { optedIn: optedIn(), running: await running() };
    for (const cb of listeners) cb(state);
  }
  /** Revogação que ficou pendente (sem rede na hora do opt-out): reenvia no próximo init. */
  async function flushPendingRevoke() {
    const s = saved();
    if (!s || !s.revokePending) return;
    const ok = await storeConsent(s.sentText || text.full, "revoke", metadata());
    if (ok) save({ ...s, revokePending: false });
  }

  /** Texto e metadata do aceite que vai na EarnFM agora (Dephin, quando ligado; senão o diálogo). */
  async function grantPayload() {
    if (!consentSource) return { consent: text.full, meta: metadata() };
    let c = null;
    try {
      c = await consentSource();
    } catch {
      c = null;
    }
    if (!c || typeof c.text !== "string" || !c.text) return null;
    return {
      consent: c.text,
      meta: {
        ...metadata(),
        consent: "dephin",
        dephin_ref: c.ref || null,
        dephin_text_version: c.text_version || null,
        dephin_partners_version: c.partners_version || null,
        dephin_lang: c.lang || null,
      },
    };
  }

  return {
    id: "earnfm",
    vendor: "EarnFM",
    enabled: true,

    async init({ apiKey, uid: deviceUid, store: kv, enableLogging = false, userDataDir, locale }) {
      if (!apiKey) throw new Error("[vertal-node] earnfm: API key ausente");
      if (!deviceUid) throw new Error("[vertal-node] earnfm: uid ausente");
      store = kv || null;
      uid = deviceUid;
      text = consentText(locale);
      const mod = loadModule("earnfm-nodejs-sdk");
      const FleetSdk = typeof mod === "function" ? mod : mod.FleetSdk || mod.default;
      if (typeof FleetSdk !== "function") throw new Error("[vertal-node] earnfm: pacote earnfm-nodejs-sdk sem a classe FleetSdk");
      // deviceName = id pseudônimo do dispositivo Vertal (nunca nome, e-mail ou dado pessoal).
      // baseDir: pasta do app (o padrão do SDK é o diretório atual, que num app instalado pode ser só leitura).
      const baseDir = userDataDir ? path.join(userDataDir, "earnfm") : null;
      sdk = new FleetSdk(apiKey, deviceUid, Boolean(enableLogging), baseDir);
      if (!(await sdk.initialize())) {
        sdk = null;
        throw new Error("[vertal-node] earnfm: initialize() falhou (rede para *.earn.fm, chave ou plataforma)");
      }
      if (!hasStoreConsent()) {
        lastError = MISSING;
        console.error(`[vertal-node] earnfm: o SDK carregado não tem storeConsent() (${MISSING}); o compartilhamento não vai iniciar.`);
        return;
      }
      await flushPendingRevoke();
    },

    /**
     * Fonte do texto do aceite (aceite único do Dephin). async () => { text, ref, text_version,
     * partners_version, lang } | null. Com ela, o grant na EarnFM leva o texto do Dephin e só acontece
     * no start(), depois do registro no gateway; null = sem aceite valendo = não inicia.
     */
    setConsentSource(fn) {
      consentSource = typeof fn === "function" ? fn : null;
    },

    /**
     * Tela do aceite único do Dephin ({ title, body, display?, accept, later, full }, texto do gateway; display =
     * body + lista de parceiros, só para mostrar). Com ela, o
     * requestConsent mostra ESTE texto (um toque, sem tela da EarnFM em seguida). null volta ao texto da EarnFM.
     */
    /** Troca quem mostra a tela: wrap(args, anterior). args = { parent, text, screen (tela do Dephin ou null) }. */
    setConsentDialog(wrap) {
      if (typeof wrap !== "function") return;
      const prev = dialogImpl;
      dialogImpl = (args) => wrap(args, prev);
    },

    setHostConsentScreen(screen) {
      hostScreen =
        screen && typeof screen.title === "string" && typeof screen.body === "string" && screen.accept && screen.later ? screen : null;
    },

    /** Mostra o texto, registra a decisão na EarnFM e só então devolve true. */
    async requestConsent({ parent } = {}) {
      need();
      requireStoreConsent();
      if (optedIn()) return true;
      const shown = hostScreen && consentSource
        ? { ...text, title: hostScreen.title, body: [hostScreen.display || hostScreen.body], accept: hostScreen.accept, decline: hostScreen.later, full: hostScreen.full || `${hostScreen.title}\n${hostScreen.body}` }
        : text;
      const accepted = Boolean(await dialogImpl({ parent, text: shown, screen: hostScreen && consentSource ? hostScreen : null, loadModule }));
      if (!accepted) {
        // Recusa também é registrada (orientação da EarnFM); falha de rede aqui não muda nada.
        await storeConsent(shown.full, "revoke", metadata());
        save({ status: "declined", hash: text.hash, version: text.version, at: new Date().toISOString() });
        await emit();
        return false;
      }
      if (consentSource) {
        // Com o Dephin, o grant na EarnFM vai no start() com o texto registrado no gateway (o main.js
        // grava o aceite do Dephin logo depois deste toque). Aqui só guarda o toque.
        save({ status: "granted", hash: text.hash, version: text.version, at: new Date().toISOString() });
        await emit();
        return true;
      }
      const ok = await storeConsent(text.full, "grant", metadata());
      if (!ok) {
        // Sem registro na EarnFM o servidor recusa o aparelho: não marca como aceito.
        throw new Error("[vertal-node] earnfm: a EarnFM não registrou o consentimento; tente de novo");
      }
      save({ status: "granted", hash: text.hash, version: text.version, at: new Date().toISOString() });
      await emit();
      return true;
    },
    async isOptedIn() {
      return optedIn();
    },
    async isRunning() {
      return running();
    },
    /** Diagnóstico para o painel: CONNECTED | CONNECTING | STOPPED | ERROR (e o erro do serviço local). */
    async status() {
      const raw = await rawStatus();
      const code = statusCode(raw);
      return {
        status: code === null ? (runningFlag ? "CONNECTED" : "STOPPED") : STATUS_LABEL[code] || String(code),
        authCode: raw && typeof raw === "object" && raw.error ? String(raw.error) : lastError,
      };
    },
    /** initialize() (no init) → storeConsent(texto exato, "grant") === true → startSdk(). */
    async start() {
      const s = need();
      requireStoreConsent();
      if (!optedIn()) throw new Error("[vertal-node] sem consentimento: não é permitido iniciar");
      const p = await grantPayload();
      if (!p) {
        lastError = "dephin_consent_missing";
        throw new Error("[vertal-node] earnfm: sem aceite do Dephin valendo no gateway; compartilhamento não iniciado");
      }
      if (!(await storeConsent(p.consent, "grant", p.meta))) {
        lastError = "earnfm_consent_not_recorded";
        throw new Error("[vertal-node] earnfm: a EarnFM não registrou o consentimento (storeConsent); compartilhamento não iniciado");
      }
      lastSentText = p.consent;
      save({ ...(saved() || {}), sentText: p.consent, sentAt: new Date().toISOString() });
      if (!(await s.startSdk())) {
        lastError = "earnfm_start_failed";
        throw new Error("[vertal-node] earnfm: startSdk() falhou");
      }
      lastError = null;
      runningFlag = true;
      await emit();
    },
    async stop() {
      await need().stopSdk();
      runningFlag = false;
      await emit();
    },
    /** Desliga na hora e manda revoke; se a rede falhar, fica marcado para reenviar. */
    async optOut() {
      const s = need();
      await s.stopSdk();
      runningFlag = false;
      const prev = saved() || {};
      save({ ...prev, status: "revoked", at: new Date().toISOString(), revokePending: true });
      // Texto junto (opcional no revoke, mas sempre aceito, mesmo se o hash nunca foi registrado).
      const ok = await storeConsent(lastSentText || prev.sentText || text.full, "revoke", metadata());
      if (ok) save({ ...saved(), revokePending: false });
      await emit();
    },
    async dispose() {
      if (sdk && typeof sdk.destroyServer === "function") {
        try {
          await sdk.destroyServer();
        } catch {
          /* saindo do app */
        }
      }
      sdk = null;
      runningFlag = false;
    },
    onChange(cb) {
      listeners.add(cb);
    },
  };
}

module.exports = { createEarnFmAdapter, consentText, pickLocale, STORE_KEY };
