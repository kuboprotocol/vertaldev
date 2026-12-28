// Processo principal (Electron) — Vertal Node com a camada de provedores (adapters/).
//
// Só UM SDK de compartilhamento roda por dispositivo, escolhido por NODE_SDK_PROVIDER
// (padrão cashraven; honeygain aguardando aprovação, religável por config; earnfm implementado mas
// desligado até NODE_SDK_EARNFM_APPROVED=1; pawns/bright/infatica são stubs desligados). O pacote dos outros provedores nem é carregado.
//
// Regras comuns a todos os provedores:
//   * consentimento primeiro: activate() abre a tela de consentimento e só inicia se o usuário aceitar;
//   * com o aceite único do Dephin (NODE_SDK_REQUIRE_DEPHIN_CONSENT=1): a tela é a do Dephin, com o texto do
//     gateway, UM toque ("Aceitar" / "Não"); firstRun() a mostra na primeira abertura e nunca mais
//     depois de decidida (só se o texto do gateway mudar). Parceiro com tela própria no SDK (Cash Raven, Honeygain)
//     ainda mostra a dele em seguida; a EarnFM não tem, então é um toque só. Cookies de site nunca ligam nada;
//   * opt-out sempre fácil: o renderer mostra o interruptor "Compartilhar internet" → optOut();
//   * nunca abre o consentimento sozinho; só retoma se o usuário já tinha aceitado.
//
// Uso no seu main:
//   const { setupVertalNode } = require("./node-sdks/electron/main");
//   const node = setupVertalNode({ app, ipcMain, getWindow: () => mainWindow });
//   // depois do login no app: node.setAccessToken(session.access_token)
//   // aceite do site (Dephin): setupDeepLink({ ..., onLink: (l) => l.consent && node.confirmFromSite(l.consent) })
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const defaultConfig = require("./config");
const { createAdapter } = require("./adapters");
const { createDephinConsent, REF: DEPHIN_REF } = require("./dephin-consent");
const { createConsentUi } = require("./consent-ui");

const CH = {
  activate: "vertal-node:activate",
  firstRun: "vertal-node:first-run",
  start: "vertal-node:start",
  stop: "vertal-node:stop",
  optOut: "vertal-node:opt-out",
  status: "vertal-node:status",
  setToken: "vertal-node:set-token",
  state: "vertal-node:state",
  heartbeat: "vertal-node:heartbeat-result",
};

/** Arquivo JSON simples em userData: deviceId e estado local dos adapters. */
function createStore(app) {
  const file = path.join(app.getPath("userData"), "vertal-node-device.json");
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8")) || {};
  } catch {
    /* primeiro uso */
  }
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data), "utf8");
  };
  return {
    get: (k) => data[k],
    set: (k, v) => {
      data[k] = v;
      save();
    },
  };
}

function safeCall(fn) {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

function setupVertalNode({ app, ipcMain, getWindow, config = defaultConfig, adapter, loadModule, store, dephin: dephinOverride }) {
  const kv = store || createStore(app);
  let deviceId = kv.get("deviceId");
  if (typeof deviceId !== "string") {
    deviceId = `desk-${crypto.randomUUID()}`;
    kv.set("deviceId", deviceId);
  }

  const provider = adapter ? adapter.id : config.provider();
  const approved = typeof config.providerApproved === "function" ? config.providerApproved(provider) : false;
  const sdk = adapter || createAdapter(provider, loadModule ? { loadModule, approved } : { approved });
  const previous = kv.get("provider");
  if (previous && previous !== provider) {
    // Trocou de provedor: o SDK anterior não é mais carregado (logo, não roda). O consentimento
    // do novo provedor é pedido de novo, na tela dele.
    console.info(`[vertal-node] provedor trocado: ${previous} -> ${provider}`);
  }
  kv.set("provider", provider);

  // Aceite único do Dephin (NODE_SDK_REQUIRE_DEPHIN_CONSENT=1; padrão desligado): o parceiro só inicia
  // com o aceite "Dephin e parceiros" registrado no gateway. Ver dephin-consent.js.
  const dephinRequired = typeof config.requireDephinConsent === "function" ? config.requireDephinConsent() : false;
  const dephin =
    dephinOverride ||
    (dephinRequired
      ? createDephinConsent({
          gatewayUrl: config.dephinGatewayUrl(),
          store: kv,
          locale: safeCall(() => app.getLocale()),
          loadModule: loadModule || require,
        })
      : null);
  if (dephin) void dephin.flushPendingRevoke().catch(() => {});

  // Aceite dentro da janela (visual do aviso de cookies, resumo + "rolo" com o texto completo). Só quando o
  // renderer montou o banner (dephinConsentBanner.js); senão, o diálogo nativo de sempre.
  const consentUi = createConsentUi({ ipcMain, getWindow });

  if (dephin && typeof dephin.useDialog === "function") {
    // O parceiro deste build (um SDK por build): desmarcado em "Ver detalhes" = recusa.
    dephin.useDialog((args, prev) =>
      consentUi.ready() ? consentUi.show({ ...args, activePartner: provider }) : prev(args),
    );
  }
  if (dephin && typeof sdk.setConsentDialog === "function") {
    // EarnFM (tela do Dephin mostrada pelo adapter): mesmo banner; a decisão continua registrada pelo adapter.
    sdk.setConsentDialog((args, prev) =>
      consentUi.ready() && args && args.screen
        ? consentUi.show({ screen: args.screen, partners: args.screen.partners || [], ui: dephin.ui || {}, activePartner: provider })
        : prev(args),
    );
  }
  const dephinOk = () => !dephin || dephin.granted();
  let dephinToggle = null;
  // O parceiro registra o consentimento dele (EarnFM: storeConsent) com o texto EXATO do aceite do
  // Dephin que o gateway gravou; sem aceite valendo no gateway, o adapter não chama startSdk().
  if (dephin && typeof sdk.setConsentSource === "function" && typeof dephin.grantedText === "function") {
    sdk.setConsentSource(() => dephin.grantedText());
  }

  let accessToken = null;
  let timer = null;
  const ready = sdk.enabled
    ? sdk.init({
        apiKey: config.apiKey(provider),
        uid: deviceId,
        store: kv,
        enableLogging: config.enableLogging,
        appId: typeof config.appId === "function" ? config.appId() : undefined,
        // Pasta gravável do app e idioma (EarnFM: baseDir do SDK e idioma do texto de consentimento).
        userDataDir: safeCall(() => app.getPath("userData")),
        locale: safeCall(() => app.getLocale()),
      })
    : Promise.resolve();

  const send = (channel, value) => {
    const win = getWindow && getWindow();
    if (!win || win.isDestroyed() || !win.webContents || win.webContents.isDestroyed()) return;
    win.webContents.send(channel, value);
  };

  async function state() {
    await ready;
    return {
      provider,
      enabled: Boolean(sdk.enabled),
      deviceId,
      optedIn: await sdk.isOptedIn(),
      running: await sdk.isRunning(),
      // Diagnóstico opcional do adapter (ex.: Cash Raven: STOPPED|CONNECTING|SHARING|PAUSED|ERROR).
      sdkStatus: sdk.enabled && typeof sdk.status === "function" ? await sdk.status().catch(() => null) : null,
      signedIn: Boolean(accessToken),
      // Aceite único do Dephin: null = não exigido; true/false = registrado ou não.
      dephinConsent: dephin ? dephin.granted() : null,
      // Rótulo do interruptor (do gateway, quando o Dephin é exigido).
      toggleLabel: dephin && dephinToggle ? dephinToggle : null,
      // Pausado pelo usuário (Pausar / Desativar): não religa sozinho ao abrir o app.
      paused: kv.get("userPaused") === true,
    };
  }

  const stateListeners = new Set();
  async function publish() {
    let s;
    try {
      s = await state();
    } catch {
      return null;
    }
    for (const cb of stateListeners) {
      try {
        cb(s);
      } catch {
        /* listener com erro não derruba os outros */
      }
    }
    return s;
  }

  /**
   * Revogação feita fora do app (no site, ou parceiro novo que muda o escopo): o gateway diz que o
   * aceite não vale mais → revoke no parceiro (storeConsent "revoke") e para. Sem rede: nada muda.
   */
  async function syncDephin() {
    if (!dephin || typeof dephin.checkRevoked !== "function" || !sdk.enabled) return false;
    await ready;
    if (!(await dephin.checkRevoked().catch(() => false))) return false;
    kv.set("userPaused", true);
    await Promise.resolve(sdk.optOut()).catch(() => {});
    void publish();
    return true;
  }

  async function heartbeat() {
    await syncDephin().catch(() => false);
    if (!accessToken) return null;
    let s;
    try {
      s = await state();
    } catch {
      s = { optedIn: false, running: false };
    }
    const body = {
      device_id: deviceId,
      platform: "desktop",
      provider,
      app_version: config.appVersion,
      opted_in: Boolean(s.optedIn),
      running: Boolean(s.running),
    };
    try {
      const res = await fetch(`${config.supabaseUrl()}/functions/v1/vertal-node-heartbeat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: config.supabaseAnonKey(),
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      });
      const result = await res.json().catch(() => ({}));
      send(CH.heartbeat, { status: res.status, ...result });
      return result;
    } catch (err) {
      send(CH.heartbeat, { status: 0, error: String(err && err.message ? err.message : err) });
      return null;
    }
  }

  function schedule() {
    if (timer) clearInterval(timer);
    timer = setInterval(heartbeat, config.heartbeatIntervalMs);
    void heartbeat();
  }

  /** Texto da tela do Dephin + lista de parceiros (só para mostrar; o texto do aceite é screen.full). */
  function dephinScreen(list) {
    const sc = dephin.screen(list);
    if (!sc) return null;
    const pt = String(safeCall(() => app.getLocale()) || "").toLowerCase().startsWith("pt");
    const names = (list.partners || []).map((p) => `• ${p.name} (${p.operator}${p.country ? `, ${p.country}` : ""})`).join("\n");
    return { ...sc, partners: list.partners || [], display: names ? `${sc.body}\n\n${pt ? "Parceiros" : "Partners"}:\n${names}` : sc.body };
  }

  /**
   * Ativar. Com o aceite do Dephin exigido, a tela é a do Dephin (texto do gateway), UM toque:
   *   - parceiro sem tela própria (EarnFM: setHostConsentScreen): o adapter mostra a tela do Dephin, e o toque
   *     vale para os dois; recusa vai como revoke para o parceiro;
   *   - parceiro já aceito antes: só a tela do Dephin;
   *   - parceiro com tela própria no SDK: a tela do Dephin e, se aceitar, a do parceiro em seguida.
   * O aceite só é gravado no gateway depois de todos os toques. "Não" fica lembrado para este texto.
   * `consentRef` (vc_... de opt-ins antigos feitos no site) só liga o registro do app ao recibo do site.
   */
  async function activate(opts = {}) {
    await ready;
    if (!sdk.enabled) return state();
    const win = getWindow && getWindow();
    if (dephin && !dephin.granted()) {
      const list = await dephin.partners();
      if (!list) return { ...(await state()), error: "dephin_gateway_unreachable" };
      if (!dephin.granted()) {
        const screen = dephinScreen(list);
        if (!screen) return { ...(await state()), error: "dephin_text_missing" };
        dephinToggle = screen.toggle;
        const ref = typeof opts.consentRef === "string" && DEPHIN_REF.test(opts.consentRef) ? opts.consentRef : null;
        const linkedRef = ref ? await dephin.siteRef(ref) : null;
        const partnerWasOptedIn = await sdk.isOptedIn();
        let tapped;
        if (partnerWasOptedIn) {
          tapped = await dephin.confirm({ parent: win || undefined, list, fromSite: Boolean(linkedRef) });
        } else if (typeof sdk.setHostConsentScreen === "function") {
          sdk.setHostConsentScreen(screen);
          tapped = await sdk.requestConsent({ parent: win || undefined });
        } else {
          tapped =
            (await dephin.confirm({ parent: win || undefined, list, fromSite: Boolean(linkedRef) })) &&
            (await sdk.requestConsent({ parent: win || undefined }));
        }
        if (!tapped) {
          dephin.dismiss(list);
          return (await publish()) || state();
        }
        if (!(await dephin.recordGrant({ list, linkedRef }))) {
          // Sem registro auditável não liga (a próxima tentativa mostra a tela de novo).
          return { ...(await state()), error: "dephin_consent_unrecorded" };
        }
      }
    }
    const accepted = (await sdk.isOptedIn()) || (await sdk.requestConsent({ parent: win || undefined }));
    if (accepted && dephinOk()) {
      kv.set("userPaused", false);
      if (!(await sdk.isRunning())) await sdk.start();
    }
    void heartbeat();
    return (await publish()) || state();
  }

  /**
   * Primeira abertura: mostra a tela do aceite UMA vez, sozinha, só se nunca houve decisão para o texto atual.
   * Chamar quando a janela estiver visível (o painel chama ao montar). Sem Dephin exigido, não faz nada.
   */
  async function firstRun() {
    await ready;
    if (!dephin || !sdk.enabled || dephin.granted()) return state();
    const list = await dephin.partners();
    if (!list || !dephin.shouldAsk(list)) return state();
    return activate();
  }

  /** Pausar: para de compartilhar; o consentimento continua, mas não religa sozinho. */
  async function pause() {
    await ready;
    kv.set("userPaused", true);
    if (sdk.enabled) await sdk.stop();
    void heartbeat();
    return (await publish()) || state();
  }

  async function optOut() {
    await ready;
    kv.set("userPaused", true);
    await sdk.optOut();
    if (dephin) await dephin.revoke().catch(() => {});
    void heartbeat();
    return (await publish()) || state();
  }

  ipcMain.handle(CH.activate, (_e, opts) => activate(opts && typeof opts === "object" ? { consentRef: opts.consentRef } : {}));
  ipcMain.handle(CH.firstRun, () => firstRun());
  ipcMain.handle(CH.start, async () => {
    await ready;
    if ((await sdk.isOptedIn()) && dephinOk()) {
      kv.set("userPaused", false);
      await sdk.start();
    }
    void heartbeat();
    return (await publish()) || state();
  });
  ipcMain.handle(CH.stop, () => pause());
  ipcMain.handle(CH.optOut, () => optOut());
  ipcMain.handle(CH.status, () => state());
  ipcMain.handle(CH.setToken, (_e, token) => {
    accessToken = typeof token === "string" && token ? token : null;
    if (accessToken) schedule();
    else if (timer) clearInterval(timer);
    return true;
  });

  if (typeof sdk.onChange === "function") {
    sdk.onChange((s) => {
      send(CH.state, { provider, ...s });
      void publish();
      void heartbeat();
    });
  }

  // Retoma sozinho se o usuário já tinha aceitado e não pausou (nunca pede consentimento sem clique).
  void ready
    .then(async () => {
      if (await syncDephin().catch(() => false)) return;
      if (kv.get("userPaused") === true) return;
      if (sdk.enabled && dephinOk() && (await sdk.isOptedIn()) && !(await sdk.isRunning())) await sdk.start();
      void publish();
    })
    .catch((err) => console.error("[vertal-node] falha ao iniciar o SDK:", err && err.message ? err.message : err));

  app.on("before-quit", () => {
    if (timer) clearInterval(timer);
    // Cash Raven exige dispose() ao sair; EarnFM usa para parar o servidor nativo (destroyServer).
    if (typeof sdk.dispose === "function") void Promise.resolve(sdk.dispose()).catch(() => {});
  });

  return {
    provider,
    sdk,
    deviceId,
    ready,
    activate,
    firstRun,
    /**
     * Deep link do site com recibo (vertalnode://open?consent=vc_...): traz o aviso para o usuário
     * confirmar com um toque. Use no onLink do setupDeepLink. Nada liga sem o toque.
     */
    confirmFromSite: (consentRef) => activate({ consentRef }),
    pause,
    optOut,
    state,
    /** Estado novo a cada mudança (bandeja: tray.js). */
    onState: (cb) => {
      stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },
    heartbeat,
    syncDephin,
    setAccessToken: (token) => {
      accessToken = token || null;
      if (accessToken) schedule();
      else if (timer) clearInterval(timer);
    },
  };
}

module.exports = { setupVertalNode, CHANNELS: CH };
