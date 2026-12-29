// Renderer — aceite de banda do Vertal Node dentro da janela, no visual do aviso de cookies dos apps Vertal
// (src/lib/vertal-consent.ts e gateway/public/sdk/v1/consent.js: mesmas cores, fonte, cantos 14px, botões em
// pílula, cartão no canto de baixo à esquerda). Fundo sólido com a mesma cor que o aviso de cookies tem sobre uma
// página escura (o .97 translúcido deixava o texto do app aparecer por trás do título na janela do Electron).
//
//   import { mountDephinConsentBanner } from "./node-sdks/electron/renderer/dephinConsentBanner.js";
//   mountDephinConsentBanner(); // antes do firstRun()
//
// Compacto (28/12/2026): uma linha (título do aceite + "Ver detalhes") e os botões do gateway "Não" / "Aceitar".
// "Ver detalhes" (ou clique na linha) abre o "rolo": resumo, texto completo do aceite (o do gateway, que é o
// registrado) e os parceiros, cada um com uma caixa JÁ MARCADA; a pessoa desmarca quem não quiser.
// Nada é gravado nem ligado antes do clique em "Aceitar" (manda os parceiros marcados). "Não" recusa tudo.
// Fechar a janela com a pergunta aberta = "Não" (consent-ui.js). Não é modal: o app continua usável.

const CSS = `
.vtc{position:fixed;z-index:2147483000;left:8px;right:8px;bottom:8px;max-width:600px;margin:0 auto;max-height:calc(100vh - 16px);overflow:auto;
box-sizing:border-box;padding:7px 8px 7px 12px;border-radius:12px;background:#f8f8f9;color:#1d1d1f;
border:1px solid rgba(0,0,0,.08);box-shadow:0 4px 18px rgba(0,0,0,.12);
font:12px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif;
-webkit-font-smoothing:antialiased;animation:vtc-in .2s ease-out}
.vtc p{margin:0;padding:0;color:inherit;font:inherit}
.vtc a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.vtn-r{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap}
.vtn-s{flex:1 1 200px;min-width:0}
.vtn-t{font-weight:600}
.vtc-b{display:flex;gap:6px;flex:none;margin-left:auto}
.vtc button{appearance:none;border:0;margin:0;cursor:pointer;border-radius:980px;padding:5px 12px;
font-family:inherit;font-size:12px;font-weight:500;line-height:1.2;transition:opacity .15s;white-space:nowrap}
.vtc button:hover{opacity:.85}
.vtc button:focus-visible,.vtc a:focus-visible,.vtc input:focus-visible,.vtc [tabindex]:focus-visible{outline:2px solid #0071e3;outline-offset:2px}
.vtc .vtc-n{background:rgba(0,0,0,.06);color:#1d1d1f}
.vtc .vtc-y{background:#1d1d1f;color:#fff}
.vtc .vtn-more{background:none;padding:0 2px;border-radius:0;font-weight:400;color:inherit;text-decoration:underline;text-underline-offset:2px}
.vtn-roll{overflow:hidden;max-height:0;opacity:0;transition:max-height .35s cubic-bezier(.2,.7,.2,1),opacity .25s ease}
.vtn-roll[data-open="1"]{max-height:min(55vh,340px);opacity:1;overflow-y:auto;margin:6px 0 2px;padding-top:6px;
border-top:1px solid rgba(0,0,0,.08)}
.vtn-roll p{margin:0 0 6px;font-size:11.5px;opacity:.9}
.vtn-roll::-webkit-scrollbar{width:8px}.vtn-roll::-webkit-scrollbar-track{background:transparent}
.vtn-roll::-webkit-scrollbar-thumb{background:rgba(0,0,0,.22);border-radius:980px;border:2px solid transparent;background-clip:padding-box}
.vtn-h{font-weight:600;opacity:1 !important}
.vtc-p{margin:0 0 6px;padding:0;list-style:none}
.vtc-p li{display:flex;gap:8px;align-items:flex-start;padding:5px 0;border-top:1px solid rgba(0,0,0,.08)}
.vtc-p li:first-child{border-top:0}
.vtc-p input{margin:1px 0 0;flex:none;width:14px;height:14px}
.vtc-p strong{display:block;font-weight:600}
.vtc-p span{display:block;opacity:.75;font-size:11px}
@media (prefers-color-scheme:dark){.vtc{background:#1b1b1f;color:#f5f5f7;border-color:rgba(255,255,255,.1)}
.vtc .vtc-n{background:rgba(255,255,255,.12);color:#f5f5f7}.vtc .vtc-y{background:#f5f5f7;color:#1d1d1f}
.vtc-p li,.vtn-roll[data-open="1"]{border-color:rgba(255,255,255,.1)}.vtn-roll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.25);background-clip:padding-box}}
@media (min-width:640px){.vtc{left:16px;right:auto;bottom:16px;margin:0;max-width:560px}}
@keyframes vtc-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.vtc,.vtn-roll{animation:none;transition:none}}
`;

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

/** Monta o banner e avisa o main. consent = window.vertalNode.consent (preload). Devolve { open(payload), close() }. */
export function mountDephinConsentBanner({ consent = window.vertalNode && window.vertalNode.consent, root = document.body } = {}) {
  if (!consent || typeof consent.onShow !== "function") return null;
  if (!document.getElementById("vertal-node-consent-css")) {
    const st = document.createElement("style");
    st.id = "vertal-node-consent-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  let box = null;
  let currentId = null;

  function close() {
    if (box) box.remove();
    box = null;
    currentId = null;
  }

  function setOpen(roll, more, open) {
    roll.dataset.open = open ? "1" : "0";
    roll.setAttribute("aria-hidden", open ? "false" : "true");
    more.setAttribute("aria-expanded", open ? "true" : "false");
    more.textContent = open ? more.dataset.hide : more.dataset.details;
    if (open) roll.scrollTop = 0;
  }

  function open(p) {
    if (!p || typeof p.id !== "number") return;
    if (box && currentId === p.id) {
      box.querySelector(".vtc-y").focus();
      return;
    }
    close();
    currentId = p.id;
    box = el("div", "vtc");
    box.id = "vertal-node-consent";
    box.setAttribute("role", "region");
    box.setAttribute("aria-live", "polite");
    box.setAttribute("aria-label", p.title);
    box.setAttribute("lang", document.documentElement.lang || "");

    const line = el("div", "vtn-r");
    const summary = el("p", "vtn-s");
    summary.append(el("span", "vtn-t", p.title), " ");
    const more = el("button", "vtn-more", p.details);
    more.type = "button";
    more.dataset.details = p.details;
    more.dataset.hide = p.hide;
    more.setAttribute("aria-controls", "vertal-node-consent-roll");
    summary.append(more);

    // O "rolo": resumo, texto completo do aceite (gateway) e os parceiros com caixas já marcadas.
    const roll = el("div", "vtn-roll");
    roll.id = "vertal-node-consent-roll";
    roll.tabIndex = 0;
    if (p.fromSite) roll.append(el("p", "", p.fromSite));
    if (p.summary) roll.append(el("p", "", p.summary));
    for (const para of String(p.body).split(/\n{2,}/)) if (para.trim()) roll.append(el("p", "", para.trim()));
    const boxes = [];
    if (Array.isArray(p.partners) && p.partners.length) {
      roll.append(el("p", "vtn-h", p.partnersLabel));
      const ul = el("ul", "vtc-p");
      p.partners.forEach((x, i) => {
        const li = el("li");
        const cb = el("input");
        cb.type = "checkbox";
        cb.id = `vtn-partner-${i}`;
        cb.checked = true; // já vem "sim"; a pessoa desmarca quem não quiser
        cb.dataset.partner = x.id || x.name;
        boxes.push(cb);
        const lab = el("label");
        lab.setAttribute("for", cb.id);
        lab.append(el("strong", "", x.name));
        const meta = el("span", "", [x.operator, x.country].filter(Boolean).join(" · "));
        if (x.privacy_url) {
          meta.append(" · ");
          const a = el("a", "", p.privacyLabel || "Privacy");
          a.href = x.privacy_url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          meta.append(a);
        }
        lab.append(meta);
        li.append(cb, lab);
        ul.append(li);
      });
      roll.append(ul);
    }
    setOpen(roll, more, false);
    const toggle = () => setOpen(roll, more, roll.dataset.open !== "1");
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      toggle();
    });
    summary.addEventListener("click", () => setOpen(roll, more, true));

    const b = el("div", "vtc-b");
    const answer = (accepted) => {
      const id = currentId;
      const partners = accepted ? boxes.filter((c) => c.checked).map((c) => c.dataset.partner) : [];
      close();
      consent.answer(id, accepted, boxes.length ? partners : undefined);
    };
    const later = el("button", "vtc-n", p.later);
    later.type = "button";
    later.addEventListener("click", () => answer(false));
    const accept = el("button", "vtc-y", p.accept);
    accept.type = "button";
    accept.addEventListener("click", () => answer(true));
    b.append(later, accept);
    line.append(summary, b);

    box.append(line, roll);
    root.appendChild(box);
  }

  consent.onShow(open);
  consent.ready();
  return { open, close };
}
