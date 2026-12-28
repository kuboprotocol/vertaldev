// EBOOK_PAGES · trabalho do e-book: começar, escrever em etapas, montar, entregar no chat e mostrar o andamento.
// Regras e contas em ./core.ts (testadas). Aqui só banco, IA e a chamada da próxima etapa.
//
// Cada etapa roda dentro do EdgeRuntime.waitUntil de uma requisição que já respondeu: as partes só começam nos
// primeiros 45 s da etapa e terminam até 138 s (abaixo dos 150 s do Supabase). No fim a etapa chama a próxima numa
// requisição nova (relógio zerado). Se uma etapa morrer no meio, a vez dela vence em ~3 min e a próxima consulta de
// andamento chama outra etapa.
//
// 28/12/2026 (livro "Tecnocracia e os Donos do Poder" saiu quebrado):
//   • o esboço planeja os subtítulos de cada capítulo; cada parte escreve só as seções dela, sabendo o que as outras
//     partes escrevem, como a parte anterior terminou e que subtítulos o capítulo já tem;
//   • as partes de um capítulo saem em ordem (capítulos em paralelo); seção repetida sai na hora e na montagem;
//   • o mesmo livro pedido de novo em até 3 h ("Continue", clique duplo) acompanha o trabalho que já existe, sem
//     cobrar de novo;
//   • o livro pronto vai para a conversa do chat mesmo que o chat tenha parado de esperar (ação "deliver").
//   • modo por capítulos (Ebook Studio, pedido sem páginas) também em etapas, com o preço de sempre (ebookCost).
import { deductCredits, keepCharges, recordAsset, refundCharge, supaAdmin } from "../creative.ts";
import { coverPrompt, ebookChatEx, ebookImage, ebookWarmImage } from "../ebookAi.ts";
import { ebookToMarkdown, type EbookDoc } from "../ebookDoc.ts";
import { clampChapters, ebookCost } from "../ebookPricing.ts";
import { loadMotorConfig, motorReport } from "../skillsMotor/motor.ts";
import { motorKey } from "../skillsMotor/vault.ts";
import {
  assembleChapters,
  clampPages,
  chapterSectionsPrompt,
  cleanUnitText,
  countWords,
  dedupeSections,
  dropRepeatedSections,
  EBOOK_CHAPTER_MODE_WORDS,
  EBOOK_MAX_TOPUP_ROUNDS,
  EBOOK_REPEAT_WINDOW_MS,
  ebookChatMessage,
  ebookMotorReport,
  type EbookJobLite,
  type EbookPagesConfig,
  ebookPagesCredits,
  findRepeatJob,
  fixChapterEnding,
  headingsOf,
  type Outline,
  outlinePrompt,
  pagesOf,
  parseOutline,
  parseSections,
  planEbook,
  progressPercent,
  readyParts,
  sectionsForPart,
  sectionsPerChapter,
  tailWords,
  titleKey,
  topicHead,
  topUpUnits,
  trimExcess,
  trimToLastParagraph,
  unitMaxTokens,
  unitPrompt,
  validateChapters,
  type WrittenUnit,
} from "./core.ts";

/** Fim da etapa: tudo termina até aqui. 28/12: com 138 s a etapa morria antes do fim (o Supabase corta o segundo
 * plano antes dos 150 s), então ficou em 110 s. */
const STEP_BUDGET_MS = 110_000;
/** Uma parte nova só começa nos primeiros 30 s da etapa (uma parte leva até ~75 s). */
const START_WINDOW_MS = 30_000;
const LEASE_SECONDS = 150;
/** Esboço: tempo por tentativa. Da 3ª etapa em diante o esboço sai sem a lista de seções (menor e mais rápido). */
const OUTLINE_TRY_MS = 90_000;
const UNIT_CONCURRENCY = 8;
/** Tentativas por parte. Passou disso, a parte é pulada (words = -1) e o complemento cobre as palavras: uma parte
 * ruim não derruba o livro inteiro. */
const UNIT_MAX_TRIES = 6;
const MAX_ACTIVE_JOBS = 2;
const MAX_STEPS = 900; // inclui as consultas de quem espera na fila
/** Sem etapa viva há este tempo → a consulta de andamento chama outra. */
const STALE_MS = 20_000;
/** O chat consulta a cada 6 s: se em 25 s ninguém pegou o livro pronto, o servidor entrega na conversa. */
const DELIVER_WAIT_MS = 25_000;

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
  created_at: string;
  conversation_id: string | null;
  topic_key: string | null;
  title_hint: string | null;
  mode: string | null;
  delivered_at: string | null;
  delivered_via: string | null;
};

type Part = { idx: number; chapter: number; part: number; parts: number; target_words: number; text: string | null; words: number; tries: number };

const UUID = /^[0-9a-f-]{36}$/i;

const defer = (p: Promise<unknown>) => {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p);
  else p.catch(() => {});
};

// ── assinatura da chamada interna (etapa → próxima etapa / entrega) ────────────────────────────────────────────────
async function hmac(msg: string): Promise<string> {
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function stepSignature(jobId: string, kind: "step" | "deliver" = "step"): Promise<string> {
  return await hmac(`ebook-${kind}:${jobId}`);
}

export async function validStepSignature(jobId: string, sig: unknown, kind: "step" | "deliver" = "step"): Promise<boolean> {
  if (typeof sig !== "string" || sig.length !== 64 || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return false;
  const want = await stepSignature(jobId, kind);
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

async function kick(jobId: string, kind: "step" | "deliver"): Promise<void> {
  const url = `${Deno.env.get("SUPABASE_URL") ?? ""}/functions/v1/creative-ebook`;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${anon}`, apikey: anon },
      body: JSON.stringify({ action: kind, job_id: jobId, sig: await stepSignature(jobId, kind) }),
    });
    await r.body?.cancel().catch(() => {});
    if (!r.ok) console.warn(`[ebook-pages] kick ${kind} ${jobId} ${r.status}`);
  } catch (e) {
    console.warn(`[ebook-pages] kick ${kind} ${jobId} threw`, e instanceof Error ? e.message : e);
  }
}

/** Chama a próxima etapa numa requisição nova (não espera ela escrever: a etapa responde na hora). */
export async function kickStep(jobId: string): Promise<void> {
  await kick(jobId, "step");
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
  const byPages = body?.pages !== undefined && body?.pages !== null && body?.pages !== "";
  const mode = byPages ? "pages" : "chapters";
  let pages: number;
  let credits: number;
  let plan: ReturnType<typeof planEbook>;
  let pricing: Record<string, unknown>;
  if (byPages) {
    pages = clampPages(body?.pages, cfg);
    credits = ebookPagesCredits(pages, cfg.perCredit);
    plan = planEbook(pages);
    pricing = { pages, per_credit: cfg.perCredit };
  } else {
    // Modo por capítulos: o preço de sempre (tabela do painel); só o jeito de escrever mudou (em etapas).
    const chapters = clampChapters(body?.chapters);
    const cost = ebookCost(chapters);
    const targetWords = chapters * EBOOK_CHAPTER_MODE_WORDS;
    pages = pagesOf(targetWords);
    credits = cost.credits;
    plan = planEbook(pages, { chapters, targetWords });
    pricing = { chapters, tier: cost.tier.id, list_credits: cost.listCredits };
  }
  const admin = supaAdmin();

  // Conversa do chat (só se for da pessoa): o livro pronto vai para lá.
  let conversationId: string | null = null;
  const conv = String(body?.conversation_id ?? "");
  if (UUID.test(conv)) {
    const { data: c } = await admin.from("creative_conversations").select("id").eq("id", conv).eq("user_id", user.id).maybeSingle();
    conversationId = c?.id ?? null;
  }
  const titleHint = String(body?.title ?? "").trim().slice(0, 200) || null;
  const tKey = topicHead(topic);

  // O mesmo livro de novo em até 3 h: acompanha o que já existe, sem cobrar.
  const { data: recent } = await admin.from("ebook_jobs")
    .select("id,status,topic_key,title_hint,conversation_id,created_at,delivered_at,pages,credits")
    .eq("user_id", user.id).gt("created_at", new Date(Date.now() - EBOOK_REPEAT_WINDOW_MS).toISOString())
    .order("created_at", { ascending: false }).limit(20);
  const rows = ((recent ?? []) as Array<EbookJobLite & { title_hint: string | null; pages: number; credits: number }>)
    .map((r) => ({ ...r, title_key: r.title_hint ? titleKey(r.title_hint) : null }));
  const same = findRepeatJob(rows, { topicKey: tKey, titleKey: titleHint ? titleKey(titleHint) : null, conversationId, now: Date.now() });
  if (same) {
    if (conversationId && !same.conversation_id) await admin.from("ebook_jobs").update({ conversation_id: conversationId }).eq("id", same.id);
    return { status: 200, body: { ok: true, job_id: same.id, status: same.status, attached: true, progress: same.status === "done" ? 100 : 5, pages: same.pages, credits: 0 } };
  }

  // Já há MAX_ACTIVE_JOBS livros sendo escritos: este entra na fila (status queued) e começa quando um terminar.
  // Antes respondia 429 "Você já tem e-books sendo escritos" e o pedido morria ali.
  const waiting = (await activeJobsOf(user.id)) >= MAX_ACTIVE_JOBS;

  const reason = byPages ? "creative_ebook_pages" : "creative_ebook";
  const ded = await deductCredits(user.id, credits, reason, { topic: topic.slice(0, 300), ...pricing }, user.email, idempotencyKey);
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
    conversation_id: conversationId,
    topic_key: tKey,
    title_hint: titleHint,
    mode,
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
    body: { ok: true, job_id: data.id, status: "queued", progress: 3, pages, credits, chapters: plan.chapters, words_target: plan.targetWords, mode, ...(waiting ? { waiting: true } : {}) },
  };
}

// ── andamento ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** `claim` = o chat vai mostrar o livro pronto nesta resposta (marca entregue; o servidor não entrega de novo). */
export async function ebookJobStatus(userId: string, jobId: unknown, claim = false): Promise<{ status: number; body: Record<string, unknown> }> {
  if (typeof jobId !== "string" || !UUID.test(jobId)) return { status: 400, body: { error: "job_id required" } };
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
  if (j.status === "done") {
    let deliveredByServer = j.delivered_via === "server";
    if (claim && !j.delivered_at) {
      const now = new Date().toISOString();
      const { data: won } = await admin.from("ebook_jobs").update({ delivered_at: now, delivered_via: "client", client_seen_at: now })
        .eq("id", j.id).is("delivered_at", null).select("id");
      if (!won?.length) deliveredByServer = true;
    }
    return { status: 200, body: { ...base, ...(j.result ?? {}), delivered_by_server: deliveredByServer } };
  }
  return { status: 200, body: base };
}

// ── uma etapa ───────────────────────────────────────────────────────────────────────────────────────────────────────
export async function runEbookStep(jobId: string): Promise<void> {
  const admin = supaAdmin();
  const { data: claimed } = await admin.rpc("ebook_job_claim", { _job_id: jobId, _seconds: LEASE_SECONDS });
  if (!claimed) return; // outra etapa está com a vez, ou o livro já terminou
  const started = Date.now();
  const deadline = started + STEP_BUDGET_MS;
  let again = false;
  let finished = false;
  try {
    const { data } = await admin.from("ebook_jobs").select("*").eq("id", jobId).single();
    const job = data as Job;
    if (job.steps > MAX_STEPS) throw new Error("too_many_steps");
    // Na fila: espera um dos outros livros da pessoa terminar (quem termina chama o próximo).
    if (job.status === "queued" && (await activeJobsOf(job.user_id, job.id)) >= MAX_ACTIVE_JOBS) return;
    if (job.status === "queued" || job.status === "outline") again = await doOutline(job, deadline);
    else if (job.status === "writing") again = await doWriting(job, started, deadline);
    else if (job.status === "finishing") {
      again = await doFinishing(job, deadline);
      finished = !again;
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "error";
    console.error(`[ebook-pages] ${jobId} failed: ${msg}`);
    await failJob(jobId, msg);
    return;
  } finally {
    await admin.from("ebook_jobs").update({ lease_until: null }).eq("id", jobId);
  }
  if (again) await kickStep(jobId);
  if (finished) {
    await kick(jobId, "deliver");
    await kickNextQueued(jobId);
    await reportEbookToMotor(jobId, "success");
  }
}

/** Conta o resultado do livro ao Motor Vertal de Skills. Nunca derruba o trabalho (motor fora do ar = ignora). */
async function reportEbookToMotor(jobId: string, outcome: "success" | "fail"): Promise<void> {
  try {
    const admin = supaAdmin();
    const { data } = await admin.from("ebook_jobs").select("topic,conversation_id,created_at,result,error,total_units").eq("id", jobId).maybeSingle();
    if (!data) return;
    let requestText: string | null = null;
    if (data.conversation_id) {
      const { data: m } = await admin.from("creative_messages").select("content").eq("conversation_id", data.conversation_id).eq("role", "user")
        .lte("created_at", data.created_at).order("created_at", { ascending: false }).limit(1);
      requestText = m?.[0]?.content ? String(m[0].content).replace(/\n*<!--vertal-chat:[\s\S]*$/, "").slice(0, 2_000) : null;
    }
    const r = (data.result ?? {}) as { chapters?: number; pages?: number };
    const env = Deno.env.toObject();
    const key = await motorKey(env, admin).catch(() => "");
    const cfg = loadMotorConfig({ ...env, VERTAL_SKILLS_MOTOR_KEY: key }, "vertaldev");
    await motorReport(cfg, ebookMotorReport({ requestText, topic: data.topic, outcome, chapters: r.chapters, pages: r.pages, parts: data.total_units, delivered: data.conversation_id ? true : undefined, error: data.error }));
  } catch (e) {
    console.warn(`[ebook-pages] ${jobId} motor report ignorado:`, e instanceof Error ? e.message : e);
  }
}

/** Livros da pessoa sendo escritos agora (esboço, escrita ou montagem), sem contar `except`. */
async function activeJobsOf(userId: string, except?: string): Promise<number> {
  let q = supaAdmin().from("ebook_jobs").select("id", { count: "exact", head: true })
    .eq("user_id", userId).in("status", ["outline", "writing", "finishing"]).gt("updated_at", new Date(Date.now() - 30 * 60_000).toISOString());
  if (except) q = q.neq("id", except);
  const { count } = await q;
  return count ?? 0;
}

/** Um livro terminou ou falhou: chama o mais antigo da fila da mesma pessoa. */
async function kickNextQueued(jobId: string): Promise<void> {
  const admin = supaAdmin();
  const { data: j } = await admin.from("ebook_jobs").select("user_id").eq("id", jobId).maybeSingle();
  if (!j?.user_id) return;
  const { data: next } = await admin.from("ebook_jobs").select("id").eq("user_id", j.user_id).eq("status", "queued")
    .order("created_at", { ascending: true }).limit(1);
  if (next?.[0]?.id) await kickStep(next[0].id);
}

async function doOutline(job: Job, deadline: number): Promise<boolean> {
  const admin = supaAdmin();
  await admin.from("ebook_jobs").update({ status: "outline" }).eq("id", job.id);
  const plan = planEbook(job.pages, job.mode === "chapters" ? { chapters: job.chapters, targetWords: job.target_words } : {});
  // O esboço vem sem subtítulos (rápido); os subtítulos de cada capítulo vêm depois, numa chamada pequena por capítulo.
  const sections = sectionsPerChapter(Math.round(job.target_words / Math.max(1, job.chapters)));
  const topic = job.title_hint ? `Título: ${job.title_hint}\n\n${job.topic}` : job.topic;
  let r: { content: string };
  try {
    r = await ebookChatEx(outlinePrompt(topic, job.language, job.chapters, job.pages), Math.min(8_000, 800 + job.chapters * 220), { json: true, deadline, perTryMs: OUTLINE_TRY_MS });
  } catch (e) {
    if (job.steps < 6) return true; // IA lenta ou fora do ar: tenta o esboço de novo na próxima etapa
    throw e;
  }
  const outline = parseOutline(r.content, job.topic, job.chapters);
  if (job.title_hint && (!outline.title || outline.title === job.topic.slice(0, 200))) outline.title = job.title_hint;
  // Subtítulos por capítulo, todos ao mesmo tempo (cada um ~10 s). Capítulo sem resposta segue sem a lista: as partes
  // ainda recebem os subtítulos já usados e o fim da parte anterior.
  const toc = outline.chapters.map((c, i) => `${i + 1}. ${c.title}`).join("\n");
  await Promise.all(outline.chapters.map(async (c, i) => {
    if (c.sections?.length) return;
    try {
      const sr = await ebookChatEx(chapterSectionsPrompt({ title: outline.title, language: job.language, toc, chapter: i, chapterTitle: c.title, summary: c.summary, sections }), 900, { json: true, deadline, perTryMs: Math.min(45_000, Math.max(8_000, deadline - Date.now() - 5_000)) });
      const list = parseSections(sr.content);
      if (list.length) c.sections = list;
    } catch { /* segue sem a lista deste capítulo */ }
  }));
  const rows = plan.units.map((u) => ({ job_id: job.id, idx: u.idx, chapter: u.chapter, part: u.part, parts: u.parts, target_words: u.targetWords }));
  const { error } = await admin.from("ebook_job_parts").upsert(rows, { onConflict: "job_id,idx", ignoreDuplicates: true });
  if (error) throw new Error("parts_insert_failed");
  await admin.from("ebook_jobs").update({ status: "writing", outline, total_units: rows.length }).eq("id", job.id);
  return true;
}

async function doWriting(job: Job, started: number, deadline: number): Promise<boolean> {
  const admin = supaAdmin();
  const outline = job.outline!;
  const toc = outline.chapters.map((c, i) => `${i + 1}. ${c.title}`).join("\n");
  const { data: partsData } = await admin.from("ebook_job_parts").select("idx,chapter,part,parts,target_words,text,words,tries").eq("job_id", job.id).order("idx");
  const parts = (partsData ?? []) as Part[];
  // Parte que falhou UNIT_MAX_TRIES vezes: pula (words = -1, sem texto) e segue; o complemento cobre as palavras.
  const dead = parts.filter((p) => !p.words && p.tries >= UNIT_MAX_TRIES);
  if (dead.length) {
    for (const p of dead) {
      console.warn(`[ebook-pages] ${job.id} parte ${p.idx} pulada depois de ${p.tries} tentativas`);
      await admin.from("ebook_job_parts").update({ words: -1, text: "" }).eq("job_id", job.id).eq("idx", p.idx);
      p.words = -1;
      p.text = "";
    }
  }
  const pending = parts.filter((p) => !p.words);

  if (!pending.length) {
    // Conta o que falta com as seções repetidas já fora (é assim que o livro vai ser montado).
    const written = dedupeSections(parts.map((p) => ({ idx: p.idx, chapter: p.chapter, part: p.part, text: p.text ?? "" }))).units;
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

  // Partes prontas para escrever (cada capítulo em ordem; capítulos em paralelo), até UNIT_CONCURRENCY de uma vez.
  // Uma parte só começa nos primeiros 45 s da etapa e tem até o fim da etapa para terminar.
  let doneNow = 0;
  const queue = readyParts(parts);
  const byIdx = new Map(parts.map((p) => [p.idx, p]));
  const worker = async () => {
    while (queue.length && Date.now() - started < START_WINDOW_MS) {
      const p = queue.shift()!;
      const ch = outline.chapters[p.chapter] ?? { title: `Capítulo ${p.chapter + 1}`, summary: job.topic };
      // O que o capítulo já tem (partes anteriores, já escritas: a fila só traz partes cujas anteriores existem).
      const before = parts.filter((o) => o.chapter === p.chapter && o.part < p.part).sort((a, b) => a.part - b.part).map((o) => byIdx.get(o.idx)?.text ?? "");
      const usedList = before.flatMap(headingsOf);
      const { mine, others } = sectionsForPart(ch.sections, p.part, p.parts);
      try {
        const r = await ebookChatEx(
          unitPrompt({
            title: outline.title, language: job.language, toc, chapterTitle: ch.title, chapterSummary: ch.summary, chapter: p.chapter, part: p.part, parts: p.parts, targetWords: p.target_words,
            sections: mine, otherSections: others, previousTail: before.length ? tailWords(before[before.length - 1], 120) : undefined, usedHeadings: usedList,
          }),
          unitMaxTokens(p.target_words),
          { deadline, perTryMs: Math.max(10_000, deadline - Date.now() - 3_000) },
        );
        let text = cleanUnitText(r.content);
        if (r.truncated) text = trimToLastParagraph(text);
        text = dropRepeatedSections(text, new Set(usedList.map((h) => h).flatMap((h) => headingKeys(h)))).text;
        const words = countWords(text);
        // Cortada, repetida ou curta demais (< 40% do pedido): tenta de novo na próxima etapa.
        if (!words || words < p.target_words * 0.4) throw new Error("short_or_cut");
        await admin.from("ebook_job_parts").update({ text, words, tries: p.tries + 1, truncated: r.truncated, updated_at: new Date().toISOString() }).eq("job_id", job.id).eq("idx", p.idx);
        doneNow++;
      } catch (e) {
        // Toda falha conta, inclusive a cortada pelo fim da etapa (28/12: uma parte que nunca cabia na etapa ficava em
        // laço sem contar tentativa). Passou de UNIT_MAX_TRIES, a parte é pulada e o complemento cobre as palavras.
        const outOfTime = deadline - Date.now() < 10_000;
        console.warn(`[ebook-pages] ${job.id} part ${p.idx} ${outOfTime ? "sem tempo na etapa" : "falhou"} (try ${p.tries + 1}): ${e instanceof Error ? e.message : "error"}`);
        await admin.from("ebook_job_parts").update({ tries: p.tries + 1 }).eq("job_id", job.id).eq("idx", p.idx);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(UNIT_CONCURRENCY, queue.length) }, worker));
  const { count } = await admin.from("ebook_job_parts").select("idx", { count: "exact", head: true }).eq("job_id", job.id).neq("words", 0);
  await admin.from("ebook_jobs").update({ done_units: count ?? job.done_units + doneNow }).eq("id", job.id);
  return true;
}

/** Chave normalizada de um subtítulo (a mesma de dropRepeatedSections). */
function headingKeys(h: string): string[] {
  const s = new Set<string>();
  dropRepeatedSections(`## ${h}`, s);
  return [...s];
}

async function doFinishing(job: Job, deadline: number): Promise<boolean> {
  const admin = supaAdmin();
  const outline = job.outline!;
  const { data: partsData } = await admin.from("ebook_job_parts").select("idx,chapter,part,text").eq("job_id", job.id).order("idx");
  const deduped = dedupeSections(((partsData ?? []) as WrittenUnit[]).map((p) => ({ ...p, text: p.text ?? "" }))).units;
  const written = trimExcess(deduped, job.target_words);
  const chapters = assembleChapters(outline, written).map((c) => ({ ...c, content: fixChapterEnding(c.content) }));
  const issues = validateChapters(chapters);
  if (issues.length) console.warn(`[ebook-pages] ${job.id} validação: ${issues.join("; ")}`);
  if (chapters.some((c) => !c.content.trim())) throw new Error("empty_chapter");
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
    metadata: { title: outline.title, chapters: chapters.length, language: job.language, cover, pages_requested: job.pages, pages, words, doc, ebook_job_id: job.id, pricing: job.mode === "chapters" ? "per_chapters" : "per_pages", ...(job.conversation_id ? { conversation_id: job.conversation_id } : {}) },
  });
  const result = { title: outline.title, subtitle: outline.subtitle ?? null, content, cover, doc, asset_id: assetId ?? null, pages, words, chapters: chapters.length };
  await admin.from("ebook_jobs").update({ status: "done", result, done_units: written.length, error: null }).eq("id", job.id);
  // As partes já estão no resultado: não precisa guardar duas vezes.
  await admin.from("ebook_job_parts").delete().eq("job_id", job.id);
  return false;
}

// ── entrega na conversa ─────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Livro pronto e o chat não pegou (parou de esperar, fechou a aba, "Continue" desistiu): grava a mensagem com o
 * cartão do e-book na conversa, uma vez só. Espera DELIVER_WAIT_MS para o chat que ainda está esperando pegar antes.
 */
export async function deliverEbookJob(jobId: string, wait = true): Promise<boolean> {
  if (wait) await new Promise((r) => setTimeout(r, DELIVER_WAIT_MS));
  const admin = supaAdmin();
  const { data } = await admin.from("ebook_jobs").select("id,user_id,status,conversation_id,delivered_at,result").eq("id", jobId).maybeSingle();
  const job = data as Pick<Job, "id" | "user_id" | "status" | "conversation_id" | "delivered_at" | "result"> | null;
  if (!job || job.status !== "done" || job.delivered_at || !job.conversation_id || !job.result) return false;
  const { data: won } = await admin.from("ebook_jobs").update({ delivered_at: new Date().toISOString(), delivered_via: "server" })
    .eq("id", jobId).is("delivered_at", null).select("id");
  if (!won?.length) return false; // o chat pegou no meio tempo
  const r = job.result as { title?: string; content?: string; cover?: string | null; pages?: number; chapters?: number; doc?: { chapters?: unknown[] } };
  const content = ebookChatMessage({
    artifactId: `ebook-${jobId.slice(0, 8)}`,
    title: String(r.title ?? "E-book"),
    content: String(r.content ?? ""),
    cover: r.cover ?? null,
    pages: Number(r.pages ?? 0),
    chapters: Number(r.chapters ?? r.doc?.chapters?.length ?? 0),
  });
  const { error } = await admin.from("creative_messages").insert({ conversation_id: job.conversation_id, role: "assistant", content });
  if (error) {
    console.error(`[ebook-pages] ${jobId} entrega falhou`, error.code);
    await admin.from("ebook_jobs").update({ delivered_at: null, delivered_via: null }).eq("id", jobId);
    return false;
  }
  await admin.from("creative_conversations").update({ updated_at: new Date().toISOString() }).eq("id", job.conversation_id);
  return true;
}

async function failJob(jobId: string, reason: string): Promise<void> {
  const admin = supaAdmin();
  const { data } = await admin.from("ebook_jobs").select("user_id,credits,charge_key,charged,refunded,mode").eq("id", jobId).single();
  let refunded = !!data?.refunded;
  if (data && data.charged && !data.refunded && data.charge_key) {
    refunded = await refundCharge(data.user_id, data.credits, data.mode === "chapters" ? "creative_ebook" : "creative_ebook_pages", data.charge_key);
  }
  await admin.from("ebook_jobs").update({ status: "failed", error: reason.slice(0, 200), refunded }).eq("id", jobId);
  await kickNextQueued(jobId);
  await reportEbookToMotor(jobId, "fail");
}

// ── varredura (pg_cron a cada minuto) ───────────────────────────────────────────────────────────────────────────────
/**
 * Livro parado (etapa morreu e ninguém está consultando o andamento) ou pronto e não entregue: chama a próxima etapa
 * ou entrega na conversa. Não precisa de login: só faz andar o que já existe (a vez de cada etapa é atômica).
 */
export async function sweepEbookJobs(): Promise<{ kicked: number; delivered: number }> {
  const admin = supaAdmin();
  const now = Date.now();
  const { data: stuck } = await admin.from("ebook_jobs").select("id,lease_until,updated_at")
    .not("status", "in", "(done,failed)").lt("updated_at", new Date(now - 30_000).toISOString()).gt("created_at", new Date(now - 24 * 3_600_000).toISOString())
    .order("updated_at", { ascending: true }).limit(10);
  let kicked = 0;
  for (const j of (stuck ?? []) as Array<{ id: string; lease_until: string | null }>) {
    if (j.lease_until && Date.parse(j.lease_until) > now) continue;
    await kickStep(j.id);
    kicked++;
  }
  const { data: ready } = await admin.from("ebook_jobs").select("id")
    .eq("status", "done").is("delivered_at", null).not("conversation_id", "is", null).lt("updated_at", new Date(now - 60_000).toISOString()).limit(5);
  let delivered = 0;
  for (const j of (ready ?? []) as Array<{ id: string }>) if (await deliverEbookJob(j.id, false)) delivered++;
  return { kicked, delivered };
}
