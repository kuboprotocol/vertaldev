// Vertal Chat · Arquivos — texto: partes (chunks), busca por palavras (BM25) e leitura por partes. Módulo puro.
//
// A IA nunca recebe o arquivo inteiro: recebe trechos que cabem no orçamento do prompt.
// Busca: o Postgres filtra pelo índice de texto (tsvector 'simple', serve para qualquer idioma) e aqui
// os candidatos são ordenados por BM25. Sem índice de embeddings no projeto hoje (ver docs): BM25 primeiro.

export const CHUNK = {
  /** Tamanho alvo de cada parte (caracteres). */
  size: 1_500,
  /** Sobreposição entre partes, para não cortar uma frase importante ao meio. */
  overlap: 150,
  /** Teto de partes por arquivo (400 × 1500 ≈ 600 mil caracteres). */
  maxChunks: 400,
} as const;

export const READ = {
  /** Caracteres devolvidos por leitura (cabem no resumo de ferramenta de 6000). */
  maxChars: 5_000,
  /** Trechos por busca. */
  maxHits: 6,
  /** Caracteres por trecho na busca. */
  hitChars: 700,
} as const;

/** Normaliza quebras e espaços sem perder parágrafos. */
export function cleanText(raw: string): string {
  return String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\u0000").join("")
    .replace(/[ \t\f\v]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Corta o texto em partes de ~CHUNK.size, preferindo quebrar em parágrafo/frase. */
export function chunkText(raw: string, opts: { size?: number; overlap?: number; maxChunks?: number } = {}): string[] {
  const size = opts.size ?? CHUNK.size;
  const overlap = Math.min(opts.overlap ?? CHUNK.overlap, Math.floor(size / 3));
  const maxChunks = opts.maxChunks ?? CHUNK.maxChunks;
  const text = cleanText(raw);
  if (!text) return [];
  const out: string[] = [];
  let start = 0;
  while (start < text.length && out.length < maxChunks) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      const from = start + Math.floor(size * 0.6);
      const window = text.slice(from, end);
      const cut = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf(". "), window.lastIndexOf("\n"));
      if (cut > 0) end = from + cut + 1;
    }
    const piece = text.slice(start, end).trim();
    if (piece) out.push(piece);
    if (end >= text.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return out;
}

const STOP = new Set(
  ("a o e de da do das dos em no na nos nas um uma uns umas para por com que se ao à às os as é the of and to in on for is are be or an at by it this that from with " +
    "el la los las del y en un una por con que es se lo al su sus como mais mas meu minha arquivo arquivos file files archivo archivos").split(" "),
);

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Palavras da busca: minúsculas, sem acento, sem palavras vazias, até 12. */
export function queryTerms(q: string): string[] {
  const terms = fold(String(q ?? "")).match(/[\p{L}\p{N}][\p{L}\p{N}_.-]*/gu) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of terms) {
    const w = t.replace(/[.-]+$/, "");
    if (w.length < 2 || STOP.has(w) || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
    if (out.length >= 12) break;
  }
  return out;
}

/** Consulta para to_tsquery('simple', …): termos com OR e prefixo. Vazia quando não há termos. */
export function tsQueryFor(q: string): string {
  return queryTerms(q).map((t) => t.replace(/[^\p{L}\p{N}_]/gu, "")).filter((t) => t.length >= 2).map((t) => `${t}:*`).join(" | ");
}

export interface ChunkCandidate {
  file_id: string;
  idx: number;
  content: string;
  name?: string;
}

export interface RankedHit extends ChunkCandidate {
  score: number;
}

function countPrefix(hay: string, term: string): number {
  let n = 0;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "gu");
  while (re.exec(hay)) {
    n++;
    if (n > 50) break;
  }
  return n;
}

/** BM25 sobre os candidatos (k1=1.2, b=0.75). Nome do arquivo conta como bônus. */
export function rankChunks(query: string, candidates: ChunkCandidate[], limit: number = READ.maxHits): RankedHit[] {
  const terms = queryTerms(query);
  if (!terms.length || !candidates.length) return [];
  const docs = candidates.map((c) => {
    const f = fold(c.content);
    return { c, f, len: f.split(/\s+/).length || 1, name: fold(c.name ?? "") };
  });
  const avg = docs.reduce((s, d) => s + d.len, 0) / docs.length;
  const df = new Map<string, number>();
  const tf = docs.map((d) => {
    const m = new Map<string, number>();
    for (const t of terms) {
      const n = countPrefix(d.f, t);
      if (n) {
        m.set(t, n);
        df.set(t, (df.get(t) ?? 0) + 1);
      }
    }
    return m;
  });
  const N = docs.length;
  const k1 = 1.2;
  const b = 0.75;
  const scored = docs.map((d, i) => {
    let s = 0;
    for (const t of terms) {
      const f = tf[i].get(t) ?? 0;
      const nameHit = d.name.includes(t) ? 1 : 0;
      if (!f && !nameHit) continue;
      const n = df.get(t) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (d.len / avg)))) + nameHit * 0.5;
    }
    return { ...d.c, score: Math.round(s * 1000) / 1000 };
  });
  return scored.filter((h) => h.score > 0).sort((x, y) => y.score - x.score || x.idx - y.idx).slice(0, Math.max(1, limit));
}

/** Trecho em volta do primeiro termo encontrado. */
export function snippetAround(content: string, query: string, max: number = READ.hitChars): string {
  const text = content.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const f = fold(text);
  let at = -1;
  for (const t of queryTerms(query)) {
    at = f.indexOf(t);
    if (at >= 0) break;
  }
  const start = Math.max(0, (at < 0 ? 0 : at) - Math.floor(max / 3));
  const piece = text.slice(start, start + max);
  return `${start > 0 ? "…" : ""}${piece}${start + max < text.length ? "…" : ""}`;
}

/** Junta partes a partir de `from` até caber em maxChars. Devolve o texto e a próxima parte (ou null). */
export function readParts(chunks: Array<{ idx: number; content: string }>, from: number, maxChars: number = READ.maxChars): { text: string; first: number; last: number; next: number | null } {
  const sorted = [...chunks].sort((a, b) => a.idx - b.idx).filter((c) => c.idx >= from);
  let text = "";
  let last = from - 1;
  for (const c of sorted) {
    const piece = text ? `\n${c.content}` : c.content;
    if (text && text.length + piece.length > maxChars) break;
    text += piece.slice(0, maxChars - text.length);
    last = c.idx;
    if (text.length >= maxChars) break;
  }
  const hasMore = sorted.some((c) => c.idx > last);
  return { text, first: from, last, next: hasMore ? last + 1 : null };
}
