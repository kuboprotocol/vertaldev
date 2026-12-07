// Vertal Agent Pay — o cartão do pedido no Vertal Chat e no Vibe Code (mesmo componente).
// Fluxo: [formulário seguro do cartão, se não houver cartão salvo] → cartão do pedido (loja, itens, cada taxa, total na
// moeda do cliente, cartão com bandeira + final) → "Pagar" (o ÚNICO jeito de cobrar) → uma linha de confirmação.
// CVC recusado: campo seguro só do CVC (iframe do Stripe) + novo toque. Resultado incerto: "verificando" consulta o
// banco antes de qualquer nova tentativa. O número e o CVC nunca passam pelo chat, pelo modelo nem pelo nosso servidor.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CreditCard, Loader2, Lock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { walletApi } from '@/lib/wallet/api';
import { loadStripe, type StripeJs } from '@/lib/wallet/stripe';
import { callAgentPay, type AgentPayReply, type AgentPaySurface, type PayHistoryRow, type PayLang, type PayOrderCard, type PayRequestItem } from '@/lib/agentPay/client';
import { brandName } from '../../../supabase/functions/_shared/vertalAgentPay/core';
import { formatMoney } from '../../../supabase/functions/_shared/vertalDomainBuy/currency';

const L = {
  pt: {
    preparing: 'Preparando o pedido…', paying: 'Pagando…', checking: 'Conferindo com o banco…', auth: 'Confirme no seu banco para concluir.',
    order: 'Pedido', total: 'Total', card: 'Cartão', pay: 'Pagar', payAgain: 'Pagar de novo', cancel: 'Cancelar', close: 'Fechar',
    nothingYet: 'Nada é cobrado antes de você tocar em Pagar.', sandbox: 'Modo teste: nada é cobrado de verdade.',
    cancelled: 'Pedido cancelado. Nada foi cobrado.', retry: 'Tentar de novo', again: 'Preparar de novo', checkAgain: 'Conferir de novo',
    cvcTitle: 'Código de segurança', cvcNote: (c: string) => `Digite o CVC do ${c}. Ele vai direto para o processador de pagamento; a Vertal não vê nem guarda o código.`,
    attemptsLeft: (n: number) => (n === 1 ? 'Resta 1 tentativa.' : `Restam ${n} tentativas.`),
    cardTitle: 'Cartão para a compra', cardNote: 'O número vai direto para o processador de pagamento. A Vertal guarda só a bandeira e o final, para a próxima vez.',
    saveCard: 'Salvar cartão e continuar', hosted: 'Abrir a página segura do cartão', hostedDone: 'Já salvei o cartão',
    history: 'Ver pedidos', noHistory: 'Nenhum pedido ainda.', open: 'Abrir pedido',
    status: { paid: 'pago', failed: 'recusado', verifying: 'verificando', needs_cvc: 'aguardando CVC', needs_authentication: 'aguardando o banco', charging: 'em andamento' } as Record<string, string>,
  },
  en: {
    preparing: 'Preparing the order…', paying: 'Paying…', checking: 'Checking with the bank…', auth: 'Confirm with your bank to finish.',
    order: 'Order', total: 'Total', card: 'Card', pay: 'Pay', payAgain: 'Pay again', cancel: 'Cancel', close: 'Close',
    nothingYet: 'Nothing is charged until you tap Pay.', sandbox: 'Test mode: nothing is really charged.',
    cancelled: 'Order cancelled. Nothing was charged.', retry: 'Try again', again: 'Prepare again', checkAgain: 'Check again',
    cvcTitle: 'Security code', cvcNote: (c: string) => `Enter the CVC of your ${c}. It goes straight to the payment processor; Vertal never sees or keeps it.`,
    attemptsLeft: (n: number) => (n === 1 ? '1 attempt left.' : `${n} attempts left.`),
    cardTitle: 'Card for this purchase', cardNote: 'The number goes straight to the payment processor. Vertal keeps only the brand and last 4, for next time.',
    saveCard: 'Save card and continue', hosted: 'Open the secure card page', hostedDone: "I've saved the card",
    history: 'See orders', noHistory: 'No orders yet.', open: 'Open order',
    status: { paid: 'paid', failed: 'declined', verifying: 'checking', needs_cvc: 'waiting for CVC', needs_authentication: 'waiting for the bank', charging: 'in progress' } as Record<string, string>,
  },
  es: {
    preparing: 'Preparando el pedido…', paying: 'Pagando…', checking: 'Verificando con el banco…', auth: 'Confirma con tu banco para terminar.',
    order: 'Pedido', total: 'Total', card: 'Tarjeta', pay: 'Pagar', payAgain: 'Pagar de nuevo', cancel: 'Cancelar', close: 'Cerrar',
    nothingYet: 'No se cobra nada hasta que toques Pagar.', sandbox: 'Modo de prueba: no se cobra nada de verdad.',
    cancelled: 'Pedido cancelado. No se cobró nada.', retry: 'Intentar de nuevo', again: 'Preparar de nuevo', checkAgain: 'Verificar de nuevo',
    cvcTitle: 'Código de seguridad', cvcNote: (c: string) => `Escribe el CVC de tu ${c}. Va directo al procesador de pagos; Vertal no lo ve ni lo guarda.`,
    attemptsLeft: (n: number) => (n === 1 ? 'Queda 1 intento.' : `Quedan ${n} intentos.`),
    cardTitle: 'Tarjeta para la compra', cardNote: 'El número va directo al procesador de pagos. Vertal guarda solo la marca y los últimos 4, para la próxima vez.',
    saveCard: 'Guardar tarjeta y continuar', hosted: 'Abrir la página segura de la tarjeta', hostedDone: 'Ya guardé la tarjeta',
    history: 'Ver pedidos', noHistory: 'Aún no hay pedidos.', open: 'Abrir pedido',
    status: { paid: 'pagado', failed: 'rechazado', verifying: 'verificando', needs_cvc: 'esperando CVC', needs_authentication: 'esperando al banco', charging: 'en curso' } as Record<string, string>,
  },
} as const;

type Phase =
  | { k: 'idle' }
  | { k: 'busy'; label: string }
  | { k: 'card' }
  | { k: 'order'; order: PayOrderCard; pending: string }
  | { k: 'cvc'; order: PayOrderCard | null; pending: string; attemptsLeft: number; publishableKey: string | null; simulated: boolean; message: string }
  | { k: 'verifying'; pending: string; message: string; polls: number }
  | { k: 'paid'; message: string }
  | { k: 'declined'; pending: string; message: string; canRetry: boolean }
  | { k: 'cancelled' }
  | { k: 'error'; message: string };

/** Até 6 consultas automáticas (uma a cada 4 s) enquanto "verificando"; depois só com o botão. Nunca cobra. */
export const VERIFY_MAX_POLLS = 6;
const VERIFY_EVERY_MS = 4000;

export interface AgentPayCardProps {
  surface: AgentPaySurface;
  merchant: string;
  items: PayRequestItem[];
  lang: PayLang;
  /** false = cartão de uma mensagem antiga: não chama o servidor sozinho. */
  autoStart?: boolean;
  onDismiss?: () => void;
}

const box = 'rounded-xl border border-border/60 bg-background/80 p-4 text-sm shadow-sm';
const row = 'flex items-baseline justify-between gap-4 py-1.5';

export function AgentPayCard({ surface, merchant, items, lang, autoStart = true, onDismiss }: AgentPayCardProps) {
  const t = L[lang] ?? L.pt;
  const [phase, setPhase] = useState<Phase>(autoStart ? { k: 'busy', label: t.preparing } : { k: 'idle' });
  const [history, setHistory] = useState<PayHistoryRow[] | null>(null);
  const startedRef = useRef(false);
  const lastOrder = useRef<PayOrderCard | null>(null);

  const propose = useCallback(async () => {
    setPhase({ k: 'busy', label: t.preparing });
    const r = await callAgentPay(surface, { op: 'propose', merchant, items, lang });
    if (r.ok === false) { setPhase({ k: 'error', message: String(r.message ?? '') }); return; }
    if (r.status === 'needs_card') { setPhase({ k: 'card' }); return; }
    if (r.status === 'ready') {
      lastOrder.current = r.order as PayOrderCard;
      setPhase({ k: 'order', order: r.order as PayOrderCard, pending: String(r.pending) });
      return;
    }
    setPhase({ k: 'error', message: String(r.message ?? '') });
  }, [surface, merchant, items, lang, t.preparing]);

  const handle = useCallback(async (r: AgentPayReply, pending: string): Promise<void> => {
    if (r.ok === false) {
      if (r.error === 'card_changed') { await propose(); return; }
      if (r.error === 'card_declined') { setPhase({ k: 'declined', pending, message: String(r.message ?? ''), canRetry: r.canRetry === true }); return; }
      setPhase({ k: 'error', message: String(r.message ?? '') });
      return;
    }
    switch (r.status) {
      case 'paid': setPhase({ k: 'paid', message: String(r.message ?? '') }); return;
      case 'needs_cvc':
        setPhase({ k: 'cvc', order: lastOrder.current, pending, attemptsLeft: Number(r.attemptsLeft ?? 0), publishableKey: typeof r.publishableKey === 'string' ? r.publishableKey : null, simulated: r.simulated === true, message: String(r.message ?? '') });
        return;
      case 'verifying': setPhase((p) => ({ k: 'verifying', pending, message: String(r.message ?? ''), polls: p.k === 'verifying' ? p.polls : 0 })); return;
      case 'needs_authentication': {
        try {
          const key = typeof r.publishableKey === 'string' && r.publishableKey ? r.publishableKey : (await walletApi.list()).publishableKey;
          if (!key || typeof r.clientSecret !== 'string') throw new Error('no_key');
          const stripe = await loadStripe(key);
          setPhase({ k: 'busy', label: t.auth });
          await stripe.confirmCardPayment(r.clientSecret, { payment_method: r.paymentMethodId });
        } catch { /* a verificação a seguir diz o que aconteceu */ }
        // Depois do banco: "verificando" consulta o servidor (nunca cobra) até saber o resultado.
        setPhase({ k: 'verifying', pending, message: t.checking, polls: 0 });
        return;
      }
      case 'declined': if (lastOrder.current) setPhase({ k: 'order', order: lastOrder.current, pending }); return;
      default: setPhase({ k: 'error', message: String(r.message ?? '') });
    }
  }, [propose, t.auth, t.checking]);

  // Único caminho que cobra: o toque em "Pagar" (approved:true). `cvcToken` só numa nova tentativa depois de CVC recusado.
  const pay = useCallback(async (pending: string, cvcToken?: string) => {
    setPhase({ k: 'busy', label: t.paying });
    const r = await callAgentPay(surface, { op: 'pay', pending, approved: true, lang, ...(cvcToken ? { cvcToken } : {}) });
    await handle(r, pending);
  }, [surface, lang, handle, t.paying]);

  const verify = useCallback(async (pending: string) => {
    const r = await callAgentPay(surface, { op: 'verify', pending, lang });
    setPhase((p) => (p.k === 'verifying' ? { ...p, polls: p.polls + 1 } : p));
    await handle(r, pending);
  }, [surface, lang, handle]);

  useEffect(() => {
    if (startedRef.current || !autoStart) return;
    startedRef.current = true;
    void propose();
  }, [autoStart, propose]);

  useEffect(() => {
    if (phase.k !== 'verifying' || phase.polls >= VERIFY_MAX_POLLS) return;
    const id = setTimeout(() => void verify(phase.pending), VERIFY_EVERY_MS);
    return () => clearTimeout(id);
  }, [phase, verify]);

  const showHistory = async () => {
    const r = await callAgentPay(surface, { op: 'history', lang });
    setHistory(Array.isArray(r.orders) ? (r.orders as PayHistoryRow[]) : []);
  };

  const closeBtn = onDismiss && <button type="button" className="ml-auto text-muted-foreground hover:text-foreground" aria-label={t.close} onClick={onDismiss}><X className="h-4 w-4" /></button>;

  if (phase.k === 'idle') {
    return <div className={`${box} flex items-center gap-3`} data-testid="agent-pay-idle"><Button size="sm" variant="outline" onClick={() => void propose()}>{t.open}</Button>{closeBtn}</div>;
  }
  if (phase.k === 'busy') {
    return <div className={`${box} flex items-center gap-2 text-muted-foreground`}><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{phase.label}</div>;
  }
  if (phase.k === 'card') {
    return <SecureCardForm lang={lang} onSaved={() => void propose()} onCancel={() => setPhase({ k: 'cancelled' })} />;
  }
  if (phase.k === 'order') {
    const o = phase.order;
    const fmt = (m: number) => formatMoney(m, o.currency, o.locale || lang);
    return (
      <div className={box} data-testid="agent-pay-order">
        <div className="mb-2 flex items-center gap-2 font-medium">{t.order} · {o.merchantName}{closeBtn}</div>
        <div className="divide-y divide-border/40">
          {o.lines.map((l, i) => <div key={`l${i}`} className={row}><span className="text-muted-foreground">{l.qty > 1 ? `${l.qty} × ${l.label}` : l.label}</span><span>{fmt(l.amountMinor)}</span></div>)}
          {o.fees.map((l, i) => <div key={`f${i}`} className={row}><span className="text-muted-foreground">{l.label}</span><span>{fmt(l.amountMinor)}</span></div>)}
          <div className={row}><span className="text-muted-foreground">{t.total}</span><span className="text-base font-semibold" data-testid="agent-pay-total">{fmt(o.totalMinor)}</span></div>
          <div className={row}><span className="text-muted-foreground">{t.card}</span><span className="flex items-center gap-1.5"><CreditCard className="h-3.5 w-3.5" aria-hidden />{brandName(o.card.brand)} •••• {o.card.last4}</span></div>
        </div>
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={() => void pay(phase.pending)} data-testid="agent-pay-pay">{t.pay}</Button>
          <Button size="sm" variant="ghost" onClick={() => setPhase({ k: 'cancelled' })}>{t.cancel}</Button>
        </div>
        {o.currencyNote && <p className="mt-3 text-xs text-muted-foreground">{o.currencyNote}</p>}
        <p className="mt-3 text-xs text-muted-foreground">{o.sandbox ? t.sandbox : t.nothingYet}</p>
      </div>
    );
  }
  if (phase.k === 'cvc') {
    const cardLabel = phase.order ? `${brandName(phase.order.card.brand)} •••• ${phase.order.card.last4}` : t.card;
    return (
      <CvcForm
        lang={lang}
        cardLabel={cardLabel}
        message={phase.message}
        attemptsLeft={phase.attemptsLeft}
        publishableKey={phase.publishableKey}
        simulated={phase.simulated}
        onSubmit={(token) => void pay(phase.pending, token)}
        onCancel={() => setPhase({ k: 'cancelled' })}
      />
    );
  }
  if (phase.k === 'verifying') {
    return (
      <div className={box} data-testid="agent-pay-verifying">
        <p className="flex items-center gap-2 text-muted-foreground">{phase.polls < VERIFY_MAX_POLLS && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{phase.message}</p>
        {phase.polls >= VERIFY_MAX_POLLS && <Button size="sm" className="mt-3" variant="outline" onClick={() => { setPhase({ ...phase, polls: VERIFY_MAX_POLLS - 1 }); void verify(phase.pending); }}>{t.checkAgain}</Button>}
      </div>
    );
  }
  if (phase.k === 'paid') {
    return (
      <div className={box} data-testid="agent-pay-paid">
        <p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden /><span>{phase.message}</span></p>
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => void showHistory()}>{t.history}</Button>
          {onDismiss && <Button size="sm" variant="ghost" onClick={onDismiss}>{t.close}</Button>}
        </div>
        {history && (
          <ul className="mt-3 space-y-1 text-xs text-muted-foreground" data-testid="agent-pay-history">
            {history.length === 0 && <li>{t.noHistory}</li>}
            {history.map((h, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="truncate">{new Date(h.createdAt).toLocaleDateString(lang === 'pt' ? 'pt-BR' : lang)} · {h.merchantName} · {h.summary}</span>
                <span className="shrink-0">{h.amount} · {t.status[h.status] ?? h.status}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if (phase.k === 'declined') {
    return (
      <div className={box} role="alert" data-testid="agent-pay-declined">
        <p>{phase.message}</p>
        <div className="mt-3 flex gap-2">
          {phase.canRetry && <Button size="sm" variant="outline" onClick={() => void pay(phase.pending)}>{t.retry}</Button>}
          {onDismiss && <Button size="sm" variant="ghost" onClick={onDismiss}>{t.close}</Button>}
        </div>
      </div>
    );
  }
  if (phase.k === 'cancelled') {
    return <div className={`${box} flex items-center gap-3 text-muted-foreground`} data-testid="agent-pay-cancelled">{t.cancelled}{closeBtn}</div>;
  }
  return (
    <div className={box} role="alert">
      <p>{phase.message}</p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="outline" onClick={() => void propose()}>{t.again}</Button>
        {onDismiss && <Button size="sm" variant="ghost" onClick={onDismiss}>{t.close}</Button>}
      </div>
    </div>
  );
}

/**
 * Campo seguro só do CVC (Stripe Elements `cardCvc`, iframe do Stripe). O código vira um token `cvc_update` no próprio
 * Stripe; o servidor recebe só o token. No modo simulado o campo aparece igual, mas nada é enviado ao Stripe.
 */
function CvcForm({ lang, cardLabel, message, attemptsLeft, publishableKey, simulated, onSubmit, onCancel }: {
  lang: PayLang; cardLabel: string; message: string; attemptsLeft: number; publishableKey: string | null; simulated: boolean;
  onSubmit: (token: string) => void; onCancel: () => void;
}) {
  const t = L[lang] ?? L.pt;
  const mountRef = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<StripeJs>(null);
  const elementRef = useRef<StripeJs>(null);
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let element: StripeJs = null;
    (async () => {
      try {
        const key = publishableKey ?? (await walletApi.list()).publishableKey;
        if (!key) throw new Error('no_key');
        const stripe = await loadStripe(key);
        if (cancelled || !mountRef.current) return;
        const dark = document.documentElement.classList.contains('dark');
        element = stripe.elements({ locale: lang === 'pt' ? 'pt-BR' : lang }).create('cardCvc', { style: { base: { fontSize: '15px', color: dark ? '#f5f5f5' : '#111111' } } });
        element.mount(mountRef.current);
        element.on('change', (e: { complete?: boolean }) => setComplete(!!e.complete));
        stripeRef.current = stripe;
        elementRef.current = element;
      } catch (e) {
        if (!cancelled) setError(e instanceof Error && e.message !== 'no_key' ? e.message : null);
      }
    })();
    return () => {
      cancelled = true;
      try { element?.destroy(); } catch { /* já destruído */ }
    };
  }, [publishableKey, lang]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (simulated) { onSubmit('sim_cvc'); return; }
      const res = await stripeRef.current.createToken('cvc_update', elementRef.current);
      if (res.error || !res.token?.id) throw new Error(res.error?.message ?? '');
      onSubmit(res.token.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : '');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-border/60 bg-background/80 p-4 text-sm shadow-sm" data-testid="agent-pay-cvc" data-sentry-mask>
      <div className="mb-1 flex items-center gap-2 font-medium"><Lock className="h-4 w-4 text-primary" aria-hidden />{t.cvcTitle}</div>
      <p className="mb-1 text-sm">{message}</p>
      <p className="mb-3 text-xs text-muted-foreground">{t.cvcNote(cardLabel)} {t.attemptsLeft(attemptsLeft)}</p>
      <div ref={mountRef} className="max-w-[160px] rounded-lg border border-border/60 px-3 py-2" />
      <div className="mt-3 flex gap-2">
        <Button size="sm" disabled={!complete || busy} onClick={() => void submit()} data-testid="agent-pay-pay-again">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}{t.payAgain}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>{t.cancel}</Button>
      </div>
      {error && <p className="mt-2 text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}

/** Formulário seguro do cartão (Stripe Payment Element). Salva no cofre de cartões do Vertal Dev e devolve o controle. */
function SecureCardForm({ lang, onSaved, onCancel }: { lang: PayLang; onSaved: () => void; onCancel: () => void }) {
  const t = L[lang] ?? L.pt;
  const mountRef = useRef<HTMLDivElement>(null);
  const stripeRef = useRef<StripeJs>(null);
  const elementsRef = useRef<StripeJs>(null);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hostedUrl, setHostedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let element: StripeJs = null;
    (async () => {
      try {
        const setup = await walletApi.cardSetup(window.location.pathname);
        if (setup.checkoutUrl) { if (!cancelled) setHostedUrl(setup.checkoutUrl); return; }
        const stripe = await loadStripe(setup.publishableKey as string);
        if (cancelled) return;
        const dark = document.documentElement.classList.contains('dark');
        const elements = stripe.elements({ clientSecret: setup.clientSecret, locale: lang === 'pt' ? 'pt-BR' : lang, appearance: { theme: dark ? 'night' : 'stripe', variables: { borderRadius: '10px' } } });
        element = elements.create('payment', { layout: 'tabs', wallets: { applePay: 'never', googlePay: 'never' } });
        await new Promise((r) => requestAnimationFrame(r));
        if (cancelled || !mountRef.current) return;
        element.mount(mountRef.current);
        element.on('ready', () => setReady(true));
        stripeRef.current = stripe;
        elementsRef.current = elements;
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : '');
      }
    })();
    return () => {
      cancelled = true;
      try { element?.destroy(); } catch { /* já destruído */ }
    };
  }, [lang]);

  const submit = async () => {
    if (!stripeRef.current || !elementsRef.current) return;
    setSaving(true);
    setError(null);
    try {
      const { error: err, setupIntent } = await stripeRef.current.confirmSetup({
        elements: elementsRef.current, redirect: 'if_required',
        confirmParams: { return_url: `${window.location.origin}${window.location.pathname}` },
      });
      if (err) throw new Error(err.message);
      try {
        await walletApi.cardAttach(setupIntent.id, undefined, true);
      } catch (e) {
        if ((e as { code?: string }).code !== 'duplicate_card') throw e; // mesmo cartão já salvo: segue com ele
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : '');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-border/60 bg-background/80 p-4 text-sm shadow-sm" data-testid="agent-pay-card-form" data-sentry-mask>
      <div className="mb-1 flex items-center gap-2 font-medium"><Lock className="h-4 w-4 text-primary" aria-hidden />{t.cardTitle}</div>
      <p className="mb-3 text-xs text-muted-foreground">{t.cardNote}</p>
      {hostedUrl ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" asChild><a href={hostedUrl} target="_blank" rel="noreferrer">{t.hosted}</a></Button>
          <Button size="sm" variant="outline" onClick={onSaved}>{t.hostedDone}</Button>
        </div>
      ) : (
        <>
          <div ref={mountRef} className="min-h-[120px]" />
          {!ready && !error && <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /></div>}
          <div className="mt-3 flex gap-2">
            <Button size="sm" disabled={!ready || saving} onClick={() => void submit()}>{saving ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}{t.saveCard}</Button>
            <Button size="sm" variant="ghost" onClick={onCancel}>{t.cancel}</Button>
          </div>
        </>
      )}
      {error && <p className="mt-2 text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}
