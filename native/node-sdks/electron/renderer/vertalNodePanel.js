// Renderer — painel do Vertal Node (JS puro, sem framework).
//
//   import { mountVertalNodePanel } from "./node-sdks/electron/renderer/vertalNodePanel.js";
//   mountVertalNodePanel(document.getElementById("vertal-node"));
//
// Marca Vertal. O nome do fornecedor do SDK aparece só na tela de consentimento do próprio SDK,
// aberta pelo botão "Ativar" (consentimento primeiro). Interruptor de opt-out sempre visível.

import { mountDephinConsentBanner } from "./dephinConsentBanner.js";

const TEXTS = {
  pt: {
    title: "Vertal Node — ganhe compartilhando internet",
    disclosure:
      "Com a sua permissão, o Vertal Node compartilha a internet que este aparelho não usa com empresas " +
      "parceiras, e você ganha créditos Vertal. Antes de ligar, você lê o aceite completo. Desliga quando quiser.",
    activate: "ATIVAR",
    activateHint: "Abre o aviso do aceite. Nada liga antes de você clicar em \"Aceitar e ativar\".",
    share: "Compartilhar internet",
    running: "Compartilhando agora",
    stopped: "Parado",
    noConsent: "Sem consentimento — nada está sendo compartilhado.",
    disabled: "Indisponível nesta versão.",
    credited: (n) => `+${n} créditos de hoje recebidos.`,
    already: "Crédito de hoje já recebido.",
    signIn: "Entre na sua conta Vertal para receber créditos.",
  },
  en: {
    title: "Vertal Node — earn by sharing internet",
    disclosure:
      "With your permission, Vertal Node shares the internet this device isn't using with partner companies, " +
      "and you earn Vertal credits. You read the full terms before anything turns on. Turn it off anytime.",
    activate: "TURN ON",
    activateHint: "Opens the consent notice. Nothing turns on before you click \"Accept and turn on\".",
    share: "Share internet",
    running: "Sharing now",
    stopped: "Stopped",
    noConsent: "No consent — nothing is being shared.",
    disabled: "Not available in this version.",
    credited: (n) => `+${n} credits received today.`,
    already: "Today's credit already received.",
    signIn: "Sign in to your Vertal account to receive credits.",
  },
};
const TEXT = String((typeof navigator !== "undefined" && navigator.language) || "pt").toLowerCase().startsWith("pt") ? TEXTS.pt : TEXTS.en;

export function mountVertalNodePanel(root, { vertalNode = window.vertalNode } = {}) {
  root.innerHTML = `
    <section class="vertal-node">
      <h2>${TEXT.title}</h2>
      <p data-role="disclosure">${TEXT.disclosure}</p>
      <button type="button" data-role="activate"
        style="display:block;width:100%;min-height:56px;margin:12px 0 4px;border:0;border-radius:14px;cursor:pointer;
               background:linear-gradient(90deg,#7c3aed,#a855f7);color:#fff;font-size:20px;font-weight:700;letter-spacing:.08em;
               box-shadow:0 8px 24px rgba(124,58,237,.35)">${TEXT.activate}</button>
      <p data-role="activate-hint" style="margin:0 0 12px;font-size:12px;opacity:.75">${TEXT.activateHint}</p>
      <label data-role="toggle-row">
        <input type="checkbox" data-role="toggle" /> <span data-role="toggle-label">${TEXT.share}</span>
      </label>
      <p data-role="status"></p>
      <p data-role="heartbeat"></p>
    </section>`;

  const $ = (role) => root.querySelector(`[data-role="${role}"]`);
  const state = { enabled: true, optedIn: false, running: false };

  function apply(s) {
    if (!s) return;
    if (typeof s.enabled === "boolean") state.enabled = s.enabled;
    if (typeof s.optedIn === "boolean") state.optedIn = s.optedIn;
    if (typeof s.running === "boolean") state.running = s.running;
    if (typeof s.toggleLabel === "string" && s.toggleLabel) $("toggle-label").textContent = s.toggleLabel;
    render();
  }

  function render() {
    $("activate").hidden = state.optedIn || !state.enabled;
    // Interruptor sempre visível e usável: ligar = tela do aceite (se faltar); desligar = revogar na hora.
    $("toggle").checked = state.optedIn && state.running;
    $("toggle").disabled = !state.enabled;
    $("status").textContent = !state.enabled
      ? TEXT.disabled
      : !state.optedIn
        ? TEXT.noConsent
        : state.running
          ? TEXT.running
          : TEXT.stopped;
  }

  const refresh = async () => apply(await vertalNode.status());

  $("activate").addEventListener("click", async () => apply(await vertalNode.activate()));

  // Opt-out fácil: desligar o interruptor retira o consentimento (e para o SDK).
  $("toggle").addEventListener("change", async (e) => {
    apply(e.target.checked ? await vertalNode.activate() : await vertalNode.optOut());
  });

  vertalNode.onStateChange(apply);
  vertalNode.onHeartbeat((r) => {
    if (r && r.credited) $("heartbeat").textContent = TEXT.credited(r.credits);
    else if (r && r.reason === "already_credited_today") $("heartbeat").textContent = TEXT.already;
    else if (r && r.status === 401) $("heartbeat").textContent = TEXT.signIn;
  });

  // Aceite dentro da janela (visual do aviso de cookies; resumo + "rolo"). Montado antes do firstRun para que a
  // primeira tela já saia no banner; sem a API no preload, o main usa o diálogo nativo.
  mountDephinConsentBanner({ consent: vertalNode.consent });

  // Primeira abertura: a tela do aceite aparece uma vez (o main decide se ainda falta a decisão).
  void (typeof vertalNode.firstRun === "function" ? vertalNode.firstRun().then(apply, refresh) : refresh());
  return { refresh };
}
