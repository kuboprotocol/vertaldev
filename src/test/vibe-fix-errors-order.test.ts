// Fase 8 (absorção, 10/12): "Corrigir erros um a um" lê o código antes de package.json/configs.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { fixErrorsCodeFirst } from "../../supabase/functions/_shared/vibeAppKit/appQa";

const conv = ["package.json", "index.html", "vite.config.ts", "tsconfig.json", "tailwind.config.js", "postcss.config.js", "src/main.tsx", "src/components/Home.tsx", "src/components/ReadDialog.tsx", "src/index.css", "src/lib/filters.ts", "src/narration.ts", "src/App.tsx", "src/components/BookCard.tsx", "src/types.ts", "src/lib/vertalNarration.ts", "src/narration.audio.ts"];

describe("fix_errors · code first", () => {
  it("App/main first, then components, then the rest of src, css/html, configs last", () => {
    const out = fixErrorsCodeFirst(conv);
    expect(out.slice(0, 2)).toEqual(["src/main.tsx", "src/App.tsx"]);
    expect(out.slice(2, 5)).toEqual(["src/components/Home.tsx", "src/components/ReadDialog.tsx", "src/components/BookCard.tsx"]);
    expect(out.indexOf("src/lib/filters.ts")).toBeLessThan(8);
    expect(out.slice(-5).sort()).toEqual(["package.json", "postcss.config.js", "tailwind.config.js", "tsconfig.json", "vite.config.ts"]);
    expect(out.slice(-7, -5).sort()).toEqual(["index.html", "src/index.css"]);
    expect(out).toHaveLength(conv.length);
    expect(new Set(out)).toEqual(new Set(conv));
  });
  it("first 8 (MAX_FILES of the reviewer) hold no config file", () => {
    expect(fixErrorsCodeFirst(conv).slice(0, 8).some((p) => /config|package\.json|tsconfig/.test(p))).toBe(false);
  });
  it("stable and idempotent", () => {
    const once = fixErrorsCodeFirst(conv);
    expect(fixErrorsCodeFirst(once)).toEqual(once);
    expect(fixErrorsCodeFirst([])).toEqual([]);
  });
  it("vibe-code-agent applies it only to fix_errors", () => {
    const src = fs.readFileSync("supabase/functions/vibe-code-agent/index.ts", "utf8");
    expect(src).toContain('if (reviewReq.command === "fix_errors" && Array.isArray(reviewReq.paths)) reviewReq.paths = fixErrorsCodeFirst(reviewReq.paths);');
  });
});
