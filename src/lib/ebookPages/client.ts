// EBOOK_PAGES · lado do chat: começa o e-book por páginas no creative-ebook e acompanha até ficar pronto.
// O servidor escreve em etapas (ver supabase/functions/_shared/ebookPages); aqui só pedimos o andamento a cada
// poucos segundos. Se a pessoa fechar o chat, o livro termina do mesmo jeito e fica salvo na biblioteca dela.

export type EbookPagesInvoke = (
  fn: string,
  opts: { body: Record<string, unknown>; headers?: Record<string, string> },
) => Promise<{ data: unknown; error: unknown }>;

export interface EbookPagesResult {
  ok: true;
  title: string;
  content: string;
  cover?: string;
  pages: number;
  pagesRequested: number;
  credits: number;
  assetId?: string;
  chapters?: number;
  /** O mesmo livro já estava sendo escrito (pedido repetido): não cobrou de novo. */
  attached?: boolean;
  /** O servidor já gravou o livro nesta conversa (o chat não deve mostrar outro cartão). */
  deliveredByServer?: boolean;
}

export interface EbookPagesFailure {
  ok: false;
  message: string;
  /** Código do servidor, quando veio um. */
  code?: string;
  refunded?: boolean;
  /** O livro continua sendo escrito (o chat parou de esperar); o servidor entrega na conversa quando terminar. */
  stillRunning?: boolean;
}

export const EBOOK_PAGES_POLL_MS = 6_000;
/** 28/12/2026: 45 min não bastava para 199 páginas (o livro levou ~50 min). Passado isso, o servidor entrega na conversa. */
export const EBOOK_PAGES_MAX_WAIT_MS = 90 * 60_000;
const MAX_STATUS_ERRORS = 10;

type Status = {
  ok?: boolean;
  job_id?: string;
  status?: string;
  progress?: number;
  pages?: number;
  credits?: number;
  parts_done?: number;
  parts_total?: number;
  error?: string;
  message?: string;
  refunded?: boolean;
  title?: string;
  content?: string;
  cover?: string | null;
  asset_id?: string | null;
  attached?: boolean;
  chapters?: number;
  delivered_by_server?: boolean;
  waiting?: boolean;
};

export function ebookPagesProgressLabel(s: Pick<Status, "status" | "progress" | "parts_done" | "parts_total" | "waiting">): string {
  const pct = Math.max(0, Math.min(100, Math.round(s.progress ?? 0)));
  if (s.status === "queued" && s.waiting) return "Na fila: este e-book começa assim que um dos seus outros terminar";
  if (s.status === "queued" || s.status === "outline") return "Planejando os capítulos do ebook";
  if (s.status === "finishing") return "Montando o ebook e a capa (quase pronto)";
  if (s.status === "writing" && s.parts_total) return `Escrevendo o ebook: ${pct}% (${s.parts_done ?? 0} de ${s.parts_total} partes)`;
  return `Escrevendo o ebook: ${pct}%`;
}

/**
 * Mensagens para a pessoa: um pedido de desculpas curto + o que está sendo feito (nunca um "[falhou: …]" seco).
 * 28/12/2026 (pedido do Laércio).
 */
const FAIL_TEXT: Record<string, string> = {
  ebook_jobs_busy: "Desculpe, já estou escrevendo outros e-books seus. Este entra na fila e começa assim que um deles terminar.",
  deduction_failed: "Desculpe, faltam créditos para esse e-book. Assim que você recarregar, eu escrevo.",
  duplicate_request: "Esse e-book já está sendo escrito: estou acompanhando e ele aparece aqui quando terminar.",
};

export const EBOOK_RETRY_LABEL = "Desculpe, uma etapa do e-book falhou. Já recomecei sozinho e sigo até terminar.";
export const EBOOK_STILL_RUNNING =
  "Desculpe a demora: o e-book continua sendo escrito no servidor e vai aparecer aqui nesta conversa (e nos seus arquivos) assim que terminar, com uma mensagem curta. Não precisa pedir de novo.";

function failure(code: string | undefined, refunded?: boolean, message?: string): EbookPagesFailure {
  const base = (code && FAIL_TEXT[code]) || message || "Desculpe, não consegui terminar o e-book desta vez.";
  const tail = refunded ? " Os créditos foram devolvidos." : "";
  return { ok: false, code, refunded, message: `${base}${tail} Se quiser, peça de novo que eu escrevo do zero (sem trocar por um documento do Office).` };
}

function stillRunning(): EbookPagesFailure {
  return { ok: false, stillRunning: true, message: EBOOK_STILL_RUNNING };
}

async function errorCode(error: unknown): Promise<string | undefined> {
  try {
    const ctx = (error as { context?: Response })?.context;
    if (ctx && typeof ctx.json === "function") {
      const j = await ctx.clone().json();
      return typeof j?.error === "string" ? j.error : undefined;
    }
  } catch { /* sem corpo */ }
  return undefined;
}

export async function runEbookPages(
  args: { topic: string; pages?: number; chapters?: number; language?: string; conversationId?: string | null; title?: string },
  deps: {
    invoke: EbookPagesInvoke;
    idempotencyKey: string;
    onProgress?: (label: string) => void;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
  },
): Promise<EbookPagesResult | EbookPagesFailure> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const start = (key: string) => deps.invoke("creative-ebook", {
    body: {
      topic: args.topic,
      ...(args.pages ? { pages: args.pages } : { chapters: args.chapters, async: true }),
      ...(args.language ? { language: args.language } : {}),
      ...(args.conversationId ? { conversation_id: args.conversationId } : {}),
      ...(args.title ? { title: args.title } : {}),
    },
    headers: { "X-Idempotency-Key": key },
  });
  const until = now() + EBOOK_PAGES_MAX_WAIT_MS;
  // Uma falha do servidor (livro "failed", créditos devolvidos) recomeça sozinha uma vez, sem a pessoa pedir.
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = await start(attempt ? `${deps.idempotencyKey}:retry${attempt}` : deps.idempotencyKey);
    if (started.error) return failure(await errorCode(started.error));
    const first = (started.data ?? {}) as Status & { content?: string };
    // Flag desligada no servidor: ele respondeu com o e-book de sempre (sem job_id).
    if (!first.job_id && typeof first.content === "string" && first.content) {
      const words = first.content.trim().split(/\s+/).length;
      return { ok: true, title: first.title ?? "", content: first.content, cover: first.cover ?? undefined, pages: args.pages ?? Math.max(1, Math.round(words / 250)), pagesRequested: args.pages ?? 0, credits: first.credits ?? 0 };
    }
    if (!first.job_id) return failure(first.error, false, first.message);
    deps.onProgress?.(attempt ? EBOOK_RETRY_LABEL : first.attached ? "Esse e-book já está sendo escrito: acompanhando o andamento" : ebookPagesProgressLabel(first));

    let errors = 0;
    let failed: Status | null = null;
    while (now() < until) {
      await sleep(EBOOK_PAGES_POLL_MS);
      const r = await deps.invoke("creative-ebook", { body: { action: "status", job_id: first.job_id, claim: true } });
      if (r.error) {
        if (++errors >= MAX_STATUS_ERRORS) return stillRunning();
        continue;
      }
      errors = 0;
      const s = (r.data ?? {}) as Status;
      if (s.status === "failed") { failed = s; break; }
      if (s.status === "done" && typeof s.content === "string") {
        return {
          ok: true,
          title: s.title ?? "",
          content: s.content,
          cover: s.cover ?? undefined,
          pages: s.pages ?? args.pages ?? 0,
          pagesRequested: first.pages ?? args.pages ?? 0,
          credits: first.attached ? 0 : s.credits ?? first.credits ?? 0,
          assetId: s.asset_id ?? undefined,
          chapters: s.chapters,
          ...(first.attached ? { attached: true } : {}),
          ...(s.delivered_by_server ? { deliveredByServer: true } : {}),
        };
      }
      deps.onProgress?.(ebookPagesProgressLabel({ ...s, waiting: s.status === "queued" ? first.waiting : false }));
    }
    if (!failed) return stillRunning();
    if (attempt === 1 || now() >= until) return failure(failed.error, failed.refunded);
  }
  return stillRunning();
}

/**
 * Título que a pessoa deu ao livro, quando deu: entre aspas/negrito, ou "ebook <Título> com N páginas". Serve para o
 * esboço usar esse título e para casar o mesmo livro pedido de novo ("Continue"). Sem título claro = undefined.
 */
export function ebookTitleHint(topic: string): string | undefined {
  const t = String(topic ?? "").replace(/\s+/g, " ").trim();
  const quoted = /["“”'‘’«»]([^"“”'‘’«»]{4,120})["“”'‘’«»]|\*\*([^*]{4,120})\*\*/.exec(t);
  if (quoted) return (quoted[1] ?? quoted[2]).trim();
  const named = /\be-?book\s+(?!sobre\b|de\b|com\b|para\b)([A-ZÀ-Ý][^,.:;!?\n]{3,120}?)(?=\s+com\s+\d|\s+de\s+\d+\s+p[áa]ginas|\s*[,.:;!?]|$)/.exec(t);
  return named ? named[1].trim() : undefined;
}
