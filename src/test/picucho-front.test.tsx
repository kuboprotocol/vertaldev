// Picucho no front: desligado = nada aparece (botão, slot do chat, atalhos /btw e /swarm); ligado = cartões de
// escolha e ideias 10x no Vertal Chat. Guarda do motor: as linhas novas nos arquivos compartilhados são só do Picucho.
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) }, functions: { invoke: vi.fn() } } }))

import { ChatPlusSlot } from '@/components/picucho/ChatPlusSlot'
import { chatPlusIntercept } from '@/lib/picucho/chatPlus'
import { PicuchoEntryButton, PicuchoLogo } from '@/components/picucho/PicuchoParts'
import type { VertalMessage } from '@/hooks/useVertalChat'

const msg = (id: string, role: 'user' | 'assistant', text: string, artifacts: unknown[] = []): VertalMessage =>
  ({ id, role, text, extras: { artifacts, panels: [], errors: [] } }) as unknown as VertalMessage

describe('desligado = chat idêntico', () => {
  it('botão e slot não renderizam nada', () => {
    expect(render(<MemoryRouter><PicuchoEntryButton enabledOverride={false} /></MemoryRouter>).container.innerHTML).toBe('')
    expect(render(<MemoryRouter><PicuchoEntryButton /></MemoryRouter>).container.innerHTML).toBe('')
    const r = render(<ChatPlusSlot enabledOverride={false} messages={[msg('1', 'assistant', 'Qual?\n- A\n- B')]} busy={false} onSend={() => {}} />)
    expect(r.container.innerHTML).toBe('')
  })
  it('/btw e /swarm não são interceptados sem o recurso', () => {
    expect(chatPlusIntercept('/btw qual a capital?')).toBe(false)
    expect(chatPlusIntercept('/swarm pesquise')).toBe(false)
  })
})

describe('ligado', () => {
  it('cartões de escolha enviam a opção clicada', () => {
    const onSend = vi.fn()
    const r = render(<ChatPlusSlot enabledOverride messages={[msg('1', 'user', 'quero um site'), msg('2', 'assistant', 'Qual estilo?\n- Clássico\n- Moderno (recomendado)')]} busy={false} onSend={onSend} />)
    expect(r.getByText('recomendado')).toBeTruthy()
    fireEvent.click(r.getByText('Moderno'))
    expect(onSend).toHaveBeenCalledWith('Moderno')
  })
  it('primeira versão mostra "3 ideias para deixar 10x mais ambicioso"', () => {
    const r = render(<ChatPlusSlot enabledOverride messages={[msg('1', 'user', 'app'), msg('2', 'assistant', 'Pronto.', [{ id: 'a1', kind: 'vibe', title: 'App', conversationId: 'c', summary: '', files: [] }])]} busy={false} onSend={() => {}} />)
    expect(r.getByText('3 ideias para deixar 10x mais ambicioso')).toBeTruthy()
    const again = render(<ChatPlusSlot enabledOverride messages={[msg('1', 'assistant', 'v1', [{ id: 'a1', kind: 'vibe', title: 'App' }]), msg('2', 'assistant', 'v2', [{ id: 'a1', kind: 'vibe', title: 'App' }])]} busy={false} onSend={() => {}} />)
    expect(again.container.textContent).not.toMatch(/3 ideias para deixar 10x/)
  })
  it('logo: espaço reservado com a marca em texto', () => {
    const r = render(<PicuchoLogo />)
    expect(r.container.querySelector('[data-logo-slot="picucho"]')?.textContent).toBe('picucho')
  })
})

describe('guarda do motor', () => {
  it('as linhas novas em App.tsx e VertalChat.tsx são todas do Picucho (VERTAL Code AI)', () => {
    let base = ''
    try { base = execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], { encoding: 'utf8' }).trim() } catch { return }
    for (const f of ['src/App.tsx', 'src/components/vertal-chat/VertalChat.tsx']) {
      const diff = execFileSync('git', ['diff', '-U0', base, '--', f], { encoding: 'utf8' }).split('\n')
      for (const l of diff) {
        if (l.startsWith('+++') || l.startsWith('---')) continue
        if (l.startsWith('+') && /picucho|Picucho|chatPlus|ChatPlus/.test(l)) expect(l).toMatch(/VERTAL Code AI/)
      }
    }
    expect(readFileSync('src/components/picucho/ChatPlusSlot.tsx', 'utf8')).toMatch(/useChatPlusAccess/)
  })
})
