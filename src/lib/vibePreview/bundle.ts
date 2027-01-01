/**
 * Vibe Code · Preview instantâneo: empacota projetos Vite/React/TS no próprio navegador.
 *
 * esbuild-wasm é baixado sob demanda (só quando o projeto precisa), os arquivos vêm do cofre (memória),
 * pacotes npm viram URLs do esm.sh (versões do package.json do projeto, React deduplicado via ?deps=),
 * "@/x" aponta para src/x, CSS importado é juntado num <style>, Tailwind usa o CDN.
 * Qualquer falha volta como erro com mensagem em pt-BR; o preview mostra o aviso e o código continua a salvo.
 */
import type { PreviewFile } from "./buildPreview";
import { resolvePath } from "./buildPreview";
import { envDefines } from "./env";

export const ESBUILD_VERSION = "0.24.2";
const ESBUILD_URL = `https://unpkg.com/esbuild-wasm@${ESBUILD_VERSION}/esm/browser.min.js`;
const ESBUILD_WASM = `https://unpkg.com/esbuild-wasm@${ESBUILD_VERSION}/esbuild.wasm`;
const CDN = "https://esm.sh";
const EXTS = ["", ".tsx", ".ts", ".jsx", ".js", ".mjs", ".json", ".css", "/index.tsx", "/index.ts", "/index.jsx", "/index.js"];

type Esbuild = {
  initialize(o: { wasmURL: string; worker?: boolean }): Promise<void>;
  build(o: Record<string, unknown>): Promise<{ outputFiles?: Array<{ path: string; text: string }>; errors: Array<{ text: string }> }>;
};

let esbuildPromise: Promise<Esbuild> | null = null;
export function loadEsbuild(): Promise<Esbuild> {
  if (!esbuildPromise) {
    esbuildPromise = (async () => {
      const mod = (await import(/* @vite-ignore */ ESBUILD_URL)) as Esbuild & { default?: Esbuild };
      const eb = (mod.initialize ? mod : mod.default) as Esbuild;
      await eb.initialize({ wasmURL: ESBUILD_WASM, worker: true });
      return eb;
    })().catch((e) => {
      esbuildPromise = null;
      throw e;
    });
  }
  return esbuildPromise;
}

/** "react-dom/client" → { name: "react-dom", sub: "/client" }; "@a/b/c" → { name: "@a/b", sub: "/c" }. */
export function splitBare(spec: string): { name: string; sub: string } {
  const parts = spec.split("/");
  const n = spec.startsWith("@") ? 2 : 1;
  return { name: parts.slice(0, n).join("/"), sub: parts.length > n ? `/${parts.slice(n).join("/")}` : "" };
}

export function packageVersions(files: PreviewFile[]): Record<string, string> {
  const pkg = files.find((f) => f.path === "package.json");
  if (!pkg) return {};
  try {
    const j = JSON.parse(pkg.content) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries({ ...(j.devDependencies ?? {}), ...(j.dependencies ?? {}) })) {
      const ver = String(v).trim().replace(/^[~^>=<\s]+/, "").split(/\s/)[0];
      if (/^\d/.test(ver)) out[k] = ver;
    }
    return out;
  } catch {
    return {};
  }
}

/** URL do esm.sh para um import npm, com React fixado para não ter duas cópias. */
export function cdnUrl(spec: string, versions: Record<string, string>): string {
  const { name, sub } = splitBare(spec);
  const ver = versions[name];
  const at = ver ? `@${ver}` : "";
  const reactish = name === "react" || name === "react-dom";
  const deps = !reactish && versions.react
    ? `?deps=react@${versions.react}${versions["react-dom"] ? `,react-dom@${versions["react-dom"]}` : ""}`
    : "";
  return `${CDN}/${name}${at}${sub}${deps}`;
}

export function usesTailwind(files: PreviewFile[]): boolean {
  return files.some((f) => /^tailwind\.config\.(c|m)?(js|ts)$/.test(f.path) || (/\.css$/i.test(f.path) && /@tailwind\b|@import\s+["']tailwindcss/.test(f.content)));
}

const loaderFor = (p: string) => {
  const ext = p.slice(p.lastIndexOf(".") + 1).toLowerCase();
  return ({ ts: "ts", tsx: "tsx", jsx: "jsx", js: "jsx" /* VIBE_PREVIEW_ENV: CRA escreve JSX em .js */, mjs: "js", cjs: "js", json: "json", css: "css" } as Record<string, string>)[ext] ?? "text";
};

export interface BundleResult {
  js: string;
  css: string;
  tailwind: boolean;
}

/**
 * opts.env (VIBE_PREVIEW_ENV): variáveis públicas do app em import.meta.env / process.env. Sem opts = igual a antes.
 * opts.inlineCdn (GAME_OFFLINE, 2026-12-09): baixa os pacotes npm do esm.sh e põe DENTRO do bundle (jogo publicado roda sem
 * internet: versão de PC/Steam/itch). Sem a opção, os imports continuam externos como no Preview.
 */
export async function bundleProject(files: PreviewFile[], entries: string[], esbuild?: Esbuild, opts?: { env?: Record<string, string>; inlineCdn?: boolean | { fetch?: typeof fetch } }): Promise<BundleResult> {
  const eb = esbuild ?? (await loadEsbuild());
  const byPath = new Map(files.map((f) => [f.path, f.content]));
  const versions = packageVersions(files);
  const tailwind = usesTailwind(files);
  const cssChunks: string[] = [];
  const cssLinks: string[] = [];
  const find = (p: string) => {
    for (const e of EXTS) if (byPath.has(p + e)) return p + e;
    return null;
  };
  const inline = !!opts?.inlineCdn;
  const getText: typeof fetch = (typeof opts?.inlineCdn === "object" && opts.inlineCdn.fetch) || ((u, i) => globalThis.fetch(u, i)); // bound: a bare `fetch` reference throws "Illegal invocation" in browsers
  const httpCache = new Map<string, Promise<string>>();
  const httpLoad = (url: string) => {
    let p = httpCache.get(url);
    if (!p) { p = getText(url).then((r) => { if (!r.ok) throw new Error(`offline: ${r.status} ${url}`); return r.text(); }); httpCache.set(url, p); }
    return p;
  };
  const external = (url: string) => (inline ? { path: url, namespace: "http-url" } : { path: url, external: true });
  const vfs = {
    name: "vertal-vfs",
    setup(build: { onResolve: (o: { filter: RegExp; namespace?: string }, cb: (a: { path: string; importer: string; namespace: string }) => unknown) => void; onLoad: (o: { filter: RegExp; namespace?: string }, cb: (a: { path: string }) => unknown) => void }) {
      build.onResolve({ filter: /.*/ }, (a) => {
        const spec = a.path.split("?")[0];
        if (inline && a.namespace === "http-url") {
          // dentro de um módulo do CDN: caminhos absolutos/relativos são do próprio CDN
          if (/^https?:\/\//.test(a.path)) return { path: a.path, namespace: "http-url" };
          if (a.path.startsWith("/") || a.path.startsWith(".")) return { path: new URL(a.path, a.importer).toString(), namespace: "http-url" };
          return { path: cdnUrl(a.path, versions), namespace: "http-url" };
        }
        if (/^(https?:)?\/\//.test(spec)) return inline && /^https:\/\/esm\.sh\//.test(a.path) ? { path: a.path, namespace: "http-url" } : { path: a.path, external: true };
        if (spec.startsWith("@/")) {
          const hit = find(`src/${spec.slice(2)}`) ?? find(spec.slice(2)); // VIBE_PREVIEW_ENV: estilo Next ("@/*" → raiz)
          return hit ? { path: hit, namespace: "vfs" } : { path: spec, namespace: "missing" };
        }
        if (spec.startsWith(".") || spec.startsWith("/")) {
          const from = a.namespace === "vfs" && a.importer.includes("/") ? a.importer.slice(0, a.importer.lastIndexOf("/")) : "";
          const hit = find(resolvePath(spec.startsWith("/") ? "" : from, spec));
          return hit ? { path: hit, namespace: "vfs" } : { path: spec, namespace: "missing" };
        }
        if (spec === "next" || spec.startsWith("next/")) return { path: spec, namespace: "next-shim" }; // VIBE_PREVIEW_ENV: next/* vira shim leve no navegador
        if (a.namespace === "entry" || a.namespace === "vfs" || a.namespace === "") {
          if (/\.css$/i.test(spec)) {
            cssLinks.push(cdnUrl(spec, versions).split("?")[0]);
            return { path: spec, namespace: "empty" };
          }
          return external(cdnUrl(spec, versions));
        }
        return external(cdnUrl(spec, versions));
      });
      build.onLoad({ filter: /.*/, namespace: "http-url" }, async (a) => ({ contents: await httpLoad(a.path), loader: "js" }));
      build.onLoad({ filter: /.*/, namespace: "vfs" }, (a) => {
        const contents = byPath.get(a.path) ?? "";
        const loader = loaderFor(a.path);
        if (loader === "css") {
          cssChunks.push(`/* ${a.path} */\n${contents}`);
          return { contents: "", loader: "js" };
        }
        if (loader === "text") {
          // Imagem/arquivo sem conteúdo de texto útil: SVG vira data URL; o resto vira string vazia.
          if (/\.svg$/i.test(a.path)) return { contents: `export default ${JSON.stringify(`data:image/svg+xml;utf8,${encodeURIComponent(contents)}`)}`, loader: "js" };
          return { contents: `export default ${JSON.stringify(/\.(txt|md)$/i.test(a.path) ? contents : "")}`, loader: "js" };
        }
        return { contents, loader };
      });
      build.onLoad({ filter: /.*/, namespace: "empty" }, () => ({ contents: "", loader: "js" }));
      build.onLoad({ filter: /.*/, namespace: "next-shim" }, (a) => ({ contents: nextShim(a.path, files), loader: "js" })); // VIBE_PREVIEW_ENV
      build.onLoad({ filter: /.*/, namespace: "missing" }, (a) => ({
        contents: `console.warn(${JSON.stringify(`Preview: arquivo não encontrado no projeto: ${a.path}`)}); export default {};`,
        loader: "js",
      }));
    },
  };

  // Entrada citada no index.html e nunca criada (geração cortada): erro visível, nunca tela branca.
  const absent = entries.filter((e) => !find(e));
  if (absent.length) throw new Error(`Falta o arquivo ${absent.join(", ")}, que o index.html carrega. Peça ao agente no chat: "crie o arquivo ${absent.join(", ")}".`);
  const entryCode = entries.map((e) => `import ${JSON.stringify(`/${e}`)};`).join("\n");
  const res = await eb.build({
    stdin: { contents: entryCode, loader: "js", resolveDir: "/", sourcefile: "vertal-preview-entry.js" },
    bundle: true,
    write: false,
    format: "esm",
    target: "es2020",
    jsx: "automatic",
    platform: "browser",
    define: opts?.env
      ? envDefines(opts.env)
      : {
        "import.meta.env": JSON.stringify({ MODE: "development", DEV: true, PROD: false, SSR: false, BASE_URL: "/" }),
        "process.env.NODE_ENV": '"development"',
      },
    plugins: [vfs],
    ...(inline ? { minify: true, legalComments: "none" } : {}),
    logLevel: "silent",
  });
  if (res.errors?.length) throw new Error(res.errors.map((e) => e.text).join("\n").slice(0, 600));
  const js = res.outputFiles?.find((f) => f.path.endsWith(".js"))?.text ?? res.outputFiles?.[0]?.text ?? "";
  const css = [...cssLinks.map((u) => `@import url(${JSON.stringify(u)});`), ...cssChunks].join("\n");
  return { js, css, tailwind };
}

/**
 * VIBE_PREVIEW_ENV (2026-12-07): projetos estilo Next no Preview instantâneo. O pacote "next" inteiro não roda no
 * navegador, então next/link, next/image, next/navigation, next/router, next/head, next/script, next/dynamic e
 * next/font/* viram versões mínimas (o visual da página aparece; roteamento real só no app publicado).
 */
export function nextShim(spec: string, files: PreviewFile[] = []): string {
  // Shim roda no app do usuário (dentro do iframe), não no Vertal Dev: por isso usa o lazy do React do próprio app.
  const R = `import * as ReactNs from "react";\nconst { createElement, Suspense } = ReactNs;\nconst lazy = ReactNs["la" + "zy"];`;
  const router = `const router = { push(h){ try { history.pushState(null, "", String(h)); } catch {} }, replace(h){ try { history.replaceState(null, "", String(h)); } catch {} }, back(){ history.back(); }, forward(){ history.forward(); }, refresh(){}, prefetch(){ return Promise.resolve(); }, pathname: "/", route: "/", query: {}, asPath: "/", isReady: true, events: { on(){}, off(){} } };`;
  switch (spec) {
    case "next/link":
      return `${R}\nexport default function Link({ href, children, prefetch, replace, scroll, shallow, legacyBehavior, passHref, locale, ...rest }) { const h = typeof href === "string" ? href : (href && href.pathname) || "#"; return createElement("a", { href: h, ...rest }, children); }`;
    case "next/image":
    case "next/legacy/image":
      return `${R}\nexport default function Image({ src, alt, fill, priority, placeholder, blurDataURL, quality, loader, unoptimized, sizes, style, ...rest }) { const s = typeof src === "string" ? src : (src && src.src) || ""; const st = fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", ...(style || {}) } : style; return createElement("img", { src: s, alt: alt ?? "", style: st, ...rest }); }`;
    case "next/navigation":
    case "next/router":
      return `${router}\nexport function useRouter(){ return router; }\nexport function usePathname(){ return "/"; }\nexport function useSearchParams(){ return new URLSearchParams(location.search); }\nexport function useParams(){ return {}; }\nexport function useSelectedLayoutSegment(){ return null; }\nexport function useSelectedLayoutSegments(){ return []; }\nexport function redirect(){}\nexport function permanentRedirect(){}\nexport function notFound(){}\nexport default router;`;
    case "next/head":
    case "next/script":
      return `export default function Noop(){ return null; }`;
    case "next/dynamic":
      return `${R}\nexport default function dynamic(loader){ const C = lazy(async () => { const m = await (typeof loader === "function" ? loader() : loader); return { default: (m && m.default) || m }; }); return function Dynamic(props){ return createElement(Suspense, { fallback: null }, createElement(C, props)); }; }`;
    default:
      break;
  }
  if (spec.startsWith("next/font/")) {
    const names = new Set<string>();
    const re = new RegExp(`import\\s*(?:(\\w+)\\s*,?\\s*)?(?:\\{([^}]*)\\})?\\s*from\\s*["']${spec.replace(/[/]/g, "\\/")}["']`, "g");
    for (const f of files) for (const m of f.content.matchAll(re)) for (const n of (m[2] ?? "").split(",")) {
      const local = n.trim().split(/\s+as\s+/)[0]?.trim();
      if (local && /^[A-Za-z_$][\w$]*$/.test(local)) names.add(local);
    }
    const font = `function font(){ return { className: "", variable: "", style: { fontFamily: "inherit" } }; }`;
    return `${font}\n${[...names].map((n) => `export const ${n} = font;`).join("\n")}\nexport default font;`;
  }
  return `export default {};`;
}
