// @vitest-environment node
// EBOOK_PAGES: e-book do Vertal Chat com o número de páginas pedido, escrito em etapas (ver docs/VERTAL-EBOOK-PAGINAS.md).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  assembleChapters,
  chaptersFor,
  clampPages,
  countWords,
  EBOOK_PAGES_MAX_CHAPTERS,
  EBOOK_UNIT_MAX_WORDS,
  EBOOK_WORDS_PER_PAGE,
  ebookPagesAllowed,
  ebookPagesConfig,
  ebookPagesCredits,
  pagesOf,
  parseOutline,
  planEbook,
  progressPercent,
  topUpUnits,
  trimExcess,
  trimToLastParagraph,
  cleanUnitText,
  unitMaxTokens,
  unitPrompt,
} from "../../supabase/functions/_shared/ebookPages/core";
import { EBOOK_PAGES_TOOL_LINE, buildAgentSystemPrompt, parseAgentAction } from "../../supabase/functions/_shared/chatAgent";
import { ebookPagesProgressLabel, runEbookPages, type EbookPagesInvoke } from "../lib/ebookPages/client";
import { EBOOK_PAGES_FLAGGED, ebookPagesAllow } from "../../scripts/vertal-code-ai/engine-guard.mjs";
import { EBOOK_MAX_CHAPTER_CHARS } from "../../supabase/functions/_shared/ebookDoc";

const env = (o: Record<string, string>) => (k: string) => o[k];
const words = (n: number, w = "palavra") => Array.from({ length: n }, () => w).join(" ");

describe("preço: 1 crédito a cada 10 páginas", () => {
  it("arredonda para cima", () => {
    expect(ebookPagesCredits(190)).toBe(19);
    expect(ebookPagesCredits(300)).toBe(30);
    expect(ebookPagesCredits(195)).toBe(20);
    expect(ebookPagesCredits(5)).toBe(1);
    expect(ebookPagesCredits(10)).toBe(1);
    expect(ebookPagesCredits(11)).toBe(2);
  });
  it("aceita outra regra pela flag VERTAL_EBOOK_PAGES_PER_CREDIT", () => {
    const cfg = ebookPagesConfig(env({ VERTAL_EBOOK_PAGES: "on", VERTAL_EBOOK_PAGES_PER_CREDIT: "5" }));
    expect(ebookPagesCredits(190, cfg.perCredit)).toBe(38);
  });
});

describe("flag e limites", () => {
  it("desligada por padrão", () => {
    const cfg = ebookPagesConfig(env({}));
    expect(cfg.enabled).toBe(false);
    expect(ebookPagesAllowed(cfg, "u1")).toBe(false);
    expect(cfg.perCredit).toBe(10);
    expect(cfg.maxPages).toBe(500);
    expect(cfg.defaultPages).toBe(30);
  });
  it("lista de usuários", () => {
    const cfg = ebookPagesConfig(env({ VERTAL_EBOOK_PAGES: "on", VERTAL_EBOOK_PAGES_USER_IDS: "a, b" }));
    expect(ebookPagesAllowed(cfg, "a")).toBe(true);
    expect(ebookPagesAllowed(cfg, "c")).toBe(false);
    expect(ebookPagesAllowed(ebookPagesConfig(env({ VERTAL_EBOOK_PAGES: "true", VERTAL_EBOOK_PAGES_USER_IDS: "*" })), "c")).toBe(true);
  });
  it("páginas pedidas viram número válido", () => {
    const cfg = ebookPagesConfig(env({ VERTAL_EBOOK_PAGES: "on" }));
    expect(clampPages(190, cfg)).toBe(190);
    expect(clampPages("300", cfg)).toBe(300);
    expect(clampPages(undefined, cfg)).toBe(30);
    expect(clampPages(2, cfg)).toBe(5);
    expect(clampPages(99_999, cfg)).toBe(500);
  });
});

describe("plano do livro", () => {
  for (const pages of [5, 30, 190, 300, 500]) {
    it(`${pages} páginas: total exato de palavras, capítulos e partes nos limites`, () => {
      const plan = planEbook(pages);
      expect(plan.targetWords).toBe(pages * EBOOK_WORDS_PER_PAGE);
      expect(plan.units.reduce((s, u) => s + u.targetWords, 0)).toBe(plan.targetWords);
      expect(plan.chapters).toBeLessThanOrEqual(EBOOK_PAGES_MAX_CHAPTERS);
      expect(new Set(plan.units.map((u) => u.chapter)).size).toBe(plan.chapters);
      for (const u of plan.units) expect(u.targetWords).toBeLessThanOrEqual(EBOOK_UNIT_MAX_WORDS);
      plan.units.forEach((u, i) => expect(u.idx).toBe(i));
    });
  }
  it("capítulos crescem com o livro", () => {
    expect(chaptersFor(30)).toBe(3);
    expect(chaptersFor(190)).toBe(13);
    expect(chaptersFor(300)).toBe(20);
    expect(chaptersFor(1000)).toBe(20);
  });
  it("cada capítulo de um livro de 500 páginas cabe no editor", () => {
    const perChapter = (500 * EBOOK_WORDS_PER_PAGE) / chaptersFor(500);
    expect(perChapter * 7).toBeLessThan(EBOOK_MAX_CHAPTER_CHARS);
  });
  it("tokens de saída com folga e com teto", () => {
    expect(unitMaxTokens(1250)).toBeGreaterThan(1250 * 2);
    expect(unitMaxTokens(1250)).toBeLessThanOrEqual(8000);
  });
});

describe("texto cortado e limpeza", () => {
  it("parte cortada termina no último parágrafo completo", () => {
    const t = `${words(80)}.\n\n${words(80)}.\n\nfrase pela met`;
    expect(trimToLastParagraph(t).endsWith(".")).toBe(true);
    expect(trimToLastParagraph(t)).not.toContain("met");
  });
  it("tira cerca de código e título repetido", () => {
    expect(cleanUnitText("```markdown\n# Capítulo 1\n\nTexto.\n```")).toBe("Texto.");
  });
  it("prompt da parte pede o tamanho certo e não fecha o capítulo no meio", () => {
    const m = unitPrompt({ title: "T", language: "pt-BR", toc: "1. A", chapterTitle: "A", chapterSummary: "s", chapter: 0, part: 1, parts: 3, targetWords: 1200 });
    expect(m[0].content).toContain("1200 palavras");
    expect(m[0].content).toContain("parte 2 de 3");
  });
});

describe("acerto final do número de páginas", () => {
  it("falta texto → partes extras nos capítulos mais curtos", () => {
    const written = [
      { idx: 0, chapter: 0, part: 0, text: words(1000) },
      { idx: 1, chapter: 1, part: 0, text: words(400) },
      { idx: 2, chapter: 2, part: 0, text: words(1000) },
    ];
    const extra = topUpUnits(written, { targetWords: 3000, chapters: 3 });
    expect(extra.length).toBeGreaterThan(0);
    expect(extra[0].chapter).toBe(1);
    expect(extra[0].idx).toBe(3);
    expect(extra[0].part).toBe(1);
    expect(extra.reduce((s, u) => s + u.targetWords, 0)).toBeGreaterThanOrEqual(600);
  });
  it("texto certo → nada a acrescentar", () => {
    expect(topUpUnits([{ idx: 0, chapter: 0, part: 0, text: words(2990) }], { targetWords: 3000, chapters: 1 })).toEqual([]);
  });
  it("sobra texto → saem parágrafos do meio e o total arredonda para as páginas pedidas", () => {
    const para = (n: number) => words(n);
    const text = [para(100), ...Array.from({ length: 12 }, () => para(100)), para(100)].join("\n\n");
    const written = [{ idx: 0, chapter: 0, part: 0, text }];
    const out = trimExcess(written, 1000);
    const total = countWords(out[0].text);
    expect(pagesOf(total)).toBe(4);
    const paras = out[0].text.split("\n\n");
    expect(paras[0]).toBe(para(100));
    expect(paras[paras.length - 1]).toBe(para(100));
  });
  it("monta os capítulos na ordem das partes", () => {
    const outline = parseOutline('{"title":"Livro","chapters":[{"title":"A","summary":"a"},{"title":"B","summary":"b"}]}', "tema", 2);
    const ch = assembleChapters(outline, [
      { idx: 2, chapter: 0, part: 1, text: "segunda" },
      { idx: 0, chapter: 0, part: 0, text: "primeira" },
      { idx: 1, chapter: 1, part: 0, text: "b" },
    ]);
    expect(ch[0].content).toBe("primeira\n\nsegunda");
    expect(ch[1].title).toBe("B");
  });
  it("esboço inválido não derruba o livro", () => {
    const o = parseOutline("não é json", "tema", 4);
    expect(o.chapters).toHaveLength(4);
    expect(o.title).toBe("tema");
  });
  it("andamento", () => {
    expect(progressPercent("outline", 0, 0)).toBe(3);
    expect(progressPercent("writing", 30, 60)).toBe(49);
    expect(progressPercent("done", 0, 0)).toBe(100);
  });
});

describe("Vertal Chat: ferramenta ebook com páginas", () => {
  it("guarda o número de páginas pedido", () => {
    expect(parseAgentAction({ tool: "ebook", topic: "Finanças pessoais", pages: 190 })).toMatchObject({ tool: "ebook", pages: 190 });
    expect(parseAgentAction({ tool: "ebook", topic: "Finanças pessoais", paginas: "300" })).toMatchObject({ pages: 300 });
  });
  it("sem páginas é o e-book de sempre", () => {
    const a = parseAgentAction({ tool: "ebook", topic: "Finanças pessoais", chapters: 6 }) as Record<string, unknown>;
    expect(a).toMatchObject({ tool: "ebook", chapters: 6 });
    expect("pages" in a).toBe(false);
  });
  it("a regra das páginas só entra no prompt com a flag", () => {
    expect(buildAgentSystemPrompt({ secretNames: [] })).not.toContain(EBOOK_PAGES_TOOL_LINE);
    const on = buildAgentSystemPrompt({ secretNames: [], ebookPages: true });
    expect(on).toContain(EBOOK_PAGES_TOOL_LINE);
    expect(EBOOK_PAGES_TOOL_LINE).toContain("1 crédito a cada 10 páginas");
    expect(EBOOK_PAGES_TOOL_LINE).toContain("NÃO troque por document/Office");
  });
});

describe("chat acompanha o e-book até ficar pronto", () => {
  const fake = (statuses: Array<Record<string, unknown>>) => {
    const calls: Array<Record<string, unknown>> = [];
    const invoke: EbookPagesInvoke = async (_fn, o) => {
      calls.push(o.body);
      if (o.body.action === "status") return { data: statuses.shift() ?? { status: "writing" }, error: null };
      return { data: { ok: true, job_id: "11111111-1111-1111-1111-111111111111", status: "queued", progress: 3, pages: 190, credits: 19 }, error: null };
    };
    return { invoke, calls };
  };
  it("pede com pages, mostra o andamento e devolve o livro", async () => {
    const labels: string[] = [];
    const f = fake([
      { status: "writing", progress: 40, parts_done: 20, parts_total: 39 },
      { status: "done", title: "Livro", content: "# Livro", cover: null, pages: 190, credits: 19, asset_id: "a1" },
    ]);
    const out = await runEbookPages({ topic: "tema", pages: 190 }, { invoke: f.invoke, idempotencyKey: "k", onProgress: (l) => labels.push(l), sleep: async () => {} });
    expect(out).toMatchObject({ ok: true, title: "Livro", content: "# Livro", pages: 190, pagesRequested: 190, credits: 19 });
    expect(f.calls[0]).toMatchObject({ topic: "tema", pages: 190 });
    expect(labels.some((l) => l.includes("20 de 39"))).toBe(true);
  });
  it("falha diz se devolveu os créditos e pede para não trocar pelo Office", async () => {
    const f = fake([{ status: "failed", error: "part_failed", refunded: true }]);
    const out = await runEbookPages({ topic: "tema", pages: 50 }, { invoke: f.invoke, idempotencyKey: "k", sleep: async () => {} });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.message).toContain("créditos foram devolvidos");
      expect(out.message).toContain("Office");
    }
  });
  it("rótulos de andamento", () => {
    expect(ebookPagesProgressLabel({ status: "outline" })).toContain("Planejando");
    expect(ebookPagesProgressLabel({ status: "finishing" })).toContain("quase pronto");
  });
});

describe("engine guard", () => {
  it("só libera linhas novas marcadas EBOOK_PAGES nos arquivos da lista", () => {
    expect(EBOOK_PAGES_FLAGGED).toEqual(["supabase/functions/creative-router/index.ts", "supabase/functions/_shared/chatAgent.ts", "src/lib/chatAgent/runAction.ts"]);
    const longMarked = `const x = 1; ${"y".repeat(150)} // EBOOK_PAGES`;
    const diff = `+++ b/f\n+${longMarked}\n+const solto = 2;\n-linha antiga`;
    const v = [
      "arquivo do motor alterado: src/lib/chatAgent/runAction.ts",
      `supabase/functions/_shared/chatAgent.ts: linha nova fora do motor: ${longMarked.slice(0, 120)}`,
      "supabase/functions/vibe-code-agent/index.ts: linha nova fora do motor: // EBOOK_PAGES",
    ];
    const out = ebookPagesAllow([...v], "base", () => diff);
    expect(out).toContain("src/lib/chatAgent/runAction.ts: linha nova fora do e-book por páginas: const solto = 2;");
    expect(out).toContain("src/lib/chatAgent/runAction.ts: linha existente removida/alterada: linha antiga");
    expect(out).toContain(v[2]);
    expect(out.some((l: string) => l.startsWith("supabase/functions/_shared/chatAgent.ts"))).toBe(false);
  });
  it("toda linha do motor que fala do e-book por páginas tem o marcador", () => {
    const files = ["supabase/functions/creative-router/index.ts", "supabase/functions/_shared/chatAgent.ts", "src/lib/chatAgent/runAction.ts"];
    let n = 0;
    for (const f of files) {
      const src = readFileSync(path.resolve(__dirname, "../..", f), "utf8");
      for (const l of src.split("\n").filter((x) => /ebookPages|EbookPages|EBOOK_PAGES_TOOL_LINE/.test(x))) {
        expect(l).toContain("EBOOK_PAGES");
        n++;
      }
    }
    expect(n).toBeGreaterThanOrEqual(8);
  });
});

describe("migração", () => {
  it("RLS: dono só lê; só o servidor escreve e pega a vez", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261226090000_ebook_jobs.sql"), "utf8");
    expect(sql).toContain("ALTER TABLE public.ebook_jobs ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("ALTER TABLE public.ebook_job_parts ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("USING (user_id = auth.uid())");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.ebook_job_claim(uuid, int) TO service_role");
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE)[^;]*ebook_jobs TO authenticated/);
  });
});
