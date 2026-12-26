// Script injetado SÓ quando a pessoa permite o site (chrome.scripting, sob demanda). Lê a página como dado e executa
// UMA ação por vez, que o painel já classificou e, quando preciso, a pessoa aprovou.
// Nunca lê valor de campo de senha/cartão/código, nunca digita neles (checado de novo aqui, na hora de agir).
import {
  type AgentAction,
  LIMITS,
  type PageElement,
  type PageSnapshot,
  sensitiveKind,
} from "../../../supabase/functions/_shared/vertalChatExtension/safety";

const INTERACTIVE = [
  "a[href]", "button", "input:not([type=hidden])", "textarea", "select", "summary",
  "[role=button]", "[role=link]", "[role=checkbox]", "[role=tab]", "[role=menuitem]", "[role=option]", "[role=switch]",
  "[contenteditable=''], [contenteditable=true]",
].join(",");

const REF_ATTR = "data-vertal-ref";
const clip = (s: string | null | undefined, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

function isHidden(el: Element, win: Window): boolean {
  if ((el as HTMLElement).hidden || el.getAttribute("aria-hidden") === "true") return true;
  if (el.closest("[hidden],[aria-hidden=true]")) return true;
  const st = win.getComputedStyle(el as HTMLElement);
  if (st.display === "none" || st.visibility === "hidden") return true;
  return false;
}

function labelOf(el: Element, doc: Document): string {
  const h = el as HTMLInputElement;
  const aria = el.getAttribute("aria-label");
  if (aria) return aria;
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = by.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? "").join(" ");
    if (t.trim()) return t;
  }
  if (h.labels && h.labels.length) return Array.from(h.labels).map((l) => l.textContent ?? "").join(" ");
  return h.placeholder || el.getAttribute("title") || el.getAttribute("alt") || "";
}

function textOf(el: Element): string {
  const anyEl = el as HTMLElement;
  return anyEl.innerText !== undefined && anyEl.innerText !== "" ? anyEl.innerText : el.textContent ?? "";
}

/** Texto visível da página, sem scripts/estilos e sem valores de campos. */
export function pageText(doc: Document): string {
  const body = doc.body;
  if (!body) return "";
  const inner = (body as HTMLElement).innerText;
  if (typeof inner === "string" && inner.trim()) return clip(inner, LIMITS.maxPageText);
  const clone = body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("script,style,noscript,template,svg,input,textarea,select").forEach((n) => n.remove());
  return clip(clone.textContent ?? "", LIMITS.maxPageText);
}

let refCounter = 0;

/** Foto da página como o agente a vê. Valores de campos sensíveis NUNCA entram. */
export function snapshot(doc: Document = document, win: Window = window): PageSnapshot {
  const elements: PageElement[] = [];
  const all = Array.from(doc.querySelectorAll(INTERACTIVE));
  let truncated = false;
  for (const el of all) {
    if (elements.length >= LIMITS.maxElements) { truncated = true; break; }
    if (isHidden(el, win)) continue;
    let ref = el.getAttribute(REF_ATTR);
    if (!ref || !/^e\d{1,4}$/.test(ref)) {
      ref = `e${++refCounter % 10000}`;
      el.setAttribute(REF_ATTR, ref);
    }
    const tag = el.tagName.toLowerCase();
    const input = el as HTMLInputElement;
    const type = tag === "input" ? (input.type || "text").toLowerCase() : tag === "button" ? (el.getAttribute("type") ?? "").toLowerCase() : undefined;
    const label = clip(labelOf(el, doc), LIMITS.maxLabel);
    const sens = tag === "input" || tag === "textarea" || tag === "select"
      ? sensitiveKind({ type, name: input.name, id: el.id, autocomplete: el.getAttribute("autocomplete") ?? "", label, placeholder: input.placeholder })
      : null;
    const pe: PageElement = { ref, tag };
    const role = el.getAttribute("role");
    if (role) pe.role = role.slice(0, 30);
    if (type) pe.type = type;
    if (label) pe.label = label;
    if (tag !== "input" && tag !== "textarea" && tag !== "select") {
      const t = clip(textOf(el), LIMITS.maxLabel);
      if (t) pe.text = t;
    }
    if (tag === "a") {
      const href = (el as HTMLAnchorElement).href;
      if (href && !/^javascript:/i.test(href)) pe.href = href.slice(0, 300);
    }
    if (sens) {
      pe.sensitive = sens; // sem valor, nunca
    } else if (tag === "select") {
      const sel = el as HTMLSelectElement;
      const opt = sel.selectedOptions?.[0];
      pe.value = clip(opt?.textContent ?? sel.value, 120);
    } else if (tag === "input" && (type === "checkbox" || type === "radio")) {
      pe.value = input.checked ? "checked" : "unchecked";
    } else if ((tag === "input" && type !== "file") || tag === "textarea") {
      if (input.value) pe.value = clip(input.value, 120);
    } else if (tag === "button" && type === "submit") {
      pe.type = "submit";
    }
    if (input.type === "submit" && tag === "input") pe.type = "submit";
    if ((el as HTMLButtonElement).disabled) pe.disabled = true;
    if ((input as HTMLInputElement).form || el.closest("form")) pe.inForm = true;
    elements.push(pe);
  }
  return { url: doc.location?.href ?? "", title: clip(doc.title, 200), text: pageText(doc), elements, ...(truncated ? { truncated: true } : {}) };
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function flash(el: Element, doc: Document) {
  try {
    const r = (el as HTMLElement).getBoundingClientRect();
    const box = doc.createElement("div");
    box.setAttribute("data-vertal-flash", "1");
    box.style.cssText = `position:fixed;left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;border:2px solid #a78bfa;border-radius:8px;box-shadow:0 0 0 4px rgba(167,139,250,.18);pointer-events:none;z-index:2147483647;transition:opacity .4s`;
    doc.documentElement.appendChild(box);
    setTimeout(() => { box.style.opacity = "0"; setTimeout(() => box.remove(), 450); }, 700);
  } catch {
    // só visual
  }
}

export interface PerformResult { ok: boolean; result: string }

/** Executa UMA ação na página. As ações de navegação (navigate/back/new_tab) ficam com o painel. */
export function perform(action: AgentAction, doc: Document = document, win: Window = window): PerformResult {
  if (action.type === "scroll") {
    win.scrollBy({ top: (action.direction === "up" ? -1 : 1) * Math.round((win.innerHeight || 800) * 0.8), behavior: "smooth" });
    return { ok: true, result: action.direction === "up" ? "scrolled up" : "scrolled down" };
  }
  if (!("ref" in action)) return { ok: false, result: "not_a_page_action" };
  const el = doc.querySelector(`[${REF_ATTR}="${action.ref}"]`);
  if (!el) return { ok: false, result: "element_gone" };
  const tag = el.tagName.toLowerCase();
  const input = el as HTMLInputElement;
  const sens = tag === "input" || tag === "textarea" || tag === "select"
    ? sensitiveKind({ type: input.type, name: input.name, id: el.id, autocomplete: el.getAttribute("autocomplete") ?? "", label: labelOf(el, doc), placeholder: input.placeholder })
    : null;
  if (sens && action.type !== "click") return { ok: false, result: `refused_sensitive_${sens}` };
  if ((el as HTMLButtonElement).disabled) return { ok: false, result: "disabled" };
  try { (el as HTMLElement).scrollIntoView?.({ block: "center", behavior: "instant" as ScrollBehavior }); } catch { /* ok */ }
  flash(el, doc);

  switch (action.type) {
    case "click":
      (el as HTMLElement).click();
      return { ok: true, result: `clicked ${clip(labelOf(el, doc) || textOf(el), 60)}` };
    case "type": {
      if ((el as HTMLElement).isContentEditable) {
        (el as HTMLElement).focus();
        el.textContent = action.text;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return { ok: true, result: "typed" };
      }
      if (tag !== "input" && tag !== "textarea") return { ok: false, result: "not_typable" };
      if (input.type === "password" || input.type === "file") return { ok: false, result: "refused_sensitive_password" };
      input.focus();
      setNativeValue(input, action.text);
      return { ok: true, result: "typed" };
    }
    case "select": {
      if (tag !== "select") return { ok: false, result: "not_select" };
      const sel = el as HTMLSelectElement;
      const want = action.value.trim().toLowerCase();
      const opt = Array.from(sel.options).find((o) => o.value.toLowerCase() === want || (o.textContent ?? "").trim().toLowerCase() === want);
      if (!opt) return { ok: false, result: "option_not_found" };
      sel.value = opt.value;
      sel.dispatchEvent(new Event("input", { bubbles: true }));
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      return { ok: true, result: `selected ${clip(opt.textContent, 40)}` };
    }
    case "check": {
      const isOn = input.checked ?? el.getAttribute("aria-checked") === "true";
      if (isOn !== action.checked) (el as HTMLElement).click();
      return { ok: true, result: action.checked ? "checked" : "unchecked" };
    }
    case "press_enter": {
      (el as HTMLElement).focus?.();
      for (const t of ["keydown", "keypress", "keyup"]) el.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", bubbles: true }));
      const form = (input.form ?? el.closest("form")) as HTMLFormElement | null;
      if (form && typeof form.requestSubmit === "function") form.requestSubmit();
      return { ok: true, result: "pressed enter" };
    }
    default:
      return { ok: false, result: "unsupported" };
  }
}

/** Moldura discreta enquanto o agente trabalha nesta aba. */
export function setOverlay(on: boolean, doc: Document = document) {
  const id = "vertal-agent-frame";
  const cur = doc.getElementById(id);
  if (!on) { cur?.remove(); return; }
  if (cur) return;
  const f = doc.createElement("div");
  f.id = id;
  f.style.cssText = "position:fixed;inset:0;border:2px solid rgba(167,139,250,.55);border-radius:0;pointer-events:none;z-index:2147483646;box-shadow:inset 0 0 24px rgba(124,58,237,.18)";
  doc.documentElement.appendChild(f);
}

// Registro no navegador (não roda nos testes).
declare global { interface Window { __vertalAgentReady?: boolean } }
if (typeof chrome !== "undefined" && chrome.runtime?.id && typeof window !== "undefined" && !window.__vertalAgentReady) {
  window.__vertalAgentReady = true;
  chrome.runtime.onMessage.addListener((msg: Record<string, unknown> | null, sender: chrome.runtime.MessageSender, reply: chrome.runtime.Reply) => {
    if (sender.id !== chrome.runtime.id || !msg || typeof msg !== "object") return;
    if (msg.type === "vertal.snapshot") { reply(snapshot()); return; }
    if (msg.type === "vertal.perform") { reply(perform(msg.action as AgentAction)); return; }
    if (msg.type === "vertal.overlay") { setOverlay(!!msg.on); reply({ ok: true }); return; }
  });
}
