// Fase 8 (absorção, 10/12): app com Tailwind v4 no Preview/publicação + QA visual com cores oklch().
import { describe, expect, it } from "vitest";
import { applyBundle, isTailwind4Css, stripTailwindImport, TAILWIND4_BROWSER } from "@/lib/vibePreview/buildPreview";
import { CAPTURE_SCRIPT } from "@/lib/appQa/capture";

const plan = { kind: "bundle" as const, html: `<!DOCTYPE html><html><head><title>x</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>`, entry: "index.html", moduleEntries: ["src/main.tsx"], source: "vault" as const };
const V4 = `/* src/index.css */\n@import "tailwindcss";\n@theme {\n  --color-paper: oklch(12.5% 0.027 290);\n}\nbody { background: var(--color-paper); }`;
const V3 = `/* src/index.css */\n@tailwind base;\n@tailwind components;\n@tailwind utilities;\nbody { color: red; }`;

describe("Preview · Tailwind v4", () => {
  it("detects v4 CSS-first and not v3", () => {
    expect(isTailwind4Css(V4)).toBe(true);
    expect(isTailwind4Css(`@import 'tailwindcss';`)).toBe(true);
    expect(isTailwind4Css(`@theme { --color-x: red; }`)).toBe(true);
    expect(isTailwind4Css(V3)).toBe(false);
    expect(isTailwind4Css(`body { color: red }`)).toBe(false);
  });
  it("v4 app gets @tailwindcss/browser and no @import (no /tailwindcss 404), @theme kept", () => {
    const html = applyBundle(plan, { js: "console.log(1)", css: V4, tailwind: true });
    expect(html).toContain(`<script src="${TAILWIND4_BROWSER}"></script>`);
    expect(html).not.toContain("cdn.tailwindcss.com");
    expect(html).not.toMatch(/@import\s+["']tailwindcss["']/);
    expect(html).toContain("@theme");
    expect(html).toContain('type="text/tailwindcss"');
  });
  it("v4 replaces a v3 Play CDN tag the index.html already had", () => {
    const p = { ...plan, html: plan.html.replace("</head>", `<script src="https://cdn.tailwindcss.com"></script></head>`) };
    const html = applyBundle(p, { js: "", css: V4, tailwind: true });
    expect(html).not.toContain("cdn.tailwindcss.com");
    expect(html.match(/@tailwindcss\/browser/g)?.length).toBe(1);
  });
  it("v3 app unchanged (Play CDN)", () => {
    const html = applyBundle(plan, { js: "", css: V3, tailwind: true });
    expect(html).toContain(`<script src="https://cdn.tailwindcss.com"></script>`);
    expect(html).not.toContain("@tailwindcss/browser");
    expect(html).toContain("@tailwind base;");
  });
  it("no tailwind → no script", () => {
    const html = applyBundle(plan, { js: "", css: "body{color:red}", tailwind: false });
    expect(html).not.toMatch(/tailwind/i);
  });
  it("stripTailwindImport only removes the tailwindcss import", () => {
    expect(stripTailwindImport(`@import "tailwindcss";\n@import url("https://fonts.googleapis.com/css2?family=Geist");`)).toBe(`\n@import url("https://fonts.googleapis.com/css2?family=Geist");`);
    expect(stripTailwindImport(`@import "tailwindcss" source(none);\na{}`)).toBe(`\na{}`);
  });
});

describe("QA visual · cores oklch e color-scheme dark", () => {
  it("capture converts non-rgb computed colours via canvas and knows the dark canvas", () => {
    expect(CAPTURE_SCRIPT).toContain("getImageData(0, 0, 1, 1)");
    expect(CAPTURE_SCRIPT).toContain("function canvasBg()");
    expect(CAPTURE_SCRIPT).toContain("return { c: canvasBg() };");
    expect(CAPTURE_SCRIPT).not.toContain("'#ffffff'; }");
  });
  it("capture script still parses as JS", () => {
    expect(() => new Function(CAPTURE_SCRIPT)).not.toThrow();
  });
});
