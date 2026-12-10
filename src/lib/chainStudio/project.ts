// Vertal Chain Studio · lê do projeto do Vibe Code (vibe_project_files, RLS do dono) o que a aba "Rede" precisa.
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { callChainStudio } from './client'
import type { ContractsConfig } from './deploy'
import type { ChainSpec } from '../../../supabase/functions/_shared/chainStudio/spec'

const FILES = 'vibe_project_files' as never
export const CHAIN_MARKER = 'chain-studio.json'
const CONFIG = 'contracts/contracts.config.json'
const START: Record<string, string> = { 'evm-devnet': 'make devnet', 'op-stack': 'make op-up', 'arbitrum-orbit': 'make orbit-node', 'avalanche-l1': 'make avalanche-local', 'cosmos-sdk': 'make cosmos-serve', 'polkadot-sdk': 'make polkadot-dev' }

export interface ChainMarker {
  spec: ChainSpec
  network: { rpc: string; ws?: string; explorer?: string; chainId: number | string; currency: { name: string; symbol: string; decimals: number } }
  settlement: { name: string; explorer?: string; faucet?: string } | null
}

export interface ChainProject {
  marker: ChainMarker
  config: ContractsConfig | null
  /** Fontes dos contratos padrão (para saber se o bytecode pronto ainda vale). */
  sources: Array<{ path: string; content: string }>
  startCommand: string | null
}

/** Último conteúdo de cada caminho (maior versão). */
export function latestByPath(rows: Array<{ path: string; content: string | null; version: number }>): Map<string, string> {
  const best = new Map<string, { v: number; c: string }>()
  for (const r of rows) {
    const p = String(r.path).replace(/^\.?\//, '')
    const cur = best.get(p)
    if (!cur || r.version > cur.v) best.set(p, { v: r.version, c: r.content ?? '' })
  }
  return new Map([...best].map(([p, x]) => [p, x.c]))
}

export function parseChainProject(files: Map<string, string>): ChainProject | null {
  const raw = files.get(CHAIN_MARKER)
  if (!raw) return null
  try {
    const m = JSON.parse(raw) as ChainMarker & { kit?: string }
    if (m.kit !== 'vertal-chain-studio' || !m.spec?.stack) return null
    let config: ContractsConfig | null = null
    try { config = files.get(CONFIG) ? (JSON.parse(files.get(CONFIG) as string) as ContractsConfig) : null } catch { config = null }
    const sources = [...files].filter(([p]) => /^contracts\/src\/[^/]+\.sol$/.test(p)).map(([path, content]) => ({ path, content }))
    return { marker: m, config, sources, startCommand: START[m.spec.stack] ?? null }
  } catch {
    return null
  }
}

/** Evento de janela: uma execução do Vibe Code terminou (arquivos podem ter sido gravados). */
export const VIBE_FILES_CHANGED_EVENT = 'vertal:vibe-files-changed'

export function notifyVibeFilesChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(VIBE_FILES_CHANGED_EVENT))
  // O "Aplicar" pode terminar de gravar logo depois do fim do stream: uma segunda leitura curta garante a aba.
  window.setTimeout(() => window.dispatchEvent(new Event(VIBE_FILES_CHANGED_EVENT)), 2500)
}

/** Projeto da rede + liberação do servidor. Projeto comum (sem chain-studio.json) → null sem chamar o servidor. */
export function useChainProject(projectId: string | null | undefined, refreshKey: unknown = 0): { project: ChainProject | null; allowed: boolean } {
  const [state, setState] = useState<{ project: ChainProject | null; allowed: boolean }>({ project: null, allowed: false })
  const [bump, setBump] = useState(0)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const on = () => setBump((n) => n + 1)
    window.addEventListener(VIBE_FILES_CHANGED_EVENT, on)
    return () => window.removeEventListener(VIBE_FILES_CHANGED_EVENT, on)
  }, [])
  useEffect(() => {
    let alive = true
    if (!projectId) { setState({ project: null, allowed: false }); return }
    // Projeto que já é da rede: a aba fica enquanto relê (sem piscar).
    const timer = setTimeout(() => void (async () => {
      const { data: marker } = await supabase.from(FILES).select('id').eq('project_id' as never, projectId as never).eq('path' as never, CHAIN_MARKER as never).limit(1)
      if (!alive || !(marker as unknown[] | null)?.length) return
      const st = await callChainStudio('status')
      if (!alive || !st.ok) return
      const { data } = await supabase.from(FILES).select('path, content, version').eq('project_id' as never, projectId as never).or(`path.eq.${CHAIN_MARKER},path.eq.${CONFIG},path.like.contracts/src/%`).order('version' as never, { ascending: false }).limit(200)
      if (!alive) return
      const project = parseChainProject(latestByPath((data ?? []) as unknown as Array<{ path: string; content: string | null; version: number }>))
      setState({ project, allowed: !!project })
    })().catch(() => { /* aba some */ }), 800) // espera curta: o "Aplicar" grava vários arquivos seguidos
    return () => { alive = false; clearTimeout(timer) }
  }, [projectId, refreshKey, bump])
  return state
}
