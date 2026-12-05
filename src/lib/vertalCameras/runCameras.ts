// Ferramenta "cameras" do Vertal Chat, executada no navegador (em runAction.ts entra só o "case").
// Lista e regras saem do cadastro local; ver/gravar/descrever/transcrever vão ao Hub aberto (hubBus).
import type { CamerasAction } from '../../../supabase/functions/_shared/vertalCameras/chatTool'
import { parseRuleText, validateRule } from '../../../supabase/functions/_shared/vertalCameras/rules'
import { forbiddenRequest, NO_FACE_ID_NOTE } from '../../../supabase/functions/_shared/vertalCameras/consent'
import { newId } from '../../../supabase/functions/_shared/vertalCameras/pairing'
import { CAMERAS_ROUTE } from './flags'
import { findCamera, loadRegistry, saveRegistry, withAudit } from './registry'
import { requestHub, type HubCommand, type MakeChannel } from './hubBus'
import { camErrorText } from './i18n'

export interface CamerasToolOutcome {
  error?: string
  result: { tool: 'cameras'; ok: boolean; summary: string }
  needsFollowUp: true
}

const out = (ok: boolean, summary: string): CamerasToolOutcome => ({
  result: { tool: 'cameras', ok, summary }, needsFollowUp: true, ...(ok ? {} : { error: summary }),
})

const HUB_OPS: Partial<Record<CamerasAction['op'], HubCommand>> = {
  status: 'status', snapshot: 'snapshot', describe: 'describe', record_start: 'record_start', record_stop: 'record_stop', transcribe_last: 'transcribe_last',
}

export async function runCameras(
  action: CamerasAction,
  ctx: { userId: string; openHub?: () => void; make?: MakeChannel; storage?: Storage },
): Promise<CamerasToolOutcome> {
  const reg = loadRegistry(ctx.userId, ctx.storage)
  const openHub = ctx.openHub ?? (() => { if (typeof window !== 'undefined') window.open(CAMERAS_ROUTE, 'vertal-cameras') })

  if (action.text && forbiddenRequest(action.text)) return out(false, NO_FACE_ID_NOTE.pt)

  if (action.op === 'open_hub') {
    openHub()
    return out(true, 'Abri o painel de câmeras numa nova aba. Lá o dono conecta câmeras (QR para celular/PC/TV, Ponte para câmeras de segurança), confirma o checklist de privacidade e acompanha ao vivo.')
  }

  if (action.op === 'list') {
    if (!reg.cameras.length) return out(true, 'Nenhuma câmera conectada ainda. Para conectar: abrir o painel de câmeras (op open_hub) e escanear o QR com o celular, ou instalar a Ponte para câmeras de segurança/DVR.')
    const lines = reg.cameras.map((c) => `- ${c.name} (${c.kind === 'bridge' ? `câmera de segurança pela Ponte${c.brand ? `, ${c.brand}` : ''}` : 'aparelho'}; áudio ${c.audio ? 'liberado' : 'desligado'}) id ${c.id}`)
    return out(true, `Câmeras conectadas (${reg.cameras.length}):\n${lines.join('\n')}\nChecklist de privacidade: ${reg.consent ? 'confirmado' : 'pendente'}. Regras: ${reg.rules.length}.`)
  }

  if (action.op === 'rule_list') {
    if (!reg.rules.length) return out(true, 'Nenhuma regra criada.')
    return out(true, reg.rules.map((r) => `- ${r.name} (${r.enabled ? 'ligada' : 'desligada'}) id ${r.id}`).join('\n'))
  }

  if (action.op === 'rule_remove') {
    const r = reg.rules.find((x) => x.id === action.ruleId)
    if (!r) return out(false, 'Não achei essa regra.')
    saveRegistry(ctx.userId, withAudit({ ...reg, rules: reg.rules.filter((x) => x.id !== r.id) }, { action: 'rule_remove', detail: r.name }), ctx.storage)
    void requestHub(ctx.userId, 'reload', {}, { make: ctx.make, timeoutMs: 3_000 })
    return out(true, `Regra "${r.name}" apagada.`)
  }

  if (action.op === 'rule_add') {
    const draft = action.rule ?? (action.text ? parseRuleText(action.text) : null)
    if (!draft) return out(false, 'Não entendi a regra. Exemplos: "toda conversa → e-mail para dono@loja.com", "avisar quando alguém entrar depois das 22h".')
    if ('error' in draft) return out(false, NO_FACE_ID_NOTE.pt)
    const cam = action.camera ? findCamera(reg, action.camera) : null
    const v = validateRule({ ...draft, ...(cam ? { cameraIds: [cam.id] } : {}) }, reg.consent, reg.template)
    if (!v.ok) {
      if (v.error === 'consent_missing' || v.error === 'audio_not_acknowledged' || v.error === 'transcript_email_not_acknowledged') openHub()
      return out(false, camErrorText(v.error, 'pt'))
    }
    const rule = { ...v.rule, id: newId() }
    saveRegistry(ctx.userId, withAudit({ ...reg, rules: [...reg.rules, rule].slice(-30) }, { action: 'rule_add', detail: rule.name }), ctx.storage)
    void requestHub(ctx.userId, 'reload', {}, { make: ctx.make, timeoutMs: 3_000 })
    return out(true, `Regra criada: "${rule.name}". Ela roda enquanto o painel de câmeras estiver aberto neste navegador (fase 1).`)
  }

  const cmd = HUB_OPS[action.op]
  if (!cmd) return out(false, 'Pedido de câmera desconhecido.')
  if (!reg.cameras.length && action.op !== 'status') return out(false, 'Nenhuma câmera conectada ainda. Abra o painel de câmeras (op open_hub) e escaneie o QR com o celular.')
  const cam = action.camera ? findCamera(reg, action.camera) : null
  if (action.camera && !cam) return out(false, `Não achei a câmera "${action.camera}". Câmeras: ${reg.cameras.map((c) => c.name).join(', ') || 'nenhuma'}.`)
  const r = await requestHub(ctx.userId, cmd, {
    ...(cam ? { cameraId: cam.id } : {}),
    ...(action.mode ? { mode: action.mode } : {}),
    ...(action.minutes ? { minutes: action.minutes } : {}),
    ...(action.text ? { question: action.text } : {}),
  }, { make: ctx.make, timeoutMs: action.op === 'describe' || action.op === 'transcribe_last' ? 90_000 : 30_000 })
  if (!r.ok) {
    if (r.error === 'hub_closed') { openHub(); return out(false, 'O painel de câmeras não está aberto neste navegador. Abri numa nova aba; quando as câmeras aparecerem, peça de novo.') }
    return out(false, camErrorText(r.error, 'pt'))
  }
  return out(true, String(r.result.summary ?? 'Feito.'))
}
