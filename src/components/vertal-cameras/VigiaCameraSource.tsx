// Vertal Câmeras dentro do Vigia de Mesas: as câmeras conectadas viram fonte do Vigia (celular, PC, TV ou
// câmeras de segurança pela Ponte). Só aparece com VITE_VERTAL_CAMERAS ligado e a conta liberada; senão, nada.
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { focusRing } from '@/components/site'
import { useAuth } from '@/hooks/useAuth'
import { camerasAllowed } from '@/lib/vertalCameras/flags'
import { loadRegistry } from '@/lib/vertalCameras/registry'
import { openSignal } from '@/lib/vertalCameras/signal'
import { connectViewer } from '@/lib/vertalCameras/rtc'
import { camErrorText, camLang } from '@/lib/vertalCameras/i18n'
import { gate } from '../../../supabase/functions/_shared/vertalCameras/consent'
import { roomChannel } from '../../../supabase/functions/_shared/vertalCameras/pairing'

export function VigiaCameraSource({ onStream, disabled }: { onStream: (s: MediaStream, stop: () => void) => void; disabled?: boolean }) {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const current = useRef<(() => void) | null>(null)
  useEffect(() => () => current.current?.(), [])
  if (!user?.id || !camerasAllowed(user.id)) return null
  const reg = loadRegistry(user.id)
  if (!reg.cameras.length) return null
  const lang = camLang(params.get('lang') ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt'))
  const preferred = params.get('camera')
  const cams = [...reg.cameras].sort((a, b) => (a.id === preferred ? -1 : b.id === preferred ? 1 : 0))

  async function use(id: string) {
    const cam = reg.cameras.find((c) => c.id === id)
    if (!cam) return
    const g = gate(reg.consent, reg.template, 'map')
    if (!g.ok) { setErr(camErrorText(g.code, lang)); return }
    setBusy(id); setErr(null)
    const ch = openSignal(await roomChannel(cam.secret))
    const h = connectViewer({ channel: ch, secret: cam.secret, key: cam.sourceKey, audio: false })
    try {
      const s = await h.stream
      current.current?.()
      current.current = () => { h.close(); ch.close() }
      onStream(s, current.current)
    } catch {
      h.close(); ch.close()
      setErr(camErrorText('camera_offline', lang))
    } finally { setBusy(null) }
  }

  return (
    <div className="space-y-1.5" data-testid="vigia-vcam-source">
      <p className="text-xs text-muted-foreground">{lang === 'pt' ? 'Câmeras Vertal conectadas' : 'Connected Vertal cameras'}</p>
      <div className="flex flex-wrap gap-2">
        {cams.map((c) => (
          <button key={c.id} type="button" disabled={disabled || !!busy} onClick={() => void use(c.id)}
            className={cn('inline-flex min-h-[36px] items-center rounded-md border px-3 text-[13px] font-medium transition-colors disabled:opacity-50', c.id === preferred ? 'border-primary text-primary' : 'border-white/[0.1] text-muted-foreground hover:text-foreground', focusRing)}>
            {busy === c.id ? '…' : c.name}
          </button>
        ))}
      </div>
      {err && <p className="text-xs text-[#e07a66]" role="alert">{err}</p>}
    </div>
  )
}
