// EBOOK_PAGES · e-book do Vertal Chat com o número de páginas que o usuário pede (ex.: 190 ou 300 páginas).
//
// Por que existe (26/12/2026): o creative-ebook gerava o livro inteiro numa requisição só (esboço + capítulos + capa).
// Com 8 capítulos já passava de 150 s, o Supabase cortava a função (504) e o chat trocava o e-book por um documento
// do Office, curto ("cortado"). Agora o livro vira um trabalho (tabela ebook_jobs) escrito em etapas curtas: cada
// etapa escreve algumas partes e chama a próxima, e o chat acompanha o andamento até o livro ficar pronto.
//
// Regras (lógica pura, sem Deno, testada no Vitest):
//   • 1 página = 250 palavras (a mesma conta do cartão "N páginas aprox." do chat).
//   • Preço: 1 crédito a cada 10 páginas, arredondando para cima (190 → 19, 195 → 20). Configurável.
//   • O livro é dividido em capítulos (até 20, o máximo do editor) e cada capítulo em partes de até ~1.250 palavras,
//     para nenhuma chamada de IA passar do limite de texto nem do tempo.
//   • No fim, falta → partes extras; sobra → saem parágrafos do meio das partes mais longas. Alvo: palavras/250
//     arredondado = páginas pedidas.
//
// Flags (Supabase → Secrets, ou linhas na tabela vertal_flags):
//   • VERTAL_EBOOK_PAGES: DESLIGADA por padrão; on/true/1 liga.
//   • VERTAL_EBOOK_PAGES_USER_IDS: vazio ou "*" = todos; lista separada por vírgula = só esses usuários.
//   • VERTAL_EBOOK_PAGES_PER_CREDIT (padrão 10): quantas páginas valem 1 crédito.
//   • VERTAL_EBOOK_PAGES_MAX (padrão 500), VERTAL_EBOOK_PAGES_DEFAULT (padrão 30, quando o pedido não diz).

export type Env = (k: string) => string | undefined;

export const EBOOK_WORDS_PER_PAGE = 250;
export const EBOOK_PAGES_MIN = 5;
export const EBOOK_PAGES_DEFAULTS = {
  perCredit: 10,
  max: 500,
  defaultPages: 30,
} as const;
/** Capítulos: até o limite do editor (EBOOK_EDITOR_MAX_CHAPTERS). */
export const EBOOK_PAGES_MIN_CHAPTERS = 3;
export const EBOOK_PAGES_MAX_CHAPTERS = 20;
/** Páginas por capítulo, em média. */
export const EBOOK_PAGES_PER_CHAPTER = 15;
/** Tamanho máximo de uma parte (uma chamada de IA). ~1.250 palavras ≈ 2.500 tokens em português. */
/** 28/12: 1.250 palavras não cabiam na etapa (110 s) com o modelo lento: complemento de 1.250 ficava em laço. */
export const EBOOK_UNIT_MAX_WORDS = 900;
/** Partes extras: no máximo estas rodadas de complemento. */
export const EBOOK_MAX_TOPUP_ROUNDS = 3;

const ON = /^(1|true|on|yes|sim)$/i;

export interface EbookPagesConfig {
  enabled: boolean;
  userIds: Set<string> | null;
  perCredit: number;
  maxPages: number;
  defaultPages: number;
}

function intIn(raw: string | undefined, def: number, min: number, max: number): number {
  const n = Math.round(Number(String(raw ?? "").trim()));
  if (!String(raw ?? "").trim() || !Number.isFinite(n)) return def;
  return Math.min(Math.max(n, min), max);
}

export function ebookPagesConfig(get: Env): EbookPagesConfig {
  const raw = String(get("VERTAL_EBOOK_PAGES_USER_IDS") ?? "").trim();
  const maxPages = intIn(get("VERTAL_EBOOK_PAGES_MAX"), EBOOK_PAGES_DEFAULTS.max, EBOOK_PAGES_MIN, 1_000);
  return {
    enabled: ON.test(String(get("VERTAL_EBOOK_PAGES") ?? "").trim()),
    userIds: !raw || raw === "*" ? null : new Set(raw.split(",").map((s) => s.trim()).filter(Boolean)),
    perCredit: intIn(get("VERTAL_EBOOK_PAGES_PER_CREDIT"), EBOOK_PAGES_DEFAULTS.perCredit, 1, 100),
    maxPages,
    defaultPages: Math.min(intIn(get("VERTAL_EBOOK_PAGES_DEFAULT"), EBOOK_PAGES_DEFAULTS.defaultPages, EBOOK_PAGES_MIN, 1_000), maxPages),
  };
}

export function ebookPagesAllowed(cfg: EbookPagesConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled) return false;
  return cfg.userIds === null || (!!userId && cfg.userIds.has(userId));
}

/** Páginas pedidas → número válido (sem número = padrão; fora da faixa = limite). */
export function clampPages(raw: unknown, cfg: Pick<EbookPagesConfig, "maxPages" | "defaultPages">): number {
  const n = Math.round(Number(raw));
  if (raw === undefined || raw === null || raw === "" || !Number.isFinite(n)) return cfg.defaultPages;
  return Math.min(Math.max(n, EBOOK_PAGES_MIN), cfg.maxPages);
}

/** Preço: 1 crédito a cada `perCredit` páginas, arredondando para cima. */
export function ebookPagesCredits(pages: number, perCredit: number = EBOOK_PAGES_DEFAULTS.perCredit): number {
  const p = Math.max(1, Math.round(pages));
  const per = Math.max(1, Math.round(perCredit));
  return Math.ceil(p / per);
}

export function countWords(text: string): number {
  const t = String(text ?? "").trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Páginas que o chat mostra para um texto (mesma conta do cartão do e-book). */
export function pagesOf(words: number): number {
  return Math.max(1, Math.round(words / EBOOK_WORDS_PER_PAGE));
}

export interface EbookUnitPlan {
  /** Ordem da parte no livro (0…). */
  idx: number;
  /** Capítulo (0…). */
  chapter: number;
  /** Parte dentro do capítulo (0…) e quantas partes o capítulo tem. */
  part: number;
  parts: number;
  targetWords: number;
}

export interface EbookPlan {
  pages: number;
  targetWords: number;
  chapters: number;
  units: EbookUnitPlan[];
}

/** Quantos capítulos para N páginas. */
export function chaptersFor(pages: number): number {
  return Math.min(Math.max(Math.round(pages / EBOOK_PAGES_PER_CHAPTER), EBOOK_PAGES_MIN_CHAPTERS), EBOOK_PAGES_MAX_CHAPTERS);
}

/** Divide o livro em capítulos e partes com o total exato de palavras. `opts` = modo por capítulos (EbookStudio). */
export function planEbook(pages: number, opts: { chapters?: number; targetWords?: number } = {}): EbookPlan {
  const targetWords = opts.targetWords ?? pages * EBOOK_WORDS_PER_PAGE;
  const chapters = opts.chapters ? Math.min(Math.max(Math.round(opts.chapters), 1), EBOOK_PAGES_MAX_CHAPTERS) : chaptersFor(pages);
  const units: EbookUnitPlan[] = [];
  const base = Math.floor(targetWords / chapters);
  let rest = targetWords - base * chapters;
  for (let c = 0; c < chapters; c++) {
    const chWords = base + (rest > 0 ? 1 : 0);
    if (rest > 0) rest--;
    const parts = Math.max(1, Math.ceil(chWords / EBOOK_UNIT_MAX_WORDS));
    const pBase = Math.floor(chWords / parts);
    let pRest = chWords - pBase * parts;
    for (let p = 0; p < parts; p++) {
      const w = pBase + (pRest > 0 ? 1 : 0);
      if (pRest > 0) pRest--;
      units.push({ idx: units.length, chapter: c, part: p, parts, targetWords: w });
    }
  }
  return { pages, targetWords, chapters, units };
}

/** Limite de tokens de saída para uma parte (folga para modelos que pensam antes de escrever). */
export function unitMaxTokens(targetWords: number): number {
  return Math.min(8_000, Math.max(1_500, Math.round(targetWords * 2.2) + 1_500));
}

/** Texto cortado pelo limite de tokens: fica só até o último parágrafo completo. */
export function trimToLastParagraph(text: string): string {
  const t = String(text ?? "").replace(/\s+$/, "");
  const cut = t.lastIndexOf("\n\n");
  if (cut > t.length * 0.5) return t.slice(0, cut).trim();
  const dot = Math.max(t.lastIndexOf(". "), t.lastIndexOf(".\n"), t.endsWith(".") ? t.length - 1 : -1);
  return dot > t.length * 0.5 ? t.slice(0, dot + 1).trim() : t.trim();
}

/** Tira um título de capítulo repetido no começo da parte e cercas de código. */
export function cleanUnitText(text: string): string {
  return String(text ?? "")
    .replace(/^```(?:markdown|md)?\s*/i, "")
    .replace(/\s*```\s*$/, "")
    .replace(/^#\s+.*\n+/, "")
    .trim();
}

export interface WrittenUnit {
  idx: number;
  chapter: number;
  part: number;
  text: string;
}

/**
 * Falta texto: novas partes (complemento) para os capítulos mais curtos, até cobrir o que falta.
 * Devolve [] quando o total já arredonda para as páginas pedidas.
 */
export function topUpUnits(written: WrittenUnit[], plan: Pick<EbookPlan, "targetWords" | "chapters">): EbookUnitPlan[] {
  const total = written.reduce((s, u) => s + countWords(u.text), 0);
  let missing = plan.targetWords - total;
  if (missing <= EBOOK_WORDS_PER_PAGE / 2) return [];
  const perChapter = new Array(plan.chapters).fill(0);
  for (const u of written) perChapter[u.chapter] = (perChapter[u.chapter] ?? 0) + countWords(u.text);
  const nextPart = new Array(plan.chapters).fill(0);
  for (const u of written) nextPart[u.chapter] = Math.max(nextPart[u.chapter], u.part + 1);
  let nextIdx = written.reduce((m, u) => Math.max(m, u.idx + 1), 0);
  const out: EbookUnitPlan[] = [];
  while (missing > EBOOK_WORDS_PER_PAGE / 2) {
    let c = 0;
    for (let i = 1; i < plan.chapters; i++) if (perChapter[i] < perChapter[c]) c = i;
    const w = Math.max(EBOOK_WORDS_PER_PAGE, Math.min(EBOOK_UNIT_MAX_WORDS, missing));
    out.push({ idx: nextIdx++, chapter: c, part: nextPart[c]++, parts: 0, targetWords: w });
    perChapter[c] += w;
    missing -= w;
  }
  return out;
}

/**
 * Sobra texto: tira parágrafos do meio das partes mais longas (nunca o primeiro nem o último de uma parte, nem
 * subtítulos) até o total arredondar para as páginas pedidas. Não muda a ordem nem o sentido do fechamento.
 */
export function trimExcess<T extends WrittenUnit>(written: T[], targetWords: number): T[] {
  const units = written.map((u) => ({ ...u, paras: u.text.split(/\n{2,}/) }));
  const total = () => units.reduce((s, u) => s + countWords(u.paras.join("\n\n")), 0);
  let excess = total() - targetWords;
  let guard = 10_000;
  while (excess > EBOOK_WORDS_PER_PAGE / 2 && guard-- > 0) {
    // parte mais longa que ainda tem parágrafo removível
    let best: { u: (typeof units)[number]; i: number; w: number } | null = null;
    for (const u of [...units].sort((a, b) => countWords(b.paras.join(" ")) - countWords(a.paras.join(" ")))) {
      for (let i = u.paras.length - 2; i >= 1; i--) {
        const p = u.paras[i].trim();
        if (!p || /^#{1,6}\s/.test(p)) continue;
        const w = countWords(p);
        // não passa do ponto: depois de tirar, ainda arredonda para cima do alvo
        if (excess - w < -EBOOK_WORDS_PER_PAGE / 2) continue;
        best = { u, i, w };
        break;
      }
      if (best) break;
    }
    if (!best) break;
    best.u.paras.splice(best.i, 1);
    excess -= best.w;
  }
  return units.map(({ paras, ...u }) => ({ ...u, text: paras.join("\n\n") }) as unknown as T);
}

/** Prompt de uma parte. `parts` = 0 para partes de complemento.
 *
 * 28/12/2026: as partes de um capítulo eram escritas às cegas (em paralelo, sem saber o que a outra parte dizia) e o
 * livro saía repetido: o mesmo subtítulo três vezes no mesmo capítulo ("A Privatização do Panóptico" ×3). Agora cada
 * parte recebe as SEÇÕES que são dela (do esboço), as que são das outras partes, o fim da parte anterior e os
 * subtítulos que o capítulo já tem. */
export function unitPrompt(args: {
  title: string;
  language: string;
  toc: string;
  chapterTitle: string;
  chapterSummary: string;
  chapter: number;
  part: number;
  parts: number;
  targetWords: number;
  /** Seções (subtítulos ##) que esta parte escreve. */
  sections?: string[];
  /** Seções do capítulo que ficam com as outras partes (não escrever). */
  otherSections?: string[];
  /** Fim da parte anterior do capítulo (para continuar do ponto certo). */
  previousTail?: string;
  /** Subtítulos que o capítulo já tem (não repetir). */
  usedHeadings?: string[];
}): Array<{ role: "system" | "user"; content: string }> {
  const { title, language, toc, chapterTitle, chapterSummary, chapter, part, parts, targetWords } = args;
  const where = parts === 0
    ? `Esta é uma seção EXTRA para aprofundar o capítulo: traga um tema novo dentro do assunto do capítulo (estudo de caso, exercício, exemplo detalhado), sem repetir o que já foi dito, sem introdução do capítulo e sem conclusão do livro.`
    : parts === 1
    ? "Escreva o capítulo inteiro, com abertura e um fechamento que conecte ao próximo capítulo."
    : part === 0
    ? `Esta é a parte 1 de ${parts} do capítulo: abra o capítulo e desenvolva o começo do assunto. Não feche o capítulo.`
    : part === parts - 1
    ? `Esta é a parte ${part + 1} de ${parts} (a última) do capítulo: continue o assunto sem reintroduzir o capítulo e termine com um fechamento que conecte ao próximo capítulo.`
    : `Esta é a parte ${part + 1} de ${parts} do capítulo: continue o assunto do ponto onde a parte anterior parou, sem reintroduzir o capítulo e sem fechá-lo.`;
  const sections = (args.sections ?? []).filter(Boolean);
  const others = (args.otherSections ?? []).filter(Boolean);
  const used = (args.usedHeadings ?? []).filter(Boolean);
  const plan = [
    sections.length ? `Escreva exatamente estas seções, nesta ordem, cada uma com o seu subtítulo (##):\n${sections.map((x) => `- ${x}`).join("\n")}` : "",
    others.length ? `Estas seções do capítulo ficam com OUTRAS partes: não escreva sobre elas nem antecipe o conteúdo delas:\n${others.map((x) => `- ${x}`).join("\n")}` : "",
    used.length ? `O capítulo já tem estes subtítulos: não repita nenhum deles nem o assunto deles:\n${used.map((x) => `- ${x}`).join("\n")}` : "",
    args.previousTail ? `A parte anterior terminou assim (continue a partir daqui, sem repetir):\n"""\n${args.previousTail}\n"""` : "",
  ].filter(Boolean).join("\n\n");
  return [
    {
      role: "system",
      content: `Você é um autor profissional escrevendo o livro "${title}" em ${language}. Sumário:\n${toc}\n\n${where}${plan ? `\n\n${plan}` : ""}\n\nEscreva cerca de ${targetWords} palavras (nem muito menos, nem muito mais), em markdown, com subtítulos (##), parágrafos completos e exemplos práticos. Não escreva o título do capítulo (#) no começo. Termine com uma frase completa. Responda só com o texto do livro.`,
    },
    { role: "user", content: `Capítulo ${chapter + 1}: ${chapterTitle}\nResumo: ${chapterSummary}` },
  ];
}

export type Outline = { title: string; subtitle?: string; chapters: { title: string; summary: string; sections?: string[] }[] };

/** Seções (subtítulos ##) por capítulo pedidas no esboço: ~1 a cada 400 palavras, de 3 a 16. */
export function sectionsPerChapter(chapterWords: number): number {
  return Math.min(16, Math.max(3, Math.round(chapterWords / 400)));
}

export function outlinePrompt(topic: string, language: string, chapters: number, pages: number, sections = 0) {
  const sec = sections > 0
    ? ` Cada capítulo tem "sections": uma lista de exatamente ${sections} subtítulos (##) diferentes, em ordem, sem repetir assunto dentro do capítulo nem entre capítulos.`
    : "";
  return [
    {
      role: "system" as const,
      content: `Você é um editor-chefe de livros best-seller. Planeje um eBook de ${pages} páginas em ${language}. Responda APENAS JSON: {"title": string, "subtitle": string, "chapters": [{"title": string, "summary": string${sections > 0 ? ', "sections": [string]' : ""}}]} com exatamente ${chapters} capítulos, em ordem lógica, sem repetição de conteúdo. Cada "summary" tem 2 a 3 frases dizendo o que o capítulo cobre. Não numere os títulos dos capítulos (nada de "Capítulo 1:").${sec}`,
    },
    { role: "user" as const, content: topic },
  ];
}

/** Tira numeração do título do capítulo ("Capítulo 3: X" → "X"); o livro já numera ("# Capítulo 3 — X"). */
export function cleanChapterTitle(raw: string): string {
  const t = String(raw ?? "").replace(/^\s*#+\s*/, "").trim();
  let c = t;
  // "Capítulo 2 — Capítulo 1: X" (o livro já numera e o esboço também numerou) → "X"
  for (let i = 0; i < 3; i++) {
    const next = c.replace(/^(cap[ií]tulo|chapter|cap\.)\s*(n[ºo°.]\s*)?[\divxlc]+\s*[—–:.\-]\s*/i, "").replace(/^\d{1,2}\s*[—–:.)\-]\s+/, "").trim();
    if (next === c) break;
    c = next;
  }
  return (c || t).slice(0, 200);
}

const normHeading = (h: string) => String(h ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function parseOutline(raw: string, topic: string, chapters: number): Outline {
  let o: Partial<Outline> = {};
  try { o = JSON.parse(String(raw ?? "").replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { /* fallback abaixo */ }
  const seen = new Set<string>();
  const list = Array.isArray(o.chapters)
    ? o.chapters.filter((c) => c && c.title).slice(0, chapters).map((c) => {
      const sections = Array.isArray(c.sections)
        ? c.sections.map((x) => cleanChapterTitle(String(x ?? "")).slice(0, 160)).filter((x) => {
          const k = normHeading(x);
          if (!k || seen.has(k)) return false;
          seen.add(k);
          return true;
        }).slice(0, 24)
        : [];
      return { title: cleanChapterTitle(String(c.title)), summary: String(c.summary ?? topic).slice(0, 1_000), ...(sections.length ? { sections } : {}) };
    })
    : [];
  while (list.length < chapters) list.push({ title: `Parte ${list.length + 1}`, summary: topic });
  return { title: String(o.title || topic).slice(0, 200), subtitle: o.subtitle ? String(o.subtitle).slice(0, 300) : undefined, chapters: list };
}

/** Seções do capítulo que cabem à parte `part` de `parts` (blocos contíguos; parte de complemento = nenhuma). */
export function sectionsForPart(sections: string[] | undefined, part: number, parts: number): { mine: string[]; others: string[] } {
  const all = (sections ?? []).filter(Boolean);
  if (!all.length || parts <= 0) return { mine: [], others: all };
  if (parts === 1) return { mine: all, others: [] };
  const per = all.length / parts;
  const from = Math.round(part * per);
  const to = part === parts - 1 ? all.length : Math.round((part + 1) * per);
  const mine = all.slice(from, Math.max(to, from + (from < all.length ? 1 : 0)));
  return { mine, others: all.filter((x) => !mine.includes(x)) };
}

/** Subtítulos (##…) de um texto, na ordem. */
export function headingsOf(text: string): string[] {
  return String(text ?? "").split("\n").filter((l) => /^#{2,6}\s+\S/.test(l)).map((l) => l.replace(/^#{2,6}\s+/, "").trim());
}

/** Últimas ~`words` palavras de um texto (fim da parte anterior). */
export function tailWords(text: string, words = 120): string {
  const w = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  return w.slice(-words).join(" ");
}

/**
 * Tira de `text` as seções (## subtítulo + texto até o próximo ##) cujo subtítulo já está em `used` ou já apareceu
 * antes no próprio texto. Um subtítulo "Capítulo N: X" vira "X". `used` recebe os subtítulos que ficaram.
 */
export function dropRepeatedSections(text: string, used: Set<string> = new Set()): { text: string; removed: number } {
  const lines = String(text ?? "").split("\n");
  const kept: string[] = [];
  let skipping = false;
  let removed = 0;
  for (const l of lines) {
    const m = /^(#{2,6})\s+(.+)$/.exec(l);
    if (m) {
      const clean = cleanChapterTitle(m[2]);
      const k = normHeading(clean);
      if (k && used.has(k)) { skipping = true; removed++; continue; }
      if (k) used.add(k);
      skipping = false;
      kept.push(`${m[1]} ${clean}`);
      continue;
    }
    if (!skipping) kept.push(l);
  }
  return { text: removed ? kept.join("\n").replace(/\n{3,}/g, "\n\n").trim() : kept.join("\n"), removed };
}

/**
 * Tira seções repetidas dentro de cada capítulo (mantém a primeira). Não muda a ordem. `changed` = idx das partes
 * alteradas. Uso: na montagem (e na conta do complemento), em memória.
 */
export function dedupeSections<T extends WrittenUnit>(written: T[]): { units: T[]; changed: number[] } {
  const order = [...written].sort((a, b) => a.chapter - b.chapter || (a.part - b.part) || a.idx - b.idx);
  const seenByChapter = new Map<number, Set<string>>();
  const changed: number[] = [];
  const out = new Map<number, T>();
  for (const u of order) {
    const seen = seenByChapter.get(u.chapter) ?? new Set<string>();
    seenByChapter.set(u.chapter, seen);
    const r = dropRepeatedSections(u.text, seen);
    if (r.removed) changed.push(u.idx);
    out.set(u.idx, { ...u, text: r.removed ? r.text : u.text });
  }
  return { units: written.map((u) => out.get(u.idx)!), changed };
}

/**
 * Partes que podem ser escritas agora: dentro de um capítulo, em ordem (a parte k espera todas as anteriores do
 * capítulo, inclusive as de complemento); capítulos diferentes andam em paralelo.
 */
export function readyParts<T extends { idx: number; chapter: number; part: number; parts: number; words: number }>(parts: T[]): T[] {
  return parts
    // words -1 = parte pulada depois de várias tentativas (conta como resolvida: o capítulo segue).
    .filter((p) => !p.words && parts.every((o) => o.chapter !== p.chapter || o.part >= p.part || o.words !== 0))
    .sort((a, b) => a.part - b.part || a.chapter - b.chapter);
}

/** Capítulo que termina no meio da frase: corta até o fim da última frase completa (nunca deixa vazio). */
export function fixChapterEnding(content: string): string {
  const t = String(content ?? "").trimEnd();
  const end = t.replace(/[*_)\]"'»”’\s]+$/, "");
  if (!t || /[.!?…:;]$/.test(end)) return t;
  const m = /[\s\S]*[.!?…](?:[*_)\]"'»”’]*)(?=\s|$)/.exec(t);
  if (!m || countWords(m[0]) < countWords(t) * 0.5) return `${t}.`;
  return m[0].trimEnd();
}

/** Validação final: todo capítulo tem texto e termina numa frase completa. Devolve os problemas (vazio = ok). */
export function validateChapters(chapters: Array<{ title: string; content: string }>, minWordsPerChapter = 150): string[] {
  const issues: string[] = [];
  chapters.forEach((c, i) => {
    const w = countWords(c.content);
    if (w < minWordsPerChapter) issues.push(`capítulo ${i + 1} curto (${w} palavras)`);
    const end = c.content.trim().replace(/[*_)\]"'»”’\s]+$/, "");
    if (w && !/[.!?…:;]$/.test(end)) issues.push(`capítulo ${i + 1} termina no meio da frase`);
  });
  return issues;
}

/** Junta as partes escritas em capítulos (na ordem do capítulo e da parte). */
export function assembleChapters(outline: Outline, written: WrittenUnit[]): Array<{ title: string; content: string }> {
  return outline.chapters.map((c, i) => ({
    title: c.title,
    content: written
      .filter((u) => u.chapter === i && u.text.trim())
      .sort((a, b) => a.part - b.part || a.idx - b.idx)
      .map((u) => u.text.trim())
      .join("\n\n"),
  }));
}

/** Andamento em % para o chat (esboço 5%, partes até 92%, capa e montagem até 100%). */
export function progressPercent(status: string, done: number, total: number): number {
  if (status === "done") return 100;
  if (status === "queued" || status === "outline") return 3;
  if (status === "finishing") return 95;
  if (!total) return 5;
  return Math.min(92, 5 + Math.round((done / total) * 87));
}

/** Modo por capítulos (EbookStudio / pedido sem páginas): palavras por capítulo, como o prompt antigo (1.200–1.600). */
export const EBOOK_CHAPTER_MODE_WORDS = 1_400;

/**
 * Chave do pedido para não abrir dois livros iguais ("Continue" no chat, clique duplo): começo do tema até ":" / "—" /
 * ponto, sem acento e sem pontuação, mais o tamanho. O mesmo livro pedido com outra explicação depois dos ":" casa.
 */
export function topicHead(topic: string): string {
  const head = String(topic ?? "").split(/[:—–\n]|\.\s|\s-\s/)[0] ?? "";
  return normHeading(head).slice(0, 80);
}

/** Mensagem do chat com o e-book pronto (mesmo formato do encodeMessage do cliente: texto + marcador base64). */
export function ebookChatMessage(args: { artifactId: string; title: string; content: string; cover?: string | null; pages: number; chapters: number }): string {
  const text = `Seu e-book **${args.title.replace(/\*/g, "")}** ficou pronto: ${args.chapters} capítulos, cerca de ${args.pages} páginas. Abra o cartão abaixo para ler ou baixar.`;
  const payload = JSON.stringify({
    v: 1,
    artifacts: [{ id: args.artifactId, kind: "ebook", title: args.title, content: args.content, ...(args.cover ? { cover: args.cover } : {}) }],
    panels: [],
    errors: [],
  });
  const bytes = new TextEncoder().encode(payload);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `${text}\n\n<!--vertal-chat:${btoa(bin)}-->`;
}

/** Pedido de e-book já em andamento (ou pronto e ainda não entregue) que um novo pedido deve reaproveitar. */
export type EbookJobLite = {
  id: string;
  status: string;
  topic_key: string | null;
  title_key?: string | null;
  conversation_id: string | null;
  created_at: string;
  delivered_at: string | null;
};

export const EBOOK_REPEAT_WINDOW_MS = 3 * 60 * 60_000;

/**
 * "Continue" no chat ou clique duplo: o mesmo livro pedido de novo em até 3 h não abre outro trabalho nem cobra de
 * novo. Casa: (a) trabalho ainda escrevendo com o mesmo tema, o mesmo título ou na mesma conversa; (b) trabalho pronto
 * que o chat ainda não recebeu, com o mesmo tema ou título. Pronto e entregue = pedido novo (a pessoa quer outro).
 */
export function findRepeatJob<T extends EbookJobLite>(
  jobs: T[],
  req: { topicKey: string; titleKey?: string | null; conversationId?: string | null; now: number },
): T | null {
  const sameBook = (j: T) => (!!req.topicKey && j.topic_key === req.topicKey) || (!!req.titleKey && !!j.title_key && j.title_key === req.titleKey);
  const recent = jobs
    .filter((j) => req.now - Date.parse(j.created_at) <= EBOOK_REPEAT_WINDOW_MS && j.status !== "failed")
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  for (const j of recent) {
    const active = j.status !== "done";
    if (active && (sameBook(j) || (!!req.conversationId && j.conversation_id === req.conversationId))) return j;
    if (!active && !j.delivered_at && sameBook(j)) return j;
  }
  return null;
}

/** Título dado pelo chat → chave para casar pedidos repetidos. */
export function titleKey(title: unknown): string {
  return normHeading(cleanChapterTitle(String(title ?? ""))).slice(0, 80);
}

/**
 * Relato do e-book para o Motor Vertal de Skills (o motor só aprende no fim do turno do chat, e o livro termina depois
 * dele). Texto = o pedido da pessoa (última mensagem dela na conversa antes do livro) ou o tema. Passos reais.
 */
export function ebookMotorReport(args: {
  requestText?: string | null;
  topic: string;
  outcome: "success" | "fail";
  chapters?: number;
  pages?: number;
  parts?: number;
  skipped?: number;
  delivered?: boolean;
  error?: string | null;
}): { text: string; outcome: "success" | "fail"; steps: Array<{ tool: string; ok: boolean; note?: string }> } {
  const text = String(args.requestText ?? "").trim() || String(args.topic ?? "").trim();
  if (args.outcome === "fail") {
    return { text, outcome: "fail", steps: [{ tool: "ebook", ok: false, note: String(args.error ?? "ebook_failed").slice(0, 120) }] };
  }
  const steps = [
    { tool: "ebook_esboco", ok: true, note: `${args.chapters ?? 0} capítulos com seções planejadas` },
    { tool: "ebook_partes", ok: true, note: `${args.parts ?? 0} partes em ordem por capítulo${args.skipped ? `, ${args.skipped} puladas` : ""}` },
    { tool: "ebook_montagem", ok: true, note: `${args.pages ?? 0} páginas, sem seções repetidas` },
  ];
  if (args.delivered !== undefined) steps.push({ tool: "ebook_entrega_chat", ok: args.delivered, note: args.delivered ? "cartão do livro na conversa" : "sem conversa" });
  return { text, outcome: "success", steps };
}

/**
 * Subtítulos de UM capítulo (chamada pequena, em paralelo por capítulo). 28/12: pedir os subtítulos de 13 capítulos
 * no mesmo esboço passava de 100 s e o esboço do livro de 199 páginas falhava ("all_providers_failed").
 */
export function chapterSectionsPrompt(args: { title: string; language: string; toc: string; chapter: number; chapterTitle: string; summary: string; sections: number }) {
  return [
    {
      role: "system" as const,
      content: `Você é editor do livro "${args.title}" (${args.language}). Sumário:\n${args.toc}\n\nResponda APENAS JSON: {"sections": [string]} com exatamente ${args.sections} subtítulos (##) diferentes para o capítulo pedido, em ordem lógica, sem repetir assunto de outros capítulos do sumário e sem numerar.`,
    },
    { role: "user" as const, content: `Capítulo ${args.chapter + 1}: ${args.chapterTitle}\nResumo: ${args.summary}` },
  ];
}

export function parseSections(raw: string, max = 24): string[] {
  let o: { sections?: unknown } = {};
  try { o = JSON.parse(String(raw ?? "").replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { return []; }
  if (!Array.isArray(o.sections)) return [];
  const seen = new Set<string>();
  return o.sections.map((x) => cleanChapterTitle(String(x ?? "")).slice(0, 160)).filter((x) => {
    const k = normHeading(x);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, max);
}
