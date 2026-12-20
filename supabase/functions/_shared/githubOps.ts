// Vibe Code + GitHub (Vertal Navigator, fase 3): operações que o agente pode pedir
// pela API do GitHub usando a conexão OAuth que já existe (github_connections,
// escopo "repo", token cifrado). Executadas na edge function `github-repos`
// (POST {op, ...}) — o navegador só entra como fallback.
//
// Puro (sem Deno/DOM): validado aqui, usado pela edge function, pelo contrato do
// chat e pelo comando /github do Vibe Code. Ações de escrita SEMPRE pedem
// confirmação do usuário no chat antes de chegar na função.

export const GITHUB_OPS = ["list_repos", "create_repo", "create_issue", "create_branch", "create_pr", "export_project", "mirror_to_gitmoon", "gitmoon_import_status", "gitmoon_create_repo", "gitmoon_list_repos"] as const;
export type GithubOpName = (typeof GITHUB_OPS)[number];

export const GITHUB_WRITE_OPS: ReadonlySet<GithubOpName> = new Set(["create_repo", "create_issue", "create_branch", "create_pr", "export_project", "mirror_to_gitmoon", "gitmoon_create_repo"]);

/** Ops só do GitMoon (não precisam do GitHub conectado; github-repos trata antes da conexão do GitHub). */
export const GITMOON_ONLY_OPS: ReadonlySet<GithubOpName> = new Set(["gitmoon_create_repo", "gitmoon_list_repos"]);
export const isGitmoonOnlyOp = (op: unknown): boolean => typeof op === "string" && GITMOON_ONLY_OPS.has(op as GithubOpName);

export type GithubOp =
  | { op: "list_repos"; max: number }
  | { op: "create_repo"; name: string; description?: string; private: boolean }
  | { op: "create_issue"; repo: string; title: string; body?: string }
  | { op: "create_branch"; repo: string; branch: string; from?: string }
  | { op: "create_pr"; repo: string; title: string; head: string; base?: string; body?: string; draft: boolean }
  // Vertal Chat auto-continue (flag VERTAL_CHAT_AUTOCONTINUE_*): app/projeto do Vertal → repositório (github-repos).
  // Sem "repo": cria (privado) o repositório "name" na conta conectada, ou usa o que já existe com esse nome.
  | { op: "export_project"; projectId: string; name?: string; repo?: string; private: boolean; description?: string }
  // Vertal Chat → GitMoon (fix 2026-12-07; gate vertal_ecosystem_config 'gitmoon_connector'): importa um repositório
  // do GitHub na conta GitMoon da pessoa (privado) e, com mirror, o GitMoon segue o GitHub. O GitHub não muda.
  | { op: "mirror_to_gitmoon"; repo: string; mirror: boolean }
  | { op: "gitmoon_import_status"; importId?: string; repo?: string }
  // Vertal Chat → GitMoon (fix 2026-12-20): repositório novo na conta GitMoon da própria pessoa (Service API,
  // tenant vd_<user_id>). Privado por padrão; público só se pedirem. README inicial por padrão.
  | { op: "gitmoon_create_repo"; name: string; description?: string; private: boolean; readme: boolean }
  | { op: "gitmoon_list_repos"; max: number };

export const GITHUB_LIMITS = { maxTitle: 256, maxBody: 20_000, maxDescription: 350, maxList: 50 } as const;

const REPO_NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** "dono/repo" válido (sem URL, sem barra extra). Aceita também a URL https://github.com/dono/repo. */
export function normalizeRepo(raw: unknown): string | null {
  let s = String(raw ?? "").trim();
  const m = /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?(?:[#?].*)?$/i.exec(s);
  if (m) s = `${m[1]}/${m[2]}`;
  const parts = s.split("/");
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  if (!OWNER_RE.test(owner) || !REPO_NAME_RE.test(name) || name === "." || name === "..") return null;
  return `${owner}/${name}`;
}

/** Nome de branch válido para o git (subconjunto seguro de git check-ref-format). */
export function isValidBranch(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const b = raw.trim();
  if (!b || b.length > 200 || b !== raw) return false;
  if (b.startsWith("-") || b.startsWith("/") || b.endsWith("/") || b.endsWith(".") || b.endsWith(".lock")) return false;
  if (b.includes("..") || b.includes("//") || b.includes("@{") || b === "@") return false;
  return /^[A-Za-z0-9._/-]+$/.test(b);
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Valida um pedido. null = não executa. */
export function parseGithubOp(raw: unknown): GithubOp | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  switch (a.op) {
    case "list_repos": {
      const n = Number(a.max ?? 20);
      return { op: "list_repos", max: Number.isFinite(n) ? Math.max(1, Math.min(Math.round(n), GITHUB_LIMITS.maxList)) : 20 };
    }
    case "create_repo": {
      const name = text(a.name, 100);
      if (!REPO_NAME_RE.test(name) || name === "." || name === "..") return null;
      const description = text(a.description, GITHUB_LIMITS.maxDescription);
      // Privado por padrão: público só se pedirem explicitamente.
      const isPrivate = a.private === false || a.visibility === "public" ? false : true;
      return { op: "create_repo", name, private: isPrivate, ...(description ? { description } : {}) };
    }
    case "create_issue": {
      const repo = normalizeRepo(a.repo);
      const title = text(a.title, GITHUB_LIMITS.maxTitle);
      if (!repo || title.length < 2) return null;
      const body = text(a.body, GITHUB_LIMITS.maxBody);
      return { op: "create_issue", repo, title, ...(body ? { body } : {}) };
    }
    case "create_branch": {
      const repo = normalizeRepo(a.repo);
      if (!repo || !isValidBranch(a.branch)) return null;
      if (a.from !== undefined && a.from !== null && a.from !== "" && !isValidBranch(a.from)) return null;
      return { op: "create_branch", repo, branch: a.branch as string, ...(isValidBranch(a.from) ? { from: a.from } : {}) };
    }
    case "create_pr": {
      const repo = normalizeRepo(a.repo);
      const title = text(a.title, GITHUB_LIMITS.maxTitle);
      if (!repo || title.length < 2 || !isValidBranch(a.head)) return null;
      if (a.base !== undefined && a.base !== null && a.base !== "" && !isValidBranch(a.base)) return null;
      const body = text(a.body, GITHUB_LIMITS.maxBody);
      // Rascunho por padrão (como no fluxo de PR da Vertal).
      const draft = a.draft === false ? false : true;
      return {
        op: "create_pr", repo, title, head: a.head as string, draft,
        ...(isValidBranch(a.base) ? { base: a.base } : {}), ...(body ? { body } : {}),
      };
    }
    case "export_project": {
      const rawId = String(a.projectId ?? a.project_id ?? "").trim().toLowerCase();
      if (!PROJECT_ID_RE.test(rawId)) return null;
      const hasRepo = a.repo !== undefined && a.repo !== null && a.repo !== "";
      const repo = hasRepo ? normalizeRepo(a.repo) : null;
      if (hasRepo && !repo) return null;
      const name = text(a.name, 100);
      if (!repo && (!REPO_NAME_RE.test(name) || name === "." || name === "..")) return null;
      const description = text(a.description, GITHUB_LIMITS.maxDescription);
      // Privado por padrão: público só se pedirem explicitamente.
      const isPrivate = a.private === false || a.visibility === "public" ? false : true;
      return {
        op: "export_project", projectId: rawId, private: isPrivate,
        ...(repo ? { repo } : { name }), ...(description ? { description } : {}),
      };
    }
    case "mirror_to_gitmoon": {
      const repo = normalizeRepo(a.repo);
      if (!repo) return null;
      return { op: "mirror_to_gitmoon", repo, mirror: a.mirror === false ? false : true };
    }
    case "gitmoon_import_status": {
      // Pelo id do import OU pelo repositório do GitHub (o modelo às vezes erra o id: live 2026-12-07).
      const id = String(a.importId ?? a.import_id ?? "").trim().toLowerCase();
      const repo = a.repo ? normalizeRepo(a.repo) : null;
      const okId = PROJECT_ID_RE.test(id);
      if (!okId && !repo) return null;
      return { op: "gitmoon_import_status", ...(okId ? { importId: id } : {}), ...(repo ? { repo } : {}) };
    }
    case "gitmoon_create_repo": {
      // Aceita "dono/nome" ou URL do GitMoon: fica só o nome (o dono é sempre a própria pessoa).
      let name = text(a.name ?? a.repo, 140);
      name = name.replace(/^https?:\/\/(?:www\.)?gitmoon\.dev\/\S*?([^/\s]+)\/?$/i, "$1").split("/").pop() ?? "";
      name = name.replace(/\.git$/i, "");
      if (!REPO_NAME_RE.test(name) || name === "." || name === "..") return null;
      const description = text(a.description, GITHUB_LIMITS.maxDescription);
      const isPrivate = a.private === false || String(a.visibility ?? "").toLowerCase() === "public" || a.public === true ? false : true;
      return { op: "gitmoon_create_repo", name, private: isPrivate, readme: a.readme === false ? false : true, ...(description ? { description } : {}) };
    }
    case "gitmoon_list_repos": {
      const n = Number(a.max ?? 20);
      return { op: "gitmoon_list_repos", max: Number.isFinite(n) ? Math.max(1, Math.min(Math.round(n), GITHUB_LIMITS.maxList)) : 20 };
    }
    default:
      return null;
  }
}

const PROJECT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isGithubWrite = (op: GithubOp): boolean => GITHUB_WRITE_OPS.has(op.op);

/** Texto do cartão de confirmação (o que vai acontecer no GitHub). */
export function describeGithubOp(op: GithubOp): string {
  switch (op.op) {
    case "list_repos": return "Listar seus repositórios";
    case "create_repo": return `Criar o repositório ${op.private ? "privado" : "PÚBLICO"} "${op.name}"${op.description ? ` — ${op.description}` : ""}`;
    case "create_issue": return `Abrir a issue "${op.title}" em ${op.repo}`;
    case "create_branch": return `Criar a branch "${op.branch}" em ${op.repo} a partir de ${op.from ?? "a branch padrão"}`;
    case "create_pr": return `Abrir PR${op.draft ? " em rascunho" : ""} "${op.title}" em ${op.repo}: ${op.head} → ${op.base ?? "branch padrão"}`;
    case "export_project": return op.repo
      ? `Enviar os arquivos do app (projeto ${op.projectId.slice(0, 8)}) para ${op.repo} num commit novo`
      : `Criar o repositório ${op.private ? "privado" : "PÚBLICO"} "${op.name}" (ou usar o que já existe com esse nome) e enviar os arquivos do app (projeto ${op.projectId.slice(0, 8)})`;
    case "mirror_to_gitmoon": return `Copiar ${op.repo} do GitHub para o seu GitMoon (repositório privado, todas as branches e tags)${op.mirror ? " e manter espelhado: o GitMoon puxa as mudanças do GitHub a cada hora" : ""}. O GitHub não muda.`;
    case "gitmoon_import_status": return "Ver o andamento da cópia para o GitMoon";
    case "gitmoon_create_repo": return `Criar no seu GitMoon o repositório ${op.private ? "privado" : "PÚBLICO"} "${op.name}"${op.description ? ` — ${op.description}` : ""}${op.readme ? " (com README inicial)" : ""}`;
    case "gitmoon_list_repos": return "Listar seus repositórios no GitMoon";
  }
}

/** Mensagens das respostas da edge function (pt-BR). */
export const GITHUB_ERROR_MESSAGES: Record<string, string> = {
  not_connected: "O GitHub não está conectado. Conecte em Conectores → GitHub.",
  bad_request: "Pedido inválido para o GitHub.",
  rate_limited: "Muitos pedidos ao GitHub em pouco tempo. Aguarde um minuto.",
  forbidden: "O GitHub recusou: a conexão não tem permissão nesse repositório (ou a organização bloqueia apps OAuth).",
  not_found: "Repositório ou branch não encontrado no GitHub.",
  conflict: "Já existe (repositório, branch ou PR) ou não há diferença entre as branches.",
  github_error: "O GitHub não respondeu como esperado.",
  project_not_found: "Não encontrei esse app/projeto na sua conta Vertal.",
  project_empty: "Esse projeto ainda não tem arquivos para enviar.",
  not_enabled: "Enviar um projeto para o GitHub ainda não está liberado para a sua conta.",
  gitmoon_not_enabled: "Espelhar repositórios no GitMoon ainda não está liberado para a sua conta.",
  gitmoon_unavailable: "O GitMoon não respondeu agora. Nada foi copiado; tente de novo em alguns minutos.",
  gitmoon_not_allowed: "O GitMoon recusou o pedido de importação do Vertal Dev.",
  gitmoon_rate_limited: "Limite do GitMoon: no máximo 5 importações por hora. Tente de novo mais tarde.",
  gitmoon_remote_error: "O GitMoon não conseguiu ler esse repositório no GitHub (acesso negado ou repositório vazio).",
  gitmoon_import_failed: "A importação no GitMoon falhou.",
  gitmoon_import_not_found: "Não encontrei essa importação no GitMoon.",
  gitmoon_error: "O GitMoon não respondeu como esperado. Nada foi confirmado.",
  gitmoon_tenant_not_found: "Sua conta GitMoon ainda não está ligada ao Vertal Dev. Entre uma vez em gitmoon.dev com \"Entrar com Vertal\".",
};

/** Classifica a resposta HTTP do GitHub. */
export function githubErrorCode(status: number): string {
  if (status === 401) return "not_connected";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409 || status === 422) return "conflict";
  if (status === 429) return "rate_limited";
  return "github_error";
}

/** Comando "/github …" do Vibe Code → operação. Formatos:
 *   /github repos
 *   /github repo <nome> [publico]
 *   /github issue <dono/repo> <título> [| corpo]
 *   /github branch <dono/repo> <branch> [de <base>]
 *   /github pr <dono/repo> <head> [-> <base>] <título> [| corpo]
 */
export function parseGithubCommand(input: string): GithubOp | null {
  const m = /^\/github\s+(\S+)(?:\s+([\s\S]*))?$/i.exec(input.trim());
  if (!m) return null;
  const sub = m[1].toLowerCase();
  const rest = (m[2] ?? "").trim();
  const [main, ...bodyParts] = rest.split("|");
  const body = bodyParts.join("|").trim() || undefined;
  const words = main.trim().split(/\s+/).filter(Boolean);
  switch (sub) {
    case "repos":
    case "repositorios":
    case "repositórios":
    case "list":
    case "ls":
      return parseGithubOp({ op: "list_repos" });
    case "repo": {
      const [name, vis] = words;
      return parseGithubOp({ op: "create_repo", name, private: !/^p[uú]blic[oa]?$/i.test(vis ?? "") });
    }
    case "issue": {
      const [repo, ...title] = words;
      return parseGithubOp({ op: "create_issue", repo, title: title.join(" "), body });
    }
    case "branch": {
      const [repo, branch, de, from] = words;
      return parseGithubOp({ op: "create_branch", repo, branch, ...(/^(de|from)$/i.test(de ?? "") ? { from } : {}) });
    }
    case "pr": {
      const [repo, head, ...restWords] = words;
      let base: string | undefined;
      let titleWords = restWords;
      if (restWords[0] === "->" && restWords[1]) {
        base = restWords[1];
        titleWords = restWords.slice(2);
      }
      return parseGithubOp({ op: "create_pr", repo, head, base, title: titleWords.join(" "), body });
    }
    default:
      // Fase 4: linguagem natural ("/github liste meus repositórios", "/github quais são meus repos?").
      if (GITHUB_LIST_VERBS.test(`${sub} ${rest}`) && /\brepo(s|sit[oó]rios?)?\b/i.test(`${sub} ${rest}`)) return parseGithubOp({ op: "list_repos" });
      return null;
  }
}

const GITHUB_LIST_VERBS = /\b(list[ae]?|listar|lista|mostr[ae]r?|mostre|ver|veja|quais|meus|todos)\b/i;

/** Ajuda do comando /github (mostrada no chat quando o comando não é reconhecido). */
export const GITHUB_COMMAND_HELP =
  "Comandos do GitHub: /github repos (lista seus repositórios) · /github repo <nome> [publico] · /github issue <dono/repo> <título> [| corpo] · /github branch <dono/repo> <branch> [de <base>] · /github pr <dono/repo> <head> [-> <base>] <título> [| corpo]. Também entendo \"/github liste meus repositórios\".";

/** A conversa recente fala de GitHub/repositório/issue/PR? (liga a ferramenta github no prompt) */
const GITHUB_HINTS = /\b(github|gitmoon|gitmoom|espelh\w*|mirror|reposit[oó]rio|repo|issue|pull request|pr|branch|commit)\b/i;
export function wantsGithub(recent: Array<string | { content?: unknown; summary?: unknown; tool?: unknown }>, lookback = 8): boolean {
  return recent.slice(-lookback).some((m) => {
    if (typeof m === "string") return GITHUB_HINTS.test(m);
    if (m && typeof m === "object") {
      if (m.tool === "github") return true;
      return GITHUB_HINTS.test(String(m.content ?? "")) || GITHUB_HINTS.test(String(m.summary ?? ""));
    }
    return false;
  });
}
