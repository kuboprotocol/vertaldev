// Vertal Câmeras · cadastro local (fase 1): câmeras pareadas, checklist de LGPD, regras e registro de acesso.
// Fica no localStorage do navegador do dono, por conta (mesmo padrão do Vigia de Mesas). Sem migração aplicada.
// A chave de sala de cada câmera fica aqui: quem abrir este navegador logado nesta conta vê as câmeras.
// Fase 2 (proposta, não aplicada): docs/vertal-cameras/proposed-migration.sql leva isso para o servidor.
import type { SiteConsent } from '../../../supabase/functions/_shared/vertalCameras/consent'
import type { CameraRule } from '../../../supabase/functions/_shared/vertalCameras/rules'
import type { AuditEntry } from '../../../supabase/functions/_shared/vertalCameras/server'
import type { TemplateId } from '../../../supabase/functions/_shared/vertalCameras/templates'
import type { SourceKind } from '../../../supabase/functions/_shared/vertalCameras/pairing'

export interface CameraEntry {
  id: string
  name: string
  kind: SourceKind
  /** Chave local da câmera na Ponte (nome do stream no go2rtc) ou "main" no aparelho. */
  sourceKey: string
  secret: string
  /** Áudio liberado para esta câmera (só depois da confirmação de áudio). */
  audio: boolean
  bridgeName?: string
  brand?: string
  addedAt: string
}

export interface CamerasRegistry {
  v: 1
  cameras: CameraEntry[]
  template: TemplateId
  consent: SiteConsent | null
  rules: CameraRule[]
  audit: AuditEntry[]
  timeZone: string
}

export const REGISTRY_PREFIX = 'vertal.cameras.v1:'
export const MAX_CAMERAS = 32
export const MAX_AUDIT = 500

export function emptyRegistry(): CamerasRegistry {
  return { v: 1, cameras: [], template: 'restaurante', consent: null, rules: [], audit: [], timeZone: 'America/Sao_Paulo' }
}

const key = (userId: string) => `${REGISTRY_PREFIX}${userId}`

export function loadRegistry(userId: string, storage: Storage | undefined = globalThis.localStorage): CamerasRegistry {
  try {
    const raw = storage?.getItem(key(userId))
    if (!raw) return emptyRegistry()
    const r = JSON.parse(raw) as Partial<CamerasRegistry>
    if (r.v !== 1) return emptyRegistry()
    return {
      ...emptyRegistry(),
      ...r,
      cameras: Array.isArray(r.cameras) ? r.cameras.slice(0, MAX_CAMERAS) : [],
      rules: Array.isArray(r.rules) ? r.rules : [],
      audit: Array.isArray(r.audit) ? r.audit.slice(-MAX_AUDIT) : [],
    }
  } catch {
    return emptyRegistry()
  }
}

export function saveRegistry(userId: string, reg: CamerasRegistry, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(key(userId), JSON.stringify({ ...reg, audit: reg.audit.slice(-MAX_AUDIT) }))
  } catch { /* cheio ou privado: segue em memória */ }
}

export function withAudit(reg: CamerasRegistry, entry: Omit<AuditEntry, 'at'> & { at?: string }): CamerasRegistry {
  return { ...reg, audit: [...reg.audit, { at: entry.at ?? new Date().toISOString(), ...entry }].slice(-MAX_AUDIT) }
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** Acha a câmera pelo id ou pelo nome (sem acento, parcial). Vazio = a primeira. */
export function findCamera(reg: CamerasRegistry, idOrName?: string): CameraEntry | null {
  if (!reg.cameras.length) return null
  if (!idOrName?.trim()) return reg.cameras[0]
  const q = fold(idOrName)
  return reg.cameras.find((c) => c.id === idOrName)
    ?? reg.cameras.find((c) => fold(c.name) === q)
    ?? reg.cameras.find((c) => fold(c.name).includes(q) || q.includes(fold(c.name)))
    ?? null
}

/** Apagar tudo: câmeras, checklist, regras e registro (as gravações são apagadas à parte, no IndexedDB). */
export function clearRegistry(userId: string, storage: Storage | undefined = globalThis.localStorage): void {
  try { storage?.removeItem(key(userId)) } catch { /* nada */ }
}
