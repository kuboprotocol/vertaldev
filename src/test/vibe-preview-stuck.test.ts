// VIBE_PREVIEW_STUCK (10/12/2026): app de login preso em "Carregando…" no Preview sem Supabase configurado.
import { afterEach, describe, expect, it, vi } from "vitest";
import { injectPreviewNotice, previewStuckText, previewStuckWatch } from "@/lib/vibePreview/env";
import { PREVIEW_RUNTIME } from "@/lib/vibePreview/buildPreview";

const plan = { stubbed: ["VITE_SUPABASE_ANON_KEY", "VITE_SUPABASE_URL"], serverRoutes: [] as string[] };
const scriptBody = (html: string, attr: string) => new RegExp(`<script ${attr}>([\\s\\S]*?)</script>`).exec(html)![1];

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("aviso do app preso no carregamento", () => {
  it("texto em pt/en/es com as variáveis", () => {
    expect(previewStuckText(plan.stubbed, "pt").title).toBe("Este app está esperando o servidor");
    expect(previewStuckText(plan.stubbed, "pt").body).toContain("VITE_SUPABASE_ANON_KEY, VITE_SUPABASE_URL");
    expect(previewStuckText(plan.stubbed, "en").body).toContain("Secrets vault");
    expect(previewStuckText(plan.stubbed, "es").close).toBe("Seguir viendo");
    expect(previewStuckText(plan.stubbed, null).close).toBe("Continuar vendo");
  });

  it("sem variável de teste não injeta nada", () => {
    expect(previewStuckWatch({ stubbed: [] }, "pt")).toBe("");
    expect(injectPreviewNotice("<html><body></body></html>", { stubbed: [], serverRoutes: [] }, { banner: false })).toBe("<html><body></body></html>");
  });

  it("entra uma vez só, antes do </body>", () => {
    const once = injectPreviewNotice("<html><body><div id=root></div></body></html>", plan, { banner: false, lang: "pt" });
    expect(once.match(/data-vibe-stuck/g)?.length).toBe(1);
    expect(injectPreviewNotice(once, plan, { banner: false, lang: "pt" })).toBe(once);
    expect(once.indexOf("data-vibe-stuck")).toBeLessThan(once.indexOf("</body>"));
  });

  it("mostra o aviso quando a tela continua só em Carregando…", () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="root"><main><p>Carregando…</p></main></div>';
    new Function(scriptBody(previewStuckWatch(plan, "pt", 1000), "data-vibe-stuck"))();
    vi.advanceTimersByTime(1100);
    const box = document.getElementById("__vibe_stuck");
    expect(box?.textContent).toContain("Este app está esperando o servidor");
    (box!.querySelector("button") as HTMLButtonElement).click();
    expect(document.getElementById("__vibe_stuck")).toBeNull();
  });

  it("não aparece quando o app já mostrou a tela de verdade", () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div id="root"><h1>Entrar</h1><form><label>E-mail</label><input/><button>Enviar link de acesso</button></form></div>';
    new Function(scriptBody(previewStuckWatch(plan, "en", 1000), "data-vibe-stuck"))();
    vi.advanceTimersByTime(1100);
    expect(document.getElementById("__vibe_stuck")).toBeNull();
  });
});

describe("runtime: Web Locks em memória na origem opaca", () => {
  it("o runtime troca navigator.locks quando a origem é opaca", () => {
    expect(PREVIEW_RUNTIME).toContain('String(window.origin)==="null"&&navigator.locks');
    const code = /if\(String\(window\.origin\)==="null"&&navigator\.locks\)\{[\s\S]*?\}catch\(e\)\{\}\}/.exec(PREVIEW_RUNTIME)![0];
    const nav: Record<string, unknown> = { locks: { request: () => Promise.reject(new Error("SecurityError")) } };
    const run = new Function("window", "navigator", code);
    run({ origin: "null" }, nav);
    const locks = nav.locks as { request: (n: string, o: unknown, cb?: unknown) => Promise<unknown> };
    const order: string[] = [];
    return Promise.all([
      locks.request("a", {}, async () => { order.push("1"); await Promise.resolve(); order.push("2"); return "x"; }),
      locks.request("a", async () => { order.push("3"); return "y"; }),
    ]).then((r) => {
      expect(r).toEqual(["x", "y"]);
      expect(order).toEqual(["1", "2", "3"]);
    });
  });
});
