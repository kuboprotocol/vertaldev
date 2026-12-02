// Vertal Chat: leitura dos projetos do usuário para o recall (ver chatProjectRecall.ts).
// Só leitura, mais uma memória curta (insere ou atualiza; nunca apaga). Falhas nunca derrubam o chat.

import {
  buildProjectRecallBlock,
  detectRecallIntent,
  nameScore,
  NAME_MATCH_MIN,
  pickProject,
  projectMemoryText,
  PROJECT_RECALL_LIMITS,
  shortAppName,
  type ProjectRow,
  type RecallDetails,
} from "./chatProjectRecall.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;

export interface ProjectRecallResult {
  block: string;
  projectId: string | null;
  reason: string;
}

const gitmoonApi = () =>
  (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get("GITMOON_API_URL") ??
    "https://gitmoon.dev/api/service/v1";

type Commit = { sha: string; message: string; committedAt: string };

/** Commits do repo no GitMoon (GET /repositories/{id}); best effort, com prazo curto. */
async function gitmoonCommits(admin: Admin, repoId: string, fetchImpl: typeof fetch): Promise<Commit[]> {
  try {
    const { data } = await admin.rpc("get_gitmoon_sync_config");
    const key = (Array.isArray(data) ? data[0] : data)?.service_key;
    if (!key) return [];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PROJECT_RECALL_LIMITS.gitmoonTimeoutMs);
    try {
      const r = await fetchImpl(`${gitmoonApi()}/repositories/${encodeURIComponent(repoId)}`, {
        headers: { Authorization: `Bearer ${key}` },
        signal: ctrl.signal,
      });
      if (!r.ok) return [];
      const j = await r.json().catch(() => ({}));
      const list = Array.isArray(j?.commits) ? j.commits : Array.isArray(j?.repository?.commits) ? j.repository.commits : [];
      return (list as Array<Record<string, unknown>>)
        .filter((c) => typeof c?.sha === "string")
        .map((c) => ({ sha: String(c.sha), message: String(c.message ?? ""), committedAt: String(c.committedAt ?? c.created_at ?? "") }))
        .sort((a, b) => b.committedAt.localeCompare(a.committedAt))
        .slice(0, PROJECT_RECALL_LIMITS.commits);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return [];
  }
}

/** Monta o bloco do recall para esta rodada. null = nada a acrescentar (o prompt fica igual). */
export async function loadProjectRecall(input: {
  admin: Admin;
  userId: string;
  userTexts: string[];
  conversationId?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<ProjectRecallResult | null> {
  const { admin, userId } = input;
  const last = input.userTexts[input.userTexts.length - 1] ?? "";
  // "continue"/"sim" curtinho: o nome pode estar no pedido anterior.
  const short = last.trim().length < 25;
  const nameText = short ? input.userTexts.slice(-2).join("\n") : last;
  const intent = detectRecallIntent(nameText);

  const [pr, gs] = await Promise.all([
    admin.from("projects").select("id,title,created_at,updated_at,is_published,published_url")
      .eq("user_id", userId).order("updated_at", { ascending: false }).limit(PROJECT_RECALL_LIMITS.maxProjects),
    admin.from("gitmoon_sync").select("project_id,repository_slug,repository_id,head_sha,last_synced_at").eq("user_id", userId),
  ]);
  if (pr.error) {
    console.warn("[projectRecall] projects:", pr.error.message);
    return null;
  }
  type Sync = { repository_slug: string | null; repository_id: string | null; head_sha: string | null; last_synced_at: string | null };
  const sync = new Map<string, Sync>();
  for (const r of (gs.data ?? []) as Array<Sync & { project_id: string }>) sync.set(String(r.project_id), r);
  const projects: ProjectRow[] = ((pr.data ?? []) as ProjectRow[]).map((p) => {
    const slug = sync.get(p.id)?.repository_slug ?? null;
    return { ...p, repository_slug: slug, app_name: slug ? slug.replace(/-[0-9a-f]{8}$/i, "").replace(/-/g, " ") : null };
  });

  const named = projects.some((p) => nameScore(nameText, p) >= NAME_MATCH_MIN);
  // "recuperar o SunkAI": verbo + nome de projeto existente já é pedido de recall.
  if (!intent.wantsRecall && intent.verb && named) intent.wantsRecall = true;
  if (!intent.wantsRecall && !named) return null;

  const pick = pickProject(nameText, projects, intent);
  const details: RecallDetails = {};
  if (pick.primary) {
    const p = pick.primary;
    const s = sync.get(p.id);
    const [code, vibe] = await Promise.all([
      admin.from("projects").select("generated_code").eq("id", p.id).eq("user_id", userId).maybeSingle(),
      admin.from("vibe_conversations").select("id,summary,updated_at").eq("user_id", userId).eq("project_id", p.id)
        .order("updated_at", { ascending: false }).limit(3),
    ]);
    details.html = code.data?.generated_code ?? null;
    const name = shortAppName(details.html, p.title, s?.repository_slug ?? null);
    const vibes = (vibe.data ?? []) as Array<{ id: string; summary?: string | null }>;
    details.vibeSummary = vibes.map((v) => v.summary).find((x) => !!x) ?? null;

    const needle = `%${name.replace(/[%_,()]/g, "").slice(0, 40)}%`;
    const [vm, convs, mem, commits] = await Promise.all([
      vibes.length
        ? admin.from("vibe_messages").select("content,created_at").in("conversation_id", vibes.map((v) => v.id)).eq("role", "user")
          .order("created_at", { ascending: false }).limit(4)
        : Promise.resolve({ data: [] }),
      admin.from("creative_conversations").select("id").eq("user_id", userId).order("updated_at", { ascending: false }).limit(200),
      admin.from("vertal_chat_memories").select("content").eq("user_id", userId).or(`content.ilike.${needle},content.ilike.%${p.id}%`).limit(4),
      s?.repository_id ? gitmoonCommits(admin, s.repository_id, input.fetchImpl ?? fetch) : Promise.resolve([] as Commit[]),
    ]);
    const history: NonNullable<RecallDetails["history"]> = [];
    for (const m of (vm.data ?? []) as Array<{ content: string; created_at: string }>) history.push({ at: m.created_at, text: m.content, where: "vibe" });
    const convIds = ((convs.data ?? []) as Array<{ id: string }>).map((c) => c.id).filter((id) => id !== input.conversationId);
    if (convIds.length && name.length >= 3) {
      const cm = await admin.from("creative_messages").select("content,created_at").in("conversation_id", convIds.slice(0, 150))
        .eq("role", "user").ilike("content", needle).order("created_at", { ascending: false }).limit(4);
      for (const m of (cm.data ?? []) as Array<{ content: string; created_at: string }>) history.push({ at: m.created_at, text: m.content, where: "chat" });
    }
    history.sort((a, b) => a.at.localeCompare(b.at));
    details.history = history;
    details.memories = ((mem.data ?? []) as Array<{ content: string }>).map((m) => m.content);
    details.gitmoon = s ? { slug: s.repository_slug, headSha: s.head_sha, lastSyncedAt: s.last_synced_at, commits } : null;

    // Memória curta para a próxima conversa (insere ou atualiza; nunca apaga).
    try {
      const text = projectMemoryText(p, name, s?.repository_slug);
      const { data: existing } = await admin.from("vertal_chat_memories").select("id").eq("user_id", userId).ilike("content", `%${p.id}%`).limit(1);
      const now = new Date().toISOString();
      if (existing?.length) {
        await admin.from("vertal_chat_memories").update({ content: text, updated_at: now, last_used_at: now }).eq("id", existing[0].id).eq("user_id", userId);
      } else {
        await admin.from("vertal_chat_memories").insert({ user_id: userId, kind: "project", content: text, importance: 4 });
      }
    } catch (e) {
      console.warn("[projectRecall] memória:", e instanceof Error ? e.message : e);
    }
  }
  const block = buildProjectRecallBlock({ pick, intent, projects, details });
  return { block, projectId: pick.primary?.id ?? null, reason: pick.reason };
}
