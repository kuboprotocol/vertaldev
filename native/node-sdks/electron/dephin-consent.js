// Aceite único do Dephin no Vertal Node (desktop): parceiros de banda (EarnFM e os próximos) só iniciam
// com o aceite "Compartilhar minha internet com o Dephin e parceiros", registrado no gateway do Dephin.
//
// Ligado só com NODE_SDK_REQUIRE_DEPHIN_CONSENT=1 (padrão: desligado, o app segue como hoje).
// O gateway (VERTAL_DEPHIN_GATEWAY_URL, só https) guarda cada aceite/revogação numa tabela só de inserção
// (vertal-ai-grid: gateway/src/consent, migração 0008). Ver docs/NODE-SDKS.md, "Aceite único do Dephin".
//
// Regras:
//   * o texto da tela é o do gateway (GET /v1/share-consent/partners → text[lang]: label, detail, accept, later,
//     toggle). O app não tem texto próprio do aceite: o que a pessoa lê é exatamente o que fica registrado e o
//     que vai para o parceiro (label + "\n" + detail);
//   * uma tela na primeira abertura (firstRun no main.js), UM toque: "Aceitar" ou "Não". "Não"
//     fica lembrado para esta versão do texto (não pergunta de novo sozinho); quem desligou também não é
//     perguntado de novo. Texto novo no gateway (text_version) = o aceite antigo deixa de valer e a tela volta uma vez;
//   * o registro do app (source=app) só é gravado depois desse toque visível DENTRO do app;
//   * quem aceitou no site chega com vertalnode://open?consent=vc_... e confirma com um toque; o recibo
//     do site entra como linked_ref; o link sozinho nunca liga nada;
//   * parceiro novo que muda o QUE é compartilhado (escopo) faz o app pedir de novo;
//   * desligar no app grava a revogação (reenvia se a rede falhar);
//   * grantedText(): o texto EXATO do aceite que o gateway registrou (SHARE_TEXT da versão gravada, no
//     idioma gravado), conferido no /status antes de cada início. É o texto que vai para o parceiro
//     (EarnFM storeConsent). Sem aceite valendo no gateway, devolve null e o parceiro não inicia;
//   * checkRevoked(): o gateway diz que o aceite não vale mais (revogado no site ou escopo novo) →
//     marca a revogação aqui e o main.js manda o revoke ao parceiro e para.
"use strict";

const crypto = require("node:crypto");

const STORE_KEY = "dephin.consent";
const SUBJECT_KEY = "dephin.subject";
const SCOPE_KEY = "dephin.scope";
const REF = /^vc_[A-Za-z0-9_-]{20,40}$/;
const APP = "vertalnode";

// Só rótulos de interface que não fazem parte do aceite. O texto do aceite e os botões vêm do gateway.
// summary: resumo curto do cartão fechado (aceite dentro da janela, consent-ui.js); o texto completo do gateway fica
// no "rolo" aberto por details. Quando o gateway mandar text[lang].summary, vale o dele.
const UI = {
  "pt-BR": {
    partners: "Parceiros",
    fromSite: "Você já tinha aceitado no site. Confirme aqui, no app:",
    summary:
      "Opcional: com a sua permissão, a internet que este aparelho não usa é compartilhada com as empresas parceiras marcadas abaixo (terceiros) e você ganha créditos Vertal. Desmarque quem não quiser. Desliga quando quiser.",
    details: "Ver detalhes",
    hide: "Fechar detalhes",
    privacy: "Política de privacidade",
  },
  en: {
    partners: "Partners",
    fromSite: "You already agreed on the website. Confirm here, in the app:",
    summary:
      "Optional: with your permission, the internet this device isn't using is shared with the partner companies ticked below (third parties) and you earn Vertal credits. Untick any you don't want. Turn it off anytime.",
    details: "See details",
    hide: "Hide details",
    privacy: "Privacy policy",
  },
};
// Botões, só se o gateway ainda for de uma versão sem eles (mesmas palavras do gateway 2026-12-28).
const FALLBACK_BUTTONS = {
  pt: { accept: "Aceitar", later: "Não", toggle: "Compartilhar internet" },
  es: { accept: "Aceptar", later: "No", toggle: "Compartir internet" },
  en: { accept: "Accept", later: "No", toggle: "Share internet" },
};
const TEXT_VERSION_KEY = "dephin.text_version";
const DISMISS_KEY = "dephin.dismissed_text_version";

const pickLocale = (locale) => (String(locale || "").toLowerCase().startsWith("pt") ? "pt-BR" : "en");
const gatewayLang = (lang) => (lang === "pt-BR" ? "pt" : "en");

/** Escopo atual cobre tudo o que é compartilhado hoje? (mesma regra do gateway: needsReconsent) */
function covers(acceptedScope, currentScope) {
  if (!acceptedScope) return false;
  const had = new Set(String(acceptedScope).split(",").filter(Boolean));
  return String(currentScope || "").split(",").filter(Boolean).every((s) => had.has(s));
}

/**
 * Tela do aceite (diálogo nativo): título e texto do gateway, lista de parceiros, botões do gateway.
 * Botão padrão e Esc = "Não" (nada pré-selecionado no aceite).
 */
async function electronDephinDialog({ parent, screen, partners, fromSite, ui, loadModule }) {
  const { dialog } = loadModule("electron");
  const names = partners.map((p) => `• ${p.name} (${p.operator}${p.country ? `, ${p.country}` : ""})`).join("\n");
  const opts = {
    type: "question",
    title: "Vertal Node",
    message: screen.title,
    detail: `${fromSite ? `${ui.fromSite}\n\n` : ""}${screen.body}\n\n${ui.partners}:\n${names}`,
    buttons: [screen.accept, screen.later],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const { response } = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
  return response === 0;
}

/** Texto da tela a partir da lista do gateway. null quando o gateway não mandou texto neste idioma. */
function screenFrom(list, glang) {
  const t = list && list.text && (list.text[glang] || list.text.en);
  if (!t || typeof t.label !== "string" || typeof t.detail !== "string" || !t.label || !t.detail) return null;
  const fb = FALLBACK_BUTTONS[glang] || FALLBACK_BUTTONS.en;
  return {
    title: t.label,
    body: t.detail,
    accept: typeof t.accept === "string" && t.accept ? t.accept : fb.accept,
    later: typeof t.later === "string" && t.later ? t.later : fb.later,
    toggle: typeof t.toggle === "string" && t.toggle ? t.toggle : fb.toggle,
    /** Resumo do cartão fechado (só interface, não entra no texto do aceite). null = rótulo local. */
    summary: typeof t.summary === "string" && t.summary ? t.summary : null,
    /** Texto exato do aceite (vai para o parceiro e bate com o hash do gateway). */
    full: `${t.label}\n${t.detail}`,
    text_version: list.text_version,
    lang: list.text[glang] ? glang : "en",
  };
}

function createDephinConsent({ gatewayUrl, store, locale, fetchImpl = globalThis.fetch, loadModule = require, showDialog = electronDephinDialog, timeoutMs = 8000 }) {
  const base = String(gatewayUrl || "").replace(/\/+$/, "");
  if (!/^https:\/\/[^/\s]+(\/[^\s]*)?$/.test(base)) throw new Error("[vertal-node] dephin: VERTAL_DEPHIN_GATEWAY_URL precisa ser https");
  const lang = pickLocale(locale);
  const ui = UI[lang];
  // Quem mostra a tela: diálogo nativo por padrão; o main.js troca pelo aceite dentro da janela (useDialog).
  let dialogImpl = showDialog;

  let subject = store.get(SUBJECT_KEY);
  if (typeof subject !== "string" || !/^vd_[0-9a-f]{36}$/.test(subject)) {
    subject = `vd_${crypto.randomBytes(18).toString("hex")}`;
    store.set(SUBJECT_KEY, subject);
  }

  async function call(path, init = {}) {
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const res = await fetchImpl(`${base}${path}`, { ...init, signal: ctl ? ctl.signal : undefined });
      if (!res.ok) return null;
      return await res.json().catch(() => null);
    } catch {
      return null;
    } finally {
      if (t) clearTimeout(t);
    }
  }

  /** Lista de parceiros do gateway; guarda o escopo para checar sem rede depois. */
  async function partners() {
    const list = await call("/v1/share-consent/partners");
    if (list && list.version && list.scope && Array.isArray(list.partners)) {
      store.set(SCOPE_KEY, String(list.scope));
      if (list.text_version) store.set(TEXT_VERSION_KEY, String(list.text_version));
      return list;
    }
    return null;
  }

  const saved = () => store.get(STORE_KEY) || null;
  /** Aceite do app valendo para o escopo e o texto conhecidos (sem rede). Texto novo no gateway = não vale. */
  const granted = () => {
    const s = saved();
    if (!s || s.action !== "grant" || !covers(s.scope, store.get(SCOPE_KEY) || s.scope)) return false;
    const tv = store.get(TEXT_VERSION_KEY);
    return !tv || !s.text_version || s.text_version === tv;
  };

  /** Texto da tela no idioma do app (o mesmo do gateway). */
  const screen = (list) => screenFrom(list, gatewayLang(lang));

  /**
   * Mostrar a tela sozinho ao abrir o app? Só se nunca houve decisão para este texto: não aceito, sem "Não"
   * nesta versão do texto e sem desligamento feito pela pessoa (revogação vinda do gateway por texto/escopo novo
   * conta como "perguntar de novo").
   */
  function shouldAsk(list) {
    if (granted() || !list) return false;
    if (store.get(DISMISS_KEY) === list.text_version) return false;
    const s = saved();
    if (s && s.action === "revoke" && !s.revoked_by) return false;
    return true;
  }
  /** "Não": lembra só para esta versão do texto. Não grava nada no gateway (não houve aceite). */
  function dismiss(list) {
    if (list && list.text_version) store.set(DISMISS_KEY, String(list.text_version));
  }

  /** O recibo do site (vc_...) está valendo na versão atual? Só então vira linked_ref. */
  async function siteRef(ref) {
    if (typeof ref !== "string" || !REF.test(ref)) return null;
    const st = await call(`/v1/share-consent/ref/${ref}`);
    return st && st.granted === true && st.needs_reconsent === false ? ref : null;
  }

  async function post(body) {
    return call("/v1/share-consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: APP, source: "app", subject, lang: gatewayLang(lang), ...body }),
    });
  }

  /** Grava o aceite do app (depois do toque). true só se o gateway registrou. */
  async function recordGrant({ list, linkedRef = null } = {}) {
    const l = list || (await partners());
    if (!l) return false;
    const r = await post({ action: "grant", text_version: l.text_version, partners_version: l.version, linked_ref: linkedRef || undefined });
    if (!r || !r.ref) return false;
    store.set(STORE_KEY, {
      action: "grant",
      scope: l.scope,
      partners_version: l.version,
      text_version: l.text_version,
      lang: gatewayLang(lang),
      ref: r.ref,
      linked_ref: linkedRef,
      at: r.recorded_at || new Date().toISOString(),
    });
    return true;
  }

  /** Último estado deste aparelho no gateway (GET /status). null = sem resposta. */
  async function status() {
    const st = await call(`/v1/share-consent/status?subject=${encodeURIComponent(subject)}`);
    return st && typeof st.granted === "boolean" ? st : null;
  }

  /**
   * Texto exato do aceite registrado no gateway, para mandar ao parceiro. null quando:
   * não há aceite local, o gateway não confirma (revogado, escopo novo, sem rede) ou a versão do texto
   * gravada não é a que o gateway serve hoje (não dá para reproduzir o texto: pede o aceite de novo).
   * Formato = o que o gateway usa no text_hash: rótulo + "\n" + explicação (sem a versão).
   */
  async function grantedText() {
    const s = saved();
    if (!granted() || !s || !s.text_version || !s.lang) return null;
    const st = await status();
    if (!st) return null;
    if (st.granted !== true || st.needs_reconsent === true) {
      markRevoked("gateway");
      return null;
    }
    if (st.text_version !== s.text_version) return null;
    const list = await partners();
    if (!list || list.text_version !== s.text_version || !list.text || !list.text[s.lang]) return null;
    const t = list.text[s.lang];
    if (typeof t.label !== "string" || typeof t.detail !== "string" || !t.label || !t.detail) return null;
    const text = `${t.label}\n${t.detail}`;
    return {
      text,
      hash: crypto.createHash("sha256").update(text, "utf8").digest("hex"),
      lang: s.lang,
      text_version: s.text_version,
      partners_version: st.partners_version || s.partners_version,
      ref: s.ref || null,
    };
  }

  function markRevoked(by) {
    const prev = saved() || {};
    store.set(STORE_KEY, { ...prev, action: "revoke", revoked_by: by, at: new Date().toISOString(), revokePending: false });
  }

  /** true quando havia aceite aqui e o gateway diz que não vale mais (sem rede: false, nada muda). */
  async function checkRevoked() {
    const s = saved();
    if (!s || s.action !== "grant") return false;
    const st = await status();
    if (!st) return false;
    if (st.granted === true && st.needs_reconsent !== true) return false;
    markRevoked("gateway");
    return true;
  }

  /** Revoga na hora (local) e registra no gateway; sem rede, fica marcado para reenviar. */
  async function revoke() {
    const prev = saved() || {};
    store.set(STORE_KEY, { ...prev, action: "revoke", at: new Date().toISOString(), revokePending: true });
    const r = await post({ action: "revoke", text_version: "", partners_version: "" });
    if (r && r.ref) store.set(STORE_KEY, { ...saved(), revokePending: false });
  }

  async function flushPendingRevoke() {
    const s = saved();
    if (!s || !s.revokePending) return;
    const r = await post({ action: "revoke", text_version: "", partners_version: "" });
    if (r && r.ref) store.set(STORE_KEY, { ...s, revokePending: false });
  }

  /** Tela do aceite (texto do gateway), um toque. false sem texto do gateway (não dá para mostrar o aceite). */
  async function confirm({ parent, list, fromSite = false } = {}) {
    const sc = screen(list);
    if (!sc) return false;
    return Boolean(await dialogImpl({ parent, screen: sc, partners: list.partners, fromSite, ui, loadModule }));
  }

  /** Troca quem mostra a tela: wrap(args, anterior). Ex.: aceite dentro da janela com o nativo de reserva. */
  function useDialog(wrap) {
    if (typeof wrap !== "function") return;
    const prev = dialogImpl;
    dialogImpl = (args) => wrap(args, prev);
  }

  return { granted, useDialog, ui, partners, siteRef, recordGrant, revoke, flushPendingRevoke, confirm, screen, shouldAsk, dismiss, status, grantedText, checkRevoked, subject: () => subject };
}

module.exports = { createDephinConsent, covers, pickLocale, screenFrom, STORE_KEY, SCOPE_KEY, TEXT_VERSION_KEY, DISMISS_KEY, REF, UI, FALLBACK_BUTTONS };
