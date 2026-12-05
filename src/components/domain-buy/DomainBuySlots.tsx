// Onde o cartão de compra de domínio aparece (uma linha de montagem em cada tela, marcada DOMAIN_BUY):
//  - Vertal Chat: DomainBuyChatSlot (ação "domain_buy" do chat, ou ?buy_domain=<domínio> vindo do /builder).
//  - Vibe Code: DomainBuyStepCard (passo kind "domain_buy" gravado na mensagem do agente).
import { useEffect, useState } from 'react';
import type React from 'react';
import { DomainBuyCard } from './DomainBuyCard';
import { closeDomainBuy, openDomainBuy, useDomainBuy } from '@/lib/domainBuy/store';
import { guessLang, type BuyLang, type DomainBuyOffer } from '@/lib/domainBuy/client';

const DOMAIN_RE = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Vertal Chat. `onFollowUp` manda o próximo passo (apontar o DNS) como mensagem do cliente. */
export function DomainBuyChatSlot({ onFollowUp }: { onFollowUp?: (text: string) => void }) {
  const open = useDomainBuy();

  useEffect(() => {
    const url = new URL(window.location.href);
    const d = (url.searchParams.get('buy_domain') ?? '').trim().toLowerCase();
    if (!d) return;
    url.searchParams.delete('buy_domain');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    if (DOMAIN_RE.test(d)) openDomainBuy({ op: 'prepare', domain: d, lang: guessLang() });
  }, []);

  if (!open) return null;
  return (
    <div className="mx-auto w-full max-w-3xl py-2" data-testid="domain-buy-chat-slot">
      <DomainBuyCard
        key={open.key}
        surface="chat"
        start={open.op === 'offer' ? { op: 'offer', offer: open.offer } : { op: 'prepare', domain: open.domain, lang: open.lang, projectName: open.projectName ?? null }}
        onFollowUp={onFollowUp ? (text) => { closeDomainBuy(); onFollowUp(text); } : undefined}
        onDismiss={closeDomainBuy}
      />
    </div>
  );
}

type Step = { id?: unknown; kind?: unknown; domainBuy?: unknown };
type StepBuy = { op?: unknown; offer?: unknown; domain?: unknown; lang?: unknown; projectName?: unknown };
const LANGS: BuyLang[] = ['pt', 'en', 'es'];

/** Vibe Code: cartão da última etapa "domain_buy" da mensagem. `autoStart` só na mensagem mais nova. */
export function DomainBuyStepCard({ steps, autoStart, onFollowUp }: { steps?: unknown; autoStart?: boolean; onFollowUp?: (text: string) => void }) {
  const list = Array.isArray(steps) ? (steps as Step[]) : [];
  const step = [...list].reverse().find((s) => s?.kind === 'domain_buy' && s.domainBuy && typeof s.domainBuy === 'object');
  if (!step) return null;
  const b = step.domainBuy as StepBuy;
  const lang = (LANGS.includes(b.lang as BuyLang) ? b.lang : 'pt') as BuyLang;
  const projectName = typeof b.projectName === 'string' ? b.projectName : null;
  const offer = b.offer && typeof b.offer === 'object' && Array.isArray((b.offer as DomainBuyOffer).options) ? (b.offer as DomainBuyOffer) : null;
  const start = b.op === 'offer' && offer
    ? { op: 'offer' as const, offer: { ...offer, projectName: offer.projectName ?? projectName } }
    : typeof b.domain === 'string' && DOMAIN_RE.test(b.domain)
      ? { op: 'prepare' as const, domain: b.domain, lang, projectName }
      : null;
  if (!start) return null;
  return <DismissableStepCard stepKey={String(step.id ?? '')} start={start} autoStart={autoStart} onFollowUp={onFollowUp} />;
}

// "Fechar" no Vibe Code (igual ao Vertal Chat): só esconde o cartão desta mensagem; não cancela nada no servidor
// (nada foi cobrado: a cobrança só acontece no "Aprovar"). Fica fechado ao recarregar a conversa.
const DISMISSED_KEY = 'vertal:domain-buy:dismissed';
export function isDomainBuyStepDismissed(stepKey: string): boolean {
  if (!stepKey) return false;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DISMISSED_KEY) : null;
    return Array.isArray(raw ? JSON.parse(raw) : null) && (JSON.parse(raw as string) as unknown[]).includes(stepKey);
  } catch {
    return false;
  }
}
export function dismissDomainBuyStep(stepKey: string): void {
  if (!stepKey) return;
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    const list = Array.isArray(raw ? JSON.parse(raw) : null) ? (JSON.parse(raw as string) as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...list.filter((x) => x !== stepKey), stepKey].slice(-200)));
  } catch { /* sem localStorage: fecha só nesta tela */ }
}

function DismissableStepCard({ stepKey, start, autoStart, onFollowUp }: {
  stepKey: string;
  start: React.ComponentProps<typeof DomainBuyCard>['start'];
  autoStart?: boolean;
  onFollowUp?: (text: string) => void;
}) {
  const [dismissed, setDismissed] = useState(() => isDomainBuyStepDismissed(stepKey));
  if (dismissed) return null;
  const close = () => { dismissDomainBuyStep(stepKey); setDismissed(true); };
  return (
    <div className="ml-8 max-w-xl" data-testid="vibe-domain-buy">
      <DomainBuyCard key={stepKey} surface="code" start={start} autoStart={autoStart} onFollowUp={onFollowUp ? (text) => { close(); onFollowUp(text); } : undefined} onDismiss={close} />
    </div>
  );
}
