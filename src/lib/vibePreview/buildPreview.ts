/**
 * Vibe Code · Preview instantâneo (2026-12-05).
 *
 * Monta o documento do preview NO NAVEGADOR, a partir dos arquivos do projeto atual (cofre
 * vibe_project_files) ou do app salvo (projects.generated_code). Não precisa de E2B nem de servidor:
 *  - app de um arquivo HTML: vai direto;
 *  - HTML com CSS/JS locais: <link>/<script src> locais viram <style>/<script> inline;
 *  - Vite/React/TS (script type=module apontando para .tsx/.ts/.jsx): pede o empacotamento no navegador
 *    (bundle.ts, esbuild-wasm) e cai numa mensagem clara se não der.
 *
 * Tudo roda num iframe com sandbox SEM allow-same-origin (o app nunca lê a sessão do Vertal Dev).
 * Como a origem é opaca, localStorage/sessionStorage lançam erro: o runtime injetado troca por memória.
 * Erros do app vão para a fila "Corrigir erros" (postMessage vibe-preview-error).
 *
 * Módulo PURO (sem rede, sem DOM): testado em src/test/vibe-instant-preview.test.ts.
 */

import { PREVIEW_ENV_ERROR_SOURCE } from "./env"; // VIBE_PREVIEW_ENV: erro de configuração ausente não vai para a fila

export interface PreviewFile {
  path: string;
  content: string;
}

export type PreviewPlan =
  | { kind: "empty" }
  | { kind: "html"; html: string; source: "vault" | "generated_code"; entry: string }
  | { kind: "bundle"; html: string; entry: string; moduleEntries: string[]; source: "vault"; extraFiles?: PreviewFile[] };

const REMOTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i; // http:, https:, data:, blob:, //cdn…
const MODULE_EXT = /\.(tsx?|jsx|mts|cts)$/i;

/** "./a/../b.css", "/b.css" → "b.css" (relativo ao diretório do HTML). */
export function resolvePath(fromDir: string, ref: string): string {
  const clean = ref.split(/[?#]/)[0];
  const parts = (clean.startsWith("/") ? clean : `${fromDir ? `${fromDir}/` : ""}${clean}`).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (!p || p === ".") continue;
    if (p === "..") out.pop();
    else out.push(p);
  }
  return out.join("/");
}

const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

/** Último conteúdo de cada caminho (o cofre guarda versões). Linhas vêm com version. */
export function latestFiles(rows: Array<{ path: string; content: string; version?: number | null }>): PreviewFile[] {
  const best = new Map<string, { content: string; version: number }>();
  for (const r of rows) {
    if (!r || typeof r.path !== "string" || typeof r.content !== "string") continue;
    const path = r.path.replace(/^\.?\/+/, "");
    const v = typeof r.version === "number" ? r.version : 0;
    const cur = best.get(path);
    if (!cur || v >= cur.version) best.set(path, { content: r.content, version: v });
  }
  return [...best.entries()].map(([path, { content }]) => ({ path, content })).sort((a, b) => a.path.localeCompare(b.path));
}

/** index.html na raiz → public/index.html → primeiro .html. */
export function findEntryHtml(files: PreviewFile[]): PreviewFile | null {
  const html = files.filter((f) => /\.html?$/i.test(f.path) && f.content.trim());
  return (
    html.find((f) => f.path.toLowerCase() === "index.html") ??
    html.find((f) => f.path.toLowerCase() === "public/index.html") ??
    html.find((f) => f.path.toLowerCase() === "src/index.html") ??
    html[0] ??
    null
  );
}

const escapeScript = (js: string) => js.replace(/<\/script/gi, "<\\/script");
const escapeStyle = (css: string) => css.replace(/<\/style/gi, "<\\/style");

/** Scripts type=module locais que apontam para TS/TSX/JSX (precisam de empacotamento). */
export function moduleEntries(html: string, htmlPath: string, files: PreviewFile[]): string[] {
  const out: string[] = [];
  const have = new Set(files.map((f) => f.path));
  const re = /<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const attrs = `${m[1]} ${m[3]}`;
    const src = m[2];
    if (REMOTE.test(src)) continue;
    const p = resolvePath(dirOf(htmlPath), src);
    const isModule = /\btype\s*=\s*["']?module/i.test(attrs);
    if (MODULE_EXT.test(p) || (isModule && have.has(p) && /\bimport\s[^;]*from\s*["'][^./]/.test(files.find((f) => f.path === p)?.content ?? ""))) out.push(p);
  }
  return out;
}

/** <link rel=stylesheet href=local> e <script src=local.js> viram inline. Referências que não existem ficam como estão. */
export function inlineLocalAssets(html: string, htmlPath: string, files: PreviewFile[], skip: string[] = []): string {
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const base = dirOf(htmlPath);
  let out = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href || REMOTE.test(href)) return tag;
    const css = byPath.get(resolvePath(base, href));
    return css === undefined ? tag : `<style data-vibe-inline="${resolvePath(base, href)}">\n${escapeStyle(css)}\n</style>`;
  });
  out = out.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, a1: string, src: string, a2: string) => {
    if (REMOTE.test(src)) return tag;
    const p = resolvePath(base, src);
    if (skip.includes(p)) return tag;
    const js = byPath.get(p);
    if (js === undefined) return tag;
    return `<script${a1}${a2} data-vibe-inline="${p}">\n${escapeScript(js)}\n</script>`;
  });
  return out;
}

/**
 * Roda antes de tudo dentro do iframe: storage em memória (origem opaca) e relato de erros ao pai.
 * VIBE_PREVIEW_STUCK (10/12/2026): na origem opaca navigator.locks.request rejeita com SecurityError; o login do
 * Supabase (auth-js usa Web Locks) nunca terminava e o app ficava em "Carregando…". Aqui vira uma fila em memória.
 * Fica numa linha só e sem dependências.
 */
export const PREVIEW_RUNTIME = `<script data-vibe-runtime>(function(){
function mem(){var d={};return{getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[String(k)]=String(v)},removeItem:function(k){delete d[String(k)]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}
["localStorage","sessionStorage"].forEach(function(n){var ok=true;try{var s=window[n];s.setItem("__v","1");s.removeItem("__v")}catch(e){ok=false}if(!ok){try{Object.defineProperty(window,n,{value:mem(),configurable:true})}catch(e){}}});
if(String(window.origin)==="null"&&navigator.locks){try{var H={},Q={};Object.defineProperty(navigator,"locks",{configurable:true,value:{request:function(n,o,cb){if(typeof o==="function"){cb=o;o={}}o=o||{};n=String(n);if(o.ifAvailable&&H[n])return Promise.resolve().then(function(){return cb(null)});var prev=Q[n]||Promise.resolve(),run=prev.catch(function(){}).then(function(){H[n]=1;return cb({name:n,mode:o.mode||"exclusive"})});var done=run.then(function(){},function(){});Q[n]=done;done.then(function(){if(Q[n]===done){delete Q[n];delete H[n]}});return run},query:function(){return Promise.resolve({held:Object.keys(H).map(function(k){return{name:k,mode:"exclusive"}}),pending:[]})}}})}catch(e){}}
function show(msg,env){setTimeout(function(){try{var b=document.body;if(!b||(b.innerText||"").trim()||document.getElementById("__vibe_err"))return;var d=document.createElement("div");d.id="__vibe_err";d.setAttribute("style","position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#0b0b0c;color:#e8e8ea;font:14px/1.5 system-ui,sans-serif;text-align:center;z-index:2147483647");d.textContent=env?"Preview: este app precisa de uma configuração de servidor que não existe aqui ("+msg+"). O código está salvo e isso não foi para a fila de correções.":"O app parou com um erro: "+msg+" — ele foi para a fila de correções do agente.";b.appendChild(d)}catch(e){}},400)}
var ENV=new RegExp(${JSON.stringify(PREVIEW_ENV_ERROR_SOURCE)},"i"),NET=/Failed to fetch|NetworkError|Load failed|ERR_NAME_NOT_RESOLVED|Unexpected token '?<'?/i;
function post(m){var t=String(m&&m.message||"")+" "+String(m&&m.stack||"");var env=ENV.test(t)||(window.__vibePreviewServer&&NET.test(t));try{parent.postMessage(Object.assign({type:env?"vibe-preview-notice":"vibe-preview-error"},m),"*")}catch(e){}show(String(m&&m.message||"erro"),env)}
window.addEventListener("error",function(e){post({message:String(e.message||"Erro no app"),filename:e.filename||undefined,lineno:typeof e.lineno==="number"?e.lineno:undefined,stack:e.error&&e.error.stack?String(e.error.stack).slice(0,1500):undefined})});
window.addEventListener("unhandledrejection",function(e){var r=e.reason;post({message:"Promise rejeitada: "+String(r&&r.message||r),stack:r&&r.stack?String(r.stack).slice(0,1500):undefined})});
document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href")||"";if(h.charAt(0)==="#"){e.preventDefault();var t=h.length>1&&document.getElementById(decodeURIComponent(h.slice(1)));if(t)t.scrollIntoView({behavior:"smooth"});else if(h==="#"||h==="#top")window.scrollTo({top:0,behavior:"smooth"});}},true);
})();</script>`;

/** Põe o runtime no começo do <head> (ou do documento, se não houver head). */
export function injectRuntime(html: string): string {
  if (html.includes("data-vibe-runtime")) return html;
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (h) => `${h}\n${PREVIEW_RUNTIME}`);
  if (/<html\b[^>]*>/i.test(html)) return html.replace(/<html\b[^>]*>/i, (h) => `${h}<head>${PREVIEW_RUNTIME}</head>`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${PREVIEW_RUNTIME}</head><body>${html}</body></html>`;
}

// VIBE_PREVIEW_ENV (2026-12-07): projetos sem <script type=module> (CRA com public/index.html, só src/main.tsx,
// estilo Next com app/page.tsx) também montam no Preview, em vez de tela vazia ou app salvo antigo.
const ROOT_ENTRY = ["src/main.tsx", "src/main.jsx", "src/main.ts", "src/main.js", "src/index.tsx", "src/index.jsx", "src/index.js", "src/index.ts"];
const NEXT_PAGE = ["app/page.tsx", "app/page.jsx", "app/page.js", "src/app/page.tsx", "src/app/page.jsx", "src/app/page.js", "pages/index.tsx", "pages/index.jsx", "pages/index.js", "src/pages/index.tsx", "src/pages/index.jsx", "src/pages/index.js"];
export const SYNTH_ENTRY = "__vertal_preview__/entry.tsx";
const BASE_HTML = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preview</title></head><body><div id="root"></div></body></html>`;

/** Arquivo de entrada do React montado pelo próprio projeto (src/main.tsx, src/index.tsx…). */
export function rootModuleEntry(files: PreviewFile[]): string | null {
  return ROOT_ENTRY.find((p) => /createRoot|ReactDOM\.render|\brender\(|hydrateRoot|createApp\(|\.mount\(/.test(files.find((f) => f.path === p)?.content ?? "")) ?? null;
}

/** Página estilo Next (app/page.tsx ou pages/index.tsx) + CSS global, montadas num entry sintético. */
export function nextLikeEntry(files: PreviewFile[]): { page: string; extra: PreviewFile } | null {
  const have = new Set(files.map((f) => f.path));
  const page = NEXT_PAGE.find((p) => have.has(p));
  if (!page) return null;
  const dir = page.slice(0, page.lastIndexOf("/"));
  const css = [`${dir}/globals.css`, "app/globals.css", "src/app/globals.css", "styles/globals.css", "src/styles/globals.css"].find((p) => have.has(p));
  const content = [
    css ? `import "/${css}";` : "",
    `import { createRoot } from "react-dom/client";`,
    `import Page from "/${page}";`,
    `createRoot(document.getElementById("root")!).render(<Page />);`,
  ].filter(Boolean).join("\n");
  return { page, extra: { path: SYNTH_ENTRY, content } };
}

const appendModule = (html: string, entry: string) => {
  const tag = `<script type="module" src="/${entry}"></script>`;
  const i = html.toLowerCase().lastIndexOf("</body>");
  return i >= 0 ? `${html.slice(0, i)}${tag}${html.slice(i)}` : `${html}${tag}`;
};

/** Decide o que mostrar: cofre do projeto primeiro, senão o app salvo. */
export function planPreview(files: PreviewFile[], generatedCode?: string | null): PreviewPlan {
  const entry = findEntryHtml(files);
  if (!entry) { // VIBE_PREVIEW_ENV: sem index.html, mas com app React/Next no cofre
    const next = nextLikeEntry(files);
    if (next) return { kind: "bundle", html: appendModule(BASE_HTML, SYNTH_ENTRY), entry: "index.html", moduleEntries: [SYNTH_ENTRY], source: "vault", extraFiles: [next.extra] };
    const root = rootModuleEntry(files);
    if (root) return { kind: "bundle", html: appendModule(BASE_HTML, root), entry: "index.html", moduleEntries: [root], source: "vault" };
  }
  if (entry) {
    const mods = moduleEntries(entry.content, entry.path, files);
    if (!mods.length && /id\s*=\s*["'](root|app)["']/i.test(entry.content)) { // VIBE_PREVIEW_ENV: CRA (public/index.html sem script)
      const root = rootModuleEntry(files);
      if (root) return { kind: "bundle", html: inlineLocalAssets(appendModule(entry.content, root), entry.path, files, [root]), entry: entry.path, moduleEntries: [root], source: "vault" };
    }
    const inlined = inlineLocalAssets(entry.content, entry.path, files, mods);
    if (mods.length) return { kind: "bundle", html: inlined, entry: entry.path, moduleEntries: mods, source: "vault" };
    return { kind: "html", html: injectRuntime(inlined), source: "vault", entry: entry.path };
  }
  const code = typeof generatedCode === "string" ? generatedCode : "";
  if (code.trim()) return { kind: "html", html: injectRuntime(code), source: "generated_code", entry: "index.html" };
  return { kind: "empty" };
}

/** Tailwind v4 no Preview (fase 8, 10/12): CSS-first (@import "tailwindcss", @theme, @utility, @custom-variant, @plugin) sem @tailwind v3. */
export const TAILWIND4_BROWSER = "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4";
export function isTailwind4Css(css: string): boolean {
  return /@import\s+(url\()?["']tailwindcss["']|@theme\b|@utility\s|@custom-variant\s|@plugin\s/.test(css) && !/@tailwind\s+(base|components|utilities)\b/.test(css);
}
export function stripTailwindImport(css: string): string {
  return css.replace(/@import\s+(url\()?["']tailwindcss["']\)?[^;\n]*;?/g, "");
}

/** Troca os <script src> empacotados pelo bundle e acrescenta CSS (e Tailwind via CDN, se o projeto usa). */
export function applyBundle(plan: Extract<PreviewPlan, { kind: "bundle" }>, bundle: { js: string; css: string; tailwind: boolean }): string {
  let html = plan.html;
  let placed = false;
  const base = dirOf(plan.entry);
  html = html.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, _a1: string, src: string) => {
    if (REMOTE.test(src) || !plan.moduleEntries.includes(resolvePath(base, src))) return tag;
    if (placed) return "";
    placed = true;
    return `<script type="module" data-vibe-bundle>\n${escapeScript(bundle.js)}\n</script>`;
  });
  if (!placed) html = html.replace(/<\/body>/i, `<script type="module" data-vibe-bundle>\n${escapeScript(bundle.js)}\n</script></body>`);
  // Tailwind v4 (@import "tailwindcss" / @theme): o Play CDN v3 não entende → app sem cores/fontes do tema (e o QA visual via
  // texto "invisível"). v4 usa o @tailwindcss/browser e tira o @import (o navegador buscaria /tailwindcss → 404).
  const tw4 = bundle.tailwind && isTailwind4Css(bundle.css);
  if (tw4) html = html.replace(/<script\b[^>]*\bsrc\s*=\s*["']https:\/\/cdn\.tailwindcss\.com[^"']*["'][^>]*>\s*<\/script>\s*/gi, "");
  const css = tw4 ? stripTailwindImport(bundle.css) : bundle.css;
  const twScript = !bundle.tailwind ? "" : tw4
    ? (/@tailwindcss\/browser/.test(html) ? "" : `<script src="${TAILWIND4_BROWSER}"></script>\n`)
    : (/cdn\.tailwindcss\.com/.test(html) ? "" : `<script src="https://cdn.tailwindcss.com"></script>\n`);
  const head =
    twScript +
    (css.trim() ? `<style${bundle.tailwind ? ' type="text/tailwindcss"' : ""} data-vibe-bundle>\n${escapeStyle(css)}\n</style>` : "");
  if (head) html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${head}</head>`) : `${head}${html}`;
  return injectRuntime(html);
}
