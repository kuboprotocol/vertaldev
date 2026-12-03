// Configurações da conta (perfil): mesmo aviso de 2FA do programa de afiliados,
// só para contas no programa único (affiliates_v2).
import { useEffect, useState } from 'react'
import MfaSetup, { useMfaState } from '@/components/affiliates/MfaSetup'
import { AFF_TEXT, affLang, fetchAffAccess } from '@/lib/affiliates/v2'

export default function AffiliateMfaSettingsNotice() {
  const [on, setOn] = useState(false)
  const mfa = useMfaState()
  const lang = affLang()
  useEffect(() => { fetchAffAccess().then((a) => setOn(a.affiliates_v2)).catch(() => setOn(false)) }, [])
  if (!on) return null
  return (
    <section aria-label={AFF_TEXT[lang].settingsTitle} className="space-y-2" data-testid="profile-mfa">
      <h2 className="text-sm font-medium text-muted-foreground">{AFF_TEXT[lang].settingsTitle}</h2>
      <MfaSetup lang={lang} mfa={mfa} compact />
    </section>
  )
}
