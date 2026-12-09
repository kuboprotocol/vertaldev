// Publicar jogo · chamadas ao servidor (creative-router, tool "game_publish"). Fora da flag/allowlist → 404.
import { supabase } from '@/integrations/supabase/client'
import { functionErrorCode } from '@/lib/functionError'

export type GpReply = { ok: true; [k: string]: unknown } | { ok: false; error: string; [k: string]: unknown }

export async function callGamePublish(op: string, payload: Record<string, unknown> = {}): Promise<GpReply> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'game_publish', game: { op, ...payload } } })
  if (error) return { ok: false, error: (await functionErrorCode(error)) ?? 'unavailable' }
  const d = (data ?? {}) as Record<string, unknown>
  return d.ok === true ? (d as GpReply) : { ok: false, error: typeof d.error === 'string' ? d.error : 'unavailable', ...d }
}

export type CallGamePublish = typeof callGamePublish

export interface GpJob {
  id: string
  provider: 'itch' | 'steam' | 'desktop' | 'android'
  status: 'queued' | 'running' | 'needs_guard_code' | 'done' | 'failed' | 'canceled'
  title: string
  message: string | null
  result: { url?: string; build_id?: string; files?: Array<{ platform: string; path: string; size?: number | null }> }
  target: Record<string, unknown>
  project_id: string | null
  created_at: string
  finished_at: string | null
  downloads?: Array<{ platform: string; url: string; size: number | null }>
}

export interface GpStatus {
  itch: { connected: boolean; username?: string | null; url?: string | null }
  steam: { configured: boolean; app_id?: string; depots?: Partial<Record<'windows' | 'linux' | 'mac', string>>; builder?: string; set_live?: string }
  jobs: GpJob[]
  runner: { instant: boolean }
}

export interface ItchGame { id: number; title: string; url: string; target: string | null; classification?: string; published?: boolean }

/** Sobe o zip do jogo para o bucket privado (URL assinada de upload) e devolve o caminho. */
export async function uploadGameZip(zip: Blob, call: CallGamePublish = callGamePublish): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  const r = await call('upload_url')
  if (!r.ok) return { ok: false, error: r.error }
  const path = String(r.path)
  const { error } = await supabase.storage.from('game-publish').uploadToSignedUrl(path, String(r.token), zip, { contentType: 'application/zip' })
  if (error) return { ok: false, error: 'upload_failed' }
  return { ok: true, path }
}
