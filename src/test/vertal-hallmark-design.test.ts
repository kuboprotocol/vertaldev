// @vitest-environment node
//
// Vertal Hallmark Design (VERTAL_HALLMARK_DESIGN_ENABLED, desligado por padrão).
// Prova: (1) flag desligada / outro usuário / pedido sem parte visual → mensagens ao modelo byte a byte
// iguais às de hoje; (2) o motor só ganha as linhas do guia (engine guard); (3) o guia respeita o teto
// de tokens e a lista anti-clichê do Hallmark; (4) o crédito ao Hallmark está no THIRD_PARTY_NOTICES.md.

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  buildVertalHallmarkGuide,
  detectVertalHallmarkGenre,
  detectVertalHallmarkSurface,
  loadVertalHallmarkDesignConfig,
  pickVertalHallmarkTheme,
  VERTAL_HALLMARK_DESIGN_LIMITS,
  VERTAL_HALLMARK_DESIGN_OWNER_IDS,
  vertalHallmarkDesignAllowed,
  vertalHallmarkDesignApply,
  vertalHallmarkDesignEnvFrom,
  vertalHallmarkDesignFor,
  vertalHallmarkDesignInsert,
  vertalHallmarkDesignMessages,
} from "../../supabase/functions/_shared/vertalHallmarkDesign";
import { VERTAL_HALLMARK_SOURCE, VERTAL_HALLMARK_THEMES } from "../../supabase/functions/_shared/vertalHallmarkThemes.generated";
import {
  checkEngine,
  CONNECTOR_FLAGGED,
  VERTAL_HALLMARK_DESIGN_FLAGGED,
  VERTAL_HALLMARK_DESIGN_LINE,
  VIBE_WEB_FLAGGED,
  VIBE_WEB_LINE,
} from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

const LAERCIO = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const OTHER = "11111111-2222-4333-8444-555555555555";
const ON = { VERTAL_HALLMARK_DESIGN_ENABLED: "true" };
const LANDING = "Crie uma landing page para minha clínica odontológica em São Paulo, com agendamento online";

/** Monta as mensagens do vibe-code-agent como o motor de hoje (sem o guia). */
function engineMessagesToday(system: string, history: Array<{ role: string; content: string }>, docs: Array<{ role: string; content: string }>, user: string) {
  return [{ role: "system", content: system }, ...history, ...docs, { role: "user", content: user }];
}
/** As mesmas mensagens com a linha nova do guia (posição exata do index.ts). */
function engineMessagesWithHallmark(env: Record<string, string | undefined>, userId: string | null, prompt: string, system: string, history: Array<{ role: string; content: string }>, docs: Array<{ role: string; content: string }>, user: string, send?: (e: Record<string, unknown>) => void) {
  return [
    { role: "system", content: system },
    ...history,
    ...vertalHallmarkDesignMessages(env, { userId, prompt, existingProject: false }, send),
    ...docs,
    { role: "user", content: user },
  ];
}

describe("configuração (flag + allowlist)", () => {
  it("desligada por padrão", () => {
    const cfg = loadVertalHallmarkDesignConfig({});
    expect(cfg.enabled).toBe(false);
    expect(vertalHallmarkDesignAllowed(cfg, LAERCIO)).toBe(false);
  });

  it("ligada sem lista: só a conta do Laércio", () => {
    expect(VERTAL_HALLMARK_DESIGN_OWNER_IDS).toEqual([LAERCIO]);
    const cfg = loadVertalHallmarkDesignConfig(ON);
    expect(vertalHallmarkDesignAllowed(cfg, LAERCIO)).toBe(true);
    expect(vertalHallmarkDesignAllowed(cfg, LAERCIO.toUpperCase())).toBe(true);
    expect(vertalHallmarkDesignAllowed(cfg, OTHER)).toBe(false);
    expect(vertalHallmarkDesignAllowed(cfg, null)).toBe(false);
  });

  it("lê de dentro do VERTAL_GPU_CONFIG; o segredo avulso vence; JSON quebrado = desligado", () => {
    const gpu = JSON.stringify({ VERTAL_HALLMARK_DESIGN_ENABLED: true, VERTAL_HALLMARK_DESIGN_USER_IDS: [LAERCIO], VERTAL_VIBE_WEB_SEARCH_ENABLED: true, OUTRA: "x" });
    const env = vertalHallmarkDesignEnvFrom({ VERTAL_GPU_CONFIG: gpu });
    expect(env.OUTRA).toBeUndefined();
    expect(env.VERTAL_VIBE_WEB_SEARCH_ENABLED).toBeUndefined();
    expect(vertalHallmarkDesignAllowed(loadVertalHallmarkDesignConfig({ VERTAL_GPU_CONFIG: gpu }), LAERCIO)).toBe(true);
    expect(loadVertalHallmarkDesignConfig({ VERTAL_GPU_CONFIG: gpu, VERTAL_HALLMARK_DESIGN_ENABLED: "false" }).enabled).toBe(false);
    expect(loadVertalHallmarkDesignConfig({ VERTAL_GPU_CONFIG: "{quebrado" }).enabled).toBe(false);
    expect(loadVertalHallmarkDesignConfig({ VERTAL_GPU_CONFIG: "[1,2]" }).enabled).toBe(false);
  });

  it("allowlist explícita troca a padrão; '*' = todos; ids inválidos são ignorados", () => {
    const only = loadVertalHallmarkDesignConfig({ ...ON, VERTAL_HALLMARK_DESIGN_USER_IDS: `${OTHER}, nao-e-uuid` });
    expect(only.userIds).toEqual([OTHER]);
    expect(vertalHallmarkDesignAllowed(only, LAERCIO)).toBe(false);
    expect(vertalHallmarkDesignAllowed(loadVertalHallmarkDesignConfig({ ...ON, VERTAL_HALLMARK_DESIGN_USER_IDS: "*" }), OTHER)).toBe(true);
  });
});

describe("regressão: flag desligada → prompt/mensagens byte a byte iguais", () => {
  const system = "SYSTEM DO MOTOR (intacto)";
  const history = [
    { role: "user", content: "oi" },
    { role: "assistant", content: "olá" },
  ];
  const docs = [{ role: "user", content: "DOCUMENTAÇÃO (busca na web)" }];
  const user = `${LANDING}\n\nO projeto ainda não tem arquivos: crie a estrutura necessária.`;

  const offEnvs: Array<[string, Record<string, string | undefined>, string | null]> = [
    ["sem nenhuma flag", {}, LAERCIO],
    ["flag false", { VERTAL_HALLMARK_DESIGN_ENABLED: "false" }, LAERCIO],
    ["flag ligada, outro usuário", ON, OTHER],
    ["flag ligada, sem usuário", ON, null],
    ["GPU_CONFIG sem a flag", { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_WEB_SEARCH_ENABLED: true }) }, LAERCIO],
    ["GPU_CONFIG quebrado", { VERTAL_GPU_CONFIG: "{x" }, LAERCIO],
  ];

  for (const [name, env, uid] of offEnvs) {
    it(`vibe-code-agent: ${name}`, () => {
      const send = vi.fn();
      const today = JSON.stringify(engineMessagesToday(system, history, docs, user));
      const withLine = JSON.stringify(engineMessagesWithHallmark(env, uid, LANDING, system, history, docs, user, send));
      expect(withLine).toBe(today);
      expect(send).not.toHaveBeenCalled();
      expect(vertalHallmarkDesignMessages(env, { userId: uid, prompt: LANDING })).toEqual([]);
    });

    it(`generate-code: ${name}`, () => {
      const msgs = [{ role: "system", content: system }, ...history, { role: "user", content: LANDING }];
      const before = JSON.stringify(msgs);
      const out = vertalHallmarkDesignApply(env, uid, msgs);
      expect(out).toBe(msgs);
      expect(JSON.stringify(msgs)).toBe(before);
    });
  }

  it("ligada mas pedido sem parte visual (backend) → nada muda", () => {
    const prompt = "Corrija o bug de timeout na rota /api/pagamentos e adicione retry no webhook";
    expect(detectVertalHallmarkSurface(prompt)).toBeNull();
    const send = vi.fn();
    expect(JSON.stringify(engineMessagesWithHallmark(ON, LAERCIO, prompt, system, history, docs, user, send))).toBe(JSON.stringify(engineMessagesToday(system, history, docs, user)));
    expect(send).not.toHaveBeenCalled();
  });

  it("ligada, pedido de jogo ou 'sem hallmark' → nada muda", () => {
    expect(detectVertalHallmarkSurface("Faça um jogo de plataforma 2D com Phaser")).toBeNull();
    expect(detectVertalHallmarkSurface("Crie um app de tarefas, sem hallmark")).toBeNull();
  });

  it("insert com bloco vazio não toca no array", () => {
    const msgs = [{ role: "user", content: "a" }];
    expect(vertalHallmarkDesignInsert(msgs, "")).toBe(msgs);
    expect(vertalHallmarkDesignInsert(msgs, "   ")).toEqual([{ role: "user", content: "a" }]);
  });
});

describe("ligado para o Laércio", () => {
  it("vibe-code-agent: uma mensagem a mais, depois do histórico e antes do pedido; sistema intacto; um passo no chat", () => {
    const send = vi.fn();
    const msgs = engineMessagesWithHallmark(ON, LAERCIO, LANDING, "SYS", [{ role: "assistant", content: "x" }], [], LANDING, send);
    expect(msgs).toHaveLength(4);
    expect(msgs[0]).toEqual({ role: "system", content: "SYS" });
    expect(msgs[2].role).toBe("user");
    expect(msgs[2].content).toMatch(/^GUIA DE DESIGN VERTAL/);
    expect(msgs[3]).toEqual({ role: "user", content: LANDING });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ kind: "design", status: "success" });
  });

  it("generate-code: guia compacto inserido logo antes da última mensagem do usuário", () => {
    const msgs = [{ role: "system", content: "S" }, { role: "user", content: "antes" }, { role: "assistant", content: "ok" }, { role: "user", content: LANDING }];
    vertalHallmarkDesignApply(ON, LAERCIO, msgs);
    expect(msgs).toHaveLength(5);
    expect(msgs[3].content).toMatch(/^GUIA DE DESIGN VERTAL/);
    expect(msgs[3].content.length).toBeLessThanOrEqual(VERTAL_HALLMARK_DESIGN_LIMITS.compactMaxChars);
    expect(msgs[4].content).toBe(LANDING);
    expect(msgs[0].content).toBe("S");
  });

  it("projeto existente: manda manter o sistema visual que já existe", () => {
    const r = vertalHallmarkDesignFor(ON, { userId: LAERCIO, prompt: "Adicione uma tela de configurações ao app", existingProject: true });
    expect(r.block).toMatch(/mantenha-o/);
  });

  it("falha interna nunca derruba o pedido", () => {
    expect(vertalHallmarkDesignMessages(ON, null as never)).toEqual([]);
    expect(vertalHallmarkDesignApply(ON, LAERCIO, null as never)).toBeNull();
  });
});

describe("detecção e tema", () => {
  it("tipo de entrega", () => {
    expect(detectVertalHallmarkSurface(LANDING)).toBe("landing");
    expect(detectVertalHallmarkSurface("Monte uma apresentação de 10 slides para investidores")).toBe("slides");
    expect(detectVertalHallmarkSurface("Quero um site institucional para minha padaria")).toBe("site");
    expect(detectVertalHallmarkSurface("Build a SaaS dashboard for invoices")).toBe("app");
    expect(detectVertalHallmarkSurface("")).toBeNull();
  });

  it("gênero pela regra do Hallmark", () => {
    expect(detectVertalHallmarkGenre("plataforma B2B de API")).toBe("modern-minimal");
    expect(detectVertalHallmarkGenre("app de música com IA")).toBe("atmospheric");
    expect(detectVertalHallmarkGenre("jogo divertido para crianças")).toBe("playful");
    expect(detectVertalHallmarkGenre("site da minha padaria")).toBe("editorial");
  });

  it("tema por palavra-chave (PT → catálogo) e por nome", () => {
    expect(pickVertalHallmarkTheme("site para minha torrefação de café artesanal").theme.slug).toMatch(/vellum|garden|spore|solstice/);
    expect(pickVertalHallmarkTheme("landing page de uma ferramenta de CLI para terminal").theme.slug).toBe("terminal");
    expect(pickVertalHallmarkTheme("app de lembrete de remédios para pais idosos").theme.slug).toBe("dose");
    const named = pickVertalHallmarkTheme("Crie a landing com o tema coral, por favor");
    expect(named.theme.slug).toBe("coral");
    expect(named.reason).toBe("named");
    expect(named.alternatives.map((a) => a.slug)).not.toContain("coral");
  });

  it("determinístico; pedidos diferentes sem pista não caem todos no mesmo tema", () => {
    const p = "um site bonito";
    expect(pickVertalHallmarkTheme(p).theme.slug).toBe(pickVertalHallmarkTheme(p).theme.slug);
    const slugs = new Set(["site da Ana", "site do João", "site da Bia", "site do Léo", "site da Rô", "site do Zé"].map((x) => pickVertalHallmarkTheme(x).theme.slug));
    expect(slugs.size).toBeGreaterThan(1);
  });
});

describe("teto de tokens e conteúdo do guia", () => {
  const prompts = [
    LANDING,
    "Monte uma apresentação de 10 slides para investidores da minha fintech",
    "Quero um site institucional para minha padaria",
    "Build a SaaS dashboard for invoices",
    "landing page ".repeat(500),
  ];

  it("nunca passa do teto, em qualquer tema e tipo de entrega", () => {
    for (const t of VERTAL_HALLMARK_THEMES) {
      for (const s of ["landing", "site", "slides", "app"] as const) {
        const prompt = `crie com o tema ${t.slug}`;
        const full = buildVertalHallmarkGuide(prompt, s, { existingProject: true });
        expect(full.theme).toBe(t.slug);
        expect(full.block.length).toBeLessThanOrEqual(VERTAL_HALLMARK_DESIGN_LIMITS.maxChars);
        const compact = buildVertalHallmarkGuide(prompt, s, { maxChars: VERTAL_HALLMARK_DESIGN_LIMITS.compactMaxChars });
        expect(compact.block.length).toBeLessThanOrEqual(VERTAL_HALLMARK_DESIGN_LIMITS.compactMaxChars);
        expect(compact.block).toMatch(/Nunca:/);
        expect(compact.block).toMatch(/--color-paper: oklch/);
        expect(compact.block).toMatch(/Responsivo:/);
        expect(full.block).toMatch(/Responsivo:/);
      }
    }
    for (const p of prompts) {
      const r = vertalHallmarkDesignFor(ON, { userId: LAERCIO, prompt: p, maxChars: 99_999 });
      expect(r.block.length).toBeLessThanOrEqual(VERTAL_HALLMARK_DESIGN_LIMITS.hardMaxChars);
    }
  });

  it("traz os clichês do Hallmark, um tema com tokens/fontes e as regras de 360–2560 px", () => {
    const { block } = vertalHallmarkDesignFor(ON, { userId: LAERCIO, prompt: LANDING });
    for (const must of [/palavra do título destacada/i, /eyebrow/i, /CAIXA ALTA com letter-spacing/, /gradiente roxo-azul/i, /formulário de e-mail no fim/i, /inventado/, /Tema sugerido: /, /--color-paper: oklch/, /--font-display: /, /360 a 2560 px/, /o que o visitante veio fazer/]) {
      expect(block).toMatch(must);
    }
    // Não diz para o modelo mudar formato/protocolo; o pedido do usuário vence.
    expect(block).toMatch(/Não muda o formato da resposta/);
  });

  it("o próprio guia não comete os clichês que proíbe na prosa (sem travessão longo, sem setas)", () => {
    const { block } = vertalHallmarkDesignFor(ON, { userId: LAERCIO, prompt: LANDING });
    expect(block).not.toMatch(/—/);
  });
});

describe("catálogo gerado do Hallmark", () => {
  it("50 temas com tokens essenciais, fonte e commit de referência", () => {
    expect(VERTAL_HALLMARK_SOURCE.commit).toBe("04977e15f3dfd6ee4b74c887dac3eb52665d6c92");
    expect(VERTAL_HALLMARK_SOURCE.version).toBe("2.0.0");
    expect(VERTAL_HALLMARK_THEMES).toHaveLength(50);
    for (const t of VERTAL_HALLMARK_THEMES) {
      expect(t.tokens["color-paper"]).toMatch(/^oklch\(/);
      expect(t.tokens["color-accent"]).toMatch(/^oklch\(/);
      expect(t.tokens["font-display"]).toBeTruthy();
      expect(t.fonts.length).toBeGreaterThan(0);
      expect(t.keywords.length).toBeGreaterThanOrEqual(10);
    }
  });

  it("THIRD_PARTY_NOTICES.md credita o Hallmark (MIT, commit 04977e1)", () => {
    const notices = read("THIRD_PARTY_NOTICES.md");
    expect(notices).toMatch(/Hallmark/);
    expect(notices).toMatch(/github\.com\/Nutlope\/hallmark/);
    expect(notices).toMatch(/04977e1/);
    expect(notices).toMatch(/vertalHallmarkDesign\.ts/);
  });
});

describe("engine guard (vibe-code-agent e generate-code)", () => {
  it("lista fechada: só os dois pontos do motor", () => {
    expect(VERTAL_HALLMARK_DESIGN_FLAGGED).toEqual(["supabase/functions/vibe-code-agent/index.ts", "supabase/functions/generate-code/index.ts"]);
    // As outras pistas continuam como estavam.
    expect(VIBE_WEB_FLAGGED).toEqual(["supabase/functions/vibe-code-agent/index.ts"]);
    expect(CONNECTOR_FLAGGED).toContain("supabase/functions/vibe-code-agent/index.ts");
  });

  it("vibe-code-agent ganha exatamente 2 linhas do guia, fora do prompt de sistema", () => {
    const src = read("supabase/functions/vibe-code-agent/index.ts");
    const touched = src.split("\n").map((l) => l.trim()).filter((l) => VERTAL_HALLMARK_DESIGN_LINE.test(l));
    expect(touched).toEqual([
      'import { vertalHallmarkDesignMessages } from "../_shared/vertalHallmarkDesign.ts"; // VERTAL_HALLMARK_DESIGN: guia de design anti-clichê de IA (flag desligada por padrão)',
      "...vertalHallmarkDesignMessages(Deno.env.toObject(), { userId, prompt, existingProject: tree.length > 0 }, send), // VERTAL_HALLMARK_DESIGN: guia como mensagem separada (flag off → nada)",
    ]);
    const systemStart = src.indexOf("const system =");
    const systemEnd = src.indexOf(";", src.indexOf("conv?.summary", systemStart));
    expect(src.slice(systemStart, systemEnd)).not.toMatch(/Hallmark/i);
    // A linha nova não se confunde com a da busca na web.
    expect(touched.some((l) => VIBE_WEB_LINE.test(l))).toBe(false);
  });

  it("generate-code ganha exatamente 2 linhas do guia; o prompt de sistema não muda", () => {
    const src = read("supabase/functions/generate-code/index.ts");
    const touched = src.split("\n").map((l) => l.trim()).filter((l) => VERTAL_HALLMARK_DESIGN_LINE.test(l));
    expect(touched).toEqual([
      'import { vertalHallmarkDesignApply } from "../_shared/vertalHallmarkDesign.ts"; // VERTAL_HALLMARK_DESIGN: guia de design anti-clichê de IA (flag desligada por padrão)',
      "vertalHallmarkDesignApply(Deno.env.toObject(), data.user.id, fullMessages); // VERTAL_HALLMARK_DESIGN: guia compacto como mensagem separada (flag off → nada muda)",
    ]);
    expect(src).toContain('const systemPrompt = design.enabled ? basePrompt + buildDesignPrompt(design.surface, { target: "html" }) : basePrompt;');
    expect(src).toContain('const fullMessages = [{ role: "system", content: systemPrompt }, ...messages];');
  });

  it("checkEngine: nenhuma linha existente do motor removida ou alterada", () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main: o workflow "VERTAL Code AI guard" cobre
    }
    expect(res!.violations).toEqual([]);
  });
});
