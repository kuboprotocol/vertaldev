// Vertal Navigator INLINE no Vertal Chat (como no Hark): a tela ao vivo é um cartão na
// própria conversa. Quando o site pede algo (login, senha, código 2FA, telefone, aprovação),
// o pedido aparece aqui mesmo, num cartão seguro, e a tarefa continua no mesmo cartão.
// Nada abre outra página ou painel. No fim, o cartão vira o recibo (artefato "navigator").
import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, Globe, Quote, XCircle } from 'lucide-react';
import type { Artifact } from '@/lib/chatAgent/artifacts';
import { attachNavigatorSession, currentTaskEvents, getNavigatorState, inlineApprovalMounted, panelMounted, useNavigator, type NavigatorState } from '@/lib/navigator/store';
import { NavigatorApprovalInline, NavigatorControls, NavigatorFilling, NavigatorLiveFrame, NavigatorReceipts, NavigatorStepList } from '@/components/navigator/NavigatorParts';
import { NavigatorRequestCard } from '@/components/navigator/NavigatorSecureForms';
import { KycNavigatorSlot } from '@/components/kyc/KycNavigatorSlot'; // KYC no celular (flag VITE_VERTAL_KYC_HANDOFF; desligada = null)
import { useNavigatorKycFlag, useNavLang } from '@/lib/navigator/navLang'; // painel no idioma da conversa (flag; null = textos de sempre)
import { navText } from '@/lib/navigator/navText';
import { hasLiveChatNavigatorTask, hostOf, isRequestCardKind, NAV_STATUS_LABEL } from '@/components/navigator/navigatorUi';


export function VertalNavigatorLiveCard({ taskText, turnStartedAt }: { taskText?: string; turnStartedAt?: number } = {}) {
  const nav = useNavigator();
  useEffect(() => {
    // Este cartão é o "painel": pedidos e aprovações aparecem aqui, não em diálogo ou painel lateral.
    panelMounted(1);
    inlineApprovalMounted(1);
    return () => {
      panelMounted(-1);
      inlineApprovalMounted(-1);
    };
  }, []);
  // Flag do KYC (turnStartedAt só vem com ela): tarefa de um turno anterior não é desta resposta (nem status, nem passos).
  const task = typeof turnStartedAt === 'number' ? ownTurnTask(nav.currentTask, turnStartedAt) : nav.currentTask;
  const events = task ? currentTaskEvents(nav, task) : [];
  const approval = nav.pending.find((p) => p.kind === 'approval') ?? null;
  const requests = nav.pending.filter((p) => isRequestCardKind(p.kind));
  const opening = !nav.sessionId || (!task && !taskText);
  const navLang = useNavLang();
  const t = navText(navLang);
  const statusLabel = navLang ? t.status[nav.agentStatus] : NAV_STATUS_LABEL[nav.agentStatus];
  return (
    <section className="space-y-2 rounded-2xl border border-primary/30 bg-card/60 p-3" data-testid="vertal-navigator-live" aria-label={t.liveAria} data-sentry-mask>
      <header className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Globe className="h-3.5 w-3.5 text-primary" aria-hidden />
          <span className={`h-1.5 w-1.5 rounded-full ${opening ? 'bg-amber-400' : nav.agentStatus === 'waiting' ? 'bg-sky-400' : 'bg-emerald-500'} animate-pulse`} />
          {opening ? t.opening : statusLabel ?? nav.agentStatus}
          {nav.sessionId ? ` · ${nav.billedMinutes} ${t.minLabel} · ${nav.creditsPerMinute} ${t.creditPerMin}` : ''}
          {nav.url && !(typeof turnStartedAt === 'number' && !task) ? ` · ${hostOf(nav.url)}` : ''}
        </span>
      </header>
      {(task?.task || taskText) && <p className="line-clamp-2 text-xs text-foreground/90">{task?.task ?? taskText}</p>}
      <NavigatorLiveFrame nav={nav} compact className="aspect-[16/10] w-full" />
      {nav.error && <p className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px]">{nav.error}</p>}
      {requests.map((p) => <NavigatorRequestCard key={p.id} pending={p} compact />)}
      <KycNavigatorSlot sessionId={nav.sessionId} agentStatus={nav.agentStatus} taskId={typeof turnStartedAt === 'number' ? task?.id ?? null : nav.currentTask?.id ?? null} />
      {approval && <NavigatorApprovalInline approval={approval} screenshot={nav.screenshot} />}
      <NavigatorFilling nav={nav} />
      <NavigatorReceipts receipts={nav.receipts} compact />
      <NavigatorControls nav={nav} compact allowOpen={false} />
      <details className="text-[11px]">
        <summary className="cursor-pointer text-muted-foreground">{t.steps}</summary>
        <NavigatorStepList events={events} max={10} className="mt-1 max-h-40 space-y-1 overflow-y-auto text-[11px]" empty={t.planning} />
      </details>
    </section>
  );
}

/** Recibo da tarefa na conversa (fica salvo; a captura só durante a sessão). */
export function NavigatorResultCard({ artifact }: { artifact: Extract<Artifact, { kind: 'navigator' }> }) {
  if (artifact.live) return <NavigatorRestoredCard artifact={artifact} live={artifact.live} />;
  return <NavigatorReceiptCard artifact={artifact} />;
}

const LIVE_AGENT = new Set(['running', 'waiting', 'paused']);

/** Estado do turno guardado durante a tarefa (KYC no celular): ao vivo, terminado ou interrompido. */
export function restoredNavigatorView(
  nav: { sessionId: string | null; agentStatus: string; runId?: string | null; events: Array<{ type?: string; runId?: unknown; result?: unknown; success?: unknown }> },
  live: { sessionId: string; runId: string | null },
): { mode: 'live' } | { mode: 'done'; ok: boolean; result: string } | { mode: 'gone' } {
  if (nav.sessionId !== live.sessionId) return { mode: 'gone' };
  const done = [...nav.events].reverse().find((e) => e.type === 'done' && (!live.runId || e.runId === live.runId));
  if (done) return { mode: 'done', ok: done.success === true, result: typeof done.result === 'string' ? done.result : '' };
  // Mesma sessão, mas outra tarefa rodando: não mostra a tarefa de outro pedido como se fosse esta.
  if (LIVE_AGENT.has(nav.agentStatus) && (!live.runId || !nav.runId || nav.runId === live.runId)) return { mode: 'live' };
  return { mode: 'gone' };
}

/**
 * Turno guardado enquanto a tarefa rodava (a página recarregou no meio): se a sessão ainda está viva, volta o
 * cartão ao vivo (com o "Continuar no celular"); se terminou, mostra o fim; nunca some da conversa.
 */
function NavigatorRestoredCard({ artifact, live }: { artifact: Extract<Artifact, { kind: 'navigator' }>; live: NonNullable<Extract<Artifact, { kind: 'navigator' }>['live']> }) {
  const nav = useNavigator();
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    // Só acompanha (sem abrir sandbox nem cobrar abertura); outra sessão já ativa nesta aba não é trocada.
    if (getNavigatorState().sessionId) {
      setChecking(false);
      return;
    }
    void attachNavigatorSession(live.sessionId).finally(() => setChecking(false));
  }, [live.sessionId]);
  const view = restoredNavigatorView(nav, live);
  const t = navText(useNavLang());
  if (view.mode === 'live') return <VertalNavigatorLiveCard taskText={artifact.task} />;
  const ok = view.mode === 'done' && view.ok;
  const text = view.mode === 'done'
    ? (view.result || (view.ok ? t.taskDone : t.taskNotDone))
    : checking ? t.checking : t.interrupted;
  return (
    <section className="space-y-2 rounded-2xl border border-border/60 bg-card/60 p-3" data-testid="vertal-navigator-restored" data-mode={view.mode} aria-label={t.resultAria}>
      <header className="flex items-start gap-2">
        {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden />}
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-widest text-primary/90">Vertal Navigator</p>
          <p className="break-words text-xs text-foreground/90">{artifact.task}</p>
        </div>
      </header>
      <p className="whitespace-pre-wrap break-words text-xs text-foreground/90">{text}</p>
    </section>
  );
}

function NavigatorReceiptCard({ artifact }: { artifact: Extract<Artifact, { kind: 'navigator' }> }) {
  const [open, setOpen] = useState(false);
  const t = navText(useNavLang());
  return (
    <section className="space-y-2 rounded-2xl border border-border/60 bg-card/60 p-3" data-testid="vertal-navigator-result" aria-label={t.resultAria}>
      <header className="flex items-start gap-2">
        {artifact.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden />}
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-widest text-primary/90">Vertal Navigator</p>
          <p className="break-words text-xs text-foreground/90">{artifact.task}</p>
        </div>
      </header>
      {artifact.screenshot?.url && <img src={artifact.screenshot.url} alt={t.finalShotAlt} className="max-h-64 w-full rounded-lg border border-border/40 object-contain" />}
      {artifact.answer && (
        <blockquote className="flex gap-2 rounded-lg border border-border/40 bg-background/50 px-3 py-2 text-xs">
          <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
          <span className="whitespace-pre-wrap break-words">{artifact.answer}</span>
        </blockquote>
      )}
      {artifact.receipts && artifact.receipts.length > 0 && <NavigatorReceipts receipts={artifact.receipts} compact />}
      {artifact.finalUrl && <p className="break-all text-[10px] text-muted-foreground">{t.finalPage} {artifact.finalUrl}</p>}
      {artifact.steps.length > 0 && (
        <button type="button" className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden /> {t.steps} ({artifact.steps.length})
        </button>
      )}
      {open && (
        <ol className="max-h-48 space-y-1 overflow-y-auto text-[11px]">
          {artifact.steps.map((l, i) => <li key={i} className="rounded-md bg-secondary/60 px-2 py-1">{l}</li>)}
        </ol>
      )}
    </section>
  );
}

/** Tarefa do navegador que começou neste turno (null = é de um turno anterior ou não há). */
export function ownTurnTask<T extends { startedAt: number }>(task: T | null | undefined, turnStartedAt: number): T | null {
  return task && task.startedAt >= turnStartedAt ? task : null;
}

/**
 * Cartão ao vivo deste turno? Flag do KYC (turnStartedAt definido): só a tarefa (ou a abertura do navegador) que
 * começou DEPOIS do pedido atual. Sem a flag (turnStartedAt undefined): regra de sempre (sessão).
 */
export function showLiveForTurn(
  nav: Pick<NavigatorState, 'currentTask' | 'agentStatus' | 'busy' | 'busyAt'>,
  pending: boolean | undefined,
  turnStartedAt?: number,
): boolean {
  if (!pending) return false;
  if (typeof turnStartedAt !== 'number') return hasLiveChatNavigatorTask(nav.currentTask?.origin, nav.agentStatus) || nav.busy;
  const own = ownTurnTask(nav.currentTask, turnStartedAt);
  if (own && hasLiveChatNavigatorTask(own.origin, nav.agentStatus)) return true;
  // Abrindo o navegador para este pedido (o busy começou neste turno).
  return nav.busy && typeof nav.busyAt === 'number' && nav.busyAt >= turnStartedAt;
}

/** Usado no MessageRow: cartão ao vivo enquanto a tarefa deste chat (e deste turno, com a flag) roda. */
export function VertalNavigatorInline({ pending, turnStartedAt }: { pending?: boolean; turnStartedAt?: number }) {
  const nav = useNavigator();
  const flagOn = useNavigatorKycFlag();
  const bound = flagOn && typeof turnStartedAt === 'number' ? turnStartedAt : undefined;
  if (!showLiveForTurn(nav, pending, bound)) return null;
  return <VertalNavigatorLiveCard {...(bound !== undefined ? { turnStartedAt: bound } : {})} />;
}
