// Componentes do Vertal Navigator extraídos do NavigatorPanel (fase 4) para serem
// usados também no cartão do navegador dentro do chat do Vibe Code. O painel do
// Vertal Chat continua com a mesma aparência e o mesmo comportamento.
import { useState } from 'react';
import { CreditCard, Hand, Send, KeyRound, Loader2, MousePointerClick, Play, Power, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import type { NavigatorEvent, NavigatorPending } from '@/lib/navigator/navigatorCore';
import {
  answerNavigator, releaseNavigator, startNavigator, stopNavigator, takeoverNavigator, type NavigatorState,
} from '@/lib/navigator/store';
import { NavigatorSoundControl } from './NavigatorSound';
import { kycRecentHandoffLang } from '@/lib/kyc/chatLang'; // KYC no celular: aprovação no idioma da passagem (só depois de uma)
import { useNavLang } from '@/lib/navigator/navLang'; // painel no idioma da conversa (só com a flag; null = textos de sempre)
import { navText } from '@/lib/navigator/navText';
import { approvalCopy, hostOf, writeDetailsCopy, navBtn, navBtnSm, navInput, navigatorStepLines, navPrimary, navPrimarySm } from './navigatorUi';

// O botão do som da nuvem mora em NavigatorSound.tsx; reexportado aqui para quem já importava daqui.
export { NavigatorAudioButton } from './NavigatorSound';

/** Tela ao vivo (noVNC em iframe) ou a última captura, com o controle de som. */
export function NavigatorLiveFrame({ nav, className = 'aspect-[16/10] w-full', compact = false }: { nav: NavigatorState; className?: string; compact?: boolean }) {
  const frameUrl = nav.takeover && nav.controlUrl ? nav.controlUrl : nav.liveViewUrl;
  const t = navText(useNavLang());
  return (
    <div className="overflow-hidden rounded-xl border border-border/60 bg-black/90">
      {frameUrl ? (
        <iframe
          key={frameUrl}
          title={t.liveTitle}
          src={frameUrl}
          className={className}
          allow="clipboard-read; clipboard-write; fullscreen"
          referrerPolicy="no-referrer"
        />
      ) : nav.screenshot ? (
        <img src={nav.screenshot} alt={t.lastShotAlt} className="w-full" />
      ) : (
        <div className={`flex items-center justify-center text-white/70 ${compact ? 'text-xs' : 'text-sm'} ${className}`}>
          {nav.busy ? t.opening : t.placeholder}
        </div>
      )}
      {nav.takeover && (
        <p className={`bg-amber-500/90 px-3 py-1 font-medium text-black ${compact ? 'text-[10px]' : 'text-xs'}`}>
          {t.takeoverNote}
        </p>
      )}
      {nav.sessionId && (
        <div className="border-t border-border/60 bg-background/80 px-3 py-2">
          <NavigatorSoundControl nav={nav} compact={compact} />
        </div>
      )}
    </div>
  );
}

/** Lista "Passos do agente" (mais recentes primeiro). */
export function NavigatorStepList({ events, max = 40, className = 'max-h-[420px] space-y-1.5 overflow-y-auto text-xs', empty }: {
  events: NavigatorEvent[]; max?: number; className?: string; empty?: string;
}) {
  const lang = useNavLang();
  const t = navText(lang);
  const lines = navigatorStepLines(events, max, lang);
  return (
    <ol className={className} aria-label={t.steps}>
      {lines.map((l) => <li key={l.seq} className="rounded-md bg-secondary/60 px-2 py-1.5">{l.text}</li>)}
      {lines.length === 0 && <li className="text-muted-foreground">{empty ?? t.stepsEmpty}</li>}
    </ol>
  );
}

/** Campo do código 2FA / resposta a uma pergunta do agente. */
export function NavigatorPendingInput({ pending, compact = false }: { pending: NavigatorPending; compact?: boolean }) {
  const [value, setValue] = useState('');
  const [sending, setSending] = useState(false);
  const isCode = pending.kind === 'code';
  const t = navText(useNavLang());
  const send = async () => {
    if (!value.trim()) return;
    setSending(true);
    await answerNavigator(pending, { value: value.trim() });
    setSending(false);
    setValue('');
  };
  return (
    <form className={`space-y-2 rounded-lg border border-primary/40 bg-primary/5 ${compact ? 'p-2' : 'p-3'}`} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <p className={`flex items-center gap-1.5 font-semibold ${compact ? 'text-xs' : 'text-sm'}`}>
        <KeyRound className="h-4 w-4" aria-hidden /> {isCode ? t.code : t.asked}
      </p>
      <p className={compact ? 'text-xs' : 'text-sm'}>{pending.question}</p>
      <div className="flex gap-2">
        <input
          className={navInput} value={value} onChange={(e) => setValue(e.target.value)} autoFocus
          {...(isCode ? { inputMode: 'numeric' as const, autoComplete: 'one-time-code', maxLength: 32, placeholder: '123456' } : { maxLength: 500 })}
          aria-label={isCode ? t.code : t.answer}
        />
        <button type="submit" className={compact ? navPrimarySm : navPrimary} disabled={sending || !value.trim()}>{sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : t.send}</button>
      </div>
      {isCode && <p className="text-xs text-muted-foreground">{t.codeNote}</p>}
    </form>
  );
}

/** Recibos das ações automáticas (pagamento dentro do teto, envio no modo "automatizar tudo"). */
export function NavigatorReceipts({ receipts, compact = false }: { receipts: Array<{ kind: string; store?: string; total?: string; source?: string; limit?: string; target?: string; at: string; recurring?: boolean }>; compact?: boolean }) {
  const lang = useNavLang();
  const t = navText(lang);
  if (!receipts.length) return null;
  return (
    <ul className={`space-y-1 ${compact ? 'text-[11px]' : 'text-xs'}`} aria-label={t.receiptsAria} data-testid="navigator-receipts">
      {receipts.map((r, i) => (
        <li key={`${r.at}-${i}`} className="flex items-start gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-2 py-1.5">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden />
          <span>
            {lang ? (r.kind === 'payment' ? t.receiptPaid(r.total ?? '', r.store, r.recurring, r.source, r.limit) : t.receiptConfirmed(r.target ?? '')) : r.kind === 'payment'
              ? <>Recibo: paguei <strong>{r.total}</strong>{r.store ? <> em <strong>{r.store}</strong></> : null}{r.recurring ? ' (assinatura)' : ''}{r.source ? ` · ${r.source}` : ''} — dentro do seu teto{r.limit ? ` de ${r.limit}` : ''}.</>
              : <>Recibo: confirmei “{r.target}” sozinho (modo automatizar tudo).</>}
            <span className="ml-1 text-muted-foreground">{new Date(r.at).toLocaleTimeString(lang === 'en' ? 'en-US' : lang === 'es' ? 'es' : 'pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Aviso "preenchendo do cofre…" (segredos/TOTP resolvidos no servidor). */
export function NavigatorFilling({ nav }: { nav: NavigatorState }) {
  const t = navText(useNavLang());
  if (nav.filling.length === 0) return null;
  return (
    <p className="flex items-center gap-1.5 rounded-lg border border-border/60 px-3 py-2 text-xs">
      <ShieldCheck className="h-4 w-4 text-emerald-500" aria-hidden /> {nav.filling.some((f) => f.kind === 'totp') ? t.totpGen : t.filling} {nav.filling.map((f) => f.name).join(', ')} {t.fromVault}
    </p>
  );
}

/** Botões Abrir / Assumir controle / Devolver / Fechar (salva o login). */
export function NavigatorControls({ nav, compact = false, allowOpen = true }: { nav: NavigatorState; compact?: boolean; allowOpen?: boolean }) {
  const b = compact ? navBtnSm : navBtn;
  const p = compact ? navPrimarySm : navPrimary;
  const icon = compact ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const t = navText(useNavLang());
  return (
    <div className="flex flex-wrap gap-2">
      {!nav.sessionId && allowOpen && (
        <button type="button" className={p} disabled={nav.busy} onClick={() => void startNavigator()}>
          {nav.busy ? <Loader2 className={`${icon} animate-spin`} aria-hidden /> : <Play className={icon} aria-hidden />} {t.openBrowser}
        </button>
      )}
      {nav.sessionId && !nav.takeover && (
        <button type="button" className={b} onClick={() => void takeoverNavigator()}>
          <Hand className={icon} aria-hidden /> {t.takeover}
        </button>
      )}
      {nav.sessionId && nav.takeover && (
        <button type="button" className={p} onClick={() => void releaseNavigator()}>
          <MousePointerClick className={icon} aria-hidden /> {t.release}
        </button>
      )}
      {nav.sessionId && (
        <button type="button" className={b} disabled={nav.busy} onClick={() => void stopNavigator()}>
          <Power className={icon} aria-hidden /> {t.close}
        </button>
      )}
    </div>
  );
}

/** Corpo do cartão de aprovação de pagamento: loja, total, itens, botão, URL e captura. */
/** Ação de escrita: mostra o conteúdo exato que vai sair (campos preenchidos), o botão, a página e a captura. */
export function NavigatorWriteDetails({ approval, screenshot }: { approval: NavigatorPending; screenshot?: string | null }) {
  const shot = approval.screenshot || screenshot || '';
  const fields = approval.fields ?? [];
  const navLang = useNavLang();
  const c = writeDetailsCopy(navLang ?? kycRecentHandoffLang()); // pt = os textos de sempre
  return (
    <div className="space-y-2 text-sm" data-testid="navigator-write-details">
      <div className="rounded-lg border border-primary/40 bg-primary/5 px-3 py-2">
        <p className="mb-1 text-xs text-muted-foreground">{c.content}</p>
        {fields.length ? (
          <dl className="space-y-1.5">
            {fields.map((f, i) => (
              <div key={`${f.label}-${i}`}>
                <dt className="text-[11px] font-medium text-muted-foreground">{f.label || c.field}</dt>
                <dd className="whitespace-pre-wrap break-words text-xs">{f.value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-xs">{c.noFields}</p>
        )}
      </div>
      <div className="rounded-lg border border-border/40 px-3 py-2">
        <p className="text-xs text-muted-foreground">{c.button}</p>
        <p className="break-words font-medium">{approval.target || approval.action || '—'}</p>
      </div>
      {approval.url && <p className="break-all text-xs text-muted-foreground">{approval.url}</p>}
      {shot && <img src={shot} alt={c.shotAlt} className="max-h-72 w-full rounded-lg border border-border/50 object-contain" />}
      <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        {c.warn}
      </p>
    </div>
  );
}

export function NavigatorApprovalDetails({ approval, screenshot }: { approval: NavigatorPending; screenshot?: string | null }) {
  if (approval.category === 'write') return <NavigatorWriteDetails approval={approval} screenshot={screenshot} />;
  const shot = approval.screenshot || screenshot || '';
  return (
    <div className="space-y-2 text-sm">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-lg border border-border/40 px-3 py-2">
          <p className="text-xs text-muted-foreground">Loja</p>
          <p className="break-words font-medium">{approval.store || hostOf(approval.url) || '—'}</p>
          {approval.pageTitle && <p className="line-clamp-2 text-xs text-muted-foreground">{approval.pageTitle}</p>}
        </div>
        <div className="rounded-lg border border-primary/40 bg-primary/5 px-3 py-2">
          <p className="text-xs text-muted-foreground">Valor total (lido da página)</p>
          <p className="text-lg font-semibold">{approval.total || 'Não identificado'}</p>
        </div>
      </div>
      {approval.totalChanged && (
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs font-medium">O valor mudou desde a sua aprovação. Este é o total novo: confira e aprove de novo.</p>
      )}
      {(approval.recurring || approval.renewalTerms) && (
        <div className="rounded-lg border border-border/40 px-3 py-2" data-testid="navigator-subscription">
          <p className="text-xs text-muted-foreground">Cobrança</p>
          <p className="font-medium">{approval.recurring ? `Assinatura recorrente${approval.period ? ` (${approval.period})` : ''}` : 'Pagamento único'}</p>
          {approval.renewalTerms && <p className="text-xs text-muted-foreground">Como a página diz: “{approval.renewalTerms}”</p>}
        </div>
      )}
      {!approval.recurring && !approval.renewalTerms && approval.total && <p className="text-xs text-muted-foreground">Cobrança: pagamento único (a página não fala em renovação).</p>}
      {(approval.paySource || approval.vertalPayLine) && (
        <div className="rounded-lg border border-border/40 px-3 py-2">
          <p className="text-xs text-muted-foreground">Forma de pagamento</p>
          {approval.paySource && <p className="font-medium">Cartão •••• {approval.paySource.last4} (da sua carteira)</p>}
          {approval.vertalPayLine && <p className="text-xs">{approval.vertalPayLine}</p>}
        </div>
      )}
      {approval.items && approval.items.length > 0 && (
        <div className="rounded-lg border border-border/40 px-3 py-2">
          <p className="mb-1 text-xs text-muted-foreground">Itens</p>
          <ul className="space-y-0.5 text-xs">
            {approval.items.map((item) => <li key={item} className="break-words">{item}</li>)}
          </ul>
        </div>
      )}
      <div className="rounded-lg border border-border/40 px-3 py-2">
        <p className="text-xs text-muted-foreground">Botão</p>
        <p className="break-words font-medium">{approval.target || approval.action || '—'}</p>
      </div>
      {approval.url && <p className="break-all text-xs text-muted-foreground">{approval.url}</p>}
      {shot && <img src={shot} alt="Página no momento do pedido de aprovação" className="max-h-72 w-full rounded-lg border border-border/50 object-contain" />}
      <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        {approval.total
          ? 'Loja, itens e total são lidos automaticamente da página e podem falhar: confira na captura antes de aprovar. Se tiver dúvida, recuse e assuma o controle.'
          : 'Não consegui ler o valor total desta página: confira valor e itens na captura antes de aprovar. Se tiver dúvida, recuse e assuma o controle.'}
      </p>
    </div>
  );
}

/**
 * Cartão de aprovação de pagamento dentro do chat (Vibe Code). Mesma regra dura do
 * diálogo: só "Aprovar e clicar" envia approve + confirmed (store.answerNavigator).
 */
export function NavigatorApprovalInline({ approval, screenshot }: { approval: NavigatorPending; screenshot?: string | null }) {
  const [sending, setSending] = useState(false);
  const navLang = useNavLang(); // flag: idioma da conversa; senão, o da passagem recente (KYC) ou pt
  const copy = approvalCopy(approval, navLang ?? kycRecentHandoffLang());
  const t = navText(navLang);
  const decide = async (approve: boolean) => {
    setSending(true);
    await answerNavigator(approval, { approve });
    setSending(false);
  };
  return (
    <section className="space-y-2 rounded-xl border border-primary/50 bg-primary/5 p-3" aria-label={copy.title.replace('?', '')} data-testid="navigator-approval-inline">
      <p className="flex items-center gap-2 text-sm font-semibold">
        {copy.isWrite ? <Send className="h-4 w-4 text-primary" aria-hidden /> : <CreditCard className="h-4 w-4 text-primary" aria-hidden />} {copy.title}
      </p>
      {copy.isWrite ? (
        <p className="text-xs text-muted-foreground">{copy.description}{hostOf(approval.url) ? <> {copy.pageLabel ?? 'Página:'} <strong>{hostOf(approval.url)}</strong>.</> : null}</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t.payLead}<strong>{t.payStrong}</strong>
          {hostOf(approval.url) ? <>{t.payAt}<strong>{hostOf(approval.url)}</strong></> : null}{t.payTail}
        </p>
      )}
      <NavigatorApprovalDetails approval={approval} screenshot={screenshot} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={sending} onClick={() => void decide(false)} className={navBtn}>
          <X className="h-4 w-4" aria-hidden /> {copy.rejectLabel ?? t.reject}
        </button>
        <button type="button" disabled={sending} onClick={() => void decide(true)} className={navPrimary}>
          {copy.isWrite ? <Send className="h-4 w-4" aria-hidden /> : <CreditCard className="h-4 w-4" aria-hidden />} {copy.approveLabel}
        </button>
      </div>
    </section>
  );
}
