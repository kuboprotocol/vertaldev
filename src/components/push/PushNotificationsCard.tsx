// WEB_PUSH · "Notificações no celular" no Perfil (/profile#notificacoes). docs/PUSH-VERTAL-DEV.md.
// Só aparece quando o servidor libera a conta (flag VERTAL_WEB_PUSH + VERTAL_WEB_PUSH_USER_IDS); fora disso, nada.
import { useEffect, useState } from 'react'
import { Bell, BellOff, Loader2, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  type DeviceState, deviceState, disableOnThisDevice, enableOnThisDevice, fetchPushStatus, type PushSettingsView,
  refreshThisDevice, savePushSettings, sendTestPush, type WebPushStatus,
} from '@/lib/webPush/client'

const KINDS: Array<{ key: keyof PushSettingsView; label: string; hint: string }> = [
  { key: 'reminders', label: 'Lembretes e compromissos', hint: 'Na hora marcada no Vertal Chat' },
  { key: 'chat_tasks', label: 'Tarefas agendadas do Vertal Chat', hint: 'Quando terminam ou dão erro' },
  { key: 'messages', label: 'Mensagens do WhatsApp e Telegram', hint: 'Mensagem nova e pedido de horário' },
  { key: 'builds', label: 'Builds e publicações', hint: 'Quando um build termina' },
  { key: 'show_preview', label: 'Mostrar o texto das mensagens', hint: 'Aparece na tela bloqueada' },
]

const STATE_TEXT: Record<DeviceState, string> = {
  on: 'Ligado neste aparelho.',
  off: 'Desligado neste aparelho.',
  denied: 'O navegador está bloqueando as notificações do vertal.dev. Libere em Configurações do site → Notificações e volte aqui.',
  unsupported: 'Este navegador não recebe notificações por push. No Android use o Chrome; no computador, Chrome, Edge ou Firefox.',
  ios_needs_home_screen: 'No iPhone e no iPad: toque em Compartilhar → Adicionar à Tela de Início, abra o Vertal por lá e ligue aqui (iOS 16.4 ou mais novo).',
}

export function PushNotificationsCard() {
  const [status, setStatus] = useState<WebPushStatus | null>(null)
  const [device, setDevice] = useState<DeviceState | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    void (async () => {
      const s = await fetchPushStatus()
      if (!alive) return
      setStatus(s)
      if (!s.enabled || !s.publicKey) return
      await refreshThisDevice(s.publicKey)
      if (alive) setDevice(await deviceState())
    })()
    return () => {
      alive = false
    }
  }, [])

  const shown = Boolean(status?.enabled && status.publicKey)
  useEffect(() => {
    if (shown && window.location.hash === '#notificacoes') document.getElementById('notificacoes')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [shown])

  if (!shown || !status?.publicKey) return null
  const settings = status.settings

  const turnOn = async () => {
    setBusy(true)
    const r = await enableOnThisDevice(status.publicKey!)
    setBusy(false)
    if (r === 'error') toast.error('Não deu para ligar agora. Tente de novo.')
    else if (r === 'on') toast.success('Avisos ligados neste aparelho.')
    setDevice(r === 'error' ? await deviceState() : r)
    setStatus(await fetchPushStatus())
  }

  const turnOff = async () => {
    setBusy(true)
    await disableOnThisDevice()
    setBusy(false)
    setDevice(await deviceState())
    setStatus(await fetchPushStatus())
  }

  const toggleKind = async (key: keyof PushSettingsView, value: boolean) => {
    if (!settings) return
    setStatus({ ...status, settings: { ...settings, [key]: value } })
    const saved = await savePushSettings({ [key]: value })
    if (!saved) {
      toast.error('Não salvou. Tente de novo.')
      setStatus({ ...status, settings })
    }
  }

  const test = async () => {
    setBusy(true)
    const r = await sendTestPush()
    setBusy(false)
    if (r.ok) toast.success(r.sent > 1 ? `Aviso de teste enviado para ${r.sent} aparelhos.` : 'Aviso de teste enviado.')
    else toast.error('O aviso de teste não saiu. Confira se os avisos estão ligados neste aparelho.')
  }

  return (
    <section id="notificacoes" aria-labelledby="push-title" className="rounded-2xl border border-white/[0.06] bg-card/50 p-6 space-y-5" data-testid="push-card">
      <div className="flex items-start gap-3">
        <Bell className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0">
          <h3 id="push-title" className="font-semibold text-foreground">Notificações no celular</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            O Vertal avisa você mesmo com o site fechado. {status.devices ? `${status.devices} aparelho(s) ligado(s).` : ''}
          </p>
        </div>
      </div>

      {device && <p className="text-sm text-foreground/90" role="status">{STATE_TEXT[device]}</p>}

      <div className="flex flex-wrap gap-2">
        {device === 'on' ? (
          <>
            <Button variant="secondary" onClick={test} disabled={busy} data-testid="push-test">
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}Mandar um aviso de teste
            </Button>
            <Button variant="ghost" onClick={turnOff} disabled={busy} data-testid="push-off">
              <BellOff className="mr-2 h-4 w-4" />Desligar neste aparelho
            </Button>
          </>
        ) : device === 'off' || device === 'denied' ? (
          <Button onClick={turnOn} disabled={busy} data-testid="push-on">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Bell className="mr-2 h-4 w-4" />}Ligar neste aparelho
          </Button>
        ) : null}
      </div>

      {settings && (
        <ul className="divide-y divide-border/50 rounded-xl border border-border/50">
          {KINDS.map((k) => (
            <li key={k.key} className="flex items-center gap-4 px-4 py-3">
              <label htmlFor={`push-${k.key}`} className="min-w-0 flex-1 cursor-pointer">
                <span className="block text-sm font-medium text-foreground">{k.label}</span>
                <span className="block text-xs text-muted-foreground">{k.hint}</span>
              </label>
              <Switch id={`push-${k.key}`} checked={settings[k.key]} onCheckedChange={(v) => void toggleKind(k.key, v)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
