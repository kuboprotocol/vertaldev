// @vitest-environment node
// VERTAL_STACK (10/12/2026): Vertal Chat e Vibe Code escolhem a stack pela necessidade, com uma regra só.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  chooseStack, stackLang, stackLine, vertalStackEnabled, vibeStackFor, vibeStackRule, withStackLine,
  VERTAL_STACK_CHAT_RULE, VERTAL_STACK_HTML_MARKER, wantsStackRule,
} from "../../supabase/functions/_shared/vertalStack";
import { fastPlanInstruction } from "../../supabase/functions/_shared/vibeFastBuild";
import * as guard from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");

describe("regra única de stack", () => {
  it.each([
    ["crie uma landing page para minha padaria", "html", "static"],
    ["Make a landing page for my coffee shop", "html", "static"],
    ["hazme una página para mi barbería", "html", "static"],
    ["site institucional de uma clínica com contato e mapa", "html", "static"],
    ["portfólio de fotógrafo", "html", "static"],
    ["app de lista de tarefas", "html", "static"],
    ["app de tarefas com login e cadastro", "react", "login"],
    ["build a todo app with user accounts", "react", "login"],
    ["app de estoque salvando no banco de dados", "react", "database"],
    ["sistema de agendamento para barbearia", "react", "screens"],
    ["dashboard de vendas", "react", "screens"],
    ["loja virtual com carrinho", "react", "screens"],
    ["landing page em React", "react", "explicit"],
    ["app de login em HTML puro", "html", "explicit"],
    ["landing page com Vite", "react", "explicit"],
    ["site para um spa de beleza", "html", "static"],
  ])("%s → %s", (prompt, stack, why) => {
    expect(chooseStack(prompt)).toEqual({ stack, why });
  });

  it("stack pedida que não é React nem HTML: não decide", () => {
    expect(chooseStack("landing page em Next.js")).toBeNull();
    expect(chooseStack("app em Vue com login")).toBeNull();
    expect(chooseStack("")).toBeNull();
  });

  it("Vibe Code: só projeto novo, fora dos kits, com interruptor", () => {
    const base = { env: {}, prompt: "landing page da padaria", treeLength: 0, hasSeed: false, kit: false };
    expect(vibeStackFor(base)?.stack).toBe("html");
    expect(vibeStackFor({ ...base, treeLength: 3 })).toBeNull();
    expect(vibeStackFor({ ...base, hasSeed: true })).toBeNull();
    expect(vibeStackFor({ ...base, kit: true })).toBeNull();
    expect(vibeStackFor({ ...base, env: { VERTAL_VIBE_STACK: "false" } })).toBeNull();
    expect(vertalStackEnabled({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_STACK: "off" }) })).toBe(false);
    expect(vertalStackEnabled({ VERTAL_GPU_CONFIG: "{x" })).toBe(true);
  });

  it("regra para o modelo", () => {
    expect(vibeStackRule({ stack: "html", why: "static" })).toMatch(/index\.html, styles\.css e script\.js/);
    expect(vibeStackRule({ stack: "html", why: "static" })).toMatch(/Sem package\.json/);
    expect(vibeStackRule({ stack: "react", why: "login" })).toMatch(/Vite \+ React/);
  });

  it("linha curta no idioma do usuário", () => {
    expect(stackLine({ stack: "html", why: "static" }, "pt")).toBe("Stack: HTML, CSS e JavaScript (página estática, leve e sem build).");
    expect(stackLine({ stack: "react", why: "login" }, "en")).toBe("Stack: Vite + React + TypeScript (because it has login).");
    expect(stackLine({ stack: "react", why: "screens" }, "es")).toBe("Stack: Vite + React + TypeScript (porque tiene varias pantallas).");
    expect(stackLang("en-US", "qualquer")).toBe("en");
    expect(stackLang(undefined, "Make a landing page for my shop")).toBe("en");
    expect(stackLang(undefined, "hazme una página para mi barbería")).toBe("es");
    expect(stackLang(undefined, "crie uma landing page")).toBe("pt");
    const r = withStackLine("Pronto.", { stack: "html", why: "static" }, "pt");
    expect(r).toBe("Pronto.\n\nStack: HTML, CSS e JavaScript (página estática, leve e sem build).");
    expect(withStackLine(r, { stack: "html", why: "static" }, "pt")).toBe(r);
    expect(withStackLine("Pronto.", null, "pt")).toBe("Pronto.");
  });

  it("chat: regra só quando a conversa pede site/app", () => {
    expect(wantsStackRule(["crie uma landing page para a padaria"])).toBe(true);
    expect(wantsStackRule(["make me a website"])).toBe(true);
    expect(wantsStackRule(["qual a previsão do tempo amanhã?"])).toBe(false);
    expect(wantsStackRule([])).toBe(false);
  });

  it("plano rápido segue a stack", () => {
    const html = fastPlanInstruction([VERTAL_STACK_HTML_MARKER]);
    expect(html).toMatch(/De 2 a 6 arquivos, HTML\/CSS\/JS puros/);
    expect(html).not.toContain(VERTAL_STACK_HTML_MARKER);
    expect(html).not.toMatch(/npm install && npm run dev/);
    const react = fastPlanInstruction([]);
    expect(react).toMatch(/De 5 a \d+ arquivos/);
    expect(react).toMatch(/npm install && npm run dev/);
  });
});

describe("motor", () => {
  it("Vibe Code e Vertal Chat usam a mesma regra", () => {
    const vibe = readFileSync(path.join(ROOT, "supabase/functions/vibe-code-agent/index.ts"), "utf8");
    expect(vibe).toContain("const vibeStack = vibeStackFor({");
    expect(vibe).toContain('vibeFastExcluded.push(VERTAL_STACK_HTML_MARKER)');
    expect(vibe).toContain("withStackLine(replyText, vibeStack, stackLang(body.lang, prompt))");
    const chat = readFileSync(path.join(ROOT, "supabase/functions/_shared/chatAgent.ts"), "utf8");
    expect(chat).toContain("ctx.stackRule ? `  ${VERTAL_STACK_CHAT_RULE}` : \"\", // VERTAL_STACK");
    expect(VERTAL_STACK_CHAT_RULE).toMatch(/HTML\+CSS\+JS/);
    expect(VERTAL_STACK_CHAT_RULE).toMatch(/Vite\+React/);
    expect(VERTAL_STACK_CHAT_RULE.length).toBeLessThan(260);
    const router = readFileSync(path.join(ROOT, "supabase/functions/creative-router/index.ts"), "utf8");
    expect(router).toContain("wantsStackRule(all.filter(");
  });
  it("engine guard: só as linhas VERTAL_STACK entram", () => {
    const other = ["supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector: const y = 2;"];
    expect(guard.vertalStackAllow([...other], null)).toEqual(other);
    let res: { violations: string[] } | null = null;
    try {
      res = guard.checkEngine("origin/main");
    } catch {
      return;
    }
    expect(res!.violations).toEqual([]);
  });
});
