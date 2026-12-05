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
  return ({ ts: "ts", tsx: "tsx", jsx: "jsx", js: "js", mjs: "js", cjs: "js", json: "json", css: "css" } as Record<string, string>)[ext] ?? "text";
};

export interface BundleResult {
  js: string;
  css: string;
  tailwind: boolean;
}

export async function bundleProject(files: PreviewFile[], entries: string[], esbuild?: Esbuild): Promise<BundleResult> {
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
  const vfs = {
    name: "vertal-vfs",
    setup(build: { onResolve: (o: { filter: RegExp; namespace?: string }, cb: (a: { path: string; importer: string; namespace: string }) => unknown) => void; onLoad: (o: { filter: RegExp; namespace?: string }, cb: (a: { path: string }) => unknown) => void }) {
      build.onResolve({ filter: /.*/ }, (a) => {
        const spec = a.path.split("?")[0];
        if (/^(https?:)?\/\//.test(spec)) return { path: a.path, external: true };
        if (spec.startsWith("@/")) {
          const hit = find(`src/${spec.slice(2)}`);
          return hit ? { path: hit, namespace: "vfs" } : { path: spec, namespace: "missing" };
        }
        if (spec.startsWith(".") || spec.startsWith("/")) {
          const from = a.namespace === "vfs" && a.importer.includes("/") ? a.importer.slice(0, a.importer.lastIndexOf("/")) : "";
          const hit = find(resolvePath(spec.startsWith("/") ? "" : from, spec));
          return hit ? { path: hit, namespace: "vfs" } : { path: spec, namespace: "missing" };
        }
        if (a.namespace === "entry" || a.namespace === "vfs" || a.namespace === "") {
          if (/\.css$/i.test(spec)) {
            cssLinks.push(cdnUrl(spec, versions).split("?")[0]);
            return { path: spec, namespace: "empty" };
          }
          return { path: cdnUrl(spec, versions), external: true };
        }
        return { path: cdnUrl(spec, versions), external: true };
      });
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
      build.onLoad({ filter: /.*/, namespace: "missing" }, (a) => ({
        contents: `console.warn(${JSON.stringify(`Preview: arquivo não encontrado no projeto: ${a.path}`)}); export default {};`,
        loader: "js",
      }));
    },
  };

  const entryCode = entries.map((e) => `import ${JSON.stringify(`/${e}`)};`).join("\n");
  const res = await eb.build({
    stdin: { contents: entryCode, loader: "js", resolveDir: "/", sourcefile: "vertal-preview-entry.js" },
    bundle: true,
    write: false,
    format: "esm",
    target: "es2020",
    jsx: "automatic",
    platform: "browser",
    define: {
      "import.meta.env": JSON.stringify({ MODE: "development", DEV: true, PROD: false, SSR: false, BASE_URL: "/" }),
      "process.env.NODE_ENV": '"development"',
    },
    plugins: [vfs],
    logLevel: "silent",
  });
  if (res.errors?.length) throw new Error(res.errors.map((e) => e.text).join("\n").slice(0, 600));
  const js = res.outputFiles?.find((f) => f.path.endsWith(".js"))?.text ?? res.outputFiles?.[0]?.text ?? "";
  const css = [...cssLinks.map((u) => `@import url(${JSON.stringify(u)});`), ...cssChunks].join("\n");
  return { js, css, tailwind };
}
