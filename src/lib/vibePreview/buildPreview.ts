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

export interface PreviewFile {
  path: string;
  content: string;
}

export type PreviewPlan =
  | { kind: "empty" }
  | { kind: "html"; html: string; source: "vault" | "generated_code"; entry: string }
  | { kind: "bundle"; html: string; entry: string; moduleEntries: string[]; source: "vault" };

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
 * Fica numa linha só e sem dependências.
 */
export const PREVIEW_RUNTIME = `<script data-vibe-runtime>(function(){
function mem(){var d={};return{getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null},setItem:function(k,v){d[String(k)]=String(v)},removeItem:function(k){delete d[String(k)]},clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null},get length(){return Object.keys(d).length}}}
["localStorage","sessionStorage"].forEach(function(n){var ok=true;try{var s=window[n];s.setItem("__v","1");s.removeItem("__v")}catch(e){ok=false}if(!ok){try{Object.defineProperty(window,n,{value:mem(),configurable:true})}catch(e){}}});
function show(msg){setTimeout(function(){try{var b=document.body;if(!b||(b.innerText||"").trim()||document.getElementById("__vibe_err"))return;var d=document.createElement("div");d.id="__vibe_err";d.setAttribute("style","position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#0b0b0c;color:#e8e8ea;font:14px/1.5 system-ui,sans-serif;text-align:center;z-index:2147483647");d.textContent="O app parou com um erro: "+msg+" — ele foi para a fila de correções do agente.";b.appendChild(d)}catch(e){}},400)}
function post(m){try{parent.postMessage(Object.assign({type:"vibe-preview-error"},m),"*")}catch(e){}show(String(m&&m.message||"erro"))}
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

/** Decide o que mostrar: cofre do projeto primeiro, senão o app salvo. */
export function planPreview(files: PreviewFile[], generatedCode?: string | null): PreviewPlan {
  const entry = findEntryHtml(files);
  if (entry) {
    const mods = moduleEntries(entry.content, entry.path, files);
    const inlined = inlineLocalAssets(entry.content, entry.path, files, mods);
    if (mods.length) return { kind: "bundle", html: inlined, entry: entry.path, moduleEntries: mods, source: "vault" };
    return { kind: "html", html: injectRuntime(inlined), source: "vault", entry: entry.path };
  }
  const code = typeof generatedCode === "string" ? generatedCode : "";
  if (code.trim()) return { kind: "html", html: injectRuntime(code), source: "generated_code", entry: "index.html" };
  return { kind: "empty" };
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
  const head =
    (bundle.tailwind && !/cdn\.tailwindcss\.com/.test(html) ? `<script src="https://cdn.tailwindcss.com"></script>\n` : "") +
    (bundle.css.trim() ? `<style${bundle.tailwind ? ' type="text/tailwindcss"' : ""} data-vibe-bundle>\n${escapeStyle(bundle.css)}\n</style>` : "");
  if (head) html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${head}</head>`) : `${head}${html}`;
  return injectRuntime(html);
}
