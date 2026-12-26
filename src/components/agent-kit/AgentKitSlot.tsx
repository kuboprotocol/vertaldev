// Vertal Agent Kit · botão "Criar agente" + janela do kit. Vai no Vertal Chat e na barra do Vibe Code.
// Sem VITE_VERTAL_AGENT_KIT, ou sem o servidor liberar este usuário, não renderiza nada.
// No Vertal Chat, "crie um agente que…" abre esta janela (agentKitIntercept no envio).
import { useEffect, useState } from 'react'
import { Bot } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AGENT_KIT_OPEN_EVENT, openAgentKit, useAgentKitAccess } from '@/lib/agentKit/client'
import { AgentKitFlow } from './AgentKitFlow'

export function AgentKitSlot({ from = 'chat', enabledOverride }: { from?: 'chat' | 'vibe' | 'code'; enabledOverride?: boolean }) {
  const { access } = useAgentKitAccess(enabledOverride)
  const [open, setOpen] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [session, setSession] = useState(0)

  useEffect(() => {
    if (access !== 'allowed') return
    const h = (e: Event) => {
      const p = String((e as CustomEvent<{ prompt?: string }>).detail?.prompt ?? '')
      setPrompt(p)
      setSession((n) => n + 1)
      setOpen(true)
    }
    window.addEventListener(AGENT_KIT_OPEN_EVENT, h)
    return () => window.removeEventListener(AGENT_KIT_OPEN_EVENT, h)
  }, [access])

  if (access !== 'allowed') return null
  return (
    <>
      <button
        type="button"
        data-testid={`agent-kit-entry-${from}`}
        onClick={() => openAgentKit('')}
        title="Criar um agente de IA com as ferramentas Vertal"
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
      >
        <Bot className="h-3.5 w-3.5" aria-hidden />
        <span>Criar agente</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="agent-kit-dialog">
          <DialogHeader>
            <DialogTitle>Criar agente</DialogTitle>
            <DialogDescription>Diga o que ele faz e escolha nos cartões. O app fica no GitMoon, sai publicado no Vertal.app e roda na nuvem.</DialogDescription>
          </DialogHeader>
          <AgentKitFlow key={session} initialPrompt={prompt} compact />
        </DialogContent>
      </Dialog>
    </>
  )
}
