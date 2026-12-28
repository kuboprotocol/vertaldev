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
  cleanChapterTitle,
  dedupeSections,
  dropRepeatedSections,
  ebookChatMessage,
  ebookMotorReport,
  findRepeatJob,
  fixChapterEnding,
  headingsOf,
  outlinePrompt,
  readyParts,
  sectionsForPart,
  sectionsPerChapter,
  tailWords,
  titleKey,
  topicHead,
  validateChapters,
  EBOOK_CHAPTER_MODE_WORDS,
  chapterSectionsPrompt,
  parseSections,
} from "../../supabase/functions/_shared/ebookPages/core";
import { decodeMessage } from "../lib/chatAgent/artifacts";
import { EBOOK_PAGES_TOOL_LINE, buildAgentSystemPrompt, parseAgentAction } from "../../supabase/functions/_shared/chatAgent";
import { EBOOK_RETRY_LABEL, EBOOK_STILL_RUNNING, ebookPagesProgressLabel, ebookTitleHint, runEbookPages, type EbookPagesInvoke } from "../lib/ebookPages/client";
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
    const f = fake([{ status: "failed", error: "part_failed", refunded: true }, { status: "failed", error: "part_failed", refunded: true }]);
    const out = await runEbookPages({ topic: "tema", pages: 50 }, { invoke: f.invoke, idempotencyKey: "k", sleep: async () => {} });
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.message).toContain("créditos foram devolvidos");
      expect(out.message).toContain("Office");
      expect(out.message.startsWith("Desculpe")).toBe(true);
      expect(out.message).not.toContain("[falhou");
    }
    // recomeçou sozinho uma vez (2 pedidos de início, chaves diferentes)
    const starts = f.calls.filter((c) => c.action !== "status");
    expect(starts.length).toBe(2);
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

// 28/12/2026: "Tecnocracia e os Donos do Poder" (199 páginas) saiu quebrado: seções repetidas no mesmo capítulo,
// "Capítulo 2 — Capítulo 1: …", o chat desistiu aos 45 min e cada "Continue" abriu (e cobrou) outro livro.
describe("livro sem repetição", () => {
  it("seção repetida no mesmo capítulo sai inteira (fica a primeira); outro capítulo pode ter o mesmo subtítulo", () => {
    const w = [
      { idx: 0, chapter: 0, part: 0, text: "Abertura.\n\n## A Privatização do Panóptico\n\nTexto A." },
      { idx: 1, chapter: 0, part: 1, text: "## A privatização do panóptico\n\nTexto repetido.\n\n## O Contrato Social\n\nTexto B." },
      { idx: 2, chapter: 0, part: 2, text: "## A Privatização do Panóptico!\n\nDe novo.\n\n## Fechamento\n\nFim." },
      { idx: 3, chapter: 1, part: 0, text: "## A Privatização do Panóptico\n\nOutro capítulo." },
    ];
    const { units, changed } = dedupeSections(w);
    expect(changed).toEqual([1, 2]);
    expect(units[1].text).not.toContain("Texto repetido");
    expect(units[1].text).toContain("## O Contrato Social");
    expect(units[2].text).toBe("## Fechamento\n\nFim.");
    expect(units[3].text).toContain("Outro capítulo");
    const all = assembleChapters({ title: "L", chapters: [{ title: "A", summary: "" }, { title: "B", summary: "" }] }, units);
    expect(all[0].content.match(/Panóptico/g)?.length).toBe(1);
  });
  it("dropRepeatedSections usa os subtítulos que o capítulo já tem e limpa 'Capítulo N:' do subtítulo", () => {
    const used = new Set<string>();
    dropRepeatedSections("## Origens\n\nx", used);
    const r = dropRepeatedSections("## Origens\n\ny\n\n## Capítulo 3: Novos Donos\n\nz", used);
    expect(r.removed).toBe(1);
    expect(r.text).toBe("## Novos Donos\n\nz");
    expect(headingsOf(r.text)).toEqual(["Novos Donos"]);
  });
  it("título do capítulo sem numeração dupla", () => {
    expect(cleanChapterTitle("Capítulo 2 — Capítulo 1: A Era dos Algoritmos")).toBe("A Era dos Algoritmos");
    expect(cleanChapterTitle("Capítulo 1: O Estado")).toBe("O Estado");
    expect(cleanChapterTitle("Chapter IV - Power")).toBe("Power");
    expect(cleanChapterTitle("3. Os Donos")).toBe("Os Donos");
    expect(cleanChapterTitle("1984 e o controle")).toBe("1984 e o controle");
    const o = parseOutline(JSON.stringify({ title: "T", chapters: [{ title: "Capítulo 1: A", summary: "s", sections: ["Um", "um", "Dois"] }, { title: "Capítulo 2 — Capítulo 2: B", summary: "s", sections: ["Dois", "Três"] }] }), "t", 2);
    expect(o.chapters.map((c) => c.title)).toEqual(["A", "B"]);
    expect(o.chapters[0].sections).toEqual(["Um", "Dois"]);
    expect(o.chapters[1].sections).toEqual(["Três"]);
  });
  it("o esboço pede subtítulos por capítulo e proíbe numerar os títulos", () => {
    const sys = outlinePrompt("tema", "pt-BR", 13, 199, 10)[0].content;
    expect(sys).toContain('"sections"');
    expect(sys).toContain("exatamente 10 subtítulos");
    expect(sys).toContain('nada de "Capítulo 1:"');
    expect(sectionsPerChapter(3_827)).toBe(10);
    expect(sectionsPerChapter(500)).toBe(3);
    expect(sectionsPerChapter(20_000)).toBe(16);
  });
});

describe("cada parte escreve só as suas seções, em ordem", () => {
  const secs = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10"];
  it("divide as seções em blocos contíguos, sem sobrar nem repetir", () => {
    const got = [0, 1, 2, 3].map((p) => sectionsForPart(secs, p, 4).mine);
    expect(got.flat()).toEqual(secs);
    for (const g of got) expect(g.length).toBeGreaterThan(0);
    const p1 = sectionsForPart(secs, 1, 4);
    expect(p1.others).toEqual(secs.filter((x) => !p1.mine.includes(x)));
    expect(sectionsForPart(secs, 0, 1)).toEqual({ mine: secs, others: [] });
    expect(sectionsForPart(secs, 0, 0).mine).toEqual([]);
    expect(sectionsForPart(undefined, 0, 3)).toEqual({ mine: [], others: [] });
  });
  it("o prompt traz as seções dela, as das outras, o fim da parte anterior e os subtítulos já usados", () => {
    const m = unitPrompt({ title: "L", language: "pt-BR", toc: "1. A", chapterTitle: "A", chapterSummary: "s", chapter: 0, part: 1, parts: 3, targetWords: 1_200, sections: ["S4", "S5"], otherSections: ["S1", "S9"], previousTail: "e assim terminou", usedHeadings: ["S1"] })[0].content;
    expect(m).toContain("- S4\n- S5");
    expect(m).toContain("OUTRAS partes");
    expect(m).toContain("- S9");
    expect(m).toContain("e assim terminou");
    expect(m).toContain("já tem estes subtítulos");
    expect(tailWords(words(300), 120).split(" ").length).toBe(120);
  });
  it("partes de um capítulo saem em ordem; capítulos andam em paralelo; complemento espera o capítulo", () => {
    const P = (idx: number, chapter: number, part: number, words = 0, parts = 3) => ({ idx, chapter, part, parts, words });
    const parts = [P(0, 0, 0, 900), P(1, 0, 1), P(2, 0, 2), P(3, 1, 0), P(4, 1, 1), P(5, 1, 2), P(6, 0, 3, 0, 0)];
    expect(readyParts(parts).map((p) => p.idx)).toEqual([3, 1]);
    const later = parts.map((p) => (p.idx <= 2 ? { ...p, words: 900 } : p));
    expect(readyParts(later).map((p) => p.idx)).toEqual([3, 6]);
  });
});

describe("validação do livro pronto", () => {
  it("capítulo cortado no meio da frase termina na última frase completa", () => {
    expect(fixChapterEnding("Primeira frase. Segunda frase completa! E esta ficou pela")).toBe("Primeira frase. Segunda frase completa!");
    expect(fixChapterEnding("Tudo certo.")).toBe("Tudo certo.");
    expect(fixChapterEnding("**Fim.**")).toBe("**Fim.**");
    expect(fixChapterEnding("Curta. " + words(50, "sem") )).toMatch(/\.$/);
  });
  it("aponta capítulo vazio/curto e corte no meio da frase", () => {
    expect(validateChapters([{ title: "A", content: `${words(200)}.` }])).toEqual([]);
    const v = validateChapters([{ title: "A", content: "" }, { title: "B", content: words(200) }]);
    expect(v[0]).toContain("capítulo 1 curto");
    expect(v.some((x) => x.includes("capítulo 2 termina no meio da frase"))).toBe(true);
  });
  it("modo por capítulos tem o tamanho de sempre", () => {
    const plan = planEbook(pagesOf(8 * EBOOK_CHAPTER_MODE_WORDS), { chapters: 8, targetWords: 8 * EBOOK_CHAPTER_MODE_WORDS });
    expect(plan.chapters).toBe(8);
    expect(plan.targetWords).toBe(11_200);
    expect(plan.units.reduce((s, u) => s + u.targetWords, 0)).toBe(11_200);
  });
});

describe("mesmo livro pedido de novo ('Continue') não abre outro nem cobra", () => {
  const now = Date.parse("2026-12-26T09:31:00Z");
  const job = (o: Partial<Parameters<typeof findRepeatJob>[0][number]>) => ({ id: "j", status: "writing", topic_key: "x", title_key: null, conversation_id: null, created_at: "2026-12-26T09:23:00Z", delivered_at: null, ...o });
  it("escrevendo: casa pelo tema, pelo título ou pela conversa", () => {
    expect(findRepeatJob([job({ id: "a" })], { topicKey: "x", now })?.id).toBe("a");
    expect(findRepeatJob([job({ id: "b", topic_key: "outro", title_key: titleKey("Tecnocracia e os Donos do Poder") })], { topicKey: "y", titleKey: titleKey("Tecnocracia e os donos do poder"), now })?.id).toBe("b");
    expect(findRepeatJob([job({ id: "c", topic_key: "outro", conversation_id: "conv" })], { topicKey: "y", conversationId: "conv", now })?.id).toBe("c");
  });
  it("pronto e não entregue: casa pelo tema; pronto e entregue, falhou ou passou de 3 h: pedido novo", () => {
    expect(findRepeatJob([job({ id: "d", status: "done" })], { topicKey: "x", now })?.id).toBe("d");
    expect(findRepeatJob([job({ status: "done", delivered_at: "2026-12-26T09:30:00Z" })], { topicKey: "x", now })).toBeNull();
    expect(findRepeatJob([job({ status: "done", conversation_id: "conv", topic_key: "z" })], { topicKey: "x", conversationId: "conv", now })).toBeNull();
    expect(findRepeatJob([job({ status: "failed" })], { topicKey: "x", now })).toBeNull();
    expect(findRepeatJob([job({ created_at: "2026-12-26T05:00:00Z" })], { topicKey: "x", now })).toBeNull();
  });
  it("chave do tema ignora a explicação depois dos dois-pontos; título do pedido", () => {
    expect(topicHead("Tecnocracia e os Donos do Poder: com base no vídeo")).toBe(topicHead("tecnocracia e os donos do poder — 199 páginas"));
    expect(ebookTitleHint("Crie o ebook Tecnocracia e os Donos do Poder com 199 páginas, em português")).toBe("Tecnocracia e os Donos do Poder");
    expect(ebookTitleHint('Escreva o livro "Os Tecnocratas e os Donos do Poder"')).toBe("Os Tecnocratas e os Donos do Poder");
    expect(ebookTitleHint("um ebook sobre marketing digital")).toBeUndefined();
  });
});

describe("livro pronto entregue na conversa", () => {
  it("a mensagem tem o texto e o cartão do e-book no formato do chat", () => {
    const msg = ebookChatMessage({ artifactId: "ebook-1", title: "Tecnocracia *e* Poder", content: "# T\n\nçãõ — texto", cover: "https://x/c.png", pages: 199, chapters: 13 });
    const { text, extras } = decodeMessage(msg);
    expect(text).toContain("13 capítulos");
    expect(text).toContain("199 páginas");
    expect(extras.artifacts).toEqual([{ id: "ebook-1", kind: "ebook", title: "Tecnocracia *e* Poder", content: "# T\n\nçãõ — texto", cover: "https://x/c.png" }]);
  });
  it("o chat pede o livro com a conversa e o título, pega o pronto (claim) e não mostra outro se o servidor já entregou", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const invoke: EbookPagesInvoke = async (_fn, o) => {
      calls.push(o.body);
      if (o.body.action === "status") return { data: { status: "done", title: "L", content: "# L", pages: 199, chapters: 13, delivered_by_server: true }, error: null };
      return { data: { ok: true, job_id: "11111111-1111-1111-1111-111111111111", status: "writing", attached: true, pages: 199, credits: 0 }, error: null };
    };
    const out = await runEbookPages({ topic: "tema", pages: 199, conversationId: "conv-1", title: "L" }, { invoke, idempotencyKey: "k", sleep: async () => {} });
    expect(calls[0]).toMatchObject({ topic: "tema", pages: 199, conversation_id: "conv-1", title: "L" });
    expect(calls[1]).toMatchObject({ action: "status", claim: true });
    expect(out).toMatchObject({ ok: true, attached: true, deliveredByServer: true, credits: 0, chapters: 13 });
  });
  it("sem páginas vai por capítulos em etapas (async)", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const invoke: EbookPagesInvoke = async (_fn, o) => {
      calls.push(o.body);
      if (o.body.action === "status") return { data: { status: "done", title: "L", content: "# L", pages: 45 }, error: null };
      return { data: { ok: true, job_id: "11111111-1111-1111-1111-111111111111", status: "queued", credits: 5 }, error: null };
    };
    await runEbookPages({ topic: "tema", chapters: 8 }, { invoke, idempotencyKey: "k", sleep: async () => {} });
    expect(calls[0]).toMatchObject({ topic: "tema", chapters: 8, async: true });
    expect(calls[0]).not.toHaveProperty("pages");
  });
  it("migração da entrega: colunas novas e livros antigos marcados como entregues", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261228070000_ebook_jobs_delivery.sql"), "utf8");
    for (const c of ["conversation_id", "topic_key", "title_hint", "mode", "delivered_at", "delivered_via", "client_seen_at"]) expect(sql).toContain(`ADD COLUMN IF NOT EXISTS ${c}`);
    expect(sql).toMatch(/UPDATE public\.ebook_jobs SET delivered_at = updated_at/);
  });
});

// 28/12/2026 (Laércio): "Continue" mostra o andamento e acompanha o mesmo livro; falha recomeça sozinha; se o turno
// do chat acabar, o livro pronto chega na conversa; erro = desculpa curta + o que está sendo feito.
describe("chat que não se perde no e-book", () => {
  const job = (statuses: Array<Record<string, unknown> | "error">, startData: Record<string, unknown> = {}) => {
    const calls: Array<Record<string, unknown>> = [];
    const invoke: EbookPagesInvoke = async (_fn, o) => {
      calls.push(o.body);
      if (o.body.action === "status") {
        const next = statuses.shift() ?? { status: "writing", progress: 50 };
        return next === "error" ? { data: null, error: new Error("rede") } : { data: next, error: null };
      }
      return { data: { ok: true, job_id: "11111111-1111-1111-1111-111111111111", status: "queued", progress: 3, pages: 199, credits: 20, ...startData }, error: null };
    };
    return { invoke, calls };
  };
  it("'Continue' durante a escrita: acompanha o livro em andamento, mostra o progresso e não cobra", async () => {
    const labels: string[] = [];
    const f = job([{ status: "writing", progress: 60, parts_done: 30, parts_total: 52 }, { status: "done", title: "L", content: "# L", pages: 199 }], { attached: true, status: "writing", credits: 0 });
    const out = await runEbookPages({ topic: "Continue", pages: 199, conversationId: "c" }, { invoke: f.invoke, idempotencyKey: "k", onProgress: (l) => labels.push(l), sleep: async () => {} });
    expect(labels[0]).toContain("já está sendo escrito");
    expect(labels.some((l) => l.includes("30 de 52"))).toBe(true);
    expect(out).toMatchObject({ ok: true, attached: true, credits: 0 });
    expect(f.calls.filter((c) => c.action !== "status").length).toBe(1);
  });
  it("muitos livros ao mesmo tempo: entra na fila (sem 429 'Você já tem e-books sendo escritos')", () => {
    expect(ebookPagesProgressLabel({ status: "queued", waiting: true })).toContain("Na fila");
    const src = readFileSync(path.resolve(__dirname, "../../supabase/functions/_shared/ebookPages/job.ts"), "utf8");
    expect(src).not.toContain("status: 429");
    expect(src).toContain("kickNextQueued");
  });
  it("falha do servidor recomeça sozinha e termina o livro", async () => {
    const labels: string[] = [];
    const f = job([{ status: "failed", error: "part_failed", refunded: true }, { status: "done", title: "L", content: "# L", pages: 199 }]);
    const out = await runEbookPages({ topic: "t", pages: 199 }, { invoke: f.invoke, idempotencyKey: "k", onProgress: (l) => labels.push(l), sleep: async () => {} });
    expect(out.ok).toBe(true);
    expect(labels).toContain(EBOOK_RETRY_LABEL);
    const keys = f.calls.filter((c) => c.action !== "status");
    expect(keys.length).toBe(2);
  });
  it("turno do chat acaba (demora ou rede): diz que o livro chega na conversa, sem erro seco", async () => {
    let t = 0;
    const slow = job([]);
    const out = await runEbookPages({ topic: "t", pages: 199 }, { invoke: slow.invoke, idempotencyKey: "k", sleep: async () => { t += 60_000; }, now: () => t });
    expect(out).toMatchObject({ ok: false, stillRunning: true, message: EBOOK_STILL_RUNNING });
    const net = job(Array.from({ length: 12 }, () => "error" as const));
    const out2 = await runEbookPages({ topic: "t", pages: 199 }, { invoke: net.invoke, idempotencyKey: "k", sleep: async () => {} });
    expect(out2).toMatchObject({ ok: false, stillRunning: true });
    expect(EBOOK_STILL_RUNNING).toContain("vai aparecer aqui nesta conversa");
    expect(EBOOK_STILL_RUNNING.startsWith("Desculpe")).toBe(true);
  });
  it("o chat trata 'continua sendo escrito' como andamento, não como falha", () => {
    const src = readFileSync(path.resolve(__dirname, "../lib/chatAgent/runAction.ts"), "utf8");
    expect(src).toMatch(/ebookPagesRun\.stillRunning\) return \{ result: \{ tool: 'ebook', ok: true/);
  });
  it("parte que falhou várias vezes é pulada e o capítulo segue (não derruba o livro)", () => {
    const P = (idx: number, part: number, words: number) => ({ idx, chapter: 0, part, parts: 3, words });
    expect(readyParts([P(0, 0, -1), P(1, 1, 0), P(2, 2, 0)]).map((p) => p.idx)).toEqual([1]);
    const src = readFileSync(path.resolve(__dirname, "../../supabase/functions/_shared/ebookPages/job.ts"), "utf8");
    expect(src).not.toContain('throw new Error("part_failed")');
  });
  it("o servidor grava o livro pronto na conversa quando o chat não pegou", () => {
    const src = readFileSync(path.resolve(__dirname, "../../supabase/functions/_shared/ebookPages/job.ts"), "utf8");
    expect(src).toContain('kick(jobId, "deliver")');
    expect(src).toMatch(/from\("creative_messages"\)\.insert/);
    expect(src).toMatch(/is\("delivered_at", null\)/);
  });
});

describe("Motor Vertal de Skills aprende com o e-book", () => {
  it("sucesso com passos reais e o pedido da pessoa", () => {
    const r = ebookMotorReport({ requestText: "Crie o ebook X com 199 páginas", topic: "X", outcome: "success", chapters: 13, pages: 199, parts: 54, skipped: 1, delivered: true });
    expect(r.text).toBe("Crie o ebook X com 199 páginas");
    expect(r.outcome).toBe("success");
    expect(r.steps.map((s) => s.tool)).toEqual(["ebook_esboco", "ebook_partes", "ebook_montagem", "ebook_entrega_chat"]);
    expect(r.steps[1].note).toContain("1 puladas");
  });
  it("falha relata o erro; sem pedido usa o tema", () => {
    const r = ebookMotorReport({ topic: "Tema", outcome: "fail", error: "too_many_steps" });
    expect(r).toEqual({ text: "Tema", outcome: "fail", steps: [{ tool: "ebook", ok: false, note: "too_many_steps" }] });
  });
  it("o trabalho relata no fim e na falha, sem nunca quebrar", () => {
    const src = readFileSync(path.resolve(__dirname, "../../supabase/functions/_shared/ebookPages/job.ts"), "utf8");
    expect(src).toContain('reportEbookToMotor(jobId, "success")');
    expect(src).toContain('reportEbookToMotor(jobId, "fail")');
    expect(src).toMatch(/async function reportEbookToMotor[\s\S]*?try \{[\s\S]*?\} catch/);
  });
});

describe("livro não fica parado sem o chat", () => {
  it("varredura do pg_cron chama a etapa parada e entrega o livro pronto; etapa cabe no tempo do Supabase", () => {
    const job = readFileSync(path.resolve(__dirname, "../../supabase/functions/_shared/ebookPages/job.ts"), "utf8");
    const idx = readFileSync(path.resolve(__dirname, "../../supabase/functions/creative-ebook/index.ts"), "utf8");
    expect(job).toContain("export async function sweepEbookJobs");
    expect(job).toMatch(/deliverEbookJob\(j\.id, false\)/);
    expect(idx).toContain('body?.action === "sweep"');
    const budget = Number(/STEP_BUDGET_MS = ([\d_]+)/.exec(job)![1].replace(/_/g, ""));
    const start = Number(/START_WINDOW_MS = ([\d_]+)/.exec(job)![1].replace(/_/g, ""));
    expect(budget).toBeLessThanOrEqual(115_000);
    expect(start).toBeLessThan(budget / 2);
    const sql = readFileSync(path.resolve(__dirname, "../../supabase/migrations/20261228090000_ebook_sweep_cron.sql"), "utf8");
    expect(sql).toContain("ebook-jobs-sweep");
    expect(sql).toContain('"action":"sweep"');
  });
});

describe("esboço rápido + subtítulos por capítulo", () => {
  it("o esboço do livro não pede mais a lista de subtítulos (ficava lento demais)", () => {
    const job = readFileSync(path.resolve(__dirname, "../../supabase/functions/_shared/ebookPages/job.ts"), "utf8");
    expect(job).toMatch(/outlinePrompt\(topic, job\.language, job\.chapters, job\.pages\),/);
    expect(job).toContain("chapterSectionsPrompt(");
  });
  it("prompt e leitura dos subtítulos de um capítulo", () => {
    const m = chapterSectionsPrompt({ title: "L", language: "pt-BR", toc: "1. A\n2. B", chapter: 1, chapterTitle: "B", summary: "s", sections: 10 });
    expect(m[0].content).toContain("exatamente 10 subtítulos");
    expect(m[1].content).toContain("Capítulo 2: B");
    expect(parseSections('```json\n{"sections":["Capítulo 2: Um","um","Dois"]}\n```')).toEqual(["Um", "Dois"]);
    expect(parseSections("não é json")).toEqual([]);
  });
});

describe("parte que nunca cabe na etapa não vira laço", () => {
  it("toda falha conta tentativa (inclusive sem tempo) e há limite", () => {
    const job = readFileSync(path.resolve(__dirname, "../../supabase/functions/_shared/ebookPages/job.ts"), "utf8");
    expect(job).not.toContain("if (!outOfTime) await admin");
    expect(Number(/UNIT_MAX_TRIES = (\d+)/.exec(job)![1])).toBeLessThanOrEqual(8);
  });
});

describe("cada parte cabe na etapa", () => {
  it("partes e complementos de no máximo 900 palavras", () => {
    expect(EBOOK_UNIT_MAX_WORDS).toBeLessThanOrEqual(900);
    expect(planEbook(199).units.every((u) => u.targetWords <= 900)).toBe(true);
    const extra = topUpUnits([{ idx: 0, chapter: 0, part: 0, text: "x" }], { targetWords: 5_000, chapters: 1 });
    expect(extra.every((u) => u.targetWords <= 900)).toBe(true);
  });
});
