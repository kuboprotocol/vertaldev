// Vertal Agent Kit · ação "agent_kit" da edge function vertal-code-ai (sem função nova, sem segredo novo, sem migração).
// Lógica com dependências injetadas (LLM, banco, GitMoon, Pages), testada no Vitest. Não cobra créditos.
//
//   {action:"agent_kit", op:"status"}                     → {enabled, pages, tools, schedules, approvals, templates}
//   {op:"plan", prompt, connectors?, lang?}               → {draft: AgentSpec, missing: AgentInput[], model}
//   {op:"create", spec}                                   → {agent, projectId, gitmoon, page, vigilia:{title, when, prompt}}
//   {op:"list"}                                           → {agents: [{spec, projectId, pageUrl, updatedAt}]}
//   {op:"publish"}                                        → republica a pasta de agentes da conta no Vertal.app
//
// A vigília é criada pelo navegador no Agendador (mesma liberação e regras das vigílias do Picucho: send_to vazio,
// allow_app_actions falso). Aqui só devolvemos título, quando e o prompt já com as regras de ferramenta e aprovação.
import {
  AGENT_TEMPLATES, AGENT_TOOLS, APPROVAL_CHOICES, type AgentSpec, agentReadme, agentRunUrl, type AgentKitEnv,
  isAgentKitEnabled, missingInputs, normalizeSpec, pagesFiles, pagesPublicUrl, pagesSiteSlug, planPrompt, PROJECT_TITLE_PREFIX,
  readEmbeddedSpec, renderAgentApp, SCHEDULE_CHOICES, scheduleWhen, templateById, guessTemplate, VIGILIA_TITLE_PREFIX, vigiliaPrompt,
} from "./core.ts";
import { parseJsonLoose } from "../picucho/parse.ts";

export interface AgentKitMsg { role: "system" | "user" | "assistant"; content: string }
export type AgentKitLlm = (messages: AgentKitMsg[], o: { json: boolean; maxTokens: number; timeoutMs: number }) => Promise<{ content: string; label?: string }>;

export interface AgentProjectRow { id: string; title: string | null; generated_code: string | null; updated_at: string; published_url?: string | null }

/** Banco (o projeto entra pela sessão do usuário: RLS decide). */
export interface AgentKitStore {
  insertProject(row: { id: string; title: string; description: string; generated_code: string }): Promise<{ id: string } | null>;
  addFiles(projectId: string, files: Array<{ path: string; content: string }>): Promise<void>;
  markPublished(projectId: string, url: string): Promise<void>;
  listAgentProjects(): Promise<AgentProjectRow[]>;
  gitmoonState(projectId: string): Promise<{ repository_id: string | null; repository_full_name: string | null; head_sha: string | null } | null>;
}

export interface AgentKitDeps {
  env: AgentKitEnv;
  userId: string;
  llm: AgentKitLlm;
  store: AgentKitStore;
  /** gitmoon-sync com a sessão do dono (commit explícito; não depende do envio automático). */
  gitmoonSync: (projectId: string) => Promise<{ ok: boolean; status: number; body: Record<string, unknown> }>;
  fetch: typeof fetch;
  newId: () => string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /** Origem do Vertal Dev para os links do app (padrão https://vertal.dev). */
  origin?: string;
}

export interface AgentKitResult { status: number; body: Record<string, unknown> }
const ok = (body: Record<string, unknown>): AgentKitResult => ({ status: 200, body });
const bad = (error: string, status = 400, extra: Record<string, unknown> = {}): AgentKitResult => ({ status, body: { error, ...extra } });
const s = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const lang = (v: unknown) => (typeof v === "string" && /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(v) ? v : null);

export const GITMOON_OPEN = "https://gitmoon.dev/api/auth/vertal/start";
export const gitmoonRepoLink = (repositoryId: string) =>
  `${GITMOON_OPEN}?next=${encodeURIComponent(`/dashboard/repositories/${repositoryId}`)}`;

function pagesBase(env: AgentKitEnv) {
  const b = (env.VERTAL_AGENT_KIT_PAGES_URL ?? "").trim();
  return /^https:\/\/[a-z0-9.-]+(\/)?$/i.test(b) ? b.replace(/\/$/, "") : "https://vertal.app";
}

/** Publica TODOS os agentes da conta no site "agentes-<id8>" do Vertal.app Pages. */
export async function publishAgents(deps: AgentKitDeps, extra?: { spec: AgentSpec; html: string }): Promise<{ ok: boolean; url?: string; error?: string; site?: string }> {
  const key = (deps.env.VERTAL_AGENT_KIT_PAGES_KEY ?? "").trim();
  if (!/^vt_[A-Za-z0-9_-]{16,}$/.test(key)) return { ok: false, error: "pages_not_configured" };
  const base = pagesBase(deps.env);
  const site = pagesSiteSlug(deps.userId);
  const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "User-Agent": "VertalAgentKit/1.0 (+https://vertal.dev)" };
  const rows = await deps.store.listAgentProjects();
  const agents = new Map<string, { spec: AgentSpec; html: string }>();
  for (const r of rows) {
    const spec = readEmbeddedSpec(r.generated_code);
    if (spec && r.generated_code) agents.set(spec.id, { spec, html: r.generated_code });
  }
  if (extra) agents.set(extra.spec.id, extra);
  const list = [...agents.values()].sort((a, b) => a.spec.createdAt.localeCompare(b.spec.createdAt)).slice(-200);
  try {
    const c = await deps.fetch(`${base}/api/public/v1/pages/sites`, { method: "POST", headers, body: JSON.stringify({ slug: site, source: "upload", cleanUrls: true }) });
    const cj = (await c.json().catch(() => ({}))) as Record<string, unknown>;
    const siteObj = ((cj.site ?? (cj.data as Record<string, unknown> | undefined)?.site) ?? null) as Record<string, unknown> | null;
    if (!c.ok || !siteObj?.id) return { ok: false, error: `pages_site_${c.status}` };
    const p = await deps.fetch(`${base}/api/public/v1/pages/sites/${encodeURIComponent(String(siteObj.id))}/publish`, {
      method: "POST", headers, body: JSON.stringify({ files: pagesFiles(list), message: "Vertal Agent Kit" }),
    });
    if (!p.ok) return { ok: false, error: `pages_publish_${p.status}`, site };
    return { ok: true, url: pagesPublicUrl(base, site), site };
  } catch {
    return { ok: false, error: "pages_unreachable" };
  }
}

export async function handleAgentKit(body: Record<string, unknown>, deps: AgentKitDeps): Promise<AgentKitResult> {
  const op = s(body.op, 30) || "status";
  if (!isAgentKitEnabled(deps.env, deps.userId)) return { status: 404, body: { error: "agent_kit_disabled" } };
  const origin = (deps.origin ?? "https://vertal.dev").replace(/\/$/, "");
  const now = () => (deps.now ? deps.now() : new Date());

  switch (op) {
    case "status":
      return ok({
        enabled: true,
        pages: /^vt_/.test((deps.env.VERTAL_AGENT_KIT_PAGES_KEY ?? "").trim()),
        tools: AGENT_TOOLS.map(({ id, label, hint }) => ({ id, label, hint })),
        schedules: SCHEDULE_CHOICES.map(({ id, label }) => ({ id, label })),
        approvals: APPROVAL_CHOICES.map(({ id, label }) => ({ id, label })),
        templates: AGENT_TEMPLATES.map(({ id, label, goal }) => ({ id, label, goal })),
      });

    case "plan": {
      const prompt = s(body.prompt, 2000);
      if (!prompt) return bad("missing_prompt");
      const connectors = (Array.isArray(body.connectors) ? body.connectors : []).map((c) => s(c, 40)).filter(Boolean).slice(0, 60);
      const id = deps.newId();
      let raw: Record<string, unknown> | null = null;
      let model: string | null = null;
      try {
        const r = await deps.llm([
          { role: "system", content: planPrompt({ lang: lang(body.lang), connectors }) },
          { role: "user", content: prompt },
        ], { json: true, maxTokens: 900, timeoutMs: 40_000 });
        raw = parseJsonLoose(r.content) as Record<string, unknown> | null;
        model = r.label ?? null;
      } catch {
        raw = null; // sem modelo: rascunho pelo modelo pronto mais provável (o kit nunca trava)
      }
      const fallback = { template: guessTemplate(prompt), goal: prompt };
      const draft = normalizeSpec({ ...(raw ?? fallback), lang: lang(body.lang) ?? "pt-BR" }, { id, now: now().toISOString(), prompt });
      // Pedido sem "comprar/pagar" nunca ganha Agent Pay, mesmo se o modelo sugerir.
      if (!/compr|pag(ar|ue|amento)|buy|pay/i.test(prompt)) draft.tools = draft.tools.filter((t) => t !== "pay");
      return ok({ draft, missing: missingInputs(draft), model, recommended: { schedule: templateById(draft.template).schedule, approvals: "ask" } });
    }

    case "create": {
      const id = s((body.spec as Record<string, unknown> | undefined)?.id, 60);
      const spec = normalizeSpec(body.spec, { id: /^[0-9a-f-]{36}$/i.test(id) ? id : deps.newId(), now: now().toISOString() });
      if (!spec.goal) return bad("missing_goal");
      const missing = missingInputs(spec);
      if (missing.length) return bad("missing_inputs", 400, { missing });
      const pageUrl = pagesPublicUrl(pagesBase(deps.env), pagesSiteSlug(deps.userId), spec.slug);
      // 1) Projeto NOVO sempre (nunca reaproveita um projeto aberto). O id nasce aqui para o link do Vibe Code já ir no app.
      const projectId = deps.newId();
      const links = { runUrl: agentRunUrl(origin, spec), vibeUrl: `${origin}/vibe-code?project=${projectId}`, pageUrl };
      const html = renderAgentApp(spec, links);
      const proj = await deps.store.insertProject({ id: projectId, title: `${PROJECT_TITLE_PREFIX}${spec.name}`.slice(0, 120), description: spec.goal, generated_code: html });
      if (!proj?.id) return bad("project_insert_failed", 500);
      await deps.store.addFiles(proj.id, [
        { path: "agent.json", content: JSON.stringify(spec, null, 2) },
        { path: "README.md", content: agentReadme(spec, links) },
      ]).catch(() => undefined);

      // 2) GitMoon explícito. O gatilho do banco pode já estar sincronizando: espera ele terminar para não criar dois
      //    repositórios; depois chama o gitmoon-sync (o mesmo commit vira "unchanged"; arquivos novos viram um commit).
      const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
      let state = await deps.store.gitmoonState(proj.id);
      for (let i = 0; i < 8 && !state?.repository_id; i++) {
        await sleep(1500);
        state = await deps.store.gitmoonState(proj.id);
      }
      let gitmoon: Record<string, unknown> = { ok: false };
      try {
        const g = await deps.gitmoonSync(proj.id);
        const repoId = String(g.body.repositoryId ?? state?.repository_id ?? "");
        const after = await deps.store.gitmoonState(proj.id);
        const rid = repoId || after?.repository_id || "";
        gitmoon = {
          ok: g.ok && !!rid, repository: g.body.repository ?? after?.repository_full_name ?? null,
          repositoryId: rid || null, headSha: g.body.headSha ?? after?.head_sha ?? null, url: rid ? gitmoonRepoLink(rid) : null,
          error: g.ok ? null : String(g.body.error ?? `gitmoon_${g.status}`),
        };
      } catch {
        gitmoon = { ok: false, error: "gitmoon_unreachable" };
      }

      // 3) Vertal.app Pages (pasta do agente no site de agentes da conta).
      const pub = await publishAgents(deps, { spec, html });
      if (pub.ok) await deps.store.markPublished(proj.id, pageUrl).catch(() => undefined);

      const when = scheduleWhen(spec);
      return ok({
        agent: spec,
        projectId: proj.id,
        links: { ...links },
        gitmoon,
        page: pub.ok ? { ok: true, url: pageUrl, site: pub.url } : { ok: false, error: pub.error },
        vigilia: { title: `${VIGILIA_TITLE_PREFIX}${spec.name}`.slice(0, 80), when: when ?? "todo dia às 8h", manual: !when, prompt: vigiliaPrompt(spec) },
      });
    }

    case "list": {
      const rows = await deps.store.listAgentProjects();
      const agents = rows
        .map((r) => ({ spec: readEmbeddedSpec(r.generated_code), projectId: r.id, pageUrl: r.published_url ?? null, updatedAt: r.updated_at }))
        .filter((a) => a.spec);
      return ok({ agents });
    }

    case "publish": {
      const pub = await publishAgents(deps);
      return pub.ok ? ok({ url: pub.url }) : bad(pub.error ?? "pages_failed", 502);
    }

    default:
      return bad("unknown_op");
  }
}
