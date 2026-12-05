// Vigia de Mesas (IA): subpágina do Painel Criativo (/creative/vigia-mesas), flag VITE_VERTAL_VIGIA_MESAS.
// A câmera que o restaurante já tem mostra mesas livres (verde), ocupadas com cronômetro (vermelho) e por
// limpar (amarelo), avisa quando o cliente espera garçom e quando a mesa vaga não foi limpa, prevê a próxima
// mesa para quem espera na entrada e monta o relatório de garçons por hora. Tudo no navegador.
// Com ?chat=1 abre o MESMO Vertal Chat com um preset que pede o app de monitoramento de mesas.
import { useMemo, useRef, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Bell, MessageSquare, ShieldCheck, Volume2, VolumeX } from 'lucide-react'
import { AppShell, AppTopBar, PanelHeader, focusRing, primaryButton, secondaryButton, surface } from '@/components/site'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { VertalChat } from '@/components/vertal-chat/VertalChat'
import type { VertalChatPreset } from '@/components/vertal-chat/chatPreset'
import { isVigiaMesasEnabled, vigiaMesasAllowed, VIGIA_MESAS_ROUTE } from '@/lib/vigiaMesas/flags'
import { VIGIA_MESAS_APP_BRIEF, VM_UI, vmLang, type VmTexts } from '@/lib/vigiaMesas/i18n'
import { demoZones } from '@/lib/vigiaMesas/demo'
import type { Pt, ZoneKind } from '@/lib/vigiaMesas/geometry'
import { useVigiaMesas, type SourceKind } from '@/components/vigia-mesas/useVigiaMesas'
import { Stage } from '@/components/vigia-mesas/Stage'
import { ZoneDrawLayer, ZoneList, newZoneId, nextZoneName, type DrawMode } from '@/components/vigia-mesas/ZoneEditor'
import { AlertsBlock, LogBlock, QueueBlock, ReportPanel, SettingsPanel, TablesBlock } from '@/components/vigia-mesas/Panels'
import { VigiaCameraSource } from '@/components/vertal-cameras/VigiaCameraSource' // VERTAL_CAMERAS: não desenha nada com a flag desligada

type Tab = 'live' | 'zones' | 'report' | 'settings'
const TABS: Tab[] = ['live', 'zones', 'report', 'settings']
const SOURCES: SourceKind[] = ['demo', 'webcam', 'file', 'ip']

function useTexts(): VmTexts {
  const [params] = useSearchParams()
  return VM_UI[vmLang(params.get('lang') ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt'))]
}

export default function VigiaMesasPage() {
  // Flag desligada: a subpágina não existe (volta para o Painel Criativo).
  if (!isVigiaMesasEnabled()) return <Navigate to="/creative" replace />
  return <VigiaMesasGate />
}

/** Só abre para as contas liberadas (VITE_VERTAL_VIGIA_MESAS_USER_IDS; vazio = só o Laércio). */
export function VigiaMesasGate({ allowedOverride }: { allowedOverride?: boolean } = {}) {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const allowed = allowedOverride ?? vigiaMesasAllowed(user?.id)
  if (!allowed) return <Navigate to="/creative" replace />
  return params.get('chat') === '1' ? <VigiaMesasChat /> : <VigiaMesasTool userId={user?.id ?? null} />
}

/** O mesmo Vertal Chat, com o pedido do app de monitoramento de mesas pronto (mensagem normal, sem mexer no motor). */
function VigiaMesasChat() {
  const t = useTexts()
  const preset = useMemo<VertalChatPreset>(() => ({
    name: t.chat.name,
    greeting: (name) => t.chat.greeting(name),
    placeholder: t.chat.placeholder,
    disclaimer: t.chat.disclaimer,
    starters: [{ label: t.chat.starterLabel, text: VIGIA_MESAS_APP_BRIEF }],
    suggestions: [{ title: t.chat.suggestionTitle, text: VIGIA_MESAS_APP_BRIEF }],
  }), [t])
  return <VertalChat preset={preset} />
}

export function VigiaMesasTool({ userId }: { userId: string | null }) {
  const t = useTexts()
  const videoRef = useRef<HTMLVideoElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const media = useMemo(() => ({ video: videoRef, image: imageRef }), [])
  const vm = useVigiaMesas(userId, media, t)

  const [tab, setTab] = useState<Tab>('live')
  const [pick, setPick] = useState<SourceKind>('demo')
  const [fileUrl, setFileUrl] = useState<string | null>(null)
  const [ipUrl, setIpUrl] = useState('')
  const [mode, setMode] = useState<DrawMode>('rect')
  const [kind, setKind] = useState<ZoneKind>('mesa')
  const [draft, setDraft] = useState<Pt[]>([])
  const [notify, setNotify] = useState<NotificationPermission | 'unsupported'>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  )

  const canStart = pick === 'demo' || pick === 'webcam' || (pick === 'file' && !!fileUrl) || (pick === 'ip' && /^https?:\/\//i.test(ipUrl.trim()))
  const errorText = vm.error === 'cam' ? t.source.camError : vm.error === 'model' ? t.source.modelError : vm.error === 'cors' ? t.source.corsError : null
  const visibleEvents = vm.source === 'demo' ? vm.demoEvents : vm.events
  const showStage = tab === 'live' || tab === 'zones'

  const seg = (active: boolean) =>
    cn(
      'inline-flex min-h-[36px] items-center rounded-md border px-3 text-[13px] font-medium transition-colors disabled:opacity-50',
      active ? 'border-primary text-primary' : 'border-white/[0.1] text-muted-foreground hover:text-foreground',
      focusRing,
    )

  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: '/creative', label: t.back }} title={t.title} />}>
      <PanelHeader
        title={t.title}
        description={t.description}
        actions={
          <a href={`${VIGIA_MESAS_ROUTE}?chat=1`} className={secondaryButton}>
            <MessageSquare className="h-4 w-4" aria-hidden />
            {t.openChat}
          </a>
        }
      />

      <div role="tablist" aria-label={t.title} className="mb-5 flex flex-wrap gap-1 border-b border-white/[0.06] pb-3">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => { setTab(id); setDraft([]) }}
            className={cn(
              'min-h-[40px] rounded-md px-3.5 text-[14px] font-medium transition-colors',
              tab === id ? 'bg-foreground/[0.08] text-foreground' : 'text-muted-foreground hover:text-foreground',
              focusRing,
            )}
          >
            {t.tabs[id]}
          </button>
        ))}
      </div>

      <div className={cn('grid gap-5', showStage && 'lg:grid-cols-[minmax(0,1fr)_360px]')}>
        {/* O palco fica montado em todas as abas para a câmera não desligar ao trocar de aba. */}
        <div className={cn('min-w-0 space-y-4', !showStage && 'hidden')}>
          <Stage
            t={t}
            source={vm.source}
            running={vm.running}
            aspect={vm.aspect}
            zones={tab === 'zones' ? vm.zones : vm.activeZones}
            engine={vm.engine}
            now={vm.now}
            detections={vm.detections}
            sim={vm.sim}
            videoRef={videoRef}
            imageRef={imageRef}
          >
            {tab === 'zones' && (
              <ZoneDrawLayer
                zones={vm.zones}
                onAdd={(z) => vm.saveZones([...vm.zones, z])}
                mode={mode}
                kind={kind}
                t={t}
                draft={draft}
                setDraft={setDraft}
              />
            )}
          </Stage>

          {tab === 'live' && (
            <div className={cn(surface.panel, 'space-y-3 p-4')}>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t.source.title}>
                {SOURCES.map((s) => (
                  <button key={s} type="button" aria-pressed={pick === s} className={seg(pick === s)} onClick={() => setPick(s)}>
                    {t.source[s]}
                  </button>
                ))}
              </div>
              {pick === 'file' && (
                <input
                  type="file"
                  accept="video/*"
                  aria-label={t.source.file}
                  className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-white/[0.1] file:bg-transparent file:px-3 file:py-1.5 file:text-foreground"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (fileUrl) URL.revokeObjectURL(fileUrl)
                    setFileUrl(f ? URL.createObjectURL(f) : null)
                  }}
                />
              )}
              {pick === 'ip' && (
                <div className="space-y-1">
                  <input
                    type="url"
                    inputMode="url"
                    value={ipUrl}
                    onChange={(e) => setIpUrl(e.target.value)}
                    placeholder={t.source.ipPlaceholder}
                    aria-label={t.source.ipPlaceholder}
                    autoComplete="off"
                    className={cn('w-full rounded-md border border-white/[0.1] bg-transparent px-3 py-2 text-sm', focusRing)}
                  />
                  <p className="text-xs text-muted-foreground">{t.source.ipHint}</p>
                </div>
              )}
              {pick === 'demo' && <p className="text-xs text-muted-foreground">{t.source.demoNote}</p>}
              <VigiaCameraSource disabled={vm.running || vm.loading} onStream={(stream) => { setPick('webcam'); void vm.start('webcam', { stream }) }} />{/* VERTAL_CAMERAS */}
              <div className="flex flex-wrap items-center gap-2">
                {vm.running ? (
                  <button type="button" className={secondaryButton} onClick={vm.stop}>{t.source.stop}</button>
                ) : (
                  <button
                    type="button"
                    className={primaryButton}
                    disabled={!canStart || vm.loading}
                    onClick={() => void vm.start(pick, { fileUrl: fileUrl ?? undefined, ipUrl: ipUrl.trim() || undefined })}
                  >
                    {t.source.start}
                  </button>
                )}
                <button type="button" className={seg(vm.sound)} aria-pressed={vm.sound} onClick={() => vm.setSound(!vm.sound)}>
                  {vm.sound ? <Volume2 className="mr-1.5 h-4 w-4" aria-hidden /> : <VolumeX className="mr-1.5 h-4 w-4" aria-hidden />}
                  {t.alerts.sound}
                </button>
                {notify !== 'unsupported' && (
                  <button
                    type="button"
                    className={seg(notify === 'granted')}
                    disabled={notify !== 'default'}
                    onClick={() => void Notification.requestPermission().then(setNotify)}
                  >
                    <Bell className="mr-1.5 h-4 w-4" aria-hidden />
                    {notify === 'granted' ? t.alerts.notifyOn : notify === 'denied' ? t.alerts.notifyDenied : t.alerts.notify}
                  </button>
                )}
              </div>
              {vm.loading && <p className="text-sm text-muted-foreground" role="status">{t.source.loadingModel}</p>}
              {errorText && <p className="text-sm text-[#e07a66]" role="alert">{errorText}</p>}
              {vm.running && vm.source !== 'demo' && vm.zones.length === 0 && <p className="text-sm text-muted-foreground">{t.source.noZones}</p>}
            </div>
          )}

          {tab === 'zones' && (
            <div className={cn(surface.panel, 'space-y-3 p-4')}>
              <p className="text-sm text-muted-foreground">{t.zones.hint}</p>
              {!vm.running && <p className="text-xs text-muted-foreground">{t.zones.needFrame}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" aria-pressed={mode === 'rect'} className={seg(mode === 'rect')} onClick={() => { setMode('rect'); setDraft([]) }}>{t.zones.rect}</button>
                <button type="button" aria-pressed={mode === 'poly'} className={seg(mode === 'poly')} onClick={() => setMode('poly')}>{t.zones.poly}</button>
                <span className="mx-1 h-5 w-px bg-white/[0.1]" aria-hidden />
                <button type="button" aria-pressed={kind === 'mesa'} className={seg(kind === 'mesa')} onClick={() => setKind('mesa')}>{t.zones.kindMesa}</button>
                <button type="button" aria-pressed={kind === 'entrada'} className={seg(kind === 'entrada')} onClick={() => setKind('entrada')}>{t.zones.kindEntrada}</button>
                {mode === 'poly' && draft.length > 0 && (
                  <>
                    <button
                      type="button"
                      className={seg(true)}
                      disabled={draft.length < 3}
                      onClick={() => {
                        vm.saveZones([...vm.zones, { id: newZoneId(), name: nextZoneName(vm.zones, kind, t), kind, points: draft }])
                        setDraft([])
                      }}
                    >
                      {t.zones.finish}
                    </button>
                    <button type="button" className={seg(false)} onClick={() => setDraft([])}>{t.zones.cancel}</button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        {tab === 'live' && (
          <aside className="min-w-0 space-y-4">
            <AlertsBlock t={t} zones={vm.activeZones} engine={vm.engine} settings={vm.settings} now={vm.now} zoneName={vm.zoneName} />
            <TablesBlock t={t} zones={vm.activeZones} engine={vm.engine} now={vm.now} onManual={vm.manual} />
            <QueueBlock t={t} zones={vm.activeZones} engine={vm.engine} events={visibleEvents} settings={vm.settings} now={vm.now} zoneName={vm.zoneName} />
            <LogBlock t={t} events={visibleEvents} zoneName={vm.zoneName} />
          </aside>
        )}

        {tab === 'zones' && (
          <aside className={cn(surface.panel, 'min-w-0 space-y-3 p-4')}>
            <h2 className="text-[15px] font-medium">{t.tablesTitle}</h2>
            <ZoneList zones={vm.zones} onChange={vm.saveZones} t={t} />
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" className={seg(false)} onClick={() => vm.saveZones(demoZones().map((z) => ({ ...z, id: newZoneId() })))}>
                {t.zones.useDemo}
              </button>
              {vm.zones.length > 0 && (
                <button type="button" className={seg(false)} onClick={() => { if (window.confirm(t.zones.confirmClear)) vm.saveZones([]) }}>
                  {t.zones.clear}
                </button>
              )}
            </div>
          </aside>
        )}

        {tab === 'report' && (
          <ReportPanel t={t} events={vm.events} demoEvents={vm.demoEvents} settings={vm.settings} zoneName={vm.zoneName} onClear={vm.clearHistory} />
        )}
        {tab === 'settings' && <SettingsPanel t={t} settings={vm.settings} onChange={vm.setSettings} />}
      </div>

      <p className="mt-8 flex max-w-3xl items-start gap-2 text-[13px] leading-relaxed text-muted-foreground" data-testid="vm-privacy">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {t.privacy}
      </p>
    </AppShell>
  )
}
