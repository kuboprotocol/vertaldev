// VERTAL_SKILLS_CATALOG — busca do índice e das skills no espelho do catálogo (rede), com cache por instância.
// Nunca derruba o chat: qualquer falha → null (prompt igual ao de antes). Sem Deno.* aqui (env e fetch por parâmetro).
import {
  buildCatalogSearch,
  type CatalogEntry,
  type CatalogSearch,
  indexUrl,
  internalToolOwns,
  loadSkillsCatalogConfig,
  parseCatalogIndex,
  rankCatalog,
  SKILLS_CATALOG_LIMITS,
  skillsCatalogMessage,
  skillUrl,
} from "./core.ts";

type Env = Record<string, string | undefined>;
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

let memo: { url: string; at: number; search: CatalogSearch } | null = null;
let failedAt = 0;
const bodies = new Map<string, string>();

export function resetSkillsCatalogCache(): void {
  memo = null;
  failedAt = 0;
  bodies.clear();
}

async function getText(f: Fetch, url: string, ms: number): Promise<string | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await f(url, { signal: c.signal, headers: { "User-Agent": "VertalDev/skills-catalog" } });
    return r.ok ? (await r.text()).slice(0, 3_000_000) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function loadCatalogSearch(env: Env, f: Fetch = fetch, now: () => number = Date.now): Promise<CatalogSearch | null> {
  const cfg = loadSkillsCatalogConfig(env);
  if (!cfg.enabled) return null;
  const url = indexUrl(cfg);
  if (memo && memo.url === url && now() - memo.at < SKILLS_CATALOG_LIMITS.indexTtlMs) return memo.search;
  if (failedAt && now() - failedAt < 60_000) return memo?.search ?? null; // falhou há pouco: não insiste a cada mensagem
  const txt = await getText(f, url, 6000);
  let entries: CatalogEntry[] = [];
  try { entries = txt ? parseCatalogIndex(JSON.parse(txt)) : []; } catch { entries = []; }
  if (!entries.length) {
    failedAt = now();
    return memo?.search ?? null;
  }
  memo = { url, at: now(), search: buildCatalogSearch(entries) };
  return memo.search;
}

/**
 * Mensagem de referência com até 3 skills relevantes para o pedido. Flag off, índice fora do ar, pedido vago ou nada
 * relevante → null.
 */
export async function skillsCatalogChatMessage(
  env: Env,
  lastUserText: string,
  opts: { surface: "chat" | "vibe"; available?: string[]; fetch?: Fetch; log?: (m: string) => void } = { surface: "chat" },
): Promise<{ role: "user"; content: string } | null> {
  const cfg = loadSkillsCatalogConfig(env);
  if (!cfg.enabled) return null;
  const f = opts.fetch ?? fetch;
  const search = await loadCatalogSearch(env, f);
  if (!search) return null;
  const top = rankCatalog(search, String(lastUserText ?? "").slice(0, 2000), undefined, undefined, (e) => internalToolOwns(e, opts.surface));
  if (!top.length) return null;
  const picked = await Promise.all(top.map(async ({ entry }) => {
    const url = skillUrl(cfg, entry);
    if (!url) return { entry, body: "" };
    const cached = bodies.get(url);
    if (cached !== undefined) return { entry, body: cached };
    const body = (await getText(f, url, 4000)) ?? "";
    if (body) {
      if (bodies.size > 300) bodies.delete(bodies.keys().next().value as string);
      bodies.set(url, body);
    }
    return { entry, body };
  }));
  const msg = skillsCatalogMessage(picked, { surface: opts.surface, available: opts.available });
  if (msg) opts.log?.(`[skills-catalog] ${opts.surface}: ${top.map((t) => `${t.entry.id}(${t.score})`).join(", ")}`);
  return msg;
}
