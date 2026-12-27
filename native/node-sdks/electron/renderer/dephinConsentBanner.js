// Renderer — aceite de banda do Vertal Node dentro da janela, no visual do aviso de cookies dos apps Vertal
// (src/lib/vertal-consent.ts e gateway/public/sdk/v1/consent.js: mesmas cores, fonte, cantos 14px, botões em
// pílula, cartão no canto de baixo à esquerda). Fundo sólido com a mesma cor que o aviso de cookies tem sobre uma
// página escura (o .97 translúcido deixava o texto do app aparecer por trás do título na janela do Electron).
//
//   import { mountDephinConsentBanner } from "./node-sdks/electron/renderer/dephinConsentBanner.js";
//   mountDephinConsentBanner(); // antes do firstRun()
//
// Fechado: título, resumo curto, "Aceitar e ativar" / "Agora não". Um clique em "Ver detalhes" ou no resumo abre
// o "rolo": o texto completo do aceite (o do gateway, que é o registrado) e a lista de parceiros, com rolagem.
// Não é modal: o app continua usável. Recusar é um clique, sempre visível.

const CSS = `
.vtc{position:fixed;z-index:2147483000;left:16px;right:16px;bottom:16px;max-width:420px;max-height:calc(100vh - 32px);overflow:auto;
box-sizing:border-box;padding:16px 16px 14px;border-radius:14px;background:#f8f8f9;color:#1d1d1f;
border:1px solid rgba(0,0,0,.08);box-shadow:0 8px 30px rgba(0,0,0,.12);
-webkit-backdrop-filter:saturate(180%) blur(20px);backdrop-filter:saturate(180%) blur(20px);
font:13px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif;
-webkit-font-smoothing:antialiased;animation:vtc-in .25s ease-out}
.vtc p{margin:0 0 12px;padding:0;color:inherit;font:inherit}
.vtc a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.vtc-b{display:flex;gap:8px;flex-wrap:wrap}
.vtc button{flex:1 1 auto;appearance:none;border:0;margin:0;cursor:pointer;border-radius:980px;padding:8px 12px;
font-family:inherit;font-size:13px;font-weight:500;line-height:1.2;transition:opacity .15s;white-space:nowrap}
.vtc button:hover{opacity:.85}
.vtc button:focus-visible,.vtc a:focus-visible,.vtc [tabindex]:focus-visible{outline:2px solid #0071e3;outline-offset:2px}
.vtc .vtc-n{background:rgba(0,0,0,.06);color:#1d1d1f}
.vtc .vtc-y{background:#1d1d1f;color:#fff}
.vtc-p{margin:0;padding:0;list-style:none}
.vtc-p li{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid rgba(0,0,0,.08)}
.vtc-p li:first-child{border-top:0}
.vtc-p strong{display:block;font-weight:600}
.vtc-p span{display:block;opacity:.8;font-size:12px}
.vtn-t{font-weight:600 !important;font-size:14px !important;margin-bottom:4px !important}
.vtn-s{cursor:pointer}
.vtc .vtn-more{flex:none;display:inline;background:none;padding:0;border-radius:0;font-weight:600;color:inherit;
text-decoration:underline;text-underline-offset:2px;white-space:nowrap}
.vtn-roll{overflow:hidden;max-height:0;opacity:0;margin:0 -16px;padding:0 16px;
transition:max-height .45s cubic-bezier(.2,.7,.2,1),opacity .3s ease,margin .3s ease}
.vtn-roll[data-open="1"]{max-height:min(46vh,300px);opacity:1;overflow-y:auto;margin:0 -16px 12px;
border-top:1px solid rgba(0,0,0,.08);border-bottom:1px solid rgba(0,0,0,.08);padding-top:12px;padding-bottom:4px;
-webkit-mask-image:linear-gradient(#000 calc(100% - 18px),transparent);mask-image:linear-gradient(#000 calc(100% - 18px),transparent)}
.vtn-roll p{font-size:12.5px}
.vtn-roll::-webkit-scrollbar{width:8px}.vtn-roll::-webkit-scrollbar-track{background:transparent}
.vtn-roll::-webkit-scrollbar-thumb{background:rgba(0,0,0,.22);border-radius:980px;border:2px solid transparent;background-clip:padding-box}
.vtn-h{font-weight:600 !important;margin:4px 0 4px !important}
@media (prefers-color-scheme:dark){.vtc{background:#1b1b1f;color:#f5f5f7;border-color:rgba(255,255,255,.1)}
.vtc .vtc-n{background:rgba(255,255,255,.12);color:#f5f5f7}.vtc .vtc-y{background:#f5f5f7;color:#1d1d1f}
.vtc-p li,.vtn-roll[data-open="1"]{border-color:rgba(255,255,255,.1)}.vtn-roll::-webkit-scrollbar-thumb{background:rgba(255,255,255,.25);background-clip:padding-box}}
@media (min-width:640px){.vtc{left:24px;right:auto;bottom:24px}}
@keyframes vtc-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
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

    const title = el("p", "vtn-t", p.title);
    const summary = el("p", "vtn-s");
    if (p.summary) summary.append(`${p.summary} `);
    const more = el("button", "vtn-more", p.details);
    more.type = "button";
    more.dataset.details = p.details;
    more.dataset.hide = p.hide;
    more.setAttribute("aria-controls", "vertal-node-consent-roll");
    summary.append(more);

    // O "rolo": texto completo do aceite (gateway) + parceiros, com rolagem.
    const roll = el("div", "vtn-roll");
    roll.id = "vertal-node-consent-roll";
    roll.tabIndex = 0;
    if (p.fromSite) roll.append(el("p", "", p.fromSite));
    for (const para of String(p.body).split(/\n{2,}/)) if (para.trim()) roll.append(el("p", "", para.trim()));
    if (Array.isArray(p.partners) && p.partners.length) {
      roll.append(el("p", "vtn-h", p.partnersLabel));
      const ul = el("ul", "vtc-p");
      for (const x of p.partners) {
        const li = el("li");
        const wrap = el("div");
        wrap.append(el("strong", "", x.name));
        const meta = el("span", "", [x.operator, x.country].filter(Boolean).join(" · "));
        if (x.privacy_url) {
          meta.append(" · ");
          const a = el("a", "", p.privacyLabel || "Privacy");
          a.href = x.privacy_url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          meta.append(a);
        }
        wrap.append(meta);
        li.append(wrap);
        ul.append(li);
      }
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
      close();
      consent.answer(id, accepted);
    };
    const later = el("button", "vtc-n", p.later);
    later.type = "button";
    later.addEventListener("click", () => answer(false));
    const accept = el("button", "vtc-y", p.accept);
    accept.type = "button";
    accept.addEventListener("click", () => answer(true));
    b.append(later, accept);

    box.append(title, summary, roll, b);
    root.appendChild(box);
  }

  consent.onShow(open);
  consent.ready();
  return { open, close };
}
