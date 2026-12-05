// "Compro o domínio pra você" — o cartão que aparece no Vertal Chat e no Vibe Code (mesmo componente).
// Fluxo igual ao do Hark: oferta (uma opção sugerida) → [cartão seguro, se não houver cartão salvo] → cartão do pedido
// (domínio, anos, total, renovação, titular, cartão salvo com bandeira + final) → "Aprovar" → uma linha de confirmação
// → próximo passo natural (apontar o DNS para o projeto). Só o toque em "Aprovar" cobra.
// O número do cartão é digitado no Stripe Elements (iframe do Stripe) e salvo no cofre de cartões do Vertal Dev
// (função `wallet`: card-setup / card-attach). Ele nunca passa pelo chat, pelo modelo nem pelo nosso servidor.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, CreditCard, Globe, Loader2, Lock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { walletApi } from '@/lib/wallet/api';
import { loadStripe, type StripeJs } from '@/lib/wallet/stripe';
import { callDomainBuy, type BuyLang, type DomainBuyOffer, type DomainBuyReply, type DomainBuySurface, type OrderCard } from '@/lib/domainBuy/client';
import { brandName, formatMoney, pointDnsPrompt } from '../../../supabase/functions/_shared/vertalDomainBuy/core';

const L = {
  pt: {
    buyForMe: 'Comprar pra mim', diy: 'Prefiro comprar eu mesmo', taken: 'ocupado', unknown: 'não consegui conferir agora', unknownNote: 'O registro não respondeu agora para os nomes marcados. Escolha outra opção ou me peça de novo em instantes.', firstYear: '1º ano',
    order: 'Pedido de domínio', years: (n: number) => (n === 1 ? '1 ano' : `${n} anos`), total: 'Total', renewal: 'Renovação',
    renewalNote: (v: string) => `${v}/ano · renovação automática desligada`, owner: 'Titular', card: 'Cartão', approve: 'Aprovar',
    cancel: 'Cancelar', nothingYet: 'Nada é cobrado antes de você tocar em Aprovar.', sandbox: 'Modo teste: nada é cobrado nem registrado.',
    cardTitle: 'Cartão para a compra', cardNote: 'O número vai direto para o Stripe. A Vertal guarda só a bandeira e o final, para a próxima vez.',
    saveCard: 'Salvar cartão e continuar', hosted: 'Abrir a página segura do cartão', hostedDone: 'Já salvei o cartão',
    ownerTitle: 'Dados do titular (você)', ownerNote: 'O domínio fica no seu nome. Preciso destes dados para o registro.',
    save: 'Salvar e continuar', point: 'Apontar para o projeto', notNow: 'Agora não', retry: 'Tentar de novo', close: 'Fechar',
    checking: 'Conferindo…', charging: 'Comprando…', auth: 'Confirme no seu banco para concluir.', registering: 'O registro está em andamento. Eu confiro de novo em instantes.',
    fields: { name: 'Nome completo', phone: 'Telefone (com DDD)', address1: 'Endereço', city: 'Cidade', state: 'Estado (sigla)', postalCode: 'CEP', country: 'País (2 letras)', taxId: 'CPF ou CNPJ', email: 'E-mail' },
  },
  en: {
    buyForMe: 'Buy it for me', diy: "I'd rather buy it myself", taken: 'taken', unknown: "couldn't check right now", unknownNote: "The registry didn't answer for the marked names. Pick another option or ask me again in a moment.", firstYear: 'first year',
    order: 'Domain order', years: (n: number) => (n === 1 ? '1 year' : `${n} years`), total: 'Total', renewal: 'Renewal',
    renewalNote: (v: string) => `${v}/year · auto-renew off`, owner: 'Owner', card: 'Card', approve: 'Approve',
    cancel: 'Cancel', nothingYet: 'Nothing is charged until you tap Approve.', sandbox: 'Test mode: nothing is charged or registered.',
    cardTitle: 'Card for this purchase', cardNote: 'The number goes straight to Stripe. Vertal keeps only the brand and last 4, for next time.',
    saveCard: 'Save card and continue', hosted: 'Open the secure card page', hostedDone: "I've saved the card",
    ownerTitle: 'Owner details (you)', ownerNote: 'The domain is registered in your name. The registry needs these details.',
    save: 'Save and continue', point: 'Point it to the project', notNow: 'Not now', retry: 'Try again', close: 'Close',
    checking: 'Checking…', charging: 'Buying…', auth: 'Confirm with your bank to finish.', registering: "Registration is in progress. I'll check again in a moment.",
    fields: { name: 'Full name', phone: 'Phone', address1: 'Address', city: 'City', state: 'State', postalCode: 'Postal code', country: 'Country (2 letters)', taxId: 'Tax ID (CPF/CNPJ)', email: 'Email' },
  },
  es: {
    buyForMe: 'Cómpralo por mí', diy: 'Prefiero comprarlo yo', taken: 'ocupado', unknown: 'no pude verificar ahora', unknownNote: 'El registro no respondió para los nombres marcados. Elige otra opción o pídemelo de nuevo en un momento.', firstYear: 'primer año',
    order: 'Pedido de dominio', years: (n: number) => (n === 1 ? '1 año' : `${n} años`), total: 'Total', renewal: 'Renovación',
    renewalNote: (v: string) => `${v}/año · renovación automática desactivada`, owner: 'Titular', card: 'Tarjeta', approve: 'Aprobar',
    cancel: 'Cancelar', nothingYet: 'No se cobra nada hasta que toques Aprobar.', sandbox: 'Modo de prueba: no se cobra ni se registra nada.',
    cardTitle: 'Tarjeta para la compra', cardNote: 'El número va directo a Stripe. Vertal guarda solo la marca y los últimos 4, para la próxima vez.',
    saveCard: 'Guardar tarjeta y continuar', hosted: 'Abrir la página segura de la tarjeta', hostedDone: 'Ya guardé la tarjeta',
    ownerTitle: 'Datos del titular (tú)', ownerNote: 'El dominio queda a tu nombre. El registro necesita estos datos.',
    save: 'Guardar y continuar', point: 'Apuntarlo al proyecto', notNow: 'Ahora no', retry: 'Intentar de nuevo', close: 'Cerrar',
    checking: 'Revisando…', charging: 'Comprando…', auth: 'Confirma con tu banco para terminar.', registering: 'El registro está en curso. Lo reviso de nuevo en un momento.',
    fields: { name: 'Nombre completo', phone: 'Teléfono', address1: 'Dirección', city: 'Ciudad', state: 'Estado', postalCode: 'Código postal', country: 'País (2 letras)', taxId: 'CPF o CNPJ', email: 'Correo' },
  },
} as const;

type FieldKey = keyof typeof L.pt.fields;

type Phase =
  | { k: 'offer' }
  | { k: 'busy'; label: string }
  | { k: 'card'; domain: string; hostedUrl?: string }
  | { k: 'owner'; domain: string; fields: FieldKey[]; values: Partial<Record<FieldKey, string>> }
  | { k: 'order'; order: OrderCard; pending: string }
  | { k: 'done'; message: string; domain: string }
  | { k: 'registering'; pending: string; domain: string }
  | { k: 'error'; message: string; domain: string | null };

export interface DomainBuyCardProps {
  surface: DomainBuySurface;
  /** Oferta pronta (chat/Vibe Code) ou pedido direto ("compre", link do builder). */
  start: { op: 'offer'; offer: DomainBuyOffer } | { op: 'prepare'; domain: string; lang: BuyLang; projectName?: string | null };
  /** false = cartão de uma mensagem antiga: não chama o servidor sozinho. */
  autoStart?: boolean;
  /** Próximo passo natural (manda o pedido de apontar o DNS para o chat). */
  onFollowUp?: (text: string) => void;
  onDismiss?: () => void;
}

const box = 'rounded-xl border border-border/60 bg-background/80 p-4 text-sm shadow-sm';
const row = 'flex items-baseline justify-between gap-4 py-1.5';
const input = 'w-full rounded-lg border border-border/60 bg-background px-3 py-2 text-sm outline-none focus:border-primary';

export function DomainBuyCard({ surface, start, autoStart = true, onFollowUp, onDismiss }: DomainBuyCardProps) {
  const lang: BuyLang = start.op === 'offer' ? start.offer.lang : start.lang;
  const t = L[lang] ?? L.pt;
  const offer = start.op === 'offer' ? start.offer : null;
  const projectName = start.op === 'offer' ? start.offer.projectName : start.projectName ?? null;
  const [choice, setChoice] = useState<string | null>(offer?.suggested ?? (start.op === 'prepare' ? start.domain : null));
  const [phase, setPhase] = useState<Phase>(start.op === 'offer' ? { k: 'offer' } : { k: 'busy', label: t.checking });
  const startedRef = useRef(false);

  const handle = useCallback((r: DomainBuyReply, domain: string) => {
    if (r.ok === false) {
      if (r.error === 'price_changed' || r.error === 'card_changed') return 'reprepare' as const;
      setPhase({ k: 'error', message: String(r.message ?? ''), domain });
      return null;
    }
    switch (r.status) {
      case 'needs_card': setPhase({ k: 'card', domain }); return null;
      case 'needs_registrant': {
        const cur = (r.current ?? {}) as Partial<Record<FieldKey, string>>;
        setPhase({ k: 'owner', domain, fields: (r.fields as FieldKey[]) ?? [], values: { ...cur } });
        return null;
      }
      case 'ready': setPhase({ k: 'order', order: r.order as OrderCard, pending: String(r.pending) }); return null;
      case 'registered': setPhase({ k: 'done', domain, message: String(r.message ?? '') }); return null;
      case 'registering': setPhase((p) => ({ k: 'registering', domain, pending: p.k === 'order' ? p.pending : p.k === 'registering' ? p.pending : '' })); return null;
      case 'declined': setPhase({ k: 'offer' }); return null;
      default: setPhase({ k: 'error', message: String(r.message ?? ''), domain }); return null;
    }
  }, []);

  const prepare = useCallback(async (domain: string) => {
    setPhase({ k: 'busy', label: t.checking });
    const r = await callDomainBuy(surface, { op: 'prepare', domain, lang });
    if (handle(r, domain) === 'reprepare') await prepare(domain);
  }, [surface, lang, handle, t.checking]);

  useEffect(() => {
    if (startedRef.current || start.op !== 'prepare' || !autoStart) return;
    startedRef.current = true;
    void prepare(start.domain);
  }, [start, autoStart, prepare]);

  const approve = async (order: OrderCard, pending: string) => {
    setPhase({ k: 'busy', label: t.charging });
    const r = await callDomainBuy(surface, { op: 'confirm', pending, approved: true, lang });
    if (r.status === 'needs_authentication' && typeof r.clientSecret === 'string') {
      try {
        const { publishableKey } = await walletApi.list();
        if (!publishableKey) throw new Error('no_key');
        const stripe = await loadStripe(publishableKey);
        setPhase({ k: 'busy', label: t.auth });
        const res = await stripe.confirmCardPayment(r.clientSecret, { payment_method: r.paymentMethodId });
        if (res.error) throw new Error(res.error.message);
      } catch (e) {
        setPhase({ k: 'error', message: e instanceof Error && e.message !== 'no_key' ? e.message : String(r.message ?? ''), domain: order.domain });
        return;
      }
      const resumed = await callDomainBuy(surface, { op: 'resume', pending, lang });
      if (handle(resumed, order.domain) === 'reprepare') await prepare(order.domain);
      return;
    }
    if (handle(r, order.domain) === 'reprepare') await prepare(order.domain);
  };

  if (phase.k === 'offer' && offer) {
    return (
      <div className={box} data-testid="domain-buy-offer">
        <div className="mb-3 flex items-center gap-2 font-medium"><Globe className="h-4 w-4 text-primary" aria-hidden />{offer.suggested ?? offer.asked ?? ''}</div>
        <ul className="mb-3 space-y-1">
          {offer.options.map((o) => {
            const free = o.available === true && o.amountMinor != null;
            return (
              <li key={o.domain}>
                <label className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 ${choice === o.domain ? 'border-primary' : 'border-border/50'} ${free ? '' : 'cursor-not-allowed opacity-50'}`}>
                  <span className="flex items-center gap-2">
                    <input type="radio" name={`domain-buy-${offer.suggested}`} disabled={!free} checked={choice === o.domain} onChange={() => setChoice(o.domain)} />
                    {o.domain}
                  </span>
                  <span className="text-muted-foreground">{free ? `${formatMoney(o.amountMinor!, o.currency, offer.locale || lang)} · ${t.firstYear}` : o.available === false ? t.taken : t.unknown}</span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" disabled={!choice} onClick={() => choice && void prepare(choice)} data-testid="domain-buy-for-me">{t.buyForMe}</Button>
          {offer.guideUrl && <a className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" href={offer.guideUrl} target="_blank" rel="noreferrer">{t.diy}</a>}
          {onDismiss && <button type="button" className="ml-auto text-muted-foreground hover:text-foreground" aria-label={t.close} onClick={onDismiss}><X className="h-4 w-4" /></button>}
        </div>
        {offer.options.some((o) => o.available === null) && <p className="mt-3 text-xs text-muted-foreground" data-testid="domain-buy-unknown-note">{t.unknownNote}</p>}
        {offer.currencyNote && <p className="mt-3 text-xs text-muted-foreground" data-testid="domain-buy-currency-note">{offer.currencyNote}</p>}
        <p className="mt-3 text-xs text-muted-foreground">{offer.sandbox ? t.sandbox : t.nothingYet}</p>
      </div>
    );
  }

  if (phase.k === 'busy') {
    return <div className={`${box} flex items-center gap-2 text-muted-foreground`}><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{phase.label}</div>;
  }

  if (phase.k === 'card') {
    return <SecureCardForm lang={lang} onSaved={() => void prepare(phase.domain)} onCancel={() => setPhase({ k: 'offer' })} />;
  }

  if (phase.k === 'owner') {
    const set = (k: FieldKey, v: string) => setPhase({ ...phase, values: { ...phase.values, [k]: v } });
    const save = async () => {
      setPhase({ k: 'busy', label: t.checking });
      const r = await callDomainBuy(surface, { op: 'save_registrant', fields: phase.values, lang });
      if (r.ok === false) { setPhase({ k: 'error', message: String(r.message ?? ''), domain: phase.domain }); return; }
      await prepare(phase.domain);
    };
    return (
      <div className={box} data-testid="domain-buy-owner">
        <div className="mb-1 font-medium">{t.ownerTitle}</div>
        <p className="mb-3 text-xs text-muted-foreground">{t.ownerNote}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {phase.fields.filter((f) => f !== 'email').map((f) => (
            <input key={f} className={input} placeholder={t.fields[f]} aria-label={t.fields[f]} value={phase.values[f] ?? ''} onChange={(e) => set(f, e.target.value)} autoComplete="off" />
          ))}
        </div>
        <div className="mt-3 flex gap-2"><Button size="sm" onClick={() => void save()}>{t.save}</Button><Button size="sm" variant="ghost" onClick={() => setPhase({ k: 'offer' })}>{t.cancel}</Button></div>
      </div>
    );
  }

  if (phase.k === 'order') {
    const o = phase.order;
    return (
      <div className={box} data-testid="domain-buy-order">
        <div className="mb-2 font-medium">{t.order}</div>
        <div className="divide-y divide-border/40">
          <div className={row}><span className="text-muted-foreground">{o.domain}</span><span>{t.years(o.years)}</span></div>
          <div className={row}><span className="text-muted-foreground">{t.total}</span><span className="text-base font-semibold">{formatMoney(o.amountMinor, o.currency, o.locale || lang)}</span></div>
          {o.renewalMinor != null && <div className={row}><span className="text-muted-foreground">{t.renewal}</span><span>{t.renewalNote(formatMoney(o.renewalMinor, o.currency, o.locale || lang))}</span></div>}
          <div className={row}><span className="text-muted-foreground">{t.owner}</span><span className="truncate">{[o.registrant.name, o.registrant.email].filter(Boolean).join(' · ')}</span></div>
          <div className={row}><span className="text-muted-foreground">{t.card}</span><span className="flex items-center gap-1.5"><CreditCard className="h-3.5 w-3.5" aria-hidden />{brandName(o.card.brand)} •••• {o.card.last4}</span></div>
        </div>
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={() => void approve(o, phase.pending)} data-testid="domain-buy-approve">{t.approve}</Button>
          <Button size="sm" variant="ghost" onClick={() => (offer ? setPhase({ k: 'offer' }) : onDismiss?.())}>{t.cancel}</Button>
        </div>
        {o.currencyNote && <p className="mt-3 text-xs text-muted-foreground" data-testid="domain-buy-currency-note">{o.currencyNote}</p>}
        <p className="mt-3 text-xs text-muted-foreground">{o.sandbox ? t.sandbox : t.nothingYet}</p>
      </div>
    );
  }

  if (phase.k === 'done') {
    return (
      <div className={box} data-testid="domain-buy-done">
        <p className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" aria-hidden /><span>{phase.message.replace(/\*\*/g, '')}</span></p>
        {onFollowUp && (
          <div className="mt-3 flex gap-2">
            <Button size="sm" onClick={() => onFollowUp(pointDnsPrompt(lang, phase.domain, projectName))}>{t.point}</Button>
            <Button size="sm" variant="ghost" onClick={() => onDismiss?.()}>{t.notNow}</Button>
          </div>
        )}
      </div>
    );
  }

  if (phase.k === 'registering') {
    return (
      <div className={box}>
        <p className="text-muted-foreground">{t.registering}</p>
        {phase.pending && <Button size="sm" className="mt-3" variant="outline" onClick={async () => { const r = await callDomainBuy(surface, { op: 'status', pending: phase.pending, lang }); handle(r, phase.domain); }}>{t.retry}</Button>}
      </div>
    );
  }

  if (phase.k === 'error') {
    return (
      <div className={box} role="alert">
        <p>{phase.message}</p>
        <div className="mt-3 flex gap-2">
          {phase.domain && <Button size="sm" variant="outline" onClick={() => void prepare(phase.domain!)}>{t.retry}</Button>}
          {onDismiss && <Button size="sm" variant="ghost" onClick={onDismiss}>{t.close}</Button>}
        </div>
      </div>
    );
  }
  return null;
}

/** Formulário seguro do cartão (Stripe Payment Element). Salva no cofre de cartões do Vertal Dev e devolve o controle. */
function SecureCardForm({ lang, onSaved, onCancel }: { lang: BuyLang; onSaved: () => void; onCancel: () => void }) {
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
        if (!cancelled) setError(e instanceof Error ? e.message : 'Stripe');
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
      setError(e instanceof Error ? e.message : 'Stripe');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-border/60 bg-background/80 p-4 text-sm shadow-sm" data-testid="domain-buy-card-form" data-sentry-mask>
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
