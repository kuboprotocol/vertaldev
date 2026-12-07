// Onde o cartão do pedido do Vertal Agent Pay aparece (uma linha de montagem em cada tela, marcada AGENT_PAY):
//  - Vertal Chat: AgentPayChatSlot (ação "agent_pay" do chat).
//  - Vibe Code: AgentPayStepCard (passo kind "agent_pay" gravado na mensagem do agente).
import { useEffect, useRef, useState } from 'react';
import { AgentPayCard } from './AgentPayCard';
import { closeAgentPay, useAgentPay } from '@/lib/agentPay/store';
import { agentPayChatVisible } from '@/lib/agentPay/visibility';
import { payItemsOf, payLangOf } from '@/lib/agentPay/items';

/** Vertal Chat. Só aparece depois da ação agent_pay do servidor (flag), e só no turno do pedido. */
export function AgentPayChatSlot({ userTurns }: { userTurns?: number } = {}) {
  const open = useAgentPay();
  const anchors = useRef(new Map<string, number>()).current;
  const visible = agentPayChatVisible(open, userTurns, anchors);
  useEffect(() => {
    if (open && !visible) closeAgentPay();
  }, [open, visible]);
  if (!open || !visible) return null;
  return (
    <div className="mx-auto w-full max-w-3xl py-2" data-testid="agent-pay-chat-slot">
      <AgentPayCard key={open.key} surface="chat" merchant={open.merchant} items={open.items} lang={open.lang} onDismiss={closeAgentPay} />
    </div>
  );
}

type Step = { id?: unknown; kind?: unknown; agentPay?: unknown };

// "Fechar" no Vibe Code: só esconde o cartão desta mensagem (nada é cobrado sem o toque em Pagar). Fica fechado ao recarregar.
const DISMISSED_KEY = 'vertal:agent-pay:dismissed';
export function isAgentPayStepDismissed(stepKey: string): boolean {
  if (!stepKey) return false;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(DISMISSED_KEY) : null;
    const list = raw ? JSON.parse(raw) : null;
    return Array.isArray(list) && list.includes(stepKey);
  } catch {
    return false;
  }
}
export function dismissAgentPayStep(stepKey: string): void {
  if (!stepKey) return;
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    const list = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...list.filter((x) => x !== stepKey), stepKey].slice(-200)));
  } catch { /* sem localStorage: fecha só nesta tela */ }
}

/** Vibe Code: cartão da última etapa "agent_pay" da mensagem. `autoStart` só na mensagem mais nova. */
export function AgentPayStepCard({ steps, autoStart }: { steps?: unknown; autoStart?: boolean }) {
  const list = Array.isArray(steps) ? (steps as Step[]) : [];
  const step = [...list].reverse().find((s) => s?.kind === 'agent_pay' && s.agentPay && typeof s.agentPay === 'object');
  if (!step) return null;
  const p = step.agentPay as { merchant?: unknown; items?: unknown; lang?: unknown };
  const merchant = typeof p.merchant === 'string' && /^[a-z0-9_]{2,40}$/.test(p.merchant) ? p.merchant : '';
  const items = payItemsOf(p.items);
  if (!merchant || !items.length) return null;
  return <DismissableStepCard stepKey={String(step.id ?? '')} merchant={merchant} items={items} lang={payLangOf(p.lang)} autoStart={autoStart} />;
}

function DismissableStepCard({ stepKey, merchant, items, lang, autoStart }: {
  stepKey: string; merchant: string; items: ReturnType<typeof payItemsOf>; lang: ReturnType<typeof payLangOf>; autoStart?: boolean;
}) {
  const [dismissed, setDismissed] = useState(() => isAgentPayStepDismissed(stepKey));
  if (dismissed) return null;
  const close = () => { dismissAgentPayStep(stepKey); setDismissed(true); };
  return (
    <div className="ml-8 max-w-xl" data-testid="vibe-agent-pay">
      <AgentPayCard key={stepKey} surface="code" merchant={merchant} items={items} lang={lang} autoStart={autoStart} onDismiss={close} />
    </div>
  );
}
