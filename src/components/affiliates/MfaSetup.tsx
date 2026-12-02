// 2FA por app autenticador (TOTP, Supabase Auth MFA): aviso fixo + ativar (QR + código)
// + confirmar a sessão (aal2) + ver que está ativo. Usado em /affiliate-program e no perfil.
import { useCallback, useEffect, useState } from 'react'
import { ShieldAlert, ShieldCheck, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { supabase } from '@/integrations/supabase/client'
import { AFF_TEXT, type AffLang } from '@/lib/affiliates/v2'

export type MfaState = { loading: boolean; verified: boolean; aal2: boolean; factorId: string | null }

export function useMfaState(): MfaState & { refresh: () => Promise<void> } {
  const [s, set] = useState<MfaState>({ loading: true, verified: false, aal2: false, factorId: null })
  const refresh = useCallback(async () => {
    const [{ data: factors }, { data: aal }] = await Promise.all([
      supabase.auth.mfa.listFactors(),
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ])
    const totp = factors?.totp?.find((f) => f.status === 'verified') ?? null
    set({ loading: false, verified: !!totp, aal2: aal?.currentLevel === 'aal2', factorId: totp?.id ?? null })
  }, [])
  useEffect(() => { refresh().catch(() => set((x) => ({ ...x, loading: false }))) }, [refresh])
  return { ...s, refresh }
}

type Props = { lang: AffLang; mfa: MfaState & { refresh: () => Promise<void> }; onChange?: () => void; compact?: boolean }

export default function MfaSetup({ lang, mfa, onChange, compact }: Props) {
  const t = AFF_TEXT[lang]
  const [enroll, setEnroll] = useState<{ factorId: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const start = async () => {
    setBusy(true)
    setMsg(null)
    try {
      // Tentativas antigas não confirmadas atrapalham um novo cadastro: remove só as não verificadas.
      const { data: factors } = await supabase.auth.mfa.listFactors()
      for (const f of factors?.all ?? []) {
        if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id })
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Vertal ${new Date().toISOString().slice(0, 10)}`, issuer: 'Vertal' })
      if (error || !data) throw error ?? new Error('enroll')
      setEnroll({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const verify = async (factorId: string) => {
    setBusy(true)
    setMsg(null)
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
    setBusy(false)
    if (error) { setMsg(t.mfaWrong); return }
    setEnroll(null)
    setCode('')
    setMsg(t.mfaDone)
    await mfa.refresh()
    onChange?.()
  }

  if (mfa.loading) return <div className="rounded-2xl border border-white/[0.06] bg-card/50 p-5"><Loader2 className="h-5 w-5 animate-spin" /></div>

  if (mfa.verified && mfa.aal2) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5" data-testid="aff-mfa-on">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
        <div>
          <p className="font-medium text-foreground">{t.mfaOn}</p>
          {!compact && <p className="text-sm text-muted-foreground">{t.mfaOnBody}</p>}
          {msg && <p className="mt-1 text-sm text-emerald-500">{msg}</p>}
        </div>
      </div>
    )
  }

  const codeInput = (factorId: string) => (
    <form className="mt-3 flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); void verify(factorId) }}>
      <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder={t.mfaCode} aria-label={t.mfaCode}
        value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      <Button type="submit" disabled={busy || code.length !== 6}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t.mfaVerify}</Button>
    </form>
  )

  return (
    <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-5" role="alert" data-testid="aff-mfa-notice">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-foreground">{mfa.verified ? t.mfaOn : t.mfaTitle}</p>
          <p className="text-sm text-muted-foreground">{mfa.verified ? t.mfaStepUp : t.mfaBody}</p>
          {mfa.verified && mfa.factorId && codeInput(mfa.factorId)}
          {!mfa.verified && !enroll && (
            <Button className="mt-3" onClick={start} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : t.mfaCta}
            </Button>
          )}
          {!mfa.verified && enroll && (
            <div className="mt-3 space-y-2">
              <p className="text-sm text-muted-foreground">{t.mfaScan}</p>
              <img src={enroll.qr} alt="QR code" className="h-44 w-44 rounded-lg bg-white p-2" />
              <p className="text-xs text-muted-foreground">{t.mfaManual} <code className="select-all break-all text-foreground">{enroll.secret}</code></p>
              {codeInput(enroll.factorId)}
            </div>
          )}
          {msg && <p className="mt-2 text-sm text-amber-600">{msg}</p>}
        </div>
      </div>
    </div>
  )
}
