// @vitest-environment node
//
// Preview instantâneo do Vibe Code (2026-12-05). Antes: a aba Preview chamava o E2B (secrets ausentes, 0 sessões)
// e nunca mostrava o projeto do usuário. Agora o documento é montado no navegador a partir do cofre ou do app salvo.

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyBundle,
  findEntryHtml,
  injectRuntime,
  inlineLocalAssets,
  latestFiles,
  planPreview,
  resolvePath,
} from "@/lib/vibePreview/buildPreview";
import { bundleProject, cdnUrl, packageVersions, splitBare, usesTailwind } from "@/lib/vibePreview/bundle";
import { vibeInstantPreviewAllowed, VIBE_INSTANT_PREVIEW_OWNER_IDS } from "@/lib/vibePreview/flags";
import { effectivePreviewProject } from "@/lib/vibePreview/context";
import { checkEngine, VIBE_INSTANT_PREVIEW_FLAGGED, VIBE_INSTANT_PREVIEW_LINE } from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const OWNER = VIBE_INSTANT_PREVIEW_OWNER_IDS[0];
const SINGLE = `<!DOCTYPE html><html><head><title>SunkAI</title></head><body><nav><img id="emblem-mini" src="https://x/logo.webp"></nav><a href="#faq">FAQ</a><section id="faq"></section></body></html>`;

describe("app de um arquivo (caso SunkAI)", () => {
  it("cofre vazio → usa o app salvo (generated_code) com o runtime do preview", () => {
    const plan = planPreview([], SINGLE);
    expect(plan.kind).toBe("html");
    if (plan.kind !== "html") return;
    expect(plan.source).toBe("generated_code");
    expect(plan.html).toContain('id="emblem-mini"');
    expect(plan.html).toContain("data-vibe-runtime");
    expect(plan.html.indexOf("data-vibe-runtime")).toBeLessThan(plan.html.indexOf("<title>"));
  });
  it("cofre com index.html vence o app salvo", () => {
    const plan = planPreview([{ path: "index.html", content: SINGLE.replace("SunkAI", "SunkAI v2") }], SINGLE);
    expect(plan.kind === "html" && plan.source).toBe("vault");
    expect(plan.kind === "html" && plan.html).toContain("SunkAI v2");
  });
  it("nada salvo → vazio", () => {
    expect(planPreview([], "  ").kind).toBe("empty");
  });
  it("runtime troca storage bloqueado (origem opaca), relata erros e trata âncoras #", () => {
    const html = injectRuntime("<p>oi</p>");
    expect(html).toContain("localStorage");
    expect(html).toContain("vibe-preview-error");
    expect(html).toContain("scrollIntoView");
    expect(injectRuntime(html)).toBe(html);
  });
});

describe("cofre: versões e arquivos locais", () => {
  it("fica a versão mais nova de cada caminho", () => {
    const files = latestFiles([
      { path: "index.html", content: "v1", version: 1 },
      { path: "index.html", content: "v2", version: 2 },
      { path: "/css/a.css", content: "a", version: 1 },
    ]);
    expect(files).toEqual([{ path: "css/a.css", content: "a" }, { path: "index.html", content: "v2" }]);
  });
  it("resolve caminhos relativos", () => {
    expect(resolvePath("pages", "../css/a.css?v=1")).toBe("css/a.css");
    expect(resolvePath("pages", "/js/b.js")).toBe("js/b.js");
  });
  it("CSS e JS locais viram inline; CDN fica como está", () => {
    const html = `<head><link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="https://cdn/x.css"></head><body><script src="app.js"></script><script src="https://cdn/y.js"></script></body>`;
    const out = inlineLocalAssets(html, "index.html", [
      { path: "style.css", content: "body{color:red}" },
      { path: "app.js", content: "console.log('</script>')" },
    ]);
    expect(out).toContain('<style data-vibe-inline="style.css">');
    expect(out).toContain("body{color:red}");
    expect(out).toContain('href="https://cdn/x.css"');
    expect(out).toContain('data-vibe-inline="app.js"');
    expect(out).toContain("<\\/script");
    expect(out).toContain('src="https://cdn/y.js"');
  });
  it("acha index.html, depois public/index.html", () => {
    expect(findEntryHtml([{ path: "public/index.html", content: "x" }, { path: "a.html", content: "y" }])?.path).toBe("public/index.html");
  });
});

// Projeto Vite+React+TS igual ao que o agente gera (os 15 arquivos de 2026-12-05 seguem este formato).
const VITE = [
  { path: "package.json", content: JSON.stringify({ dependencies: { react: "^18.3.1", "react-dom": "^18.3.1", "lucide-react": "^0.400.0" }, devDependencies: { tailwindcss: "^3.4.14" } }) },
  { path: "index.html", content: `<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"/><title>SunkAI</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>` },
  { path: "tailwind.config.js", content: "export default { content: ['./index.html','./src/**/*.tsx'] }" },
  { path: "src/index.css", content: "@tailwind base;\n@tailwind components;\n@tailwind utilities;\n.brand{color:gold}" },
  { path: "src/main.tsx", content: `import React from "react";\nimport { createRoot } from "react-dom/client";\nimport App from "./App";\nimport "./index.css";\ncreateRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);` },
  { path: "src/App.tsx", content: `import { Navbar } from "@/components/Navbar";\nimport logo from "./assets/logo.svg";\nexport default function App(){ const n: number = 1; return <main><Navbar /><img src={logo} alt="" /><p>SunkAI pronto {n}</p></main>; }` },
  { path: "src/components/Navbar.tsx", content: `import { Sparkles } from "lucide-react";\nexport function Navbar(){ return <nav className="brand"><Sparkles />SunkAI</nav>; }` },
  { path: "src/assets/logo.svg", content: `<svg xmlns="http://www.w3.org/2000/svg"></svg>` },
];

describe("Vite/React/TS: empacotado no navegador", () => {
  it("o plano pede empacotamento do src/main.tsx", () => {
    const plan = planPreview(VITE);
    expect(plan.kind).toBe("bundle");
    expect(plan.kind === "bundle" && plan.moduleEntries).toEqual(["src/main.tsx"]);
  });
  it("npm vira esm.sh com a versão do package.json e React fixado", () => {
    const v = packageVersions(VITE);
    expect(v.react).toBe("18.3.1");
    expect(splitBare("@a/b/c")).toEqual({ name: "@a/b", sub: "/c" });
    expect(cdnUrl("react-dom/client", v)).toBe("https://esm.sh/react-dom@18.3.1/client");
    expect(cdnUrl("lucide-react", v)).toBe("https://esm.sh/lucide-react@0.400.0?deps=react@18.3.1,react-dom@18.3.1");
    expect(usesTailwind(VITE)).toBe(true);
  });
  it("esbuild (o mesmo motor do esbuild-wasm) monta o app com @/ alias, CSS, SVG e TSX", async () => {
    const req = createRequire(createRequire(path.join(ROOT, "package.json")).resolve("vite"));
    const esbuild = req("esbuild");
    const out = await bundleProject(VITE, ["src/main.tsx"], esbuild);
    expect(out.js).toContain("https://esm.sh/react-dom@18.3.1/client");
    expect(out.js).toContain("https://esm.sh/react@18.3.1/jsx-runtime");
    expect(out.js).toContain("SunkAI pronto");
    expect(out.js).toContain("data:image/svg+xml");
    expect(out.css).toContain(".brand{color:gold}");
    expect(out.tailwind).toBe(true);
    const plan = planPreview(VITE);
    if (plan.kind !== "bundle") throw new Error("esperava bundle");
    const html = applyBundle(plan, out);
    expect(html).toContain("data-vibe-bundle");
    expect(html).toContain("cdn.tailwindcss.com");
    expect(html).toContain('type="text/tailwindcss"');
    expect(html).not.toContain('src="/src/main.tsx"');
    expect(html).toContain("data-vibe-runtime");
  });
});

describe("flag e segurança", () => {
  it("VITE_VIBE_INSTANT_PREVIEW: desligado = preview antigo; ligado = só a allowlist", () => {
    expect(vibeInstantPreviewAllowed(OWNER, {})).toBe(false);
    expect(vibeInstantPreviewAllowed(OWNER, { VITE_VIBE_INSTANT_PREVIEW: "true" })).toBe(true);
    expect(vibeInstantPreviewAllowed("11111111-2222-4333-8444-555555555555", { VITE_VIBE_INSTANT_PREVIEW: "true" })).toBe(false);
    expect(vibeInstantPreviewAllowed("11111111-2222-4333-8444-555555555555", { VITE_VIBE_INSTANT_PREVIEW: "true", VITE_VIBE_INSTANT_PREVIEW_USER_IDS: "*" })).toBe(true);
  });
  it("iframe sem allow-same-origin (o app não lê a sessão do Vertal Dev)", () => {
    const src = readFileSync(path.join(ROOT, "src/components/vibe-preview/VibeInstantPreview.tsx"), "utf8");
    const m = /INSTANT_PREVIEW_SANDBOX = "([^"]+)"/.exec(src);
    expect(m?.[1]).toContain("allow-scripts");
    expect(m?.[1]).not.toContain("allow-same-origin");
  });
  it("Live Preview antigo nunca fica 'rodando' sem endereço", () => {
    const src = readFileSync(path.join(ROOT, "src/components/vibe-code/VibeLivePreview.tsx"), "utf8");
    expect(src).toContain('typeof res.previewUrl !== "string"');
    expect(src).toContain("if (vibeInstantPreview.enabled) return <VibeInstantPreview");
  });
  it("aba Preview usa o projeto da conversa (o 'projeto ativo' velho do navegador perde)", () => {
    const STRAY = "36519244-4541-4fe2-98a3-bdac1630d624";
    const REAL = "6c8b09cb-1f5f-46c3-929b-1c3a4532cf22";
    expect(effectivePreviewProject(STRAY, { activeId: "c", activeProjectId: REAL, messages: [] })).toBe(REAL);
    expect(effectivePreviewProject(STRAY, { activeId: null, activeProjectId: null, messages: [] })).toBe(STRAY);
    const src = readFileSync(path.join(ROOT, "src/components/vibe-code/VibeCodeLayout.tsx"), "utf8");
    expect(src).toContain("<VibeInstantPreviewContext.Provider value={vibeInstantPreview}>");
  });
  it("engine guard: só linhas novas marcadas nos arquivos do Vibe Code", () => {
    expect(VIBE_INSTANT_PREVIEW_FLAGGED).toEqual(["src/components/vibe-code/VibeCodeLayout.tsx", "src/components/vibe-code/VibeLivePreview.tsx"]);
    for (const f of VIBE_INSTANT_PREVIEW_FLAGGED) {
      const src = readFileSync(path.join(ROOT, f), "utf8");
      for (const line of src.split("\n").filter((l) => /instantPreview|InstantPreview/.test(l))) expect(line).toMatch(VIBE_INSTANT_PREVIEW_LINE);
    }
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main: o workflow "VERTAL Code AI guard" cobre
    }
    expect(res!.violations).toEqual([]);
  });
});
