// Preload (contextIsolation: true) — expõe ao renderer só a API genérica do Vertal Node
// (window.vertalNode). Não importa qual SDK está por baixo.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const vertalNode = {
  /** Abre a tela de consentimento do SDK (se preciso) e inicia só se o usuário aceitou. */
  activate: (opts) => ipcRenderer.invoke("vertal-node:activate", opts && opts.consentRef ? { consentRef: String(opts.consentRef) } : undefined),
  /** Primeira abertura: mostra a tela do aceite uma vez, só se ainda não houve decisão para o texto atual. */
  firstRun: () => ipcRenderer.invoke("vertal-node:first-run"),
  start: () => ipcRenderer.invoke("vertal-node:start"),
  /** Pausar: para de compartilhar; não religa sozinho até o próximo activate(). */
  stop: () => ipcRenderer.invoke("vertal-node:stop"),
  pause: () => ipcRenderer.invoke("vertal-node:stop"),
  /** Opt-out: retira o consentimento e para na hora. */
  optOut: () => ipcRenderer.invoke("vertal-node:opt-out"),
  /** { provider, enabled, deviceId, optedIn, running, signedIn } */
  status: () => ipcRenderer.invoke("vertal-node:status"),
  /** Passe o access_token da sessão Supabase depois do login (ou null ao sair). */
  setAccessToken: (token) => ipcRenderer.invoke("vertal-node:set-token", token),
  onStateChange: (callback) => {
    ipcRenderer.on("vertal-node:state", (_event, state) => callback(state));
  },
  onHeartbeat: (callback) => {
    ipcRenderer.on("vertal-node:heartbeat-result", (_event, result) => callback(result));
  },
  /** Deep link vertalnode://open (do site, via vertal.js): { appId, ref, source, consent }. Só informativo. */
  onDeepLink: (callback) => {
    ipcRenderer.on("vertal-node:deep-link", (_event, link) => callback(link));
  },
  /** Último deep link recebido antes do renderer montar (ou null). */
  pendingDeepLink: () => ipcRenderer.invoke("vertal-node:deep-link-pending"),
  /**
   * Aceite dentro da janela (renderer/dephinConsentBanner.js): o banner avisa que está montado (ready), recebe a
   * pergunta (onShow) e devolve o clique (answer). Sem banner montado, o main usa o diálogo nativo.
   */
  consent: {
    ready: () => ipcRenderer.send("vertal-node:consent-ui-ready"),
    onShow: (callback) => {
      ipcRenderer.on("vertal-node:consent-show", (_event, payload) => callback(payload));
    },
    answer: (id, accepted, partners) =>
      ipcRenderer.send("vertal-node:consent-answer", {
        id: Number(id),
        accepted: accepted === true,
        partners: Array.isArray(partners) ? partners.map(String).slice(0, 50) : undefined,
      }),
  },
};

contextBridge.exposeInMainWorld("vertalNode", vertalNode);
