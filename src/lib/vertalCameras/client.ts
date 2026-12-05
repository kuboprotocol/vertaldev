// Vertal Câmeras · chamadas ao servidor (creative-router, tool "cameras"). Fora da flag/allowlist do servidor → 404.
import { supabase } from '@/integrations/supabase/client'
import { functionErrorCode } from '@/lib/functionError'

export type CamerasReply = { ok: true; [k: string]: unknown } | { ok: false; error: string; [k: string]: unknown }

export async function callCameras(op: string, payload: Record<string, unknown> = {}): Promise<CamerasReply> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'cameras', cameras: { op, ...payload } } })
  if (error) return { ok: false, error: (await functionErrorCode(error)) ?? 'cameras_unavailable' }
  const d = (data ?? {}) as Record<string, unknown>
  return d.ok === true ? (d as CamerasReply) : { ok: false, error: typeof d.error === 'string' ? d.error : 'cameras_unavailable', ...d }
}

export type CallCameras = typeof callCameras
