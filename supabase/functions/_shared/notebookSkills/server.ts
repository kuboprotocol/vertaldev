// Vertal Chat ↔ Vertal Notebook · Skills (NOTEBOOK_SKILLS) — servidor. Sem Deno.* aqui: env, banco e limite de
// requisições chegam por parâmetro, então tudo é testado no Vitest (src/test/notebook-skills.test.ts).
//
// Tabela public.vertal_notebook_skills (migration 20261216224822): só o servidor (service_role) lê e escreve.
// Nenhuma linha guarda o id do usuário, o e-mail ou o documento original: só o esqueleto anônimo da skill e um
// HMAC de quem contribuiu (contributor), para a pessoa poder apagar as próprias skills compartilhadas.
//
// Quem chama:
//   creative-router  tool "notebook_skills" (ops: status | share | forget_mine)
//   creative-router  mensagem de DADOS no Vertal Chat (notebookSkillsChatMessage), nunca no prompt de sistema
// Fora da allowlist (VERTAL_NOTEBOOK_SKILLS_*): a rota responde 404 e o chat não lê nada.
import {
  buildSkill,
  loadNotebookSkillsConfig,
  normalizeWords,
  NOTEBOOK_SKILLS_LIMITS,
  notebookSkillsAllowed,
  parseContextSkills,
  rankSkills,
  sharedSkillFrom,
  skillsDataMessage,
  type SkillContextItem,
} from "./core.ts";

type Env = Record<string, string | undefined>;

export const NOTEBOOK_SKILLS_TABLE = "vertal_notebook_skills";

/** O pedaço do cliente Supabase (service role) que usamos. */
// deno-lint-ignore no-explicit-any
export type SkillsAdmin = any;

export interface NotebookSkillsEdgeDeps {
  env: Env;
  admin: SkillsAdmin;
  rateLimit: (userId: string, bucket: string, o: { max: number; windowSeconds: number; userEmail?: string | null }) => Promise<{ ok: boolean; error?: string }>;
  json: (status: number, body: unknown) => Response;
  warn?: (m: string) => void;
}

const OPS = ["status", "share", "forget_mine"] as const;

/** HMAC-SHA256(pepper, userId) em hex. Sem pepper: null (a skill entra sem marca de quem contribuiu). */
export async function contributorHash(pepper: string, userId: string): Promise<string | null> {
  if (!pepper || !userId) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`vertal-notebook-skills:${userId}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function notebookSkillsEdge(user: { id: string; email?: string | null }, raw: unknown, deps: NotebookSkillsEdgeDeps): Promise<Response> {
  const cfg = loadNotebookSkillsConfig(deps.env);
  if (!notebookSkillsAllowed(cfg, user?.id)) return deps.json(404, { error: "not_found" });
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const op = String(input.op ?? "");
  if (!(OPS as readonly string[]).includes(op)) return deps.json(400, { error: "invalid_input" });
  const limit = await deps.rateLimit(user.id, "notebook_skills", { max: 20, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return deps.json(429, { error: limit.error ?? "rate_limited" });

  try {
    if (op === "status") return deps.json(200, { ok: true, enabled: true, review: cfg.review });

    const contributor = await contributorHash(cfg.pepper, user.id);

    if (op === "forget_mine") {
      if (!contributor) return deps.json(200, { ok: true, removed: 0 });
      const { data, error } = await deps.admin.from(NOTEBOOK_SKILLS_TABLE).delete().eq("contributor", contributor).select("id");
      if (error) throw error;
      return deps.json(200, { ok: true, removed: Array.isArray(data) ? data.length : 0 });
    }

    // share: o navegador manda o documento; a skill é montada e limpa AQUI de novo (o navegador não é confiável).
    const items = Array.isArray(input.skills) ? input.skills.slice(0, NOTEBOOK_SKILLS_LIMITS.perShare) : [];
    let shared = 0;
    let skipped = 0;
    for (const it of items) {
      const r = it && typeof it === "object" ? it as Record<string, unknown> : {};
      const skill = await buildSkill({ title: String(r.title ?? "").slice(0, 300), content: String(r.content ?? r.body ?? "").slice(0, 40_000), kind: String(r.kind ?? "") });
      const pub = skill ? await sharedSkillFrom(skill) : null;
      if (!pub) {
        skipped++;
        continue;
      }
      const { error } = await deps.admin.from(NOTEBOOK_SKILLS_TABLE).upsert({
        hash: pub.hash,
        title: pub.title,
        summary: pub.summary,
        body: pub.body,
        tags: pub.tags,
        kind: pub.kind,
        status: cfg.review ? "pending" : "approved",
        contributor,
      }, { onConflict: "hash", ignoreDuplicates: true });
      if (error) {
        deps.warn?.(`[notebook-skills] share falhou: ${String(error.message ?? error).slice(0, 160)}`);
        skipped++;
        continue;
      }
      shared++;
    }
    return deps.json(200, { ok: true, shared, skipped, review: cfg.review });
  } catch (e) {
    deps.warn?.(`[notebook-skills] ${op} falhou: ${String((e as Error)?.message ?? e).slice(0, 160)}`);
    return deps.json(500, { error: "notebook_skills_failed" });
  }
}

/** Busca as skills compartilhadas (aprovadas) que combinam com o pedido. Falha = lista vazia. */
export async function findSharedSkills(admin: SkillsAdmin, query: string, max: number = NOTEBOOK_SKILLS_LIMITS.injectShared): Promise<SkillContextItem[]> {
  const words = [...new Set(normalizeWords(query))].slice(0, 8);
  if (!words.length) return [];
  try {
    const { data, error } = await admin
      .from(NOTEBOOK_SKILLS_TABLE)
      .select("title,summary,body,tags,kind")
      .eq("status", "approved")
      .textSearch("search", words.join(" or "), { type: "websearch", config: "simple" })
      .limit(20);
    if (error || !Array.isArray(data)) return [];
    return rankSkills(parseContextSkills(data), query, max);
  } catch {
    return [];
  }
}

/**
 * Vertal Chat: mensagem de DADOS com as skills do próprio usuário (vindas do Notebook dele, pelo navegador) e as da
 * comunidade. Fora da allowlist ou sem nada relacionado ao pedido → null, sem ler o banco.
 */
export async function notebookSkillsChatMessage(
  admin: SkillsAdmin,
  env: Env,
  userId: string | null | undefined,
  lastUserText: string,
  personalRaw: unknown,
): Promise<{ role: "user"; content: string } | null> {
  if (!notebookSkillsAllowed(loadNotebookSkillsConfig(env), userId)) return null;
  const query = String(lastUserText ?? "").slice(0, 2000);
  const personal = rankSkills(parseContextSkills(personalRaw), query, NOTEBOOK_SKILLS_LIMITS.injectPersonal);
  const shared = await findSharedSkills(admin, query);
  const seen = new Set(personal.map((s) => s.title.toLowerCase()));
  return skillsDataMessage(personal, shared.filter((s) => !seen.has(s.title.toLowerCase())));
}
