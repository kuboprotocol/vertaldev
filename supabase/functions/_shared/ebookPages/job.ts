// EBOOK_PAGES · trabalho do e-book por páginas: começar, escrever em etapas, montar e mostrar o andamento.
// Regras e contas em ./core.ts (testadas). Aqui só banco, IA e a chamada da próxima etapa.
//
// Cada etapa roda ~100 s (abaixo dos 150 s do Supabase) dentro do EdgeRuntime.waitUntil de uma requisição que já
// respondeu, e no fim chama a próxima etapa numa requisição nova (relógio zerado). Se uma etapa morrer no meio, a vez
// dela vence em ~2,5 min e a próxima consulta de andamento do chat chama outra etapa (o livro não fica parado).
import { deductCredits, keepCharges, recordAsset, refundCharge, supaAdmin } from "../creative.ts";
import { coverPrompt, ebookChatEx, ebookImage, ebookWarmImage } from "../ebookAi.ts";
import { ebookToMarkdown, type EbookDoc } from "../ebookDoc.ts";
import {
  assembleChapters,
  clampPages,
  countWords,
  EBOOK_MAX_TOPUP_ROUNDS,
  type EbookPagesConfig,
  ebookPagesCredits,
  type Outline,
  outlinePrompt,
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
  type WrittenUnit,
} from "./core.ts";

const STEP_BUDGET_MS = 100_000;
const LEASE_SECONDS = 150;
const UNIT_CONCURRENCY = 6;
const UNIT_TRY_MS = 85_000;
const UNIT_MAX_TRIES = 3;
const MAX_ACTIVE_JOBS = 2;
const MAX_STEPS = 400;
/** Sem etapa viva há este tempo → a consulta de andamento chama outra. */
const STALE_MS = 20_000;

type Job = {
  id: string;
  user_id: string;
  status: string;
  topic: string;
  language: string;
  pages: number;
  target_words: number;
  chapters: number;
  outline: Outline | null;
  total_units: number;
  done_units: number;
  topup_rounds: number;
  steps: number;
  credits: number;
  charge_key: string | null;
  charged: boolean;
  refunded: boolean;
  lease_until: string | null;
  error: string | null;
  result: Record<string, unknown> | null;
  updated_at: string;
};

type Part = { idx: number; chapter: number; part: number; parts: number; target_words: number; text: string | null; words: number; tries: number };

const defer = (p: Promise<unknown>) => {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p);
  else p.catch(() => {});
};

// ── assinatura da chamada interna (etapa → próxima etapa) ──────────────────────────────────────────────────────────
async function hmac(msg: string): Promise<string> {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function stepSignature(jobId: string): Promise<string> {
  return await hmac(`ebook-step:${jobId}`);
}

export async function validStepSignature(jobId: string, sig: unknown): Promise<boolean> {
  if (typeof sig !== "string" || sig.length !== 64 || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return false;
  const want = await stepSignature(jobId);
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

/** Chama a próxima etapa numa requisição nova (não espera ela escrever: a etapa responde na hora). */
export async function kickStep(jobId: string): Promise<void> {
  const url = `${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/creative-ebook`;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${anon}`, apikey: anon },
      body: JSON.stringify({ action: "step", job_id: jobId, sig: await stepSignature(jobId) }),
    });
    await r.body?.cancel().catch(() => {});
    if (!r.ok) console.warn(`[ebook-pages] kick ${jobId} ${r.status}`);
  } catch (e) {
    console.warn(`[ebook-pages] kick ${jobId} threw`, e instanceof Error ? e.message : e);
  }
}

// ── começar ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function startEbookJob(
  user: { id: string; email?: string | null },
  body: Record<string, unknown>,
  cfg: EbookPagesConfig,
  idempotencyKey?: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const topic = String(body?.topic ?? "").trim().slice(0, 2_000);
  const language = String(body?.language ?? "pt-BR").slice(0, 20) || "pt-BR";
  if (!topic) return { status: 400, body: { error: "topic required" } };
  const pages = clampPages(body?.pages, cfg);
  const credits = ebookPagesCredits(pages, cfg.perCredit);
  const plan = planEbook(pages);
  const admin = supaAdmin();

  const { count } = await admin.from("ebook_jobs").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).not("status", "in", "(done,failed)").gt("updated_at", new Date(Date.now() - 30 * 60_000).toISOString());
  if ((count ?? 0) >= MAX_ACTIVE_JOBS) return { status: 429, body: { error: "ebook_jobs_busy", message: "Você já tem e-books sendo escritos. Espere um terminar." } };

  const ded = await deductCredits(user.id, credits, "creative_ebook_pages", { topic: topic.slice(0, 300), pages, per_credit: cfg.perCredit }, user.email, idempotencyKey);
  if (!ded.ok) return { status: ded.status ?? 402, body: { error: ded.error } };

  const { data, error } = await admin.from("ebook_jobs").insert({
    user_id: user.id,
    status: "queued",
    topic,
    language,
    pages,
    target_words: plan.targetWords,
    chapters: plan.chapters,
    total_units: plan.units.length,
    credits,
    charge_key: ded.ok && "key" in ded ? ded.key ?? null : null,
    charged: !!(ded.ok && ded.charged),
  }).select("id").single();
  if (error || !data?.id) {
    console.error("[ebook-pages] insert failed", error?.code);
    return { status: 500, body: { error: "ebook_job_failed" } }; // withRefundOnFailure devolve os créditos
  }
  keepCharges(); // daqui em diante o trabalho é dono da cobrança (devolve se falhar)
  ebookWarmImage();
  defer(kickStep(data.id));
  return {
    status: 200,
    body: { ok: true, job_id: data.id, status: "queued", progress: 3, pages, credits, chapters: plan.chapters, words_target: plan.targetWords },
  };
}

// ── andamento ───────────────────────────────────────────────────────────────────────────────────────────────────────
export async function ebookJobStatus(userId: string, jobId: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  if (typeof jobId !== "string" || !/^[0-9a-f-]{36}$/i.test(jobId)) return { status: 400, body: { error: "job_id required" } };
  const admin = supaAdmin();
  const { data: job } = await admin.from("ebook_jobs").select("*").eq("id", jobId).eq("user_id", userId).maybeSingle();
  if (!job) return { status: 404, body: { error: "not_found" } };
  const j = job as Job;
  const active = j.status !== "done" && j.status !== "failed";
  if (active) {
    const leaseOver = !j.lease_until || Date.parse(j.lease_until) < Date.now();
    const quiet = Date.now() - Date.parse(j.updated_at) > STALE_MS;
    if (leaseOver && quiet) defer(kickStep(j.id)); // a etapa anterior morreu: chama outra
  }
  const base = {
    ok: true,
    job_id: j.id,
    status: j.status,
    progress: progressPercent(j.status, j.done_units, j.total_units),
    pages: j.pages,
    credits: j.credits,
    parts_done: j.done_units,
    parts_total: j.total_units,
  };
  if (j.status === "failed") return { status: 200, body: { ...base, ok: false, error: j.error ?? "ebook_failed", refunded: j.refunded } };
  if (j.status === "done") return { status: 200, body: { ...base, ...(j.result ?? {}) } };
  return { status: 200, body: base };
}

// ── uma etapa ───────────────────────────────────────────────────────────────────────────────────────────────────────
export async function runEbookStep(jobId: string): Promise<void> {
  const admin = supaAdmin();
  const { data: claimed } = await admin.rpc("ebook_job_claim", { _job_id: jobId, _seconds: LEASE_SECONDS });
  if (!claimed) return; // outra etapa está com a vez, ou o livro já terminou
  const deadline = Date.now() + STEP_BUDGET_MS;
  let again = false;
  try {
    const { data } = await admin.from("ebook_jobs").select("*").eq("id", jobId).single();
    const job = data as Job;
    if (job.steps > MAX_STEPS) throw new Error("too_many_steps");
    if (job.status === "queued" || job.status === "outline") again = await doOutline(job, deadline);
    else if (job.status === "writing") again = await doWriting(job, deadline);
    else if (job.status === "finishing") again = await doFinishing(job, deadline);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "error";
    console.error(`[ebook-pages] ${jobId} failed: ${msg}`);
    await failJob(jobId, msg);
    return;
  } finally {
    await admin.from("ebook_jobs").update({ lease_until: null }).eq("id", jobId);
  }
  if (again) await kickStep(jobId);
}

async function doOutline(job: Job, deadline: number): Promise<boolean> {
  const admin = supaAdmin();
  await admin.from("ebook_jobs").update({ status: "outline" }).eq("id", job.id);
  let r: { content: string };
  try {
    r = await ebookChatEx(outlinePrompt(job.topic, job.language, job.chapters, job.pages), Math.min(8_000, 800 + job.chapters * 220), { json: true, deadline, perTryMs: 60_000 });
  } catch (e) {
    if (job.steps < 4) return true; // IA lenta ou fora do ar: tenta o esboço de novo na próxima etapa
    throw e;
  }
  const outline = parseOutline(r.content, job.topic, job.chapters);
  const plan = planEbook(job.pages);
  const rows = plan.units.map((u) => ({ job_id: job.id, idx: u.idx, chapter: u.chapter, part: u.part, parts: u.parts, target_words: u.targetWords }));
  const { error } = await admin.from("ebook_job_parts").upsert(rows, { onConflict: "job_id,idx", ignoreDuplicates: true });
  if (error) throw new Error("parts_insert_failed");
  await admin.from("ebook_jobs").update({ status: "writing", outline, total_units: rows.length }).eq("id", job.id);
  return true;
}

async function doWriting(job: Job, deadline: number): Promise<boolean> {
  const admin = supaAdmin();
  const outline = job.outline!;
  const toc = outline.chapters.map((c, i) => `${i + 1}. ${c.title}`).join("\n");
  const { data: partsData } = await admin.from("ebook_job_parts").select("idx,chapter,part,parts,target_words,text,words,tries").eq("job_id", job.id).order("idx");
  const parts = (partsData ?? []) as Part[];
  const dead = parts.find((p) => !p.words && p.tries >= UNIT_MAX_TRIES);
  if (dead) throw new Error("part_failed");
  const pending = parts.filter((p) => !p.words);

  if (!pending.length) {
    const written: WrittenUnit[] = parts.map((p) => ({ idx: p.idx, chapter: p.chapter, part: p.part, text: p.text ?? "" }));
    const extra = job.topup_rounds < EBOOK_MAX_TOPUP_ROUNDS ? topUpUnits(written, { targetWords: job.target_words, chapters: job.chapters }) : [];
    if (extra.length) {
      const rows = extra.map((u) => ({ job_id: job.id, idx: u.idx, chapter: u.chapter, part: u.part, parts: 0, target_words: u.targetWords }));
      const { error } = await admin.from("ebook_job_parts").upsert(rows, { onConflict: "job_id,idx", ignoreDuplicates: true });
      if (error) throw new Error("parts_insert_failed");
      await admin.from("ebook_jobs").update({ topup_rounds: job.topup_rounds + 1, total_units: parts.length + rows.length }).eq("id", job.id);
    } else {
      await admin.from("ebook_jobs").update({ status: "finishing" }).eq("id", job.id);
    }
    return true;
  }

  // Escreve as partes que faltam: até UNIT_CONCURRENCY ao mesmo tempo; só começa uma nova se ainda der tempo.
  let doneNow = 0;
  const queue = [...pending];
  const worker = async () => {
    while (queue.length && deadline - Date.now() > 60_000) {
      const p = queue.shift()!;
      const ch = outline.chapters[p.chapter] ?? { title: `Capítulo ${p.chapter + 1}`, summary: job.topic };
      try {
        const r = await ebookChatEx(
          unitPrompt({ title: outline.title, language: job.language, toc, chapterTitle: ch.title, chapterSummary: ch.summary, chapter: p.chapter, part: p.part, parts: p.parts, targetWords: p.target_words }),
          unitMaxTokens(p.target_words),
          { deadline, perTryMs: UNIT_TRY_MS },
        );
        let text = cleanUnitText(r.content);
        if (r.truncated) text = trimToLastParagraph(text);
        const words = countWords(text);
        // Cortada e curta demais (< 40% do pedido): tenta de novo na próxima etapa.
        if (!words || (r.truncated && words < p.target_words * 0.4)) throw new Error("short_or_cut");
        await admin.from("ebook_job_parts").update({ text, words, tries: p.tries + 1, truncated: r.truncated, updated_at: new Date().toISOString() }).eq("job_id", job.id).eq("idx", p.idx);
        doneNow++;
      } catch (e) {
        // Cortada pelo fim da etapa (não pela IA): não conta como tentativa, a próxima etapa escreve.
        const outOfTime = deadline - Date.now() < 10_000;
        console.warn(`[ebook-pages] ${job.id} part ${p.idx} ${outOfTime ? "sem tempo na etapa" : `try ${p.tries + 1}`}: ${e instanceof Error ? e.message : "error"}`);
        if (!outOfTime) await admin.from("ebook_job_parts").update({ tries: p.tries + 1 }).eq("job_id", job.id).eq("idx", p.idx);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(UNIT_CONCURRENCY, pending.length) }, worker));
  const { count } = await admin.from("ebook_job_parts").select("idx", { count: "exact", head: true }).eq("job_id", job.id).gt("words", 0);
  await admin.from("ebook_jobs").update({ done_units: count ?? job.done_units + doneNow }).eq("id", job.id);
  return true;
}

async function doFinishing(job: Job, deadline: number): Promise<boolean> {
  const admin = supaAdmin();
  const outline = job.outline!;
  const { data: partsData } = await admin.from("ebook_job_parts").select("idx,chapter,part,text").eq("job_id", job.id).order("idx");
  const written = trimExcess(((partsData ?? []) as WrittenUnit[]).map((p) => ({ ...p, text: p.text ?? "" })), job.target_words);
  const chapters = assembleChapters(outline, written);
  const words = chapters.reduce((s, c) => s + countWords(c.content), 0);

  const cover = deadline - Date.now() > 30_000 ? await ebookImage(coverPrompt(outline.title, job.topic), job.user_id, "cover", deadline - STEP_BUDGET_MS - 30_000) /* conta 30 s a mais: a capa termina bem antes dos 150 s */ : null;
  const doc: EbookDoc = { title: outline.title, subtitle: outline.subtitle, language: job.language, cover, chapters };
  const content = ebookToMarkdown(doc);
  const pages = pagesOf(words);

  const assetId = await recordAsset(job.user_id, {
    tool: "ebook",
    prompt: job.topic,
    output_text: content,
    output_url: cover ?? undefined,
    credits_spent: job.charged ? job.credits : 0,
    metadata: { title: outline.title, chapters: chapters.length, language: job.language, cover, pages_requested: job.pages, pages, words, doc, ebook_job_id: job.id, pricing: "per_pages" },
  });
  const result = { title: outline.title, subtitle: outline.subtitle ?? null, content, cover, doc, asset_id: assetId ?? null, pages, words };
  await admin.from("ebook_jobs").update({ status: "done", result, done_units: written.length, error: null }).eq("id", job.id);
  // As partes já estão no resultado: não precisa guardar duas vezes.
  await admin.from("ebook_job_parts").delete().eq("job_id", job.id);
  return false;
}

async function failJob(jobId: string, reason: string): Promise<void> {
  const admin = supaAdmin();
  const { data } = await admin.from("ebook_jobs").select("user_id,credits,charge_key,charged,refunded").eq("id", jobId).single();
  let refunded = !!data?.refunded;
  if (data && data.charged && !data.refunded && data.charge_key) {
    refunded = await refundCharge(data.user_id, data.credits, "creative_ebook_pages", data.charge_key);
  }
  await admin.from("ebook_jobs").update({ status: "failed", error: reason.slice(0, 200), refunded }).eq("id", jobId);
}
