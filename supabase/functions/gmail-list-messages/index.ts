import { createClient } from 'npm:@supabase/supabase-js@2'
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
import { z } from 'npm:zod@3'
import { withRefundOnFailure } from '../_shared/creative.ts'
import { chargeGmailChat } from '../_shared/gmailBilling.ts'
import { getFreshAccessToken, loadAccount } from '../_shared/gmailToken.ts'
import { buildWaitQuery, extractVerification, gmailEcosystemAllowed, loadGmailEcosystemConfig, waitSatisfied } from '../_shared/gmailEcosystem.ts'

const Body = z.object({
  // Vertal Chat: cobra 2 créditos (chave de idempotência da cobrança). Sem ela, grátis (caixa no app).
  chatCharge: z.string().uuid().optional(),
  accountId: z.string().uuid(),
  q: z.string().max(512).optional(),
  from: z.string().max(256).optional(),
  subject: z.string().max(256).optional(),
  maxResults: z.number().int().min(1).max(50).optional(),
  pageToken: z.string().max(2048).optional(),
  // Ecossistema (Picucho/LOUCA/MABUX/Vertal Chat, só allowlist VERTAL_GMAIL_ECOSYSTEM_*):
  // labels:true → devolve os rótulos da conta; waitCode → espera o e-mail de confirmação e extrai código/link.
  labels: z.boolean().optional(),
  waitCode: z.object({
    from: z.string().max(200).optional(),
    domain: z.string().max(200).optional(),
    subject: z.string().max(200).optional(),
    sinceMs: z.number().int().min(0).optional(),
    timeoutSec: z.number().int().min(0).max(45).optional(),
    kind: z.enum(['code', 'link', 'any']).optional(),
  }).optional(),
})

interface GPart { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string }; parts?: GPart[] }

function b64urlDecode(data: string): string {
  const std = data.replace(/-/g, '+').replace(/_/g, '/')
  try {
    const bin = atob(std + '='.repeat((4 - (std.length % 4)) % 4))
    return new TextDecoder('utf-8').decode(Uint8Array.from(bin, c => c.charCodeAt(0)))
  } catch { return '' }
}

/** Texto e HTML do e-mail (primeira parte de cada tipo). */
function partsText(p: GPart | undefined): { text: string; html: string } {
  let text = '', html = ''
  const walk = (x?: GPart) => {
    if (!x) return
    if (x.mimeType === 'text/plain' && x.body?.data && !text) text = b64urlDecode(x.body.data)
    else if (x.mimeType === 'text/html' && x.body?.data && !html) html = b64urlDecode(x.body.data)
    x.parts?.forEach(walk)
  }
  walk(p)
  if (!text && !html && p?.body?.data) text = b64urlDecode(p.body.data)
  return { text: text.slice(0, 60_000), html: html.slice(0, 200_000) }
}

/** Combina filtros estruturados (from/subject) com q livre em sintaxe Gmail. */
function buildQuery(input: { q?: string; from?: string; subject?: string }) {
  const parts: string[] = []
  if (input.from?.trim()) parts.push(`from:${JSON.stringify(input.from.trim())}`)
  if (input.subject?.trim()) parts.push(`subject:${JSON.stringify(input.subject.trim())}`)
  if (input.q?.trim()) parts.push(input.q.trim())
  return parts.join(' ')
}

Deno.serve(withRefundOnFailure(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return new Response(JSON.stringify({ error: 'missing auth' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: { user }, error: uErr } = await userClient.auth.getUser()
    if (uErr || !user) return new Response(JSON.stringify({ error: 'invalid token' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const parsed = Body.safeParse(await req.json())
    if (!parsed.success) return new Response(JSON.stringify({ error: parsed.error.flatten().fieldErrors }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    // Vertal Chat: 2 créditos por ação (devolvidos se a ação no Gmail falhar).
    const charge = await chargeGmailChat(user, parsed.data.chatCharge, 'search')
    if (charge) return new Response(JSON.stringify({ error: charge.error }), { status: charge.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const acct = await loadAccount(admin, user.id, parsed.data.accountId)
    const token = await getFreshAccessToken(admin, acct)

    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    if (parsed.data.labels || parsed.data.waitCode) {
      const eco = loadGmailEcosystemConfig(Deno.env.toObject())
      if (!gmailEcosystemAllowed(eco, user.email)) return json(403, { error: 'gmail_ecosystem_off' })
    }

    if (parsed.data.labels) {
      const lr = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/labels', { headers: { Authorization: `Bearer ${token}` } })
      const lj = await lr.json() as { labels?: Array<{ id: string; name: string; type?: string }> }
      if (!lr.ok) return json(502, { error: 'gmail_labels_failed' })
      const labels = (lj.labels ?? []).map(l => ({ id: l.id, name: l.name, type: l.type ?? 'user' }))
        .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'system' ? -1 : 1))
      return json(200, { labels, account: (acct as { email: string }).email })
    }

    if (parsed.data.waitCode) {
      const w = parsed.data.waitCode
      const deadline = Date.now() + (w.timeoutSec ?? 30) * 1000
      const q0 = buildWaitQuery(w, Date.now())
      const seen = new Set<string>()
      let lastCandidate: Record<string, unknown> | null = null
      for (let round = 0; round < 30; round++) {
        const u = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages')
        u.searchParams.set('maxResults', '5'); u.searchParams.set('q', q0)
        const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } })
        const lj = await r.json() as { messages?: { id: string; threadId: string }[] }
        if (!r.ok) return json(502, { error: 'gmail_list_failed' })
        for (const m of lj.messages ?? []) {
          if (seen.has(m.id)) continue
          seen.add(m.id)
          const mr = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`, { headers: { Authorization: `Bearer ${token}` } })
          if (!mr.ok) continue
          const full = await mr.json() as { id: string; threadId: string; internalDate?: string; payload?: GPart }
          const h = (n: string) => full.payload?.headers?.find(x => x.name.toLowerCase() === n.toLowerCase())?.value ?? ''
          const body = partsText(full.payload)
          const found = extractVerification({ subject: h('Subject'), bodyText: body.text, bodyHtml: body.html })
          const hit = { messageId: full.id, threadId: full.threadId, from: h('From'), subject: h('Subject'), date: h('Date'), code: found.code, link: found.link }
          if (waitSatisfied(found, w.kind ?? 'any')) return json(200, { found: true, ...hit, query: q0 })
          lastCandidate ??= hit
        }
        if (Date.now() + 4000 > deadline) break
        await new Promise(res => setTimeout(res, 4000))
      }
      return json(200, { found: false, query: q0, candidate: lastCandidate })
    }

    const max = parsed.data.maxResults ?? 15
    const q = buildQuery(parsed.data)

    const listUrl = new URL('https://gmail.googleapis.com/gmail/v1/users/me/messages')
    listUrl.searchParams.set('maxResults', String(max))
    if (q) listUrl.searchParams.set('q', q)
    if (parsed.data.pageToken) listUrl.searchParams.set('pageToken', parsed.data.pageToken)

    const listRes = await fetch(listUrl, { headers: { Authorization: `Bearer ${token}` } })
    const listJson = await listRes.json() as {
      messages?: { id: string }[]
      nextPageToken?: string
      resultSizeEstimate?: number
    }
    if (!listRes.ok) return new Response(JSON.stringify({ error: 'gmail_list_failed', detail: listJson }), { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

    const ids = (listJson.messages ?? []).slice(0, max)
    const details = await Promise.all(ids.map(async ({ id }) => {
      const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const j = await r.json() as { id: string; threadId?: string; snippet?: string; labelIds?: string[]; payload?: { headers?: { name: string; value: string }[] } }
      const h = (n: string) => j.payload?.headers?.find(x => x.name.toLowerCase() === n.toLowerCase())?.value ?? ''
      return { id: j.id, threadId: j.threadId, snippet: j.snippet ?? '', from: h('From'), subject: h('Subject'), date: h('Date'), labelIds: j.labelIds ?? [] }
    }))

    return new Response(JSON.stringify({
      messages: details,
      nextPageToken: listJson.nextPageToken ?? null,
      resultSizeEstimate: listJson.resultSizeEstimate ?? details.length,
      query: q || null,
    }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
}))
