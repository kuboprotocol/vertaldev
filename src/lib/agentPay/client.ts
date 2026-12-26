// Vertal Agent Pay (Vertal Chat / Vibe Code): o cartão do pedido fala com a rota do creative-router (tool "agent_pay").
// Nada de cartão passa por aqui: o número e o CVC ficam nos campos do Stripe (iframe); aqui passam só a loja, os itens,
// o selo do pedido, o toque em "Pagar" (approved:true) e, numa nova tentativa, o token do CVC.
import { supabase } from '@/integrations/supabase/client';
import { browserTimeZone } from '@/lib/domainBuy/timeZone';

export type { PayLang, PayRequestItem } from './items';

export type AgentPaySurface = 'chat' | 'code';

export interface PayLine {
  label: string;
  qty: number;
  amountMinor: number;
}

export interface PayOrderCard {
  merchant: string;
  merchantName: string;
  lines: PayLine[];
  fees: PayLine[];
  totalMinor: number;
  currency: string;
  locale?: string;
  card: { brand: string; last4: string };
  sandbox: boolean;
  currencyNote?: string | null;
}

export interface PayHistoryRow {
  merchantName: string;
  summary: string;
  amount: string;
  status: string;
  createdAt: string;
  card: { brand: string; last4: string };
  sandbox: boolean;
}

export type AgentPayReply = Record<string, unknown> & { ok?: boolean; status?: string; error?: string; message?: string };

/** Chama a porta do servidor. Erros HTTP voltam como { ok:false, error, message } (nunca lança). */
export async function callAgentPay(surface: AgentPaySurface, payload: Record<string, unknown>): Promise<AgentPayReply> {
  const locale = typeof navigator !== 'undefined' && navigator.language ? navigator.language : undefined;
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'agent_pay', agent_pay: { surface, locale, timeZone: browserTimeZone(), ...payload } } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    try {
      const body = ctx && typeof ctx.json === 'function' ? await ctx.clone().json() : null;
      if (body && typeof body === 'object') return { ok: false, ...(body as Record<string, unknown>) } as AgentPayReply;
    } catch { /* corpo não-JSON */ }
    return { ok: false, error: 'unavailable' };
  }
  return (data ?? { ok: false, error: 'unavailable' }) as AgentPayReply;
}
