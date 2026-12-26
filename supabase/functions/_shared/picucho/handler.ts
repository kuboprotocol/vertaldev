// Picucho · ação "picucho" da edge function vertal-code-ai (sem função nova). Lógica pura com dependências
// injetadas (LLM, fetch), testada no Vitest. Não cobra créditos, não envia nada, não compra nada.
//
//   {action:"picucho", op:"status"}                                   → {enabled, chatPlus}
//   {op:"design", prompt, rapid?, style?, lang?}                      → {design:{style, screens[]}, model}
//   {op:"edit", element, instruction, style?, lang?}                  → {html, model}
//   {op:"space", prompt, data?|url?, lang?}                           → {html, model, dataBytes}
//   {op:"plan", prompt, connectors?, lang?}                           → {plan}
//   {op:"swarm_plan", task} | {op:"swarm_work", task, title, brief} | {op:"swarm_verify", task, items[]} | {op:"swarm_merge", task, items[]}
//   {op:"enhance", prompt, kind:"image|video|avatar", lang?}          → {prompt}  (Estúdio; texto grátis)
//   {op:"btw", question, context?} | {op:"ideas", summary}            → só com VERTAL_PICUCHO_CHAT_PLUS
import { isChatPlusEnabled, isPicuchoEnabled, type PicuchoEnv, swarmMax } from "./config.ts";
import {
  btwPrompt, designSystemPrompt, editElementPrompt, enhancePrompt, ideasPrompt, planPrompt, spacePrompt,
  swarmMergePrompt, swarmPlanPrompt, swarmVerifyPrompt, swarmWorkPrompt,
} from "./prompts.ts";
import { normalizePlan, parseDesign, parseElement, parseJsonLoose, parseSpaceDoc } from "./parse.ts";

export type PicuchoTier = "fast" | "build";
export interface PicuchoMsg { role: "system" | "user" | "assistant"; content: string }
export interface PicuchoLlm {
  (tier: PicuchoTier, messages: PicuchoMsg[], opts: { json: boolean; maxTokens: number; timeoutMs: number }): Promise<{ content: string; label?: string }>;
}
export interface PicuchoDeps {
  env: PicuchoEnv;
  userId: string;
  llm: PicuchoLlm;
  fetch?: typeof fetch;
}
export interface PicuchoResult { status: number; body: Record<string, unknown> }

const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const lang = (v: unknown) => (typeof v === "string" && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(v) ? v : null);
const ok = (body: Record<string, unknown>): PicuchoResult => ({ status: 200, body });
const bad = (error: string, status = 400): PicuchoResult => ({ status, body: { error } });

/** Endereço público? (o Space só lê URLs públicas; nada de rede interna). */
export function isPublicHttpUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h.includes(".") || h.endsWith(".local") || h.endsWith(".internal") || h === "localhost") return false;
  if (/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h)) return false;
  if (/^(::1?|fc|fd|fe80)/.test(h) || h.includes(":")) return false;
  return true;
}

export async function handlePicucho(body: Record<string, unknown>, deps: PicuchoDeps): Promise<PicuchoResult> {
  const op = s(body.op, 40) || "status";
  if (!isPicuchoEnabled(deps.env, deps.userId)) return { status: 404, body: { error: "picucho_disabled" } };
  const chatPlus = isChatPlusEnabled(deps.env, deps.userId);
  if (op === "status") return ok({ enabled: true, chatPlus, swarmMax: swarmMax(deps.env) });
  const L = lang(body.lang);

  switch (op) {
    case "design": {
      const prompt = s(body.prompt, 4000);
      if (!prompt) return bad("missing_prompt");
      const rapid = body.rapid === true;
      const style = s(body.style, 8000) || null;
      const r = await deps.llm("build", [
        { role: "system", content: designSystemPrompt({ rapid, maxScreens: 4, lang: L, style }) },
        { role: "user", content: prompt },
      ], { json: false, maxTokens: rapid ? 3500 : 7000, timeoutMs: rapid ? 60_000 : 110_000 });
      const design = parseDesign(r.content, rapid ? 1 : 4);
      if (!design) return bad("design_unreadable", 502);
      // Pedido de continuação com sistema existente: mantém o STYLE original (consistência entre páginas).
      if (style) design.style = style;
      return ok({ design, model: r.label ?? null });
    }
    case "edit": {
      const element = s(body.element, 12_000);
      const instruction = s(body.instruction, 1000);
      if (!element || !instruction) return bad("missing_element_or_instruction");
      const r = await deps.llm("build", [
        { role: "system", content: editElementPrompt({ lang: L }) },
        { role: "user", content: `Sistema de design (CSS):\n${s(body.style, 6000)}\n\nElemento:\n${element}\n\nMudança pedida: ${instruction}` },
      ], { json: false, maxTokens: 3000, timeoutMs: 60_000 });
      const html = parseElement(r.content);
      if (!html) return bad("edit_unreadable", 502);
      return ok({ html, model: r.label ?? null });
    }
    case "space": {
      const prompt = s(body.prompt, 4000);
      if (!prompt) return bad("missing_prompt");
      let data = s(body.data, 60_000);
      const url = s(body.url, 2000);
      if (!data && url) {
        if (!isPublicHttpUrl(url)) return bad("url_not_public");
        const f = deps.fetch ?? fetch;
        try {
          const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(8_000) : undefined;
          const resp = await f(url, { signal, headers: { "User-Agent": "VertalPicucho/1.0" }, redirect: "follow" });
          if (!resp.ok) return bad(`url_status_${resp.status}`, 422);
          data = (await resp.text()).slice(0, 60_000);
        } catch {
          return bad("url_unreachable", 422);
        }
      }
      const sample = data ? data.slice(0, 12_000) : "";
      const r = await deps.llm("build", [
        { role: "system", content: spacePrompt({ lang: L, hasData: !!data }) },
        { role: "user", content: `${prompt}${sample ? `\n\nAmostra dos dados (o arquivo completo é injetado no Space):\n${sample}` : ""}` },
      ], { json: false, maxTokens: 7000, timeoutMs: 110_000 });
      const html = parseSpaceDoc(r.content);
      if (!html) return bad("space_unreadable", 502);
      return ok({ html, model: r.label ?? null, dataBytes: data.length });
    }
    case "plan": {
      const prompt = s(body.prompt, 3000);
      if (!prompt) return bad("missing_prompt");
      const connectors = (Array.isArray(body.connectors) ? body.connectors : []).map((c) => s(c, 40)).filter(Boolean).slice(0, 40);
      const r = await deps.llm("fast", [
        { role: "system", content: planPrompt({ lang: L, connectors }) },
        { role: "user", content: prompt },
      ], { json: true, maxTokens: 1300, timeoutMs: 45_000 });
      return ok({ plan: normalizePlan(parseJsonLoose(r.content), prompt) });
    }
    case "enhance": {
      const prompt = s(body.prompt, 1500);
      if (!prompt) return bad("missing_prompt");
      const kind = ["image", "video", "avatar"].includes(s(body.kind, 10)) ? s(body.kind, 10) : "image";
      const r = await deps.llm("fast", [
        { role: "system", content: enhancePrompt(kind, L) },
        { role: "user", content: prompt },
      ], { json: false, maxTokens: 400, timeoutMs: 30_000 });
      const out = s(r.content, 1200).replace(/^["“']|["”']$/g, "").trim();
      return out ? ok({ prompt: out }) : bad("enhance_failed", 502);
    }
    case "swarm_plan": {
      const task = s(body.task, 3000);
      if (!task) return bad("missing_task");
      const max = swarmMax(deps.env);
      const r = await deps.llm("fast", [
        { role: "system", content: swarmPlanPrompt(max, L) },
        { role: "user", content: task },
      ], { json: true, maxTokens: 1200, timeoutMs: 45_000 });
      const raw = parseJsonLoose(r.content);
      const subtasks = (Array.isArray(raw?.subtasks) ? raw!.subtasks : [])
        .map((x) => ({ title: s((x as Record<string, unknown>)?.title, 80), brief: s((x as Record<string, unknown>)?.brief, 1200) }))
        .filter((x) => x.title && x.brief)
        .slice(0, max);
      return ok({ subtasks: subtasks.length ? subtasks : [{ title: task.slice(0, 60), brief: task }] });
    }
    case "swarm_work": {
      const title = s(body.title, 80);
      const brief = s(body.brief, 1200);
      if (!brief) return bad("missing_brief");
      const r = await deps.llm("fast", [
        { role: "system", content: swarmWorkPrompt(L) },
        { role: "user", content: `Tarefa geral: ${s(body.task, 2000)}\n\nSua parte: ${title}\n${brief}${s(body.feedback, 600) ? `\n\nO verificador pediu para refazer: ${s(body.feedback, 600)}` : ""}` },
      ], { json: false, maxTokens: 1500, timeoutMs: 55_000 });
      return ok({ output: s(r.content, 8000), model: r.label ?? null });
    }
    case "swarm_verify":
    case "swarm_merge": {
      const items = (Array.isArray(body.items) ? body.items : [])
        .map((x) => ({ title: s((x as Record<string, unknown>)?.title, 80), brief: s((x as Record<string, unknown>)?.brief, 600), output: s((x as Record<string, unknown>)?.output, 4000) }))
        .filter((x) => x.title)
        .slice(0, 8);
      if (!items.length) return bad("missing_items");
      const list = items.map((x, i) => `#${i} ${x.title}\nBriefing: ${x.brief}\nEntrega:\n${x.output}`).join("\n\n---\n\n");
      if (op === "swarm_verify") {
        const r = await deps.llm("fast", [
          { role: "system", content: swarmVerifyPrompt(L) },
          { role: "user", content: `Tarefa geral: ${s(body.task, 2000)}\n\n${list}` },
        ], { json: true, maxTokens: 700, timeoutMs: 45_000 });
        const raw = parseJsonLoose(r.content);
        const verdicts = items.map((_, i) => {
          const v = (Array.isArray(raw?.verdicts) ? raw!.verdicts : []).find((x) => Number((x as Record<string, unknown>)?.index) === i) as Record<string, unknown> | undefined;
          // Sem veredito legível: aprova (não trava o enxame) e avisa na nota.
          return { index: i, ok: v ? v.ok !== false : true, note: v ? s(v.note, 240) : "sem veredito do verificador" };
        });
        return ok({ verdicts });
      }
      const r = await deps.llm("fast", [
        { role: "system", content: swarmMergePrompt(L) },
        { role: "user", content: `Tarefa geral: ${s(body.task, 2000)}\n\n${list}` },
      ], { json: false, maxTokens: 2500, timeoutMs: 60_000 });
      return ok({ result: s(r.content, 16_000) });
    }
    case "btw":
    case "ideas": {
      if (!chatPlus) return { status: 404, body: { error: "chat_plus_disabled" } };
      if (op === "btw") {
        const q = s(body.question, 2000);
        if (!q) return bad("missing_question");
        const r = await deps.llm("fast", [
          { role: "system", content: btwPrompt(L) },
          { role: "user", content: `${s(body.context, 4000) ? `Contexto da conversa (só para entender):\n${s(body.context, 4000)}\n\n` : ""}Pergunta: ${q}` },
        ], { json: false, maxTokens: 500, timeoutMs: 30_000 });
        return ok({ answer: s(r.content, 3000) });
      }
      const summary = s(body.summary, 3000);
      if (!summary) return bad("missing_summary");
      const r = await deps.llm("fast", [
        { role: "system", content: ideasPrompt(L) },
        { role: "user", content: summary },
      ], { json: true, maxTokens: 700, timeoutMs: 40_000 });
      const raw = parseJsonLoose(r.content);
      const ideas = (Array.isArray(raw?.ideas) ? raw!.ideas : [])
        .map((x) => ({ title: s((x as Record<string, unknown>)?.title, 80), why: s((x as Record<string, unknown>)?.why, 240), prompt: s((x as Record<string, unknown>)?.prompt, 800) }))
        .filter((x) => x.title && x.prompt)
        .slice(0, 3);
      return ok({ ideas });
    }
    default:
      return bad("unknown_op");
  }
}
