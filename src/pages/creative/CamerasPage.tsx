// Vertal Câmeras · Hub (/creative/cameras), subpágina do Painel Criativo, flag VITE_VERTAL_CAMERAS.
// Lista as câmeras conectadas (aparelhos e câmeras de segurança pela Ponte), ao vivo, gravação local, mapear,
// regras, gravações e o checklist de LGPD. Com ?chat=1 abre o MESMO Vertal Chat com um preset de câmeras.
import { useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Bell, MessageSquare, ShieldCheck, X } from 'lucide-react'
import { AppShell, AppTopBar, PanelHeader, focusRing, secondaryButton, surface } from '@/components/site'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { VertalChat } from '@/components/vertal-chat/VertalChat'
import type { VertalChatPreset } from '@/components/vertal-chat/chatPreset'
import { CAMERAS_ROUTE, camerasAllowed, isCamerasEnabled } from '@/lib/vertalCameras/flags'
import { CAM_UI, camLang, type CamLang } from '@/lib/vertalCameras/i18n'
import { useCamerasHub } from '@/components/vertal-cameras/useCamerasHub'
import { CameraTile, ConnectPanel, PriceTable, PrivacyPanel, RecordingsPanel, RulesPanel, TemplatesPanel } from '@/components/vertal-cameras/HubPanels'
import { VIGIA_MESAS_ROUTE } from '@/lib/vigiaMesas/flags'

type Tab = 'cameras' | 'connect' | 'templates' | 'rules' | 'recordings' | 'privacy'
const TABS: Tab[] = ['cameras', 'connect', 'templates', 'rules', 'recordings', 'privacy']

function useLang(): CamLang {
  const [params] = useSearchParams()
  return camLang(params.get('lang') ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt'))
}

export default function CamerasPage() {
  if (!isCamerasEnabled()) return <Navigate to="/creative" replace />
  return <CamerasGate />
}

export function CamerasGate({ allowedOverride }: { allowedOverride?: boolean } = {}) {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const allowed = allowedOverride ?? camerasAllowed(user?.id)
  if (!allowed || !user?.id) return <Navigate to="/creative" replace />
  return params.get('chat') === '1' ? <CamerasChat /> : <CamerasHubView userId={user.id} email={user.email ?? ''} />
}

const CHAT_STARTERS = {
  pt: ['Quais câmeras estão conectadas?', 'Grave a câmera do caixa por 30 minutos', 'O que está acontecendo na entrada agora?', 'Avise quando alguém entrar depois das 22h'],
  en: ['Which cameras are connected?', 'Record the till camera for 30 minutes', 'What is happening at the entrance right now?', 'Alert me when someone enters after 10pm'],
}

function CamerasChat() {
  const lang = useLang()
  const t = CAM_UI[lang]
  const preset = useMemo<VertalChatPreset>(() => ({
    name: t.title,
    greeting: (name) => (lang === 'pt' ? `Olá${name ? `, ${name}` : ''}. O que você quer que as câmeras façam?` : `Hi${name ? `, ${name}` : ''}. What should the cameras do?`),
    placeholder: lang === 'pt' ? 'Ex.: grave tudo da entrada até as 18h' : 'E.g. record the entrance until 6pm',
    disclaimer: lang === 'pt' ? 'Deixe o painel de câmeras aberto em outra aba: é ele que grava e vê as câmeras.' : 'Keep the cameras panel open in another tab: it does the recording and watching.',
    starters: CHAT_STARTERS[lang].map((s) => ({ label: s, text: s })),
    suggestions: CHAT_STARTERS[lang].slice(0, 2).map((s) => ({ title: s, text: s })),
  }), [t, lang])
  return <VertalChat preset={preset} />
}

export function CamerasHubView({ userId, email }: { userId: string; email: string }) {
  const lang = useLang()
  const t = CAM_UI[lang]
  const hub = useCamerasHub(userId, lang)
  const [tab, setTab] = useState<Tab>(hub.reg.cameras.length ? 'cameras' : 'connect')
  const [notify, setNotify] = useState<NotificationPermission | 'unsupported'>(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)
  const restaurant = hub.reg.template === 'restaurante'

  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: '/creative', label: t.back }} title={t.title} />}>
      <PanelHeader
        title={t.title}
        description={t.description}
        actions={<a href={`${CAMERAS_ROUTE}?chat=1`} target="_blank" rel="noreferrer" className={secondaryButton}><MessageSquare className="h-4 w-4" aria-hidden />{t.openChat}</a>}
      />

      <div role="tablist" aria-label={t.title} className="mb-5 flex flex-wrap gap-1 border-b border-white/[0.06] pb-3">
        {TABS.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={cn('min-h-[40px] rounded-md px-3.5 text-[14px] font-medium transition-colors', tab === id ? 'bg-foreground/[0.08] text-foreground' : 'text-muted-foreground hover:text-foreground', focusRing)}>
            {t.tabs[id]}{id === 'cameras' && hub.reg.cameras.length ? ` · ${hub.reg.cameras.length}` : ''}
          </button>
        ))}
      </div>

      {hub.notices.length > 0 && (
        <ul className="mb-5 space-y-2" aria-live="polite">
          {hub.notices.slice(0, 4).map((n) => (
            <li key={n.id} className={cn(surface.panel, 'flex items-start gap-2 p-3 text-[14px]', n.tone === 'alert' && 'border-[#e0533d]/60')}>
              <span className="flex-1">{n.text}</span>
              <button type="button" aria-label="OK" className={cn('rounded p-0.5 text-muted-foreground', focusRing)} onClick={() => hub.dismissNotice(n.id)}><X className="h-4 w-4" aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}

      {tab === 'cameras' && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            {hub.reg.cameras.length === 0 ? (
              <p className={cn(surface.panel, 'p-6 text-[15px] text-muted-foreground')}>{t.empty}</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {hub.reg.cameras.map((c) => (
                  <CameraTile key={c.id} cam={c} hub={hub} t={t} lang={lang} vigiaHref={restaurant ? `${VIGIA_MESAS_ROUTE}?camera=${c.id}` : undefined} />
                ))}
              </div>
            )}
          </div>
          <aside className="min-w-0 space-y-4">
            {hub.meterView && <p className={cn(surface.panel, 'p-4 text-[13px]')} role="status">{t.meter(hub.meterView.owed, hub.meterView.charging)}{hub.meterView.balance !== null ? ` · saldo ${hub.meterView.balance}` : ''}</p>}
            {!hub.server.ok && <p className={cn(surface.panel, 'p-4 text-[13px] text-muted-foreground')}>{lang === 'pt' ? 'Servidor das câmeras desligado para esta conta: ver ao vivo, gravar no navegador e mapear funcionam; descrever, transcrever, e-mail e créditos não.' : 'Cameras server is off for this account: live view, in-browser recording and mapping work; describe, transcribe, email and credits do not.'}</p>}
            <div className={cn(surface.panel, 'space-y-2 p-4')}>
              <p className="text-[13px] font-medium">{lang === 'pt' ? 'Preços (créditos)' : 'Prices (credits)'}{hub.server.ok && !hub.server.charge ? (lang === 'pt' ? ' · cobrança desligada' : ' · charging off') : ''}</p>
              <PriceTable prices={hub.server.prices} lang={lang} />
            </div>
            {notify !== 'unsupported' && notify !== 'granted' && (
              <button type="button" className={secondaryButton} disabled={notify === 'denied'} onClick={() => void Notification.requestPermission().then(setNotify)}>
                <Bell className="h-4 w-4" aria-hidden />{lang === 'pt' ? 'Avisos no computador' : 'Desktop alerts'}
              </button>
            )}
          </aside>
        </div>
      )}
      {tab === 'connect' && <ConnectPanel hub={hub} t={t} lang={lang} />}
      {tab === 'templates' && <TemplatesPanel hub={hub} t={t} lang={lang} />}
      {tab === 'rules' && <RulesPanel hub={hub} t={t} lang={lang} />}
      {tab === 'recordings' && <RecordingsPanel hub={hub} t={t} userId={userId} lang={lang} />}
      {tab === 'privacy' && <PrivacyPanel hub={hub} t={t} lang={lang} userEmail={email} />}

      <p className="mt-8 flex max-w-3xl items-start gap-2 text-[13px] leading-relaxed text-muted-foreground" data-testid="vcam-privacy">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{t.privacyFoot}
      </p>
    </AppShell>
  )
}
