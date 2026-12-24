import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Copy, Inbox, Loader2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  APP_SECRET_PATTERN, callWhatsAppNegocio, PHONE_ID_PATTERN, RECEIVE_UI,
  type NegocioHookView, type NegocioStatus, type WaLangR,
} from '@/lib/whatsappNegocio/receive'

/**
 * WHATSAPP_NEGOCIO · seção "Receber mensagens no Vertal Chat" da tela Conectores → WhatsApp.
 * Só aparece quando o servidor liga o recurso para a conta (fora da flag a função responde 404 e nada é mostrado).
 */
export function WhatsAppReceivePanel({ lang }: { lang: WaLangR }) {
  const t = RECEIVE_UI[lang]
  const [status, setStatus] = useState<NegocioStatus | null>(null)
  const [hidden, setHidden] = useState(false)
  const [phone, setPhone] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await callWhatsAppNegocio<NegocioStatus & { ok: true }>({ op: 'status' })
    if (!r.ok) { setHidden(true); return }
    setStatus(r.data)
    if (r.data.hook) setPhone(r.data.hook.phoneNumberId)
  }, [])

  useEffect(() => { void load() }, [load])

  if (hidden || !status) return null
  const hook: NegocioHookView | null = status.hook

  const save = async () => {
    const p = phone.trim(); const s = secret.trim()
    if (!PHONE_ID_PATTERN.test(p)) { setError(t.errors.phone_number_id); return }
    if (!APP_SECRET_PATTERN.test(s)) { setError(t.errors.app_secret); return }
    setBusy('save'); setError(null)
    const r = await callWhatsAppNegocio<{ ok: true; hook: NegocioHookView }>({ op: 'save', phoneNumberId: p, appSecret: s })
    setBusy(null)
    if (!r.ok) { const f = r as { code: string; fields?: string[] }; setError(t.errors[f.fields?.[0] ?? f.code] ?? t.errors.generic); return }
    setSecret('')
    toast.success(t.saved)
    setStatus({ ...status, hook: r.data.hook })
  }

  const remove = async () => {
    setBusy('remove')
    const r = await callWhatsAppNegocio({ op: 'remove' })
    setBusy(null)
    if (!r.ok) { toast.error(t.errors.generic); return }
    toast.success(t.removed)
    setStatus({ ...status, hook: null })
  }

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => toast.success(t.copied)).catch(() => undefined)
  }

  return (
    <Card className="p-6 space-y-4" data-testid="whatsapp-receive-panel">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Inbox className="w-4 h-4 text-primary" />
          <h3 className="font-semibold text-sm">{t.title}</h3>
        </div>
        {hook ? <Badge className="gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {t.on}</Badge> : <Badge variant="outline">{t.off}</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">{t.intro}</p>

      {hook && (
        <div className="space-y-3">
          {([['url', hook.webhookUrl], ['token', hook.verifyToken]] as const).map(([k, v]) => (
            <div key={k} className="space-y-1.5">
              <Label>{k === 'url' ? t.url : t.token}</Label>
              <div className="flex gap-2">
                <Input readOnly value={v} className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
                <Button type="button" variant="outline" size="sm" onClick={() => copy(v)} aria-label={t.copy}><Copy className="w-4 h-4" /></Button>
              </div>
            </div>
          ))}
          <ol className="list-decimal pl-5 space-y-1 text-sm text-muted-foreground">
            {t.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <p className="text-xs text-muted-foreground">{hook.lastEventAt ? t.lastEvent(new Date(hook.lastEventAt).toLocaleString()) : t.noEvent}</p>
        </div>
      )}

      <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void save() }}>
        <div className="space-y-1.5">
          <Label htmlFor="wa-recv-phone">{t.phone}</Label>
          <Input id="wa-recv-phone" inputMode="numeric" autoComplete="off" value={phone} onChange={(e) => { setPhone(e.target.value); setError(null) }} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="wa-recv-secret">{t.secret}</Label>
          <Input id="wa-recv-secret" type="password" autoComplete="off" spellCheck={false} value={secret} onChange={(e) => { setSecret(e.target.value); setError(null) }} />
          <p className="text-xs text-muted-foreground">{t.secretHelp}</p>
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy !== null}>
            {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Inbox className="w-4 h-4" />} {busy === 'save' ? t.saving : t.save}
          </Button>
          {hook && (
            <Button type="button" variant="outline" onClick={remove} disabled={busy !== null}>
              {busy === 'remove' ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />} {t.remove}
            </Button>
          )}
        </div>
      </form>
    </Card>
  )
}

export default WhatsAppReceivePanel
