import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { decryptSecret } from '../_shared/connectorCrypto.ts'
import { githubErrorCode, isGithubWrite, isGitmoonOnlyOp, parseGithubOp, type GithubOp } from '../_shared/githubOps.ts'
// Vertal Chat → GitMoon: criar/listar repositórios no GitMoon da própria pessoa (fix 2026-12-20; gate 'gitmoon_connector').
import { gitmoonCreateRepo, gitmoonListRepos } from '../_shared/gitmoonRepos.ts'
import { exportProjectToGithub, filesFromGeneratedCode, projectDisplayTitle, type ExportFile } from '../_shared/githubExportProject.ts' // export_project (Vertal Chat auto-continue)
import { autoContinueAllowed, loadAutoContinueConfig } from '../_shared/vertalChatAutoContinue.ts'
// Vertal Chat → GitMoon: espelhar um repositório do GitHub no GitMoon (fix 2026-12-07; gate 'gitmoon_connector').
import { gitmoonImportStatus, mirrorGithubToGitmoon, type GmFetch } from '../_shared/gitmoonMirror.ts'

const GITMOON_SERVICE_API = Deno.env.get('GITMOON_API_URL') ?? 'https://gitmoon.dev/api/service/v1'
// Vertal Apps · "Enviar para o GitLab" (ops gitlab_*; docs/VERTAL-APPS-INSTALAR.md). Não precisa do GitHub conectado.
import { encryptSecret } from '../_shared/connectorCrypto.ts'
import { gitlabConfigFrom, gitlabPushAllowed, isGitlabOpName, parseGitlabOp, runGitlabOp } from '../_shared/vertalAppsGitlab.ts'

// github-repos
//   GET/POST sem corpo          → lista os repositórios do usuário (comportamento antigo, intacto)
//   POST { op, ...campos }      → Vibe Code + GitHub (Vertal Navigator, fase 3):
//        list_repos | create_repo | create_issue | create_branch | create_pr
//      Escrita exige `confirmed: true` (só o cartão de confirmação do chat envia).
//      Usa o token OAuth já salvo em github_connections (escopo "repo").

const GH = 'https://api.github.com'

function ghHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'KuboVibe', 'X-GitHub-Api-Version': '2022-11-28' }
}

const encRepo = (repo: string) => repo.split('/').map(encodeURIComponent).join('/')

/** Executa uma operação validada. Devolve {status, body} prontos para responder. */
async function runGithubOp(op: GithubOp, token: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const h = { ...ghHeaders(token), 'Content-Type': 'application/json' }
  const gh = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${GH}${path}`, { method, headers: h, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    const data = await res.json().catch(() => ({}))
    return { res, data: data as Record<string, any> }
  }
  const failGh = (status: number, data: Record<string, any>) => ({
    status: status === 401 ? 401 : 400,
    body: { ok: false, code: githubErrorCode(status), detail: String(data?.message ?? '').slice(0, 200) },
  })
  switch (op.op) {
    case 'export_project':
    case 'mirror_to_gitmoon':
    case 'gitmoon_import_status':
    case 'gitmoon_create_repo':
    case 'gitmoon_list_repos':
      // Tratados antes de chegar aqui (precisam do banco: arquivos do projeto / chave do GitMoon).
      return { status: 400, body: { ok: false, code: 'bad_request' } }
    case 'list_repos': {
      const { res, data } = await gh('GET', `/user/repos?sort=updated&per_page=${op.max}&affiliation=owner,collaborator,organization_member`)
      if (!res.ok) return failGh(res.status, data)
      const repos = (Array.isArray(data) ? data : []).map((r: any) => ({ full_name: r.full_name, private: r.private, html_url: r.html_url, default_branch: r.default_branch, updated_at: r.updated_at }))
      return { status: 200, body: { ok: true, repos } }
    }
    case 'create_repo': {
      const { res, data } = await gh('POST', '/user/repos', { name: op.name, description: op.description, private: op.private, auto_init: true })
      if (!res.ok) return failGh(res.status, data)
      return { status: 200, body: { ok: true, full_name: data.full_name, html_url: data.html_url, private: data.private, default_branch: data.default_branch } }
    }
    case 'create_issue': {
      const { res, data } = await gh('POST', `/repos/${encRepo(op.repo)}/issues`, { title: op.title, body: op.body })
      if (!res.ok) return failGh(res.status, data)
      return { status: 200, body: { ok: true, number: data.number, html_url: data.html_url } }
    }
    case 'create_branch': {
      let from = op.from
      if (!from) {
        const repo = await gh('GET', `/repos/${encRepo(op.repo)}`)
        if (!repo.res.ok) return failGh(repo.res.status, repo.data)
        from = String(repo.data.default_branch || 'main')
      }
      const ref = await gh('GET', `/repos/${encRepo(op.repo)}/git/ref/heads/${from.split('/').map(encodeURIComponent).join('/')}`)
      if (!ref.res.ok) return failGh(ref.res.status, ref.data)
      const sha = ref.data?.object?.sha
      if (typeof sha !== 'string') return { status: 400, body: { ok: false, code: 'not_found' } }
      const { res, data } = await gh('POST', `/repos/${encRepo(op.repo)}/git/refs`, { ref: `refs/heads/${op.branch}`, sha })
      if (!res.ok) return failGh(res.status, data)
      return { status: 200, body: { ok: true, branch: op.branch, from, sha, html_url: `https://github.com/${op.repo}/tree/${op.branch}` } }
    }
    case 'create_pr': {
      let base = op.base
      if (!base) {
        const repo = await gh('GET', `/repos/${encRepo(op.repo)}`)
        if (!repo.res.ok) return failGh(repo.res.status, repo.data)
        base = String(repo.data.default_branch || 'main')
      }
      const { res, data } = await gh('POST', `/repos/${encRepo(op.repo)}/pulls`, { title: op.title, head: op.head, base, body: op.body, draft: op.draft })
      if (!res.ok) return failGh(res.status, data)
      return { status: 200, body: { ok: true, number: data.number, html_url: data.html_url, draft: data.draft, base } }
    }
  }
}


/**
 * Arquivos de um projeto do usuário: Vibe Code (vibe_project_files, última versão de cada caminho)
 * ou app de arquivo único do Dev Code (projects.generated_code). Sempre filtrado pelo dono.
 */
async function loadProjectFiles(admin: any, userId: string, projectId: string): Promise<{ title: string; files: ExportFile[] } | null> {
  const { data: rows } = await admin
    .from('vibe_project_files').select('path, content, version')
    .eq('user_id', userId).eq('project_id', projectId)
    .order('version', { ascending: false }).limit(2000)
  const { data: proj } = await admin
    .from('projects').select('title, generated_code')
    .eq('id', projectId).eq('user_id', userId).maybeSingle()
  // Última versão de cada caminho; versão vazia = arquivo apagado (não volta uma versão antiga).
  const seen = new Set<string>()
  const latest = new Map<string, string>()
  for (const r of (rows ?? []) as Array<{ path: string; content: string | null }>) {
    if (seen.has(r.path)) continue
    seen.add(r.path)
    if (typeof r.content === 'string' && r.content !== '') latest.set(r.path, r.content)
  }
  const title = projectDisplayTitle(String(proj?.title ?? ''))
  if (latest.size) return { title, files: [...latest].map(([path, content]) => ({ path, content })) }
  if (proj && typeof proj.generated_code === 'string' && proj.generated_code.trim()) {
    return { title, files: filesFromGeneratedCode(title, proj.generated_code) }
  }
  return proj || (rows ?? []).length ? { title, files: [] } : null
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing authorization' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    )

    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Get GitHub token from DB using service role
    const serviceClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    // Rate limit: 60 req/min por usuário
    const { data: rl } = await serviceClient.rpc('bump_rate_limit', {
      _bucket: 'github_repos', _user: user.id, _window_seconds: 60,
    })
    if (typeof rl === 'number' && rl > 60) {
      return new Response(JSON.stringify({ error: 'rate_limited', retry_after_seconds: 60 }), {
        status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Retry-After': '60' },
      })
    }

    // Vertal Apps · GitLab: tratado antes da conexão do GitHub (a pessoa pode não ter GitHub). Flag + allowlist.
    const vappsGitlabBody = req.method === 'POST' ? await req.clone().json().catch(() => null) : null
    if (vappsGitlabBody && typeof vappsGitlabBody === 'object' && isGitlabOpName((vappsGitlabBody as Record<string, unknown>).op)) {
      const gitlabJson = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      if (!gitlabPushAllowed(gitlabConfigFrom(Deno.env.toObject()), user.id)) return gitlabJson(403, { ok: false, code: 'not_enabled' })
      const gitlabOp = parseGitlabOp(vappsGitlabBody)
      if (!gitlabOp) return gitlabJson(400, { ok: false, code: 'bad_request' })
      const gitlabOut = await runGitlabOp(gitlabOp, {
        fetch: (u, init) => fetch(u, { ...init, signal: AbortSignal.timeout(30_000) }),
        load: async (slug) => {
          const { data } = await serviceClient.from('api_credentials').select('ciphertext, iv, tag').eq('user_id', user.id).eq('connector_slug', slug).maybeSingle()
          return data ? await decryptSecret(data as { ciphertext: string; iv: string; tag: string }) : null
        },
        save: async (slug, plain) => {
          const enc = await encryptSecret(plain)
          const { error } = await serviceClient.from('api_credentials').upsert({ user_id: user.id, connector_slug: slug, ...enc, masked_hint: 'GitLab · Vertal Apps', updated_at: new Date().toISOString() }, { onConflict: 'user_id,connector_slug' })
          if (error) throw new Error('gitlab_store_failed')
        },
        remove: async (slug) => { await serviceClient.from('api_credentials').delete().eq('user_id', user.id).eq('connector_slug', slug) },
        projectFiles: (projectId) => loadProjectFiles(serviceClient, user.id, projectId),
        clientSecret: Deno.env.get('FLUXOS_OAUTH_GITLAB_SECRET'),
      }).catch((e) => ({ status: 500, body: { ok: false, code: 'gitlab_error', detail: e instanceof Error ? e.message.slice(0, 120) : 'erro' } as Record<string, unknown> }))
      if (gitlabOp.op === 'gitlab_push' || gitlabOp.op === 'gitlab_auth_complete') console.log('github-repos', gitlabOp.op, user.id, gitlabOut.body.ok ? 'ok' : gitlabOut.body.code)
      return gitlabJson(gitlabOut.status, gitlabOut.body)
    }

    // Vertal Chat → GitMoon (fix 2026-12-20): repositório no GitMoon da própria pessoa. Tratado antes da conexão do
    // GitHub (a pessoa pode não ter GitHub). Chave de serviço só aqui no servidor; nunca vai ao modelo.
    if (vappsGitlabBody && typeof vappsGitlabBody === 'object' && isGitmoonOnlyOp((vappsGitlabBody as Record<string, unknown>).op)) {
      const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      const op = parseGithubOp(vappsGitlabBody)
      if (!op || (op.op !== 'gitmoon_create_repo' && op.op !== 'gitmoon_list_repos')) return reply(400, { ok: false, code: 'bad_request' })
      if (isGithubWrite(op) && (vappsGitlabBody as Record<string, unknown>).confirmed !== true) return reply(400, { ok: false, code: 'bad_request', detail: 'confirmation_required' })
      const { data: allowed } = await serviceClient.rpc('vertal_config_allows', { p_key: 'gitmoon_connector', p_email: user.email ?? '' })
      if (allowed !== true) return reply(403, { ok: false, code: 'gitmoon_not_enabled' })
      const { data: cfgRows } = await serviceClient.rpc('get_gitmoon_sync_config')
      const cfg = (Array.isArray(cfgRows) ? cfgRows[0] : cfgRows) as { service_key?: string } | null
      const serviceKey = cfg?.service_key
      if (!serviceKey) return reply(503, { ok: false, code: 'gitmoon_unavailable' })
      const { data: gmCfg } = await serviceClient.from('vertal_ecosystem_config').select('value').eq('key', 'gitmoon_connector').maybeSingle()
      const gmUrl = (gmCfg?.value as Record<string, unknown> | null)?.gitmoon_url
      const startUrl = typeof gmUrl === 'string' ? gmUrl : null
      const gm: GmFetch = async (path, init = {}) => {
        const res = await fetch(`${GITMOON_SERVICE_API}${path}`, {
          method: init.method ?? 'GET', body: init.body,
          headers: { Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(30_000),
        }).catch(() => null)
        if (!res) return { status: 503, body: {} }
        return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> }
      }
      const who = { userId: user.id, email: user.email ?? null, name: (user.user_metadata?.full_name as string | undefined) ?? null, gitmoonStartUrl: startUrl }
      const out = op.op === 'gitmoon_create_repo'
        ? await gitmoonCreateRepo(gm, { ...who, repo: { name: op.name, description: op.description, private: op.private, readme: op.readme } })
        : await gitmoonListRepos(gm, { ...who, max: op.max })
      console.log('github-repos op', op.op, user.id, out.body.ok ? 'ok' : out.body.code)
      return reply(out.status, out.body)
    }

    const { data: connection, error: connError } = await serviceClient
      .from('github_connections')
      .select('access_token_ciphertext, access_token_iv, access_token_tag')
      .eq('user_id', user.id)
      .maybeSingle()

    if (connError || !connection) {
      return new Response(JSON.stringify({ error: 'GitHub not connected' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Fase 3: operações do agente (POST {op, ...}). Sem "op", segue a listagem antiga.
    const rawBody = req.method === 'POST' ? await req.json().catch(() => null) : null
    if (rawBody && typeof rawBody === 'object' && 'op' in rawBody) {
      const op = parseGithubOp(rawBody)
      if (!op) {
        return new Response(JSON.stringify({ ok: false, code: 'bad_request' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      if (isGithubWrite(op) && (rawBody as Record<string, unknown>).confirmed !== true) {
        return new Response(JSON.stringify({ ok: false, code: 'bad_request', detail: 'confirmation_required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      const token = await decryptSecret({
        ciphertext: connection.access_token_ciphertext,
        iv: connection.access_token_iv,
        tag: connection.access_token_tag,
      })
      if (op.op === 'export_project') {
        // Flag + allowlist (VERTAL_CHAT_AUTOCONTINUE_*): fora dela a operação não existe para a conta.
        if (!autoContinueAllowed(loadAutoContinueConfig(Deno.env.toObject()), user.id)) {
          return new Response(JSON.stringify({ ok: false, code: 'not_enabled' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }
        const project = await loadProjectFiles(serviceClient, user.id, op.projectId)
        if (!project) {
          return new Response(JSON.stringify({ ok: false, code: 'project_not_found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        }
        const exported = await exportProjectToGithub({ op, token, files: project.files, title: project.title })
        console.log('github-repos op export_project', user.id, exported.body.ok ? 'ok' : exported.body.code)
        return new Response(JSON.stringify(exported.body), { status: exported.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      if (op.op === 'mirror_to_gitmoon' || op.op === 'gitmoon_import_status') {
        const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
        const { data: allowed } = await serviceClient.rpc('vertal_config_allows', { p_key: 'gitmoon_connector', p_email: user.email ?? '' })
        if (allowed !== true) return reply(403, { ok: false, code: 'gitmoon_not_enabled' })
        const { data: cfgRows } = await serviceClient.rpc('get_gitmoon_sync_config')
        const cfg = (Array.isArray(cfgRows) ? cfgRows[0] : cfgRows) as { service_key?: string } | null
        const serviceKey = cfg?.service_key
        if (!serviceKey) return reply(503, { ok: false, code: 'gitmoon_unavailable' })
        const { data: gmCfg } = await serviceClient.from('vertal_ecosystem_config').select('value').eq('key', 'gitmoon_connector').maybeSingle()
        const gmUrl = (gmCfg?.value as Record<string, unknown> | null)?.gitmoon_url
        const startUrl = typeof gmUrl === 'string' ? gmUrl : null
        const gm: GmFetch = async (path, init = {}) => {
          const res = await fetch(`${GITMOON_SERVICE_API}${path}`, {
            method: init.method ?? 'GET', body: init.body,
            headers: { Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(30_000),
          }).catch(() => null)
          if (!res) return { status: 503, body: {} }
          return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> }
        }
        const out = op.op === 'gitmoon_import_status'
          ? await gitmoonImportStatus({ gm }, { userId: user.id, importId: op.importId, repo: op.repo, gitmoonStartUrl: startUrl })
          : await mirrorGithubToGitmoon({
            gm,
            gh: async (path) => {
              const res = await fetch(`${GH}${path}`, { headers: ghHeaders(token), signal: AbortSignal.timeout(20_000) }).catch(() => null)
              if (!res) return { status: 502, body: {} }
              return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, any> }
            },
            sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
            now: () => Date.now(),
          }, {
            repo: op.repo, githubToken: token, userId: user.id, email: user.email ?? null,
            name: (user.user_metadata?.full_name as string | undefined) ?? null, mirror: op.mirror, gitmoonStartUrl: startUrl, waitMs: 40_000,
          })
        console.log('github-repos op', op.op, user.id, out.body.ok ? 'ok' : out.body.code, (out.body as Record<string, unknown>).import_status ?? '')
        return reply(out.status, out.body)
      }
      const out = await runGithubOp(op, token)
      if (isGithubWrite(op)) console.log('github-repos op', op.op, user.id, out.body.ok ? 'ok' : out.body.code)
      return new Response(JSON.stringify(out.body), { status: out.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // Fetch repos from GitHub API
    const url = new URL(req.url)
    const page = url.searchParams.get('page') || '1'
    const perPage = url.searchParams.get('per_page') || '30'
    const sort = url.searchParams.get('sort') || 'updated'

    const accessToken = await decryptSecret({
      ciphertext: connection.access_token_ciphertext,
      iv: connection.access_token_iv,
      tag: connection.access_token_tag,
    })

    const ghRes = await fetch(
      `https://api.github.com/user/repos?sort=${sort}&per_page=${perPage}&page=${page}&affiliation=owner`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,

          Accept: 'application/vnd.github+json',
          'User-Agent': 'KuboVibe',
        },
      }
    )

    if (!ghRes.ok) {
      const errBody = await ghRes.text()
      console.error('GitHub API error:', ghRes.status, errBody)
      return new Response(JSON.stringify({ error: 'GitHub API error', status: ghRes.status }), {
        status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const repos = await ghRes.json()

    // Return simplified repo data
    const simplified = repos.map((r: any) => ({
      id: r.id,
      name: r.name,
      full_name: r.full_name,
      description: r.description,
      html_url: r.html_url,
      language: r.language,
      stargazers_count: r.stargazers_count,
      forks_count: r.forks_count,
      updated_at: r.updated_at,
      private: r.private,
    }))

    return new Response(JSON.stringify({ repos: simplified }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('Error:', err)
    return new Response(JSON.stringify({ error: 'Internal error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
