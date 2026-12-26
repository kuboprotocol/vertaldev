/**
 * Vertal Apps · ponte entre o app (iframe isolado, origem opaca) e a moldura do Vertal no aparelho.
 *
 * O app NÃO tem acesso ao vertal.dev (sem allow-same-origin): tudo o que ele pede passa por postMessage e a
 * moldura decide com base nas permissões que o dono ligou. O que a ponte dá ao app:
 *  - localStorage/sessionStorage que funcionam (os dados do app ficam guardados no aparelho, só deste app);
 *  - window.vertal.notify(título, {body}) e um Notification compatível (só com a permissão "Notificações");
 *  - seletor de arquivos e download só com a permissão "Arquivos" (sem ela o clique é bloqueado e avisado);
 *  - evento "vertal:share" quando alguém compartilha algo para o app (share target do Android/ChromeOS);
 *  - atalhos Ctrl/⌘+K (menu) e Ctrl/⌘+Shift+U (atualizar) mesmo com o foco dentro do app.
 */
import type { AppPermissions } from "./core";

export const BRIDGE_MARK = "data-vertal-apps-bridge";

export interface BridgeSeed {
  appId: string;
  storage: Record<string, string>;
  permissions: AppPermissions;
  notificationPermission: "granted" | "denied" | "default";
  lang: string;
}

/** Mensagens que o app pode mandar para a moldura. Qualquer outra coisa é ignorada. */
export type BridgeMessage =
  | { type: "vtl:storage"; op: "set"; key: string; value: string }
  | { type: "vtl:storage"; op: "remove"; key: string }
  | { type: "vtl:storage"; op: "clear" }
  | { type: "vtl:notify"; title: string; body?: string; tag?: string }
  | { type: "vtl:ask"; what: "notifications" }
  | { type: "vtl:blocked"; what: "files" }
  | { type: "vtl:key"; action: "menu" | "update" | "close-menu" };

const MAX_KEY = 512;
const MAX_VALUE = 500_000;
const MAX_TITLE = 120;
const MAX_BODY = 400;

/** Valida e corta o que veio do app (ele é código de terceiros: nada é confiado). */
export function parseBridgeMessage(data: unknown): BridgeMessage | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  switch (d.type) {
    case "vtl:storage":
      if (d.op === "clear") return { type: "vtl:storage", op: "clear" };
      if (typeof d.key !== "string" || !d.key || d.key.length > MAX_KEY) return null;
      if (d.op === "remove") return { type: "vtl:storage", op: "remove", key: d.key };
      if (d.op === "set" && typeof d.value === "string" && d.value.length <= MAX_VALUE) return { type: "vtl:storage", op: "set", key: d.key, value: d.value };
      return null;
    case "vtl:notify": {
      const title = String(d.title ?? "").trim().slice(0, MAX_TITLE);
      if (!title) return null;
      const body = typeof d.body === "string" ? d.body.slice(0, MAX_BODY) : undefined;
      const tag = typeof d.tag === "string" ? d.tag.slice(0, 64) : undefined;
      return { type: "vtl:notify", title, body, tag };
    }
    case "vtl:ask":
      return d.what === "notifications" ? { type: "vtl:ask", what: "notifications" } : null;
    case "vtl:blocked":
      return d.what === "files" ? { type: "vtl:blocked", what: "files" } : null;
    case "vtl:key":
      return d.action === "menu" || d.action === "update" || d.action === "close-menu" ? { type: "vtl:key", action: d.action } : null;
    default:
      return null;
  }
}

/** Aplica uma mensagem de armazenamento aos dados do app (função pura). */
export function applyStorageMessage(data: Record<string, string>, msg: Extract<BridgeMessage, { type: "vtl:storage" }>): Record<string, string> {
  if (msg.op === "clear") return {};
  const next = { ...data };
  if (msg.op === "remove") delete next[msg.key];
  else next[msg.key] = msg.value;
  return next;
}

/** Limite simples de notificações: no máximo 1 a cada `gapMs` por app (evita app que spamma o aparelho). */
export function makeNotifyLimiter(gapMs = 3000, now: () => number = () => Date.now()) {
  let last = -Infinity;
  return () => {
    const t = now();
    if (t - last < gapMs) return false;
    last = t;
    return true;
  };
}

function jsonForScript(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** Script da ponte (roda dentro do app, antes de qualquer código dele). */
export function bridgeScript(seed: BridgeSeed): string {
  return `<script ${BRIDGE_MARK}>(function(){
var SEED=${jsonForScript(seed)};
function post(m){try{parent.postMessage(m,"*")}catch(e){}}
function makeStore(initial,persist){var d=Object.assign({},initial);var api={
getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},
setItem:function(k,v){k=String(k);v=String(v);d[k]=v;if(persist)post({type:"vtl:storage",op:"set",key:k,value:v})},
removeItem:function(k){k=String(k);delete d[k];if(persist)post({type:"vtl:storage",op:"remove",key:k})},
clear:function(){d={};if(persist)post({type:"vtl:storage",op:"clear"})},
key:function(i){return Object.keys(d)[i]||null}};
Object.defineProperty(api,"length",{get:function(){return Object.keys(d).length}});return api}
try{Object.defineProperty(window,"localStorage",{value:makeStore(SEED.storage,true),configurable:true})}catch(e){}
try{Object.defineProperty(window,"sessionStorage",{value:makeStore({},false),configurable:true})}catch(e){}
var perms=SEED.permissions||{};
var notifPerm=perms.notifications?SEED.notificationPermission:"default";
function VNotification(title,opts){opts=opts||{};if(VNotification.permission==="granted")post({type:"vtl:notify",title:String(title||""),body:opts.body?String(opts.body):undefined,tag:opts.tag?String(opts.tag):undefined});this.title=title;this.close=function(){}}
Object.defineProperty(VNotification,"permission",{get:function(){return notifPerm}});
VNotification.requestPermission=function(cb){post({type:"vtl:ask",what:"notifications"});var p=Promise.resolve(notifPerm);if(typeof cb==="function")p.then(cb);return p};
try{Object.defineProperty(window,"Notification",{value:VNotification,configurable:true,writable:true})}catch(e){}
var shareCbs=[];
window.vertal={appId:SEED.appId,lang:SEED.lang,permissions:Object.assign({},perms),
notify:function(title,opts){opts=opts||{};if(!perms.notifications){post({type:"vtl:ask",what:"notifications"});return false}post({type:"vtl:notify",title:String(title||""),body:opts.body?String(opts.body):undefined,tag:opts.tag?String(opts.tag):undefined});return true},
onShare:function(cb){if(typeof cb==="function")shareCbs.push(cb)},
files:{open:function(o){o=o||{};return new Promise(function(res,rej){if(!perms.files){post({type:"vtl:blocked",what:"files"});rej(new Error("files_not_allowed"));return}var i=document.createElement("input");i.type="file";if(o.accept)i.accept=String(o.accept);if(o.multiple)i.multiple=true;i.style.display="none";i.setAttribute("data-vertal-ok","1");i.onchange=function(){res(Array.prototype.slice.call(i.files||[]));i.remove()};document.body.appendChild(i);i.click()})},
save:function(name,data,type){if(!perms.files){post({type:"vtl:blocked",what:"files"});return false}var b=data instanceof Blob?data:new Blob([data],{type:type||"application/octet-stream"});var a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=String(name||"arquivo");document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1000);return true}}};
document.addEventListener("click",function(e){if(perms.files)return;var t=e.target;var el=t&&t.closest&&(t.closest('input[type="file"]')||t.closest("label"));if(!el)return;var input=el.tagName==="INPUT"?el:(el.control||(el.htmlFor&&document.getElementById(el.htmlFor)));if(input&&input.type==="file"&&!input.getAttribute("data-vertal-ok")){e.preventDefault();e.stopPropagation();post({type:"vtl:blocked",what:"files"})}},true);
try{if(!perms.files&&window.showOpenFilePicker)window.showOpenFilePicker=function(){post({type:"vtl:blocked",what:"files"});return Promise.reject(new DOMException("files_not_allowed","NotAllowedError"))}}catch(e){}
document.addEventListener("keydown",function(e){var mod=e.ctrlKey||e.metaKey;var k=(e.key||"").toLowerCase();if(mod&&!e.shiftKey&&k==="k"){e.preventDefault();post({type:"vtl:key",action:"menu"})}else if(mod&&e.shiftKey&&k==="u"){e.preventDefault();post({type:"vtl:key",action:"update"})}},true);
window.addEventListener("message",function(e){if(e.source!==parent)return;var d=e.data||{};if(d.type==="vtl:share"&&d.data){var detail={title:String(d.data.title||""),text:String(d.data.text||""),url:String(d.data.url||"")};shareCbs.forEach(function(cb){try{cb(detail)}catch(x){}});window.dispatchEvent(new CustomEvent("vertal:share",{detail:detail}))}});
})();</script>`;
}

/** Coloca a ponte no começo do <head> do app (antes do runtime do preview e de qualquer script do app). */
export function injectBridge(html: string, seed: BridgeSeed): string {
  const tag = bridgeScript(seed);
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (h) => `${h}\n${tag}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (h) => `${h}<head>${tag}</head>`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${tag}</head><body>${html}</body></html>`;
}
