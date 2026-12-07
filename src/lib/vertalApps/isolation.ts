/**
 * Vertal Apps · isolamento dos apps publicados em /app/<id> (docs/VERTAL-APP-ISOLATION.md).
 *
 * O problema (achado no PR #465): a página pública /app/<id> mostra o app num iframe `srcdoc` COM
 * `allow-same-origin`. Um iframe srcdoc com essa flag roda na origem do vertal.dev, então o código do app
 * consegue ler o localStorage do site, inclusive a sessão (token) de quem estiver logado e abrir o app.
 *
 * A correção (atrás da flag VITE_VERTAL_APP_ISOLATION): o app continua no MESMO iframe srcdoc e na MESMA
 * URL, mas sem `allow-same-origin` (origem opaca). Como origem opaca não tem localStorage/cookies, uma
 * ponte pequena (script abaixo, injetado antes do código do app) dá ao app um localStorage/sessionStorage
 * próprio e um document.cookie em memória. Os dados do app são guardados pela página, no aparelho,
 * separados por app (mesma chave do Vertal Apps instalado: vertal:apps:data:<id>).
 *
 * Função pura (sem React), testada em src/test/vertal-app-isolation.test.ts.
 */
import { VERTAL_APPS_DATA_PREFIX } from "./core";

/** Conta do Laércio: lista padrão quando VITE_VERTAL_APP_ISOLATION_USER_IDS está vazia. */
export const VERTAL_APP_ISOLATION_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"];

type Env = Record<string, string | boolean | undefined>;
const ENV = (): Env => (import.meta.env ?? {}) as Env;

export function vertalAppIsolationBuildEnabled(env: Env = ENV()): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env.VITE_VERTAL_APP_ISOLATION ?? "").trim());
}

/**
 * Quem vê o app publicado isolado. Vazio = só a conta do Laércio. "*" = todo visitante, logado ou não
 * (recomendado: é uma correção de segurança). Desligado = a página fica exatamente como antes.
 */
export function vertalAppIsolationFor(userId: string | null | undefined, env: Env = ENV()): boolean {
  if (!vertalAppIsolationBuildEnabled(env)) return false;
  const raw = String(env.VITE_VERTAL_APP_ISOLATION_USER_IDS ?? "").trim();
  const ids = (raw || VERTAL_APP_ISOLATION_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (ids.includes("*")) return true;
  return !!userId && ids.includes(String(userId).toLowerCase());
}

/** sandbox de hoje (/app/<id>): o app roda com a origem do vertal.dev. Mantido só para a flag desligada. */
export const PUBLIC_APP_SANDBOX_LEGACY = "allow-scripts allow-forms allow-popups allow-same-origin allow-modals";

/** sandbox isolado: as mesmas capacidades de antes, MENOS allow-same-origin; popups saem como páginas normais. */
export const PUBLIC_APP_SANDBOX_ISOLATED = "allow-scripts allow-forms allow-popups allow-modals allow-popups-to-escape-sandbox";

/**
 * allow do iframe isolado. Antes, com a mesma origem, o app herdava microfone e localização do site
 * (Permissions-Policy: microphone=(self), geolocation=(self)); numa origem opaca isso precisa ser delegado.
 * Câmera continua bloqueada como hoje (camera=() no site).
 */
export const PUBLIC_APP_ALLOW_ISOLATED = "microphone *; geolocation *; clipboard-write *; fullscreen *; web-share *";

/**
 * CSP dentro do documento do app (meta). Só regras que não mudam apps normais: nada de plugins
 * (<object>/<embed>), <base> só da própria origem e http:// vira https:// (o navegador já bloqueia http
 * misto numa página https). frame-ancestors não vale em <meta>; a página /app/<id> já manda o do site.
 */
export const PUBLIC_APP_META_CSP = "object-src 'none'; base-uri 'self' https:; upgrade-insecure-requests";

export const ISOLATION_MARK = "data-vertal-app-isolation";

/** Limites da ponte (o app é código de terceiros: nada é confiado). */
export const ISOLATION_LIMITS = { maxKey: 512, maxValue: 500_000, maxTotalChars: 2_000_000 } as const;

export const publicAppDataKey = (id: string) => VERTAL_APPS_DATA_PREFIX + id.toLowerCase();

function jsonForScript(v: unknown): string {
  return JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/**
 * Script da ponte do app publicado. Diferente da ponte do app instalado (bridge.ts), NÃO mexe em atalhos,
 * arquivos nem notificações: o app publicado deve se comportar como hoje. Só troca o que deixa de existir
 * numa origem opaca: localStorage, sessionStorage e document.cookie.
 */
export function isolationScript(seed: { appId: string; storage: Record<string, string> }): string {
  return `<script ${ISOLATION_MARK}>(function(){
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
var jar={};
try{Object.defineProperty(document,"cookie",{configurable:true,get:function(){return Object.keys(jar).map(function(k){return k+"="+jar[k]}).join("; ")},set:function(v){var p=String(v).split(";")[0];var i=p.indexOf("=");if(i<1)return;var k=p.slice(0,i).trim();var val=p.slice(i+1).trim();if(/max-age=0|expires=thu, 01 jan 1970/i.test(String(v)))delete jar[k];else jar[k]=val}})}catch(e){}
})();</script>`;
}

/** meta CSP + ponte no começo do <head> do app (antes de qualquer script dele e da instrumentação do preview). */
export function isolatePublicAppHtml(html: string, seed: { appId: string; storage: Record<string, string> }): string {
  const tag = `<meta http-equiv="Content-Security-Policy" content="${PUBLIC_APP_META_CSP}">${isolationScript(seed)}`;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (h) => `${h}\n${tag}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (h) => `${h}<head>${tag}</head>`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${tag}</head><body>${html}</body></html>`;
}

export type StorageMessage =
  | { op: "set"; key: string; value: string }
  | { op: "remove"; key: string }
  | { op: "clear" };

/** Valida a mensagem de armazenamento vinda do app. Qualquer outra coisa é ignorada. */
export function parseStorageMessage(data: unknown): StorageMessage | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (d.type !== "vtl:storage") return null;
  if (d.op === "clear") return { op: "clear" };
  if (typeof d.key !== "string" || !d.key || d.key.length > ISOLATION_LIMITS.maxKey) return null;
  if (d.op === "remove") return { op: "remove", key: d.key };
  if (d.op === "set" && typeof d.value === "string" && d.value.length <= ISOLATION_LIMITS.maxValue) return { op: "set", key: d.key, value: d.value };
  return null;
}

/** Aplica a mensagem (função pura). Passou do limite total = mantém os dados como estavam. */
export function applyStorage(data: Record<string, string>, msg: StorageMessage): Record<string, string> {
  if (msg.op === "clear") return {};
  const next = { ...data };
  if (msg.op === "remove") delete next[msg.key];
  else next[msg.key] = msg.value;
  return JSON.stringify(next).length > ISOLATION_LIMITS.maxTotalChars ? data : next;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readPublicAppData(storage: StorageLike | null | undefined, id: string): Record<string, string> {
  try {
    const raw = storage?.getItem(publicAppDataKey(id));
    const obj = raw ? (JSON.parse(raw) as unknown) : {};
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export function writePublicAppData(storage: StorageLike | null | undefined, id: string, data: Record<string, string>): boolean {
  const raw = JSON.stringify(data);
  if (raw.length > ISOLATION_LIMITS.maxTotalChars) return false;
  try {
    storage?.setItem(publicAppDataKey(id), raw);
    return true;
  } catch {
    return false;
  }
}
