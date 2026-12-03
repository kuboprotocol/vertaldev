// Em qualquer página: guarda o ?ref= (primeiro toque, 90 dias) e registra o clique;
// depois do login (inclusive Google), aplica o código guardado na conta nova.
import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { storeReferralCode } from '@/lib/referral'
import { claimStoredReferral, recordReferralClick } from '@/lib/affiliates/v2'

export default function ReferralTracker() {
  const location = useLocation()
  const { user } = useAuth()
  const claimedFor = useRef<string | null>(null)

  useEffect(() => {
    const code = new URLSearchParams(location.search).get('ref') ?? ''
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(code)) return
    storeReferralCode(code)
    recordReferralClick(code, 'vertal_dev')
  }, [location.search])

  useEffect(() => {
    if (!user?.id || claimedFor.current === user.id) return
    claimedFor.current = user.id
    // Só tem efeito em conta criada há pouco e sem indicação (o servidor confere).
    void claimStoredReferral().catch(() => undefined)
  }, [user?.id])

  return null
}
