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
}

export interface EbookPagesFailure {
  ok: false;
  message: string;
  /** Código do servidor, quando veio um. */
  code?: string;
  refunded?: boolean;
}

export const EBOOK_PAGES_POLL_MS = 6_000;
export const EBOOK_PAGES_MAX_WAIT_MS = 45 * 60_000;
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
};

export function ebookPagesProgressLabel(s: Pick<Status, "status" | "progress" | "parts_done" | "parts_total">): string {
  const pct = Math.max(0, Math.min(100, Math.round(s.progress ?? 0)));
  if (s.status === "queued" || s.status === "outline") return "Planejando os capítulos do ebook";
  if (s.status === "finishing") return "Montando o ebook e a capa (quase pronto)";
  if (s.status === "writing" && s.parts_total) return `Escrevendo o ebook: ${pct}% (${s.parts_done ?? 0} de ${s.parts_total} partes)`;
  return `Escrevendo o ebook: ${pct}%`;
}

const FAIL_TEXT: Record<string, string> = {
  ebook_jobs_busy: "Você já tem e-books sendo escritos. Espere um terminar e peça de novo.",
  deduction_failed: "Créditos insuficientes para esse e-book.",
  duplicate_request: "Esse pedido de e-book já foi feito.",
};

function failure(code: string | undefined, refunded?: boolean, message?: string): EbookPagesFailure {
  const base = (code && FAIL_TEXT[code]) || message || "Não foi possível terminar o e-book.";
  const tail = refunded ? " Os créditos foram devolvidos." : "";
  return { ok: false, code, refunded, message: `${base}${tail} Não troque por um documento do Office: peça de novo quando quiser.` };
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
  args: { topic: string; pages: number; language?: string },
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
  const started = await deps.invoke("creative-ebook", {
    body: { topic: args.topic, pages: args.pages, ...(args.language ? { language: args.language } : {}) },
    headers: { "X-Idempotency-Key": deps.idempotencyKey },
  });
  if (started.error) return failure(await errorCode(started.error));
  const first = (started.data ?? {}) as Status & { content?: string };
  // Flag desligada no servidor: ele respondeu com o e-book de sempre (sem job_id).
  if (!first.job_id && typeof first.content === "string" && first.content) {
    return { ok: true, title: first.title ?? "", content: first.content, cover: first.cover ?? undefined, pages: args.pages, pagesRequested: args.pages, credits: first.credits ?? 0 };
  }
  if (!first.job_id) return failure(first.error, false, first.message);
  deps.onProgress?.(ebookPagesProgressLabel(first));

  const until = now() + EBOOK_PAGES_MAX_WAIT_MS;
  let errors = 0;
  while (now() < until) {
    await sleep(EBOOK_PAGES_POLL_MS);
    const r = await deps.invoke("creative-ebook", { body: { action: "status", job_id: first.job_id } });
    if (r.error) {
      if (++errors >= MAX_STATUS_ERRORS) return failure(await errorCode(r.error), false, "Perdi o contato com o e-book. Ele continua sendo escrito e vai aparecer nos seus arquivos quando terminar.");
      continue;
    }
    errors = 0;
    const s = (r.data ?? {}) as Status;
    if (s.status === "failed") return failure(s.error, s.refunded);
    if (s.status === "done" && typeof s.content === "string") {
      return {
        ok: true,
        title: s.title ?? "",
        content: s.content,
        cover: s.cover ?? undefined,
        pages: s.pages ?? args.pages,
        pagesRequested: first.pages ?? args.pages,
        credits: s.credits ?? first.credits ?? 0,
        assetId: s.asset_id ?? undefined,
      };
    }
    deps.onProgress?.(ebookPagesProgressLabel(s));
  }
  return failure(undefined, false, "O e-book está demorando mais que o normal. Ele continua sendo escrito e vai aparecer nos seus arquivos quando terminar.");
}
