// Vertal Dev · Importar memória — cliente (tela Configurações → Memória).
// Tudo passa pela edge function creative-router (tool "memory_import"), que confere o dono e a allowlist
// (VERTAL_MEMORY_IMPORT_* no servidor). Fora da allowlist o servidor responde 404 e a tela mostra "ainda não liberado".
// A flag de build VITE_VERTAL_MEMORY_IMPORT só liga a rota e o atalho no Perfil; desligada = nada aparece.
import { supabase } from '@/integrations/supabase/client'

export const MEMORY_IMPORT_ROUTE = '/configuracoes/memoria'
export const MEMORY_IMPORT_ROUTE_EN = '/settings/memory'

const ON = /^(1|true|yes|on|sim)$/i

export function isMemoryImportEnabled(flags: Record<string, unknown> = import.meta.env as Record<string, unknown>): boolean {
  return ON.test(String(flags?.VITE_VERTAL_MEMORY_IMPORT ?? '').trim())
}

export const MEMORY_SECTIONS = ['who', 'work', 'projects', 'skills', 'preferences', 'answer_style', 'other'] as const
export type MemorySection = (typeof MEMORY_SECTIONS)[number]
export type MemorySections = Record<MemorySection, string[]>

export interface ImportedMemoryView {
  sections: MemorySections
  items: number
  imported_at: string
  updated_at: string
  source: string | null
  library: 'ok' | 'off' | 'failed' | 'pending' | null
}

export interface MemoryImportStatus {
  ok: true
  enabled: boolean
  memory: ImportedMemoryView | null
  library_sync: boolean
  prompt: string
  limits: { maxPasteChars: number; itemChars: number; perSection: number }
}

export interface MemorySaveResult {
  ok: true
  memory: ImportedMemoryView
  neutralized: number
  redacted: number
  dropped: number
}

export class MemoryImportError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code)
    this.name = 'MemoryImportError'
  }
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'memory_import', memory_import: body } })
  if (error) {
    const ctx = (error as { context?: Response }).context
    let code = 'unavailable'
    let status = 0
    if (ctx && typeof ctx.status === 'number') {
      status = ctx.status
      try {
        const j = await ctx.clone().json()
        if (j && typeof j.error === 'string') code = j.error
      } catch {
        /* sem corpo */
      }
    }
    throw new MemoryImportError(code, status)
  }
  return data as T
}

export const memoryImportStatus = (lang: string) => call<MemoryImportStatus>({ op: 'status', lang })
export const memoryImportSave = (text: string, source: string | null, lang: string) => call<MemorySaveResult>({ op: 'save', text, source, lang })
export const memoryImportUpdate = (sections: MemorySections) => call<MemorySaveResult>({ op: 'update', sections })
export const memoryImportDelete = () => call<{ ok: true; removed: { memory: boolean; chat_copies: number; library: 'ok' | 'off' | 'failed' } }>({ op: 'delete' })
export const memoryImportExport = (lang: string) => call<{ ok: true; text: string; empty: boolean }>({ op: 'export', lang })

/** Linhas vazias saem; cada seção fica com no máximo `perSection` itens (o servidor limpa de novo). */
export function cleanEdited(sections: MemorySections, perSection = 15): MemorySections {
  const out = {} as MemorySections
  for (const s of MEMORY_SECTIONS) out[s] = (sections[s] ?? []).map((x) => x.trim()).filter(Boolean).slice(0, perSection)
  return out
}

export function emptySections(): MemorySections {
  return { who: [], work: [], projects: [], skills: [], preferences: [], answer_style: [], other: [] }
}

/** Chats que a tela oferece como origem (só nomes, para o usuário lembrar de onde veio). */
export const SOURCE_CHATS = ['ChatGPT', 'Claude', 'Gemini', 'DeepSeek'] as const
