// Vertal Agent Kit no front: desligado = nada aparece (botão no Vertal Chat e no Vibe Code, atalho "crie um agente");
// ligado = botão e janela. Guarda do motor: as linhas novas nos arquivos compartilhados são só do Agent Kit (VERTAL Code AI).
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { execFileSync } from 'node:child_process'
// VIBE_UI_I18N (10/12/2026): rótulos fixos em inglês do VibeTopBar trocados por textos pt/en/es (lista fechada também no engine-guard).
const VIBE_UI_I18N_TOPBAR = [
  'description: "Available for Mac (M1/M2/Intel), iOS (iPhone/iPad), Windows and Android.",',
  'label: "Builds",',
  '<span className="hidden text-muted-foreground sm:inline">Projects</span>',
  '<span className="hidden sm:inline">Download Desktop App</span>',
  '<span className="hidden sm:inline">Visit Live</span>',
]

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) }, functions: { invoke: vi.fn() } } }))

import { AgentKitSlot } from '@/components/agent-kit/AgentKitSlot'
import { agentKitIntercept, agentVigiliaSpec, isAgentKitBuildEnabled } from '@/lib/agentKit/client'

describe('desligado = chat e Vibe Code idênticos', () => {
  it('botão não renderiza nada', () => {
    expect(render(<MemoryRouter><AgentKitSlot enabledOverride={false} /></MemoryRouter>).container.innerHTML).toBe('')
    expect(render(<MemoryRouter><AgentKitSlot from="vibe" enabledOverride={false} /></MemoryRouter>).container.innerHTML).toBe('')
  })
  it('"crie um agente que…" não é interceptado sem liberação do servidor', () => {
    expect(agentKitIntercept('crie um agente que vigia preço')).toBe(false)
  })
  it('flag de build lida do env', () => {
    expect(isAgentKitBuildEnabled({ VITE_VERTAL_AGENT_KIT: 'true' })).toBe(true)
    expect(isAgentKitBuildEnabled({})).toBe(false)
  })
})

describe('ligado', () => {
  it('mostra o botão Criar agente', () => {
    const r = render(<MemoryRouter><AgentKitSlot from="vibe" enabledOverride /></MemoryRouter>)
    expect(r.getByTestId('agent-kit-entry-vibe').textContent).toMatch(/Criar agente/)
  })
  it('vigília do agente nunca envia nem aciona apps sozinha', () => {
    const s = agentVigiliaSpec({ title: 'Agente · X', when: 'todo dia às 8h', manual: false, prompt: 'p' })
    expect(s.send_to).toEqual([])
    expect(s.allow_app_actions).toBe(false)
  })
})

describe('guarda do motor', () => {
  it('as linhas novas em App.tsx, VertalChat.tsx e VibeTopBar.tsx do Agent Kit são marcadas VERTAL Code AI', () => {
    let base = ''
    try { base = execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], { encoding: 'utf8' }).trim() } catch { return }
    for (const f of ['src/App.tsx', 'src/components/vertal-chat/VertalChat.tsx', 'src/components/vibe-code/VibeTopBar.tsx']) {
      const diff = execFileSync('git', ['diff', '-U0', base, '--', f], { encoding: 'utf8' }).split('\n')
      for (const l of diff) {
        if (l.startsWith('+++') || l.startsWith('---')) continue
        if (l.startsWith('-') && !(f.endsWith('VibeTopBar.tsx') && VIBE_UI_I18N_TOPBAR.includes(l.slice(1).trim()))) expect(l).toBe('-') // nenhuma linha existente removida (exceto os rótulos VIBE_UI_I18N)
        if (l.startsWith('+') && /agentKit|AgentKit|AGENT_KIT/.test(l)) expect(l).toMatch(/VERTAL Code AI/)
      }
    }
  })
})
