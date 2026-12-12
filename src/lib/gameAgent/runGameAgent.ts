// Ferramenta "game_agent" do Vertal Chat, executada no navegador (em runAction.ts entra só o "case").
// Mesma capacidade para todos os modos do chat (e para a LOUCA/Esquadrão): create/status/fix/check/qa/export/job/online_check.
// export: monta o pacote no navegador (o mesmo da tela Publicar jogo) e põe na fila; Steam/web abrem a tela (senha só lá).
import type { GameAgentAction, GameAgentId } from '../../../supabase/functions/_shared/gameAgent/core'
import { callGameAgent, createGameAndWait, type CallGameAgent } from './client'

export interface GameAgentToolOutcome {
  error?: string
  result: { tool: 'game_agent'; ok: boolean; summary: string; data?: Record<string, unknown> }
  needsFollowUp: true
}

const out = (ok: boolean, summary: string, data?: Record<string, unknown>): GameAgentToolOutcome => ({
  result: { tool: 'game_agent', ok, summary, ...(data ? { data } : {}) }, needsFollowUp: true, ...(ok ? {} : { error: summary }),
})

const ERR: Record<string, string> = {
  not_found: 'O agente de jogos não está liberado para esta conta.',
  feature_paused: 'Essa parte do Game Kit está pausada agora pelo admin.',
  daily_quota: 'A cota diária do Game Kit para isso acabou; volta amanhã.',
  rate_limited: 'Muitos pedidos seguidos; espere um pouco.',
  no_credits: 'Faltam créditos para o Vibe Code construir o jogo.',
  project_not_found: 'Não achei esse projeto na conta.',
  conversation_not_found: 'Não achei essa conversa do Vibe Code na conta.',
  needs_package: 'Ainda não há pacote do jogo.',
}
const why = (e: string) => ERR[e] ?? `Não consegui agora (${e}).`

export interface GameAgentRunCtx {
  call?: CallGameAgent
  agent?: GameAgentId
  open?: (url: string) => void
  onProgress?: (label: string) => void
  /** Monta e envia o pacote (padrão: o mesmo da tela Publicar jogo). Testes injetam. */
  packageZip?: (projectId: string) => Promise<{ ok: true; path: string; title: string } | { ok: false; error: string }>
}

async function defaultPackage(projectId: string) {
  const [{ buildGamePackage, zipGamePackage }, { uploadGameZip }] = await Promise.all([import('@/lib/gamePublish/buildGame'), import('@/lib/gamePublish/client')])
  try {
    const pkg = await buildGamePackage(projectId, { offline: 'zip' })
    const up = await uploadGameZip(await zipGamePackage(pkg))
    return up.ok ? { ok: true as const, path: up.path, title: pkg.title } : { ok: false as const, error: up.error }
  } catch {
    return { ok: false as const, error: 'package_failed' }
  }
}

export async function runGameAgent(action: GameAgentAction, ctx: GameAgentRunCtx = {}): Promise<GameAgentToolOutcome> {
  const call = ctx.call ?? callGameAgent
  const agent = ctx.agent ?? 'chat'
  switch (action.op) {
    case 'capabilities': {
      const r = await call('capabilities', {}, agent)
      return r.ok ? out(true, 'Agente de jogos pronto: criar, checar, corrigir, QA, exportar (Android/PC/itch.io) e teste online.', r as Record<string, unknown>) : out(false, why(r.error))
    }
    case 'create': {
      const b = await createGameAndWait({ brief: action.brief ?? '', title: action.title, lang: action.lang, size: action.size, realism: action.realism }, { call, agent, onProgress: ctx.onProgress })
      if (!b.ok && !b.conversationId) return out(false, why(b.error ?? 'unavailable'))
      const data = { conversationId: b.conversationId, projectId: b.projectId, link: b.link, files: b.files.slice(0, 20), state: b.state }
      if (b.state === 'running') return out(true, `O jogo está sendo construído no Vibe Code (${b.link}). Use status com conversationId ${b.conversationId} para acompanhar.`, data)
      if (b.state === 'failed') return out(false, `O Vibe Code não concluiu o jogo. ${b.reply ?? ''}`.trim(), data)
      let check = ''
      if (b.projectId) {
        const c = await call('check', { project: b.projectId }, agent)
        if (c.ok) check = c.passed ? ' Self-test do servidor: tudo certo.' : ` Self-test achou ${(c.problems as string[]).length} problema(s): ${(c.problems as string[]).slice(0, 5).join(' | ')}`
        Object.assign(data, { check: c.ok ? { passed: c.passed, problems: c.problems } : null })
      }
      return out(true, `Jogo pronto no Vibe Code: ${b.link} (projeto ${b.projectId ?? '?'}).${check} ${b.reply ? `Resumo: ${String(b.reply).slice(0, 400)}` : ''}`.trim(), data)
    }
    case 'status': {
      const r = await call('status', { conversationId: action.conversationId }, agent)
      if (!r.ok) return out(false, why(r.error))
      return out(true, r.state === 'running' ? 'O jogo ainda está sendo construído.' : r.state === 'failed' ? 'O build falhou; use fix com o problema.' : `Build terminado (projeto ${r.projectId ?? '?'}): ${r.link}.`, r as Record<string, unknown>)
    }
    case 'fix': {
      const r = await call('fix', { conversationId: action.conversationId, problems: action.problems ?? [], note: action.note ?? '' }, agent)
      if (!r.ok) return out(false, why(r.error))
      return out(true, r.state === 'running' ? `Correção em andamento no Vibe Code (${r.link}).` : `Correção aplicada (${(r.files as string[])?.length ?? 0} arquivo(s)). Rode check de novo.`, r as Record<string, unknown>)
    }
    case 'check': {
      const r = await call('check', { project: action.project }, agent)
      if (!r.ok) return out(false, why(r.error))
      const probs = (r.problems as string[]) ?? []
      return out(true, r.passed ? `Self-test do servidor passou (motor ${(r.engine as { version?: string })?.version ?? '?'}).` : `Self-test achou ${probs.length} problema(s): ${probs.slice(0, 8).join(' | ')}`, r as Record<string, unknown>)
    }
    case 'qa': {
      const r = await call('qa', { project: action.project }, agent)
      if (!r.ok && r.error === 'needs_frames') return out(true, 'O QA por visão lê os quadros do self-test do Preview: abra o jogo no Vibe Code e rode "Testar jogo" (o QA roda sozinho lá, cota diária).')
      return r.ok ? out(true, `QA: ${(r.problems as unknown[])?.length ?? 0} problema(s).`, r as Record<string, unknown>) : out(false, why(r.error))
    }
    case 'export': {
      const store = action.store!
      if (store === 'steam' || store === 'web') {
        const r = await call('export', { project: action.project, store }, agent)
        if (r.ok && r.open_url) (ctx.open ?? ((u: string) => { if (typeof window !== 'undefined') window.open(u, 'vertal-publicar-jogo') }))(String(r.open_url))
        return r.ok ? out(true, `Abri a tela Publicar jogo (${store === 'steam' ? 'Steam: a senha e o Steam Guard são digitados só lá' : 'web'}).`, r as Record<string, unknown>) : out(false, why(r.error))
      }
      ctx.onProgress?.('Montando o pacote do jogo…')
      const pkg = await (ctx.packageZip ?? defaultPackage)(action.project!)
      if (!pkg.ok) return out(false, `Não consegui montar o pacote do jogo (${pkg.error}).`)
      const r = await call('export', { project: action.project, store, source_path: pkg.path, title: pkg.title }, agent)
      if (!r.ok) return out(false, why(r.error))
      const job = r.job as { id?: string } | undefined
      return out(true, `Na fila: ${store === 'android' ? 'Android (APK + AAB)' : store === 'desktop' ? 'PC (Windows/Linux/macOS, pronto para Steam)' : 'itch.io'}. Use job ${job?.id ?? ''} para ver os links quando ficar pronto.`, r as Record<string, unknown>)
    }
    case 'job': {
      const r = await call('job', { job: action.job }, agent)
      if (!r.ok) return out(false, why(r.error))
      const j = r.job as { status?: string; downloads?: Array<{ platform: string; url: string }> }
      return out(true, `Fila: ${j?.status ?? '?'}${j?.downloads?.length ? ` · ${j.downloads.map((x) => `${x.platform}: ${x.url}`).join(' · ')}` : ''}`, r as Record<string, unknown>)
    }
    case 'online_check': {
      const r = await call('online_check', { project: action.project }, agent)
      if (!r.ok) return out(false, why(r.error))
      const k = r.check as { ok?: boolean; unlock?: boolean; save?: boolean; load?: boolean; score?: boolean } | undefined
      return out(true, `Online: conquista ${k?.unlock ? 'ok' : 'falhou'}, save ${k?.save ? 'ok' : 'falhou'}, leitura ${k?.load ? 'ok' : 'falhou'}, placar ${k?.score ? 'ok' : 'falhou'}.`, r as Record<string, unknown>)
    }
  }
  return out(false, 'Operação desconhecida.')
}
