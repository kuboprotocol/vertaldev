// Aceite do Vertal Node DENTRO da janela (desktop), com o visual do aviso de cookies dos apps Vertal
// (vertal-consent.ts / consent.js do gateway): cartão no canto de baixo, cantos 14px, botões em pílula.
//
//   * compacto (28/12/2026): uma linha (título + "Ver detalhes") e os botões "Não" / "Aceitar";
//   * "Ver detalhes" abre o "rolo": resumo, texto completo do aceite e os parceiros com caixas JÁ MARCADAS (a pessoa
//     desmarca quem não quiser); nada é gravado nem ligado antes do clique em "Aceitar";
//   * não é modal: o app segue usável; "Não" sempre visível (LGPD: recusa em um clique);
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
  let pending = null; // { id, promise, resolve, partnerIds, active }
  let lastChoice = null; // { accepted, partners: [ids marcados] } — escolha por parceiro, guardada só no aparelho

  // "Aceitar" grava só o que ficou marcado. Com lista de parceiros: nenhum marcado = recusa; o parceiro do build
  // (activePartner) desmarcado = recusa (um SDK por build). Sem lista: vale o clique.
  function decide(p, msg) {
    const accepted = msg.accepted === true;
    const known = p.partnerIds;
    let chosen = known.slice();
    if (Array.isArray(msg.partners)) chosen = msg.partners.map(String).filter((x) => known.includes(x));
    if (!accepted) chosen = [];
    lastChoice = { accepted, partners: chosen };
    if (!accepted) return false;
    if (!known.length) return true;
    if (!chosen.length) return false;
    if (p.active && known.includes(p.active) && !chosen.includes(p.active)) return false;
    return true;
  }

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
      // Janela fechada com a pergunta aberta: conta como "Não" (nada liga).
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
      p.resolve(decide(p, msg));
    });
  }

  /**
   * Mostra o aceite e espera o clique. { screen: {title, body, summary?, accept, later}, partners: [{name, operator,
   * country, privacy_url}], fromSite, ui, activePartner } → true só com "Aceitar" e com o parceiro do build marcado.
   * Uma pergunta por vez: chamar de novo com uma aberta devolve a mesma espera (o banner é trazido de volta).
   */
  function show(args) {
    if (!usable()) return fallback ? fallback(args) : Promise.resolve(false);
    if (pending) {
      win().webContents.send(CH.show, pending.payload);
      return pending.promise;
    }
    const { screen, partners = [], fromSite = false, ui = {}, activePartner = null } = args || {};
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
        id: String((p && (p.id || p.name)) || ""),
        name: String((p && p.name) || ""),
        operator: String((p && p.operator) || ""),
        country: String((p && p.country) || ""),
        privacy_url: /^https:\/\//.test(String((p && p.privacy_url) || "")) ? String(p.privacy_url) : "",
      })),
    };
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    const partnerIds = payload.partners.map((x) => x.id).filter(Boolean);
    pending = { id, payload, promise, resolve, partnerIds, active: activePartner ? String(activePartner) : null };
    win().webContents.send(CH.show, payload);
    return promise;
  }

  return { show, ready: () => usable(), lastChoice: () => lastChoice, CHANNELS: CH };
}

module.exports = { createConsentUi, CONSENT_UI_CHANNELS: CH };
