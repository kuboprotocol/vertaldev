// Aceite do Vertal Node DENTRO da janela (desktop), com o visual do aviso de cookies dos apps Vertal
// (vertal-consent.ts / consent.js do gateway): cartão no canto de baixo, cantos 14px, botões em pílula.
//
//   * fechado: título + resumo curto + "Aceitar e ativar" / "Agora não" / "Ver detalhes";
//   * um clique em "Ver detalhes" (ou no texto) abre o "rolo": o texto completo do aceite e a lista de parceiros,
//     numa área com rolagem dentro do cartão;
//   * não é modal: o app segue usável; "Agora não" sempre disponível (LGPD: recusa tão fácil quanto aceitar);
//   * o renderer avisa que está pronto (vertal-node:consent-ui-ready); antes disso, ou sem janela, cai no diálogo
//     nativo (fallback), então nada muda para quem não montou o banner.
//
// O texto mostrado continua sendo o do gateway (screen.title + screen.body); o resumo é só um rótulo de interface
// (screen.summary, do gateway quando houver, senão o rótulo local de dephin-consent.js UI.summary).
"use strict";

const CH = {
  ready: "vertal-node:consent-ui-ready",
  show: "vertal-node:consent-show",
  answer: "vertal-node:consent-answer",
};

function createConsentUi({ ipcMain, getWindow, fallback }) {
  let readyWc = null; // webContents que montou o banner
  let seq = 0;
  let pending = null; // { id, promise, resolve }

  const win = () => {
    const w = getWindow && getWindow();
    return w && !w.isDestroyed() && w.webContents && !w.webContents.isDestroyed() ? w : null;
  };
  const usable = () => {
    const w = win();
    return Boolean(w && readyWc && w.webContents === readyWc);
  };

  if (ipcMain && typeof ipcMain.on === "function") {
    ipcMain.on(CH.ready, (e) => {
      readyWc = e && e.sender ? e.sender : null;
      // Janela fechada com a pergunta aberta: conta como "Agora não" (nada liga).
      if (readyWc && typeof readyWc.once === "function") {
        const wc = readyWc;
        wc.once("destroyed", () => {
          if (readyWc === wc) readyWc = null;
          if (pending) {
            const p = pending;
            pending = null;
            p.resolve(false);
          }
        });
      }
      // Renderer recarregou com uma pergunta aberta: mostra de novo.
      if (pending && usable()) win().webContents.send(CH.show, pending.payload);
    });
    ipcMain.on(CH.answer, (e, msg) => {
      if (!pending || !msg || msg.id !== pending.id) return;
      if (readyWc && e && e.sender && e.sender !== readyWc) return;
      const p = pending;
      pending = null;
      p.resolve(msg.accepted === true);
    });
  }

  /**
   * Mostra o aceite e espera o clique. { screen: {title, body, summary?, accept, later}, partners: [{name, operator,
   * country, privacy_url}], fromSite, ui } → true só com "Aceitar e ativar".
   * Uma pergunta por vez: chamar de novo com uma aberta devolve a mesma espera (o banner é trazido de volta).
   */
  function show(args) {
    if (!usable()) return fallback ? fallback(args) : Promise.resolve(false);
    if (pending) {
      win().webContents.send(CH.show, pending.payload);
      return pending.promise;
    }
    const { screen, partners = [], fromSite = false, ui = {} } = args || {};
    if (!screen || !screen.title || !screen.body || !screen.accept || !screen.later) return Promise.resolve(false);
    const id = ++seq;
    const payload = {
      id,
      title: String(screen.title),
      body: String(screen.body),
      summary: String(screen.summary || ui.summary || ""),
      accept: String(screen.accept),
      later: String(screen.later),
      details: String(ui.details || "Ver detalhes"),
      hide: String(ui.hide || "Fechar detalhes"),
      partnersLabel: String(ui.partners || "Parceiros"),
      privacyLabel: String(ui.privacy || "Privacidade"),
      fromSite: fromSite ? String(ui.fromSite || "") : "",
      partners: (Array.isArray(partners) ? partners : []).map((p) => ({
        name: String((p && p.name) || ""),
        operator: String((p && p.operator) || ""),
        country: String((p && p.country) || ""),
        privacy_url: /^https:\/\//.test(String((p && p.privacy_url) || "")) ? String(p.privacy_url) : "",
      })),
    };
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    pending = { id, payload, promise, resolve };
    win().webContents.send(CH.show, payload);
    return promise;
  }

  return { show, ready: () => usable(), CHANNELS: CH };
}

module.exports = { createConsentUi, CONSENT_UI_CHANNELS: CH };
