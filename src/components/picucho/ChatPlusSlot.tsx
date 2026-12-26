// Vertal Chat · melhorias do Picucho (VITE_VERTAL_CHAT_PLUS + servidor VERTAL_PICUCHO_CHAT_PLUS, só a conta liberada).
// Desligado = não renderiza NADA e o chat fica idêntico. Ligado:
//  1. Cartões de escolha: pergunta do chat com opções em lista vira botões, com a recomendada marcada.
//  2. /btw <pergunta>: conversa paralela que não interrompe a tarefa em andamento (nem entra no histórico).
//  3. Depois da primeira versão de algo: "3 ideias para deixar 10x mais ambicioso".
//  4. /swarm <tarefa>: enxame de agentes com verificador a cada 2-4 agentes e quadro ao vivo.
import { useEffect, useMemo, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import type { VertalMessage } from '@/hooks/useVertalChat'
import { callPicucho, picuchoErrorText, useChatPlusAccess } from '@/lib/picucho/client'
import { choiceReply, parseClarify } from '@/lib/picucho/clarify'
import { runSwarm, type SwarmBoard } from '@/lib/picucho/swarm'
import { ChoiceCards, SwarmBoardView } from './PicuchoParts'
import { CHAT_PLUS_EVENT, setChatPlusLive } from '@/lib/picucho/chatPlus'

interface BtwItem { id: number; q: string; a: string; pending: boolean; error?: string }
interface Idea { title: string; why: string; prompt: string }

export function ChatPlusSlot({ messages, busy, onSend, onFill, enabledOverride }: {
  messages: VertalMessage[]
  busy: boolean
  onSend: (text: string) => void
  onFill?: (text: string) => void
  enabledOverride?: boolean
}) {
  const allowed = useChatPlusAccess(enabledOverride)
  const [btw, setBtw] = useState<BtwItem[]>([])
  const [swarm, setSwarm] = useState<SwarmBoard | null>(null)
  const [ideas, setIdeas] = useState<{ forId: string; state: 'idle' | 'loading' | 'done' | 'error'; list: Idea[] } | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)

  useEffect(() => {
    setChatPlusLive(allowed)
    return () => setChatPlusLive(false)
  }, [allowed])

  const context = useMemo(() => messages.slice(-6).map((m) => `${m.role === 'user' ? 'Usuário' : 'Chat'}: ${m.text.slice(0, 600)}`).join('\n'), [messages])

  useEffect(() => {
    if (!allowed) return
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ kind: string; text: string }>).detail
      if (d?.kind === 'btw') {
        const id = Date.now()
        setBtw((list) => [...list.slice(-4), { id, q: d.text, a: '', pending: true }])
        void callPicucho<{ answer: string }>('btw', { question: d.text, context }).then((r) => {
          setBtw((list) => list.map((x) => (x.id === id ? { ...x, pending: false, a: r.data?.answer ?? '', error: r.ok ? undefined : picuchoErrorText(r.error) } : x)))
        })
      } else if (d?.kind === 'swarm') {
        void runSwarm(d.text, (op, payload) => callPicucho(op, payload), setSwarm)
      }
    }
    window.addEventListener(CHAT_PLUS_EVENT, on)
    return () => window.removeEventListener(CHAT_PLUS_EVENT, on)
  }, [allowed, context])

  const last = messages[messages.length - 1]
  const lastAssistant = last && last.role === 'assistant' && !last.pending ? last : null
  const cards = useMemo(() => (lastAssistant ? parseClarify(lastAssistant.text) : []), [lastAssistant])

  // "Primeira versão": a última resposta trouxe um artefato que não apareceu antes na conversa.
  const firstVersion = useMemo(() => {
    if (!lastAssistant?.extras?.artifacts?.length) return null
    const earlier = new Set(messages.slice(0, -1).flatMap((m) => m.extras?.artifacts?.map((a) => a.id) ?? []))
    const fresh = lastAssistant.extras.artifacts.find((a) => !earlier.has(a.id))
    return fresh ? { msgId: lastAssistant.id, title: fresh.title, kind: fresh.kind } : null
  }, [lastAssistant, messages])

  if (!allowed) return null

  const askIdeas = () => {
    if (!firstVersion) return
    const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.text ?? ''
    setIdeas({ forId: firstVersion.msgId, state: 'loading', list: [] })
    void callPicucho<{ ideas: Idea[] }>('ideas', { summary: `Pedido: ${lastUser.slice(0, 800)}\nPrimeira versão (${firstVersion.kind}): ${firstVersion.title}\nResposta: ${lastAssistant?.text.slice(0, 1200) ?? ''}` }).then((r) => {
      setIdeas({ forId: firstVersion.msgId, state: r.ok && r.data?.ideas?.length ? 'done' : 'error', list: r.data?.ideas ?? [] })
    })
  }

  return (
    <div className="space-y-3" data-testid="picucho-chat-plus">
      {busy && btw.length === 0 && (
        <p className="text-[12px] text-muted-foreground">Enquanto o chat trabalha, escreva <span className="hm-measured">/btw</span> e uma pergunta para uma conversa paralela.</p>
      )}
      {cards.length > 0 && !busy && dismissed !== lastAssistant?.id && (
        <ChoiceCards
          cards={cards}
          onPick={(ci, k) => { setDismissed(lastAssistant?.id ?? null); onSend(choiceReply(cards[ci], cards[ci].choices[k], cards.length)) }}
          onOther={onFill ? () => onFill('') : undefined}
        />
      )}

      {firstVersion && !busy && ideas?.forId !== firstVersion.msgId && (
        <button type="button" onClick={askIdeas} className="rounded-md border border-border/70 px-3 py-1.5 text-[13px] text-foreground/85 hover:border-foreground/40">
          3 ideias para deixar 10x mais ambicioso
        </button>
      )}
      {ideas && ideas.forId === firstVersion?.msgId && (
        <div className="rounded-[10px] border border-border/70 p-3">
          {ideas.state === 'loading' && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Pensando em 3 ideias…</p>}
          {ideas.state === 'error' && <p className="text-sm text-muted-foreground">Não consegui gerar as ideias agora.</p>}
          {ideas.state === 'done' && (
            <ul className="space-y-2">
              {ideas.list.map((it, i) => (
                <li key={i} className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{it.title}</p>
                    {it.why && <p className="text-[13px] text-muted-foreground">{it.why}</p>}
                  </div>
                  <button type="button" disabled={busy} onClick={() => onSend(it.prompt)} className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground disabled:opacity-50">
                    Usar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {btw.length > 0 && (
        <aside aria-label="Conversa paralela (/btw)" className="rounded-[10px] border border-dashed border-border/80 p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[12px] text-muted-foreground">Conversa paralela · não interrompe a tarefa</p>
            <button type="button" aria-label="Fechar conversa paralela" onClick={() => setBtw([])} className="text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
          </div>
          <ul className="space-y-2">
            {btw.map((b) => (
              <li key={b.id} className="text-sm">
                <p className="font-medium">{b.q}</p>
                {b.pending ? <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Respondendo…</p>
                  : <p className="whitespace-pre-wrap text-foreground/80">{b.error ?? b.a}</p>}
              </li>
            ))}
          </ul>
        </aside>
      )}

      {swarm && (
        <section aria-label="Enxame de agentes" className="rounded-[10px] border border-border/70 p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[12px] text-muted-foreground">Enxame · {swarm.task.slice(0, 80)}</p>
            {(swarm.phase === 'done' || swarm.phase === 'error') && (
              <button type="button" aria-label="Fechar enxame" onClick={() => setSwarm(null)} className="text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>
            )}
          </div>
          <SwarmBoardView board={swarm} compact />
          {swarm.phase === 'done' && swarm.result && (
            <button type="button" disabled={busy} onClick={() => onSend(`Use este resultado do enxame como base e continue:\n\n${swarm.result.slice(0, 6000)}`)} className="mt-2 rounded-md border border-border/70 px-3 py-1.5 text-[13px] hover:border-foreground/40 disabled:opacity-50">
              Levar para a conversa
            </button>
          )}
        </section>
      )}
    </div>
  )
}

export default ChatPlusSlot
