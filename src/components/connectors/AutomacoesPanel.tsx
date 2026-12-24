import { useCallback, useEffect, useState } from 'react'
import { Bot, CalendarClock, CheckCircle2, Copy, ExternalLink, Loader2, MessageSquareReply, Sheet, Sparkles, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { callFluxosApps } from '@/lib/fluxos/apps'
import {
  AUTO_UI, callAutomacoes, connState, TELEGRAM_TOKEN_PATTERN,
  type AutoSettings, type AutoStatus, type Booking,
} from '@/lib/negocioAutomacoes/ui'
import type { WaLangR } from '@/lib/whatsappNegocio/receive'

type Opt = { name: string; value: unknown }

/**
 * NEGOCIO_AUTOMACOES · seção "Automações" da tela Conectores → WhatsApp: resposta automática, contatos na Planilha,
 * pedidos de horário, resumo diário (Agendador), bot do Telegram e estado do Instagram/Facebook.
 * Só aparece quando o servidor liga o recurso para a conta (fora da flag a função responde 404 e nada é mostrado).
 */
export function AutomacoesPanel({ lang }: { lang: WaLangR }) {
  const t = AUTO_UI[lang]
  const [status, setStatus] = useState<AutoStatus | null>(null)
  const [hidden, setHidden] = useState(false)
  const [form, setForm] = useState<AutoSettings | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sheets, setSheets] = useState<Opt[] | null>(null)
  const [tabs, setTabs] = useState<Opt[] | null>(null)
  const [token, setToken] = useState('')

  const load = useCallback(async () => {
    const r = await callAutomacoes<AutoStatus & { ok: true }>({ op: 'automacoes_status' })
    if (!r.ok) { setHidden(true); return }
    setStatus(r.data)
    setForm(r.data.settings)
  }, [])
  useEffect(() => { void load() }, [load])

  if (hidden || !status || !form) return null
  const errText = (code?: string) => (code && t.errors[code]) || t.errors.generic
  const set = <K extends keyof AutoSettings>(k: K, v: AutoSettings[K]) => { setForm({ ...form, [k]: v }); setError(null) }
  const sheetsOn = connState(status.connections, 'google-sheets') === 'connected'

  const save = async () => {
    setBusy('save'); setError(null)
    const r = await callAutomacoes<{ ok: true; settings: AutoSettings }>({ op: 'automacoes_save', settings: form })
    setBusy(null)
    if (!r.ok) { const f = r as { code: string; fields?: string[] }; setError(errText(f.fields?.[0] ?? f.code)); return }
    setStatus({ ...status, settings: r.data.settings })
    toast.success(t.saved)
  }

  const loadSheets = async () => {
    setBusy('sheets')
    const r = await callFluxosApps<{ options: Opt[] }>({ op: 'options', app: 'google-sheets', key: 'listSpreadsheets', parameters: {} })
    setBusy(null)
    if (r.ok && r.data) setSheets(r.data.options); else toast.error(r.message)
  }
  const pickSheet = async (id: string) => {
    set('sheet_spreadsheet_id', id || null)
    setTabs(null)
    if (!id) { setForm({ ...form, sheet_spreadsheet_id: null, sheet_worksheet_id: null }); return }
    const r = await callFluxosApps<{ options: Opt[] }>({ op: 'options', app: 'google-sheets', key: 'listWorksheets', parameters: { spreadsheetId: id } })
    if (r.ok && r.data) setTabs(r.data.options); else toast.error(r.message)
  }

  const decide = async (b: Booking, decision: 'confirmed' | 'declined') => {
    setBusy(`bk-${b.id}`)
    const r = await callAutomacoes<{ ok: true; notified: boolean }>({ op: 'booking_decide', id: b.id, decision })
    setBusy(null)
    if (!r.ok) { toast.error(errText((r as { code: string }).code)); return }
    if (!r.data.notified) toast.warning(t.booking.notNotified); else toast.success(decision === 'confirmed' ? t.booking.confirmed : t.booking.declined)
    void load()
  }

  const connectTelegram = async () => {
    const tok = token.trim()
    if (!TELEGRAM_TOKEN_PATTERN.test(tok)) { setError(t.errors.token); return }
    setBusy('tg'); setError(null)
    const r = await callAutomacoes<{ ok: true; telegram: AutoStatus['telegram'] }>({ op: 'telegram_connect', token: tok })
    setBusy(null)
    if (!r.ok) { const f = r as { code: string; fields?: string[] }; setError(errText(f.fields?.[0] ?? f.code)); return }
    setToken('')
    setStatus({ ...status, telegram: r.data.telegram })
  }
  const disconnectTelegram = async () => {
    setBusy('tg')
    const r = await callAutomacoes({ op: 'telegram_disconnect' })
    setBusy(null)
    if (r.ok) setStatus({ ...status, telegram: null }); else toast.error(t.errors.generic)
  }

  const copyPrompt = () => { void navigator.clipboard?.writeText(t.summary.prompt).then(() => toast.success(t.summary.copied)).catch(() => undefined) }
  const metaBadge = (app: string) => {
    const s = connState(status.connections, app)
    return <Badge variant={s === 'connected' ? 'default' : 'outline'}>{s === 'connected' ? t.meta.connected : s === 'pending' ? t.meta.pending : t.meta.missing}</Badge>
  }
  const pending = status.bookings.filter((b) => b.status === 'pending')
  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: form.timezone })

  return (
    <Card className="p-6 space-y-6" data-testid="automacoes-panel">
      <div className="space-y-1">
        <div className="flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" /><h3 className="font-semibold">{t.title}</h3></div>
        <p className="text-sm text-muted-foreground">{t.intro}</p>
      </div>

      <section className="space-y-3">
        <div className="flex items-center gap-2"><MessageSquareReply className="w-4 h-4" /><h4 className="font-medium text-sm">{t.reply.title}</h4></div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.auto_reply} onChange={(e) => set('auto_reply', e.target.checked)} data-testid="auto-reply-toggle" /> {t.reply.on}
        </label>
        <div className="space-y-1.5">
          <Label htmlFor="auto-instr">{t.reply.instructions}</Label>
          <Textarea id="auto-instr" rows={5} maxLength={4000} value={form.instructions} onChange={(e) => set('instructions', e.target.value)} />
          <p className="text-xs text-muted-foreground">{t.reply.instructionsHelp}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="auto-limit">{t.reply.limit}</Label>
            <Input id="auto-limit" type="number" min={1} max={500} className="w-28" value={form.daily_limit} onChange={(e) => set('daily_limit', Number(e.target.value))} />
          </div>
          <p className="text-xs text-muted-foreground pb-2">{t.reply.used(status.usedToday, status.settings.daily_limit)}</p>
        </div>
        <p className="text-xs text-muted-foreground">{t.reply.cost}</p>
      </section>

      <section className="space-y-3 border-t border-border pt-4">
        <div className="flex items-center gap-2"><Sheet className="w-4 h-4" /><h4 className="font-medium text-sm">{t.sheet.title}</h4></div>
        <p className="text-xs text-muted-foreground">{t.sheet.help}</p>
        {!sheetsOn ? <p className="text-sm text-muted-foreground">{t.sheet.notConnected}</p> : (
          <div className="flex flex-wrap items-center gap-2">
            {form.sheet_spreadsheet_id && !sheets && <Badge className="gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {form.sheet_spreadsheet_id.slice(0, 12)}…</Badge>}
            {!sheets && <Button type="button" variant="outline" size="sm" onClick={loadSheets} disabled={busy !== null}>{busy === 'sheets' ? <Loader2 className="w-4 h-4 animate-spin" /> : null}{t.sheet.load}</Button>}
            {sheets && (
              <select aria-label={t.sheet.pick} className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={form.sheet_spreadsheet_id ?? ''} onChange={(e) => void pickSheet(e.target.value)}>
                <option value="">{t.sheet.none}</option>
                {sheets.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.name}</option>)}
              </select>
            )}
            {tabs && (
              <select aria-label={t.sheet.pickTab} className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={form.sheet_worksheet_id ?? ''} onChange={(e) => set('sheet_worksheet_id', e.target.value || null)}>
                <option value="">—</option>
                {tabs.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.name}</option>)}
              </select>
            )}
            {form.sheet_spreadsheet_id && <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, sheet_spreadsheet_id: null, sheet_worksheet_id: null })}>{t.sheet.clear}</Button>}
          </div>
        )}
      </section>

      <section className="space-y-3 border-t border-border pt-4">
        <div className="flex items-center gap-2"><CalendarClock className="w-4 h-4" /><h4 className="font-medium text-sm">{t.booking.title}</h4></div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.booking} onChange={(e) => set('booking', e.target.checked)} /> {t.booking.on}
        </label>
        <div className="space-y-1.5">
          <Label htmlFor="auto-minutes">{t.booking.minutes}</Label>
          <Input id="auto-minutes" type="number" min={15} max={480} step={15} className="w-28" value={form.booking_minutes} onChange={(e) => set('booking_minutes', Number(e.target.value))} />
        </div>
        <p className="text-xs text-muted-foreground">{t.booking.help}</p>
        {pending.length === 0 ? <p className="text-xs text-muted-foreground">{t.booking.empty}</p> : (
          <ul className="space-y-2" data-testid="bookings">
            {pending.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2 text-sm">
                <span>{when(b.starts_at)} · {b.display_name ?? b.contact_id} · {b.title}</span>
                <span className="flex gap-2">
                  <Button size="sm" onClick={() => void decide(b, 'confirmed')} disabled={busy !== null}>{t.booking.confirm}</Button>
                  <Button size="sm" variant="outline" onClick={() => void decide(b, 'declined')} disabled={busy !== null}>{t.booking.decline}</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <Button onClick={() => void save()} disabled={busy !== null} data-testid="automacoes-save">
        {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {busy === 'save' ? t.saving : t.save}
      </Button>

      <section className="space-y-2 border-t border-border pt-4">
        <h4 className="font-medium text-sm">{t.summary.title}</h4>
        <p className="text-xs text-muted-foreground">{t.summary.help}</p>
        <p className="text-sm rounded-md bg-muted/40 p-2">{t.summary.prompt}</p>
        <Button type="button" variant="outline" size="sm" onClick={copyPrompt}><Copy className="w-4 h-4" /> {t.summary.copy}</Button>
      </section>

      <section className="space-y-3 border-t border-border pt-4">
        <div className="flex items-center gap-2"><Bot className="w-4 h-4" /><h4 className="font-medium text-sm">{t.telegram.title}</h4></div>
        {status.telegram ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {t.telegram.connected(status.telegram.username)}</Badge>
            <Button variant="outline" size="sm" onClick={() => void disconnectTelegram()} disabled={busy !== null}><XCircle className="w-4 h-4" /> {t.telegram.disconnect}</Button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">{t.telegram.help}</p>
            <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="text-primary text-xs inline-flex items-center gap-1 hover:underline">{t.telegram.botfather} <ExternalLink className="w-3 h-3" /></a>
            <div className="flex flex-wrap gap-2">
              <Input aria-label={t.telegram.token} type="password" autoComplete="off" spellCheck={false} className="max-w-sm" placeholder="123456789:AA…" value={token} onChange={(e) => { setToken(e.target.value); setError(null) }} />
              <Button type="button" onClick={() => void connectTelegram()} disabled={busy !== null}>{busy === 'tg' ? t.telegram.connecting : t.telegram.connect}</Button>
            </div>
          </div>
        )}
      </section>

      <section className="space-y-2 border-t border-border pt-4">
        <h4 className="font-medium text-sm">{t.meta.title}</h4>
        <div className="flex flex-wrap gap-3 text-sm">
          <span className="flex items-center gap-2">Instagram {metaBadge('instagram')}</span>
          <span className="flex items-center gap-2">Facebook {metaBadge('facebook')}</span>
        </div>
        <p className="text-xs text-muted-foreground">{t.meta.help}</p>
      </section>
    </Card>
  )
}

export default AutomacoesPanel
