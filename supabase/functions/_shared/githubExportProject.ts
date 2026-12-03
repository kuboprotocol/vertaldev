// GitHub: send a Vertal app/project to a repository (op "export_project", Vertal Chat).
//
// Case SunKAI (29/11): "Integre a SunKAI ao GitHub" had no real tool path (the chat github tool only
// created an EMPTY repo). This module writes the project's files in ONE commit on the repo's default
// branch through the Git Data API (tree → commit → ref), with the user's own GitHub OAuth token
// (github_connections, scope "repo").
//
// PURE apart from the injected fetch (tests pass a fake). No database here: the edge function
// (github-repos) loads the files, checks ownership, the flag and the user's confirmation.
// Only reachable for users allowed by VERTAL_CHAT_AUTOCONTINUE_* (see vertalChatAutoContinue.ts).

import { githubErrorCode, type GithubOp } from "./githubOps.ts";

export interface ExportFile {
  path: string;
  content: string;
}

export const EXPORT_LIMITS = {
  maxFiles: 300,
  maxTotalChars: 8_000_000,
  maxFileChars: 2_000_000,
} as const;

type ExportOp = Extract<GithubOp, { op: "export_project" }>;
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const GH = "https://api.github.com";
const SAFE_PATH = /^(?!\/)(?!.*\.\.)(?!\.git\/)[A-Za-z0-9._\-/ ()@+]{1,300}$/;

/** Keeps only safe relative paths (last copy of each path wins), sorted, inside the limits. */
export function sanitizeExportFiles(files: ExportFile[]): ExportFile[] {
  const seen = new Map<string, string>();
  for (const f of files) {
    const path = String(f.path ?? "").trim().replace(/^\.\//, "");
    if (!SAFE_PATH.test(path) || path.endsWith("/")) continue;
    if (typeof f.content !== "string" || f.content.length > EXPORT_LIMITS.maxFileChars) continue;
    seen.set(path, f.content);
  }
  const out: ExportFile[] = [];
  let total = 0;
  for (const [path, content] of [...seen].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (out.length >= EXPORT_LIMITS.maxFiles || total + content.length > EXPORT_LIMITS.maxTotalChars) break;
    out.push({ path, content });
    total += content.length;
  }
  return out;
}

/** A single-HTML app (Dev Code "app" tool) becomes index.html + a short README. */
export function filesFromGeneratedCode(title: string, html: string): ExportFile[] {
  const name = (title ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || "Vertal app";
  return [
    { path: "index.html", content: html },
    { path: "README.md", content: `# ${name}\n\nApp criado no Vertal Dev e enviado pelo Vertal Chat.\n\nAbra \`index.html\` no navegador para rodar.\n` },
  ];
}

/** App name from a project title like 'Build "SunkAI" — a premium AI video…' → "SunkAI". */
export function projectDisplayTitle(rawTitle: string): string {
  const raw = String(rawTitle ?? "");
  return (/"([^"\n]{2,80})"/.exec(raw)?.[1] ?? raw.replace(/^Build\s+/i, "")).trim().slice(0, 120);
}

export async function exportProjectToGithub(input: {
  op: ExportOp;
  token: string;
  files: ExportFile[];
  title?: string;
  fetchImpl?: Fetch;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  const f: Fetch = input.fetchImpl ?? ((u, i) => fetch(u, i));
  const headers = {
    Authorization: `Bearer ${input.token}`,
    Accept: "application/vnd.github+json",
    "User-Agent": "KuboVibe",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
  const gh = async (method: string, path: string, body?: unknown) => {
    const res = await f(`${GH}${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json().catch(() => ({}));
    return { res, data: data as Record<string, any> };
  };
  const fail = (status: number, data: Record<string, any>) => ({
    status: status === 401 ? 401 : 400,
    body: { ok: false, code: githubErrorCode(status), detail: String(data?.message ?? "").slice(0, 200) },
  });
  const enc = (repo: string) => repo.split("/").map(encodeURIComponent).join("/");

  const files = sanitizeExportFiles(input.files);
  if (!files.length) return { status: 400, body: { ok: false, code: "project_empty" } };

  // 1. Target repo: the one named, or "<login>/<name>" (created if missing; private by default).
  let repoFull = input.op.repo ?? "";
  let created = false;
  let repoData: Record<string, any>;
  if (!repoFull) {
    const me = await gh("GET", "/user");
    if (!me.res.ok) return fail(me.res.status, me.data);
    repoFull = `${me.data.login}/${input.op.name}`;
    const got = await gh("GET", `/repos/${enc(repoFull)}`);
    if (got.res.ok) repoData = got.data;
    else if (got.res.status === 404) {
      const mk = await gh("POST", "/user/repos", {
        name: input.op.name,
        description: input.op.description ?? (input.title ? `${input.title.slice(0, 200)} — feito no Vertal Dev` : undefined),
        private: input.op.private,
        auto_init: true,
      });
      if (!mk.res.ok) return fail(mk.res.status, mk.data);
      repoData = mk.data;
      created = true;
    } else return fail(got.res.status, got.data);
  } else {
    const got = await gh("GET", `/repos/${enc(repoFull)}`);
    if (!got.res.ok) return fail(got.res.status, got.data);
    repoData = got.data;
  }
  const branch = String(repoData.default_branch || "main");

  // 2. Current head (a repo created with auto_init has one commit; an empty repo has none).
  let parentSha: string | null = null;
  let baseTree: string | null = null;
  const ref = await gh("GET", `/repos/${enc(repoFull)}/git/ref/heads/${encodeURIComponent(branch)}`);
  if (ref.res.ok) {
    parentSha = String(ref.data?.object?.sha ?? "") || null;
    if (parentSha) {
      const commit = await gh("GET", `/repos/${enc(repoFull)}/git/commits/${parentSha}`);
      if (!commit.res.ok) return fail(commit.res.status, commit.data);
      baseTree = String(commit.data?.tree?.sha ?? "") || null;
    }
  } else if (ref.res.status !== 404 && ref.res.status !== 409) return fail(ref.res.status, ref.data);

  if (!parentSha) {
    // Empty repo: the Git Data API refuses trees until there is a first commit. Seed it via contents.
    const first = files[0];
    const seed = await gh("PUT", `/repos/${enc(repoFull)}/contents/${first.path.split("/").map(encodeURIComponent).join("/")}`, {
      message: "Vertal: primeiro arquivo do app",
      content: base64Utf8(first.content),
      branch,
    });
    if (!seed.res.ok) return fail(seed.res.status, seed.data);
    parentSha = String(seed.data?.commit?.sha ?? "");
    baseTree = String(seed.data?.commit?.tree?.sha ?? "") || null;
    if (!parentSha) return { status: 400, body: { ok: false, code: "github_error" } };
  }

  // 3. One tree with every file (text content inline), one commit, move the branch (no force).
  const tree = await gh("POST", `/repos/${enc(repoFull)}/git/trees`, {
    ...(baseTree ? { base_tree: baseTree } : {}),
    tree: files.map((file) => ({ path: file.path, mode: "100644", type: "blob", content: file.content })),
  });
  if (!tree.res.ok) return fail(tree.res.status, tree.data);
  const commit = await gh("POST", `/repos/${enc(repoFull)}/git/commits`, {
    message: `Vertal: envia ${input.title ? `"${input.title.slice(0, 60)}"` : "o app"} (${files.length} arquivo(s))`,
    tree: tree.data.sha,
    parents: [parentSha],
  });
  if (!commit.res.ok) return fail(commit.res.status, commit.data);
  const move = await gh("PATCH", `/repos/${enc(repoFull)}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.data.sha, force: false });
  if (!move.res.ok) return fail(move.res.status, move.data);

  return {
    status: 200,
    body: {
      ok: true,
      full_name: repoFull,
      html_url: String(repoData.html_url ?? `https://github.com/${repoFull}`),
      private: !!repoData.private,
      created,
      branch,
      files: files.length,
      commit_sha: commit.data.sha,
    },
  };
}

/** Base64 of UTF-8 text (btoa alone breaks on accents/emoji). */
export function base64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
