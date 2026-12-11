// Vertal Access · accessibility settings for any app (Vertal Dev; the same choices as the Vertal Game Kit 3.9).
// Vertal-owned file: the Vibe Code agent imports it and never edits it. Works with React, Vue, Svelte or plain DOM.
//   applyAccess()            applies the saved choices (call once at start): text size, reading font (OpenDyslexic is
//                            bundled in this file — offline, SIL Open Font License 1.1, unmodified), high contrast,
//                            reduce motion, colour-blind-safe accents (CSS variables + classes on <html>)
//   openAccessibilityPanel() a small settings dialog (keyboard + screen-reader friendly) incl. key / gamepad remapping
//   defineActions({...})     the app's own actions with default key / gamepad button; onAction(name, cb) fires on either
// Classes on <html>: vertal-easy, vertal-dys, vertal-contrast, vertal-reduce, vertal-cb. CSS variable: --vertal-text-scale.
export interface AccessSettings { textScale: number; font: "standard" | "easy" | "dyslexic"; contrast: boolean; reduceMotion: boolean; colorBlind: boolean; keys: Record<string, string>; pad: Record<string, number> }
export interface ActionDef { label: string; key: string; pad?: number }
const STORE = "vertal-access";
const DEFAULTS: AccessSettings = { textScale: 1, font: "standard", contrast: false, reduceMotion: false, colorBlind: false, keys: {}, pad: {} };
const WOFF2 = "__VERTAL_OPEN_DYSLEXIC_WOFF2__";
export const OPEN_DYSLEXIC_LICENSE = "OpenDyslexic font © Abbie Gonzalez, SIL Open Font License 1.1 (unmodified).";
let actions: Record<string, ActionDef> = {};
const listeners = new Set<() => void>();

export function loadAccess(): AccessSettings {
  let s: Partial<AccessSettings> = {};
  try { s = JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { /* storage blocked */ }
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  return { ...DEFAULTS, reduceMotion: reduce, ...s, keys: { ...(s.keys ?? {}) }, pad: { ...(s.pad ?? {}) } };
}
export function saveAccess(s: AccessSettings) { try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* storage blocked */ } applyAccess(s); listeners.forEach((f) => f()); }
/** Re-render hook: called after every change (e.g. to refresh labels that show key names). */
export function onAccessChange(cb: () => void) { listeners.add(cb); return () => listeners.delete(cb); }

let styled = false;
function style() {
  if (styled || typeof document === "undefined") return; styled = true;
  const s = document.createElement("style");
  s.textContent = `@font-face{font-family:"OpenDyslexic";src:url(data:font/woff2;base64,${WOFF2}) format("woff2");font-display:swap}
html{font-size:calc(100% * var(--vertal-text-scale,1))}
html.vertal-easy body,html.vertal-easy button,html.vertal-easy input{font-family:Verdana,"Atkinson Hyperlegible",Tahoma,sans-serif!important;letter-spacing:.03em;word-spacing:.12em}
html.vertal-dys body,html.vertal-dys button,html.vertal-dys input,html.vertal-dys textarea{font-family:"OpenDyslexic",Verdana,sans-serif!important;letter-spacing:.02em;word-spacing:.1em;line-height:1.6}
html.vertal-contrast body{filter:contrast(1.15)}html.vertal-contrast :focus-visible{outline:3px solid #ffd400!important;outline-offset:2px}
html.vertal-reduce *,html.vertal-reduce *::before,html.vertal-reduce *::after{animation-duration:.001ms!important;animation-iteration-count:1!important;transition-duration:.001ms!important;scroll-behavior:auto!important}
html.vertal-cb{--vertal-ok:#1f77b4;--vertal-bad:#ff7f0e;--vertal-accent:#0072b2}
.vertal-acc-back{position:fixed;inset:0;background:rgba(10,10,14,.55);display:flex;align-items:center;justify-content:center;z-index:2147483000}
.vertal-acc{background:#fbf8f2;color:#1d1a24;width:min(460px,92vw);max-height:88vh;overflow:auto;border-radius:18px;padding:22px 22px 16px;box-shadow:0 20px 60px rgba(0,0,0,.35);font:15px/1.45 system-ui,sans-serif}
.vertal-acc h2{margin:0 0 12px;font-size:20px}.vertal-acc h3{margin:16px 0 6px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:.6}
.vertal-acc .row{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:7px 0;border-bottom:1px solid rgba(0,0,0,.06)}
.vertal-acc select,.vertal-acc button{font:inherit;border-radius:10px;border:1px solid rgba(0,0,0,.18);padding:6px 10px;background:#fff;color:inherit;min-height:36px}
.vertal-acc .keys{display:flex;gap:6px}.vertal-acc .done{margin-top:14px;width:100%;background:#1d1a24;color:#fff;border:0}`;
  document.head.appendChild(s);
}
/** Applies the saved (or given) choices to the page. Call once at start. */
export function applyAccess(s: AccessSettings = loadAccess()) {
  if (typeof document === "undefined") return; style();
  const h = document.documentElement;
  h.style.setProperty("--vertal-text-scale", String(s.textScale || 1));
  h.classList.toggle("vertal-easy", s.font === "easy"); h.classList.toggle("vertal-dys", s.font === "dyslexic");
  h.classList.toggle("vertal-contrast", !!s.contrast); h.classList.toggle("vertal-reduce", !!s.reduceMotion); h.classList.toggle("vertal-cb", !!s.colorBlind);
}

// ---------------- control remapping ----------------
/** The app's actions with their default key (KeyboardEvent.code, e.g. "KeyE", "Space") and gamepad button (0 = A …). */
export function defineActions(defs: Record<string, ActionDef>) { actions = { ...defs }; }
export function bindingOf(name: string): { key: string; pad?: number } { const s = loadAccess(), d = actions[name]; return { key: s.keys[name] ?? d?.key ?? "", pad: s.pad[name] ?? d?.pad }; }
export function keyLabel(code: string) { if (/^Key[A-Z]$/.test(code)) return code.slice(3); if (/^Digit\d$/.test(code)) return code.slice(5); return ({ Space: "Space", Enter: "Enter", Escape: "Esc", ShiftLeft: "Shift", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" } as Record<string, string>)[code] ?? code; }
export function padLabel(i?: number) { return i === undefined ? "—" : ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "Back", "Start", "L3", "R3", "↑", "↓", "←", "→"][i] ?? `#${i}`; }
/** True when this keyboard event is the player's key for the action. */
export function isAction(e: KeyboardEvent, name: string) { return e.code === bindingOf(name).key; }
/** Calls cb when the action's key or gamepad button is pressed. Returns an unsubscribe function. */
export function onAction(name: string, cb: () => void): () => void {
  const kd = (e: KeyboardEvent) => { if (!(e.target as HTMLElement)?.closest?.("input,textarea,select,.vertal-acc") && isAction(e, name)) cb(); };
  addEventListener("keydown", kd);
  let prev = false, raf = 0;
  const poll = () => { const p = navigator.getGamepads?.().find((g) => g && g.connected); const b = bindingOf(name).pad; const on = !!(p && b !== undefined && p.buttons[b]?.pressed); if (on && !prev) cb(); prev = on; raf = requestAnimationFrame(poll); };
  raf = requestAnimationFrame(poll);
  return () => { removeEventListener("keydown", kd); cancelAnimationFrame(raf); };
}

// ---------------- the panel ----------------
const T: Record<string, Record<string, string>> = {
  pt: { title: "Acessibilidade", text: "Texto", size: "Tamanho do texto", font: "Fonte de leitura", standard: "Padrão", easy: "Leitura fácil", contrast: "Alto contraste", motion: "Menos movimento", cb: "Cores para daltônicos", controls: "Controles", press: "Aperte…", reset: "Voltar ao padrão", done: "Pronto", normal: "Normal", large: "Grande", xl: "Extra grande" },
  en: { title: "Accessibility", text: "Text", size: "Text size", font: "Reading font", standard: "Standard", easy: "Easy-read", contrast: "High contrast", motion: "Reduce motion", cb: "Colour-blind safe colours", controls: "Controls", press: "Press…", reset: "Reset to default", done: "Done", normal: "Normal", large: "Large", xl: "Extra large" },
  es: { title: "Accesibilidad", text: "Texto", size: "Tamaño del texto", font: "Fuente de lectura", standard: "Estándar", easy: "Lectura fácil", contrast: "Alto contraste", motion: "Menos movimiento", cb: "Colores para daltónicos", controls: "Controles", press: "Pulsa…", reset: "Restablecer", done: "Listo", normal: "Normal", large: "Grande", xl: "Extra grande" },
};
/** Opens the accessibility dialog (language: "pt" | "en" | "es", default from <html lang>). */
export function openAccessibilityPanel(opts: { lang?: string } = {}) {
  style();
  const lang = (opts.lang ?? document.documentElement.lang ?? "en").slice(0, 2); const t = T[lang] ?? T.en;
  const back = document.createElement("div"); back.className = "vertal-acc-back";
  const box = document.createElement("div"); box.className = "vertal-acc"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", t.title);
  back.appendChild(box); document.body.appendChild(back);
  const close = () => { back.remove(); removeEventListener("keydown", esc); };
  const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !capturing) close(); };
  addEventListener("keydown", esc); back.addEventListener("click", (e) => { if (e.target === back) close(); });
  let capturing = false;
  const draw = () => {
    const s = loadAccess();
    const opt = (v: string | number, l: string, cur: unknown) => `<option value="${v}"${String(cur) === String(v) ? " selected" : ""}>${l}</option>`;
    const acts = Object.entries(actions);
    box.innerHTML = `<h2>${t.title}</h2><h3>${t.text}</h3>
      <div class="row"><label for="va-size">${t.size}</label><select id="va-size">${opt(1, t.normal, s.textScale)}${opt(1.25, t.large, s.textScale)}${opt(1.5, t.xl, s.textScale)}</select></div>
      <div class="row"><label for="va-font">${t.font}</label><select id="va-font">${opt("standard", t.standard, s.font)}${opt("easy", t.easy, s.font)}${opt("dyslexic", "OpenDyslexic", s.font)}</select></div>
      <div class="row"><label for="va-con">${t.contrast}</label><input id="va-con" type="checkbox"${s.contrast ? " checked" : ""}></div>
      <div class="row"><label for="va-mo">${t.motion}</label><input id="va-mo" type="checkbox"${s.reduceMotion ? " checked" : ""}></div>
      <div class="row"><label for="va-cb">${t.cb}</label><input id="va-cb" type="checkbox"${s.colorBlind ? " checked" : ""}></div>
      ${acts.length ? `<h3>${t.controls}</h3>${acts.map(([k, d]) => { const b = bindingOf(k); return `<div class="row"><span>${d.label}</span><span class="keys"><button data-k="${k}" aria-label="${d.label}: ${keyLabel(b.key)}">${keyLabel(b.key)}</button>${d.pad !== undefined || b.pad !== undefined ? `<button data-p="${k}" aria-label="${d.label}: ${padLabel(b.pad)}">${padLabel(b.pad)}</button>` : ""}</span></div>`; }).join("")}<button id="va-reset">${t.reset}</button>` : ""}
      <button class="done" id="va-done">${t.done}</button>`;
    const set = (patch: Partial<AccessSettings>) => saveAccess({ ...loadAccess(), ...patch });
    (box.querySelector("#va-size") as HTMLSelectElement).onchange = (e) => set({ textScale: Number((e.target as HTMLSelectElement).value) });
    (box.querySelector("#va-font") as HTMLSelectElement).onchange = (e) => set({ font: (e.target as HTMLSelectElement).value as AccessSettings["font"] });
    (box.querySelector("#va-con") as HTMLInputElement).onchange = (e) => set({ contrast: (e.target as HTMLInputElement).checked });
    (box.querySelector("#va-mo") as HTMLInputElement).onchange = (e) => set({ reduceMotion: (e.target as HTMLInputElement).checked });
    (box.querySelector("#va-cb") as HTMLInputElement).onchange = (e) => set({ colorBlind: (e.target as HTMLInputElement).checked });
    (box.querySelector("#va-done") as HTMLButtonElement).onclick = close;
    const reset = box.querySelector("#va-reset") as HTMLButtonElement | null; if (reset) reset.onclick = () => { set({ keys: {}, pad: {} }); draw(); };
    box.querySelectorAll<HTMLButtonElement>("button[data-k]").forEach((b) => b.onclick = () => {
      capturing = true; b.textContent = t.press;
      const kd = (e: KeyboardEvent) => { e.preventDefault(); removeEventListener("keydown", kd, true); capturing = false; if (e.code !== "Escape") { const s2 = loadAccess(); const name = b.dataset.k!; for (const [o, c] of Object.entries({ ...Object.fromEntries(Object.entries(actions).map(([n, d]) => [n, d.key])), ...s2.keys })) if (o !== name && c === e.code) s2.keys[o] = bindingOf(name).key; s2.keys[name] = e.code; saveAccess(s2); } draw(); };
      addEventListener("keydown", kd, true);
    });
    box.querySelectorAll<HTMLButtonElement>("button[data-p]").forEach((b) => b.onclick = () => {
      capturing = true; b.textContent = t.press; const name = b.dataset.p!; let raf = 0; let prev: boolean[] = [];
      const poll = () => { const p = navigator.getGamepads?.().find((g) => g && g.connected); const now = p ? p.buttons.map((x) => x.pressed) : []; const i = now.findIndex((v, n) => v && !prev[n]); if (prev.length && i >= 0) { capturing = false; const s2 = loadAccess(); s2.pad[name] = i; saveAccess(s2); draw(); return; } prev = now; raf = requestAnimationFrame(poll); };
      raf = requestAnimationFrame(poll); setTimeout(() => { if (capturing) { cancelAnimationFrame(raf); capturing = false; draw(); } }, 8000);
    });
    (box.querySelector("select,input,button") as HTMLElement | null)?.focus();
  };
  draw();
  return close;
}
