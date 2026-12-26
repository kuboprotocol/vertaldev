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
// A EarnFM não tem tela de consentimento própria no SDK: quem mostra é o app (diálogo nativo do
// Electron com o texto de ../../consent/earnfm-consent.json, que nomeia a EarnFM e a TeraShift GmbH).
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
    const ok = await need().storeConsent(text.full, null, "revoke", metadata()).catch(() => false);
    if (ok) save({ ...s, revokePending: false });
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
      await flushPendingRevoke();
    },

    /** Mostra o texto, registra a decisão na EarnFM e só então devolve true. */
    async requestConsent({ parent } = {}) {
      const s = need();
      if (optedIn()) return true;
      const accepted = Boolean(await showConsentDialog({ parent, text, loadModule }));
      if (!accepted) {
        // Recusa também é registrada (orientação da EarnFM); falha de rede aqui não muda nada.
        await s.storeConsent(text.full, null, "revoke", metadata()).catch(() => false);
        save({ status: "declined", hash: text.hash, version: text.version, at: new Date().toISOString() });
        await emit();
        return false;
      }
      const ok = await s.storeConsent(text.full, null, "grant", metadata());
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
        authCode: raw && typeof raw === "object" && raw.error ? String(raw.error) : null,
      };
    },
    async start() {
      const s = need();
      if (!optedIn()) throw new Error("[vertal-node] sem consentimento: não é permitido iniciar");
      if (!(await s.startSdk())) throw new Error("[vertal-node] earnfm: startSdk() falhou");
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
      const ok = await s.storeConsent(text.full, null, "revoke", metadata()).catch(() => false);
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
