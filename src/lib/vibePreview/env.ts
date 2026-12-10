/**
 * Vibe Code · variáveis de ambiente e rotas de servidor no Preview instantâneo (VIBE_PREVIEW_ENV, 2026-12-07).
 *
 * Caso real (Laércio, 07/12 21:46): depois de "integrar a rota do servidor", o app passou a fazer
 * createClient(import.meta.env.VITE_SUPABASE_URL, …) e o Preview quebrou com "supabaseUrl is required" —
 * o preview montava import.meta.env só com MODE/DEV/PROD, então TODA variável pública vinha vazia.
 *
 * Regra genérica (qualquer app/landing feita no Vibe Code ou pelo Vertal Chat):
 *  1. Valores reais primeiro: o que o projeto declara nos arquivos .env (.env, .env.local, .env.development,
 *     .env.development.local — mesma ordem do Vite) + o que vier da conexão de backend do projeto (`provided`).
 *     Só variáveis PÚBLICAS (VITE_, NEXT_PUBLIC_, REACT_APP_, PUBLIC_, EXPO_PUBLIC_, GATSBY_). Nunca segredo de servidor.
 *  2. Variável pública que o código lê e que não existe → valor SUBSTITUTO só no Preview (host .invalid /
 *     "preview-sem-backend"), para o SDK (Supabase, Firebase, new URL(...)) inicializar sem derrubar a tela.
 *     O Preview avisa quais são. O app publicado nunca recebe substituto.
 *  3. Rotas de servidor (supabase/functions, api/, server/, Express, rotas de API estilo Next) não rodam no navegador:
 *     aviso claro e, quando o sandbox completo (E2B) está configurado, o Preview troca para ele sozinho.
 *
 * Módulo PURO (sem rede, sem DOM). Testes: src/test/vibe-preview-env.test.ts e vibe-preview-template-matrix.test.ts.
 */
import type { PreviewFile } from "./buildPreview";

export const PUBLIC_ENV_RE = /^(VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_|EXPO_PUBLIC_|GATSBY_)[A-Z0-9_]+$/;
/** Arquivos .env que o Vite lê em desenvolvimento, na ordem (o último vence). */
export const DOTENV_FILES = [".env", ".env.local", ".env.development", ".env.development.local"];
/** Host reservado (.invalid nunca resolve): chamadas ao "backend" falham na hora, sem ir a lugar nenhum. */
export const PREVIEW_STUB_URL = "https://preview-sem-backend.vertal.invalid";
export const PREVIEW_STUB_VALUE = "preview-sem-backend";

/** KEY=valor, aspas opcionais, comentários e "export " ignorados. */
export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, "");
    out[m[1]] = v;
  }
  return out;
}

export const isPublicEnvName = (k: string) => PUBLIC_ENV_RE.test(k);
const clean = (p: string) => p.replace(/^\.?\/+/, "");
const isCode = (p: string) => /\.(m?[jt]sx?|cjs|vue|svelte|html?)$/i.test(p) && !/(^|\/)(node_modules|dist|build)\//.test(p);

/** Variáveis públicas declaradas nos .env do projeto (vazias contam como ausentes). */
export function projectEnvFromFiles(files: PreviewFile[]): Record<string, string> {
  const byPath = new Map(files.map((f) => [clean(f.path), f.content]));
  const out: Record<string, string> = {};
  for (const name of DOTENV_FILES) {
    const text = byPath.get(name);
    if (text === undefined) continue;
    for (const [k, v] of Object.entries(parseDotEnv(text))) if (isPublicEnvName(k) && v !== "") out[k] = v;
  }
  return out;
}

/** Caminho de código que só roda no servidor (não no navegador). */
export function isServerPath(p: string): boolean {
  const path = clean(p);
  return /^(supabase\/functions|functions|netlify\/functions|api|server|backend|pages\/api|src\/pages\/api|app\/api|src\/app\/api|src\/server)\//.test(path) ||
    /^(server|app\.server|index\.server)\.(m?[jt]s)$/.test(path) ||
    /(^|\/)route\.(m?[jt]s)$/.test(path);
}

/** Variáveis públicas que o código do app lê (import.meta.env.X, process.env.X, import.meta.env["X"]). */
export function referencedPublicEnv(files: PreviewFile[]): string[] {
  const names = new Set<string>();
  const res = [
    /import\.meta\.env\.([A-Z][A-Z0-9_]+)/g,
    /import\.meta\.env\[\s*["']([A-Z][A-Z0-9_]+)["']\s*\]/g,
    /process\.env\.([A-Z][A-Z0-9_]+)/g,
    /process\.env\[\s*["']([A-Z][A-Z0-9_]+)["']\s*\]/g,
  ];
  for (const f of files) {
    if (!isCode(f.path) || isServerPath(f.path)) continue;
    for (const re of res) for (const m of f.content.matchAll(re)) if (isPublicEnvName(m[1])) names.add(m[1]);
  }
  return [...names].sort();
}

/** Rotas/funções de servidor do projeto (pasta da função ou arquivo), para o aviso do Preview. */
export function detectServerRoutes(files: PreviewFile[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const path = clean(f.path);
    if (!/\.(m?[jt]sx?|cjs|py|go)$/i.test(path) || /(^|\/)node_modules\//.test(path)) continue;
    if (isServerPath(path)) {
      const fn = /^(supabase\/functions|functions|netlify\/functions)\/([^/]+)/.exec(path);
      if (fn && fn[2] === "_shared") continue;
      out.add(fn ? `${fn[1]}/${fn[2]}` : path);
      continue;
    }
    // Express/Fastify/Koa solto na raiz ou em src/.
    if (/\b(express|fastify|koa)\s*\(\s*\)/.test(f.content) && /\.listen\s*\(/.test(f.content)) out.add(path);
  }
  return [...out].sort();
}

export type PreviewBackend = "supabase" | "firebase";

export function detectBackends(files: PreviewFile[]): PreviewBackend[] {
  const out = new Set<PreviewBackend>();
  for (const f of files) {
    if (!isCode(f.path) || isServerPath(f.path)) continue;
    if (/from\s+["']@supabase\/supabase-js["']|require\(\s*["']@supabase\/supabase-js["']\s*\)/.test(f.content)) out.add("supabase");
    if (/from\s+["']firebase(\/[a-z-]+)?["']/.test(f.content)) out.add("firebase");
  }
  return [...out];
}

/**
 * Valor substituto plausível para uma variável pública de CONFIGURAÇÃO que falta (só no Preview). Variável de texto
 * (título, slogan) fica sem valor: o app usa o próprio padrão (`?? "Loja"`) em vez de mostrar "preview-sem-backend".
 */
export function stubValueFor(name: string): string | null {
  if (/AUTH_DOMAIN$/.test(name)) return "preview-sem-backend.vertal.invalid";
  if (/(_URL|_URI|_ENDPOINT|_HOST|_ORIGIN|_BASE|_API|_SERVER)$/.test(name)) return PREVIEW_STUB_URL;
  if (/MEASUREMENT_ID$/.test(name)) return "G-PREVIEW";
  if (/(KEY|TOKEN|SECRET|_ID|PROJECT|BUCKET|SENDER|DSN|REGION|CLIENT|APP_ID|TENANT|DATABASE|SITE_ID)/.test(name)) return PREVIEW_STUB_VALUE;
  return null;
}

export interface PreviewEnvPlan {
  /** Valores finais para import.meta.env / process.env (reais + substitutos). */
  env: Record<string, string>;
  /** Variáveis com valor de verdade (arquivo .env ou conexão de backend). */
  real: string[];
  /** Variáveis lidas pelo código sem valor: receberam substituto só no Preview. */
  stubbed: string[];
  serverRoutes: string[];
  backends: PreviewBackend[];
}

/**
 * Plano de variáveis. `provided` = valores públicos que o Vertal já sabe do projeto (conexão de backend);
 * os .env do projeto vencem (são o que o Dev escreveu). `stubs:false` = sem substitutos (app publicado).
 */
export function planPreviewEnv(files: PreviewFile[], provided: Record<string, string> = {}, opts: { stubs?: boolean } = {}): PreviewEnvPlan {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(provided ?? {})) if (isPublicEnvName(k) && typeof v === "string" && v !== "") env[k] = v;
  Object.assign(env, projectEnvFromFiles(files));
  const real = Object.keys(env).sort();
  const stubbed: string[] = [];
  if (opts.stubs !== false) {
    for (const name of referencedPublicEnv(files)) {
      if (env[name] !== undefined) continue;
      const v = stubValueFor(name);
      if (v === null) continue;
      env[name] = v;
      stubbed.push(name);
    }
  }
  return { env, real, stubbed, serverRoutes: detectServerRoutes(files), backends: detectBackends(files) };
}

/** `define` do esbuild: import.meta.env completo (modo dev) e process.env com as mesmas variáveis públicas. */
export function envDefines(env: Record<string, string>): Record<string, string> {
  const meta = { ...env, MODE: "development", DEV: true, PROD: false, SSR: false, BASE_URL: "/" };
  return {
    "import.meta.env": JSON.stringify(meta),
    "process.env": JSON.stringify({ ...env, NODE_ENV: "development" }),
    "process.env.NODE_ENV": '"development"',
  };
}

/** Precisa de aviso no Preview? */
export function previewEnvNeedsNotice(plan: Pick<PreviewEnvPlan, "stubbed" | "serverRoutes">): boolean {
  return plan.stubbed.length > 0 || plan.serverRoutes.length > 0;
}

const listOf = (xs: string[], n: number) => xs.slice(0, n).join(", ") + (xs.length > n ? ` e mais ${xs.length - n}` : "");

/** Texto curto (pt-BR) do aviso. */
export function previewEnvNoticeText(plan: Pick<PreviewEnvPlan, "stubbed" | "serverRoutes">): string {
  const parts: string[] = [];
  if (plan.serverRoutes.length) parts.push(`as rotas de servidor (${listOf(plan.serverRoutes, 3)}) não rodam no Preview instantâneo`);
  if (plan.stubbed.length) {
    const one = plan.stubbed.length === 1;
    parts.push(`${one ? "a variável" : "as variáveis"} ${listOf(plan.stubbed, 4)} ${one ? "não está configurada e usa um valor" : "não estão configuradas e usam valores"} de teste aqui`);
  }
  if (!parts.length) return "";
  const head = parts.join("; ");
  return `${head.charAt(0).toUpperCase()}${head.slice(1)}. A tela aparece normalmente; chamadas ao servidor ficam desligadas no Preview.`;
}

/** Faixa discreta no rodapé do app do Preview (fecha no ×). Fica fora do <div id="root">. */
export function previewNoticeBanner(plan: Pick<PreviewEnvPlan, "stubbed" | "serverRoutes">): string {
  if (!previewEnvNeedsNotice(plan)) return "";
  const text = previewEnvNoticeText(plan).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c] as string);
  return `<div data-vibe-env-notice style="position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483646;display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-radius:10px;background:rgba(20,20,24,.92);color:#f1f1f3;font:12px/1.4 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35)"><span style="flex:1">Preview: ${text}</span><button type="button" aria-label="Fechar aviso" onclick="this.parentNode.remove()" style="background:none;border:0;color:inherit;font-size:16px;line-height:1;cursor:pointer">×</button></div>`;
}

export type PreviewLang = "pt" | "en" | "es";

/**
 * VIBE_PREVIEW_STUCK (10/12/2026): texto do aviso quando o app fica preso numa tela de carregamento porque o servidor
 * (Supabase, Firebase…) não está configurado e o Preview usa valores de teste. pt/en/es.
 */
export function previewStuckText(stubbed: string[], lang: PreviewLang | null | undefined): { title: string; body: string; close: string } {
  const vars = listOf(stubbed, 4);
  if (lang === "en") return {
    title: "This app is waiting for its server",
    body: `It needs ${vars} to get past this screen, and they aren't set in the Preview yet. Save them in the Secrets vault and reload the preview. Your code is saved.`,
    close: "Keep looking",
  };
  if (lang === "es") return {
    title: "Esta app está esperando su servidor",
    body: `Necesita ${vars} para pasar de esta pantalla y aún no están configuradas en la vista previa. Guárdalas en la Bóveda de secretos y recarga la vista previa. Tu código está guardado.`,
    close: "Seguir viendo",
  };
  return {
    title: "Este app está esperando o servidor",
    body: `Ele precisa de ${vars} para passar desta tela, e elas ainda não estão configuradas no Preview. Guarde no Cofre de segredos e recarregue a prévia. O código está salvo.`,
    close: "Continuar vendo",
  };
}

const LOADING_WORDS = "carregando|loading|cargando|aguarde|espere|please wait|verificando|checking|conectando|connecting";

/**
 * Vigia do Preview: se depois de alguns segundos a tela do app ainda é só "Carregando…"/spinner e há variável com
 * valor de teste, mostra um aviso claro (fecha no botão). Não vale para o app publicado (só entra no HTML do Preview).
 */
export function previewStuckWatch(plan: Pick<PreviewEnvPlan, "stubbed">, lang: PreviewLang | null | undefined, delayMs = 8000): string {
  if (!plan.stubbed.length) return "";
  const t = previewStuckText(plan.stubbed, lang);
  const data = JSON.stringify(t).replace(/</g, "\\u003c");
  return `<script data-vibe-stuck>(function(){var T=${data};setTimeout(function(){try{if(document.getElementById("__vibe_err")||document.getElementById("__vibe_stuck"))return;var r=document.getElementById("root")||document.getElementById("app")||document.body;if(!r)return;var x=(r.innerText||r.textContent||"").replace(/\\s+/g," ").trim();var busy=x?(x.length<=60&&new RegExp("^("+${JSON.stringify(LOADING_WORDS)}+")","i").test(x)):!!r.querySelector("[class*=spin],[class*=loader],[class*=loading],[role=progressbar],[aria-busy=true]");if(!busy)return;var d=document.createElement("div");d.id="__vibe_stuck";d.setAttribute("role","status");d.setAttribute("style","position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(10,10,12,.86);z-index:2147483646;font:14px/1.5 system-ui,sans-serif");var c=document.createElement("div");c.setAttribute("style","max-width:420px;padding:20px 22px;border-radius:12px;background:#151518;color:#ececef;border:1px solid #2a2a30;text-align:left");var h=document.createElement("p");h.setAttribute("style","margin:0 0 8px;font-weight:600;font-size:15px");h.textContent=T.title;var p=document.createElement("p");p.setAttribute("style","margin:0 0 16px;color:#b8b8c0");p.textContent=T.body;var b=document.createElement("button");b.type="button";b.textContent=T.close;b.setAttribute("style","background:#ececef;color:#151518;border:0;border-radius:8px;padding:7px 12px;font:inherit;cursor:pointer");b.onclick=function(){d.remove()};c.appendChild(h);c.appendChild(p);c.appendChild(b);d.appendChild(c);document.body.appendChild(d)}catch(e){}},${Math.max(1000, Math.floor(delayMs))})})()</script>`;
}

/** Põe a faixa logo antes do último </body> (ou no fim). */
export function injectPreviewNotice(html: string, plan: Pick<PreviewEnvPlan, "stubbed" | "serverRoutes">, opts: { banner?: boolean; lang?: PreviewLang | null } = {}): string {
  const stuck = html.includes("data-vibe-stuck") ? "" : previewStuckWatch(plan, opts.lang); // VIBE_PREVIEW_STUCK
  const server = plan.serverRoutes.length && !html.includes("data-vibe-server") ? `<script data-vibe-server>window.__vibePreviewServer=1</script>` : "";
  const banner = (opts.banner === false || html.includes("data-vibe-env-notice") ? "" : previewNoticeBanner(plan)) + server + stuck;
  if (!banner) return html;
  const i = html.toLowerCase().lastIndexOf("</body>");
  return i >= 0 ? `${html.slice(0, i)}${banner}${html.slice(i)}` : `${html}${banner}`;
}

/**
 * Erro do app que vem de configuração/servidor ausente no Preview (não é bug do código): não vai para a fila de
 * correções do agente. O runtime dentro do iframe usa a mesma lista (PREVIEW_ENV_ERROR_SOURCE).
 */
export const PREVIEW_ENV_ERROR_SOURCE =
  "supabaseUrl is required|supabaseKey is required|Invalid supabaseUrl|auth/invalid-api-key|Firebase: Error|Firebase App named|preview-sem-backend|Failed to send a request to the Edge Function|import\\.meta\\.env|process is not defined|Missing (?:env|environment)|(?:VITE|NEXT_PUBLIC|REACT_APP|EXPO_PUBLIC)_[A-Z0-9_]+";
export const PREVIEW_ENV_ERROR_RE = new RegExp(PREVIEW_ENV_ERROR_SOURCE, "i");
export function isPreviewEnvError(message: string | null | undefined): boolean {
  return PREVIEW_ENV_ERROR_RE.test(String(message ?? ""));
}
