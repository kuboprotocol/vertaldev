// /affiliate-program para contas no programa único (affiliates_v2).
// Passo de cadastro (país) → aviso fixo de 2FA → link → números → conta de recebimento.
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Copy, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import MfaSetup, { useMfaState } from '@/components/affiliates/MfaSetup'
import {
  AFF_SITES, AFF_TEXT, affLang, enrollAffiliate, fetchAffDashboard, fetchConnectStatus, formatBrl,
  startConnectOnboarding, type AffDashboard,
} from '@/lib/affiliates/v2'

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-card/50 p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-foreground">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export default function AffiliateV2Dashboard() {
  const lang = affLang()
  const t = AFF_TEXT[lang]
  const mfa = useMfaState()
  const [params, setParams] = useSearchParams()
  const [d, setD] = useState<AffDashboard | null>(null)
  const [country, setCountry] = useState<'BR' | 'XX'>('BR')
  const [busy, setBusy] = useState(false)
  const [site, setSite] = useState<(typeof AFF_SITES)[number]['id']>('vertal_dev')

  const load = useCallback(async () => {
    try { setD(await fetchAffDashboard()) } catch (e) { toast.error(e instanceof Error ? e.message : String(e)) }
  }, [])
  useEffect(() => { void load() }, [load])

  // Volta do cadastro da Stripe: atualiza o estado da conta.
  useEffect(() => {
    if (!params.get('connect')) return
    fetchConnectStatus().finally(() => { void load(); params.delete('connect'); setParams(params, { replace: true }) })
  }, [params, setParams, load])

  if (!d) return <div className="py-16"><Loader2 className="h-6 w-6 animate-spin" /></div>

  const mfaReady = mfa.verified && mfa.aal2
  const isBR = (d.country ?? 'BR') === 'BR'
  const link = d.code ? AFF_SITES.find((s) => s.id === site)!.url(d.code) : ''
  const b = d.balance ?? { held: 0, available: 0, paid: 0, reversed: 0, blocked: 0, total: 0 }

  const enroll = async () => {
    setBusy(true)
    const r = await enrollAffiliate(country === 'BR' ? 'BR' : 'XX')
    setBusy(false)
    if (!r.ok) { toast.error(r.reason ?? 'error'); return }
    await load()
  }

  const connect = async () => {
    setBusy(true)
    const r = await startConnectOnboarding()
    setBusy(false)
    if (r.url) { window.location.href = r.url; return }
    toast.error(r.error === 'mfa_required' || r.error === 'mfa_session_required' ? t.payoutNeedsMfa : r.error ?? 'error')
  }

  return (
    <div className="space-y-6" data-testid="aff-v2">
      <p className="max-w-2xl text-muted-foreground">{t.subtitle}</p>

      {/* Aviso fixo de 2FA: some só quando o app autenticador está ativo e confirmado nesta sessão. */}
      <MfaSetup lang={lang} mfa={mfa} onChange={load} />

      {!d.enrolled ? (
        <section className="rounded-2xl border border-white/[0.06] bg-card/50 p-6" data-testid="aff-enroll">
          <h2 className="text-lg font-semibold text-foreground">{t.enrollTitle}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.enrollBody}</p>
          <Label className="mt-5 block text-sm">{t.country}</Label>
          <RadioGroup className="mt-2" value={country} onValueChange={(v) => setCountry(v as 'BR' | 'XX')}>
            <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="BR" /> {t.countryBR}</label>
            <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="XX" /> {t.countryOther}</label>
          </RadioGroup>
          <div className="mt-4 text-xs text-muted-foreground" data-testid="aff-terms">
            <p className="font-medium text-foreground/80">{t.termsTitle}</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">{(t.terms as readonly string[]).map((line) => <li key={line}>{line}</li>)}</ul>
          </div>
          <Button className="mt-4" onClick={enroll} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t.enrollCta}</Button>
        </section>
      ) : (
        <>
          <section className="rounded-2xl border border-white/[0.06] bg-card/50 p-6">
            <h2 className="text-sm font-medium text-muted-foreground">{t.yourLink}</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {AFF_SITES.map((s) => (
                <button key={s.id} type="button" onClick={() => setSite(s.id)}
                  className={`rounded-full border px-3 py-1 text-xs ${site === s.id ? 'border-foreground text-foreground' : 'border-white/10 text-muted-foreground'}`}>
                  {s.label}
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-muted px-3 py-2 text-sm">{link}</code>
              <Button variant="outline" size="sm" onClick={() => { void navigator.clipboard.writeText(link); toast.success(t.copied) }}>
                <Copy className="mr-1 h-4 w-4" /> {t.copy}
              </Button>
            </div>
          </section>

          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <Stat label={t.clicks} value={String(d.clicks ?? 0)} />
            <Stat label={t.referred} value={String(d.referred ?? 0)} />
            <Stat label={t.held} value={formatBrl(b.held)} hint={t.heldHint(d.hold_days ?? 30)} />
            <Stat label={t.available} value={formatBrl(Math.max(0, b.available))} hint={isBR ? t.availableHint(formatBrl(d.min_payout_brl_cents ?? 5000)) : undefined} />
            <Stat label={t.paid} value={formatBrl(b.paid)} />
          </div>

          {!d.payouts_auto && <p className="text-sm text-muted-foreground">{t.recordOnly}</p>}

          <section className="rounded-2xl border border-white/[0.06] bg-card/50 p-6" data-testid="aff-payout">
            <h2 className="text-lg font-semibold text-foreground">{t.payoutTitle}</h2>
            {isBR ? (
              <>
                <p className="mt-1 text-sm text-muted-foreground">{t.payoutBody}</p>
                {d.connect?.payouts_enabled ? (
                  <p className="mt-3 text-sm font-medium text-emerald-500">{t.payoutReady}</p>
                ) : (
                  <>
                    {d.connect?.connected && d.connect.requirements_due > 0 && (
                      <p className="mt-3 text-sm text-amber-600">{t.payoutPending(d.connect.requirements_due)}</p>
                    )}
                    <Button className="mt-4" onClick={connect} disabled={busy || !mfaReady} data-testid="aff-connect">
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : d.connect?.connected ? t.payoutContinue : t.payoutCta}
                    </Button>
                    {!mfaReady && <p className="mt-2 text-xs text-amber-600">{t.payoutNeedsMfa}</p>}
                  </>
                )}
              </>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">{t.foreignBody}</p>
            )}
          </section>

          <section className="rounded-2xl border border-white/[0.06] bg-card/50 p-6">
            <h2 className="text-lg font-semibold text-foreground">{t.history}</h2>
            {(d.recent ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">{t.none}</p>
            ) : (
              <ul className="mt-3 divide-y divide-white/[0.06] text-sm">
                {(d.recent ?? []).map((r, i) => (
                  <li key={i} className="flex items-center justify-between py-2">
                    <span className="text-foreground">{t.type[r.entry_type] ?? r.entry_type} · <span className="text-muted-foreground">{r.product}</span></span>
                    <span className="tabular-nums">{formatBrl(r.commission_minor)} <span className="text-xs text-muted-foreground">({t.status[r.status] ?? r.status})</span></span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 text-xs text-muted-foreground" data-testid="aff-terms">
            <p className="font-medium text-foreground/80">{t.termsTitle}</p>
            <ul className="mt-1 list-disc space-y-1 pl-4">{(t.terms as readonly string[]).map((line) => <li key={line}>{line}</li>)}</ul>
          </div>
          </section>
        </>
      )}
    </div>
  )
}
