// Texto dos eventos do agente do Vertal Navigator (painel do Vertal Chat e cartão do Vibe Code).
import type { NavigatorEvent } from './navigatorCore';
import type { NavLang } from './navLang';
import { navEventText } from './navText';

/**
 * Uma linha legível por evento do agente (null = não mostra).
 * `lang` só vem com a flag (navLang.ts): linhas no idioma da conversa e recusa com o rótulo certo
 * (pagamento × envio/confirmação de formulário). Sem `lang`: exatamente as linhas de sempre.
 */
export function describeNavigatorEvent(ev: NavigatorEvent, lang?: NavLang | null): string | null {
  if (lang) return describeLocalized(ev, lang);
  switch (ev.type) {
    case 'step': {
      const actions = Array.isArray(ev.actions) ? (ev.actions as Array<{ name?: string }>).map((a) => a.name).filter(Boolean).join(', ') : '';
      return `Passo ${String(ev.n ?? '')}: ${String(ev.goal || ev.evaluation || 'analisando a página')}${actions ? ` (${actions})` : ''}`;
    }
    case 'needs_approval': return `Pediu aprovação para: ${String(ev.target || ev.action || 'ação de pagamento')}`;
    case 'approval_granted': return 'Você aprovou a ação.';
    case 'approval_denied': return 'Ação de pagamento recusada.';
    case 'needs_user_input': return `Pergunta: ${String(ev.question ?? '')}`;
    case 'needs_secret': return `Preenchendo ${String(ev.name ?? 'credencial')} do cofre em ${String(ev.host ?? '')}`;
    case 'secret_filled': return `Credencial ${String(ev.name ?? '')} preenchida (o valor não passa pela IA).`;
    case 'needs_totp': return `Gerando código 2FA do autenticador (${String(ev.name ?? '')}) para ${String(ev.host ?? '')}`;
    case 'totp_filled': return 'Código 2FA do autenticador digitado (gerado no servidor, sem passar pela IA).';
    case 'page_read': return `Lendo o texto da página (${String(ev.chars ?? '')} caracteres).`;
    case 'takeover': return ev.active ? 'Você assumiu o controle.' : 'Controle devolvido ao agente.';
    case 'done': return `Fim: ${String(ev.result ?? '')}`;
    case 'input_timeout': return 'Pedido expirou sem resposta.';
    default: return null;
  }
}

function describeLocalized(ev: NavigatorEvent, lang: NavLang): string | null {
  const t = navEventText(lang);
  const s = (v: unknown) => String(v ?? '');
  switch (ev.type) {
    case 'step': {
      const actions = Array.isArray(ev.actions) ? (ev.actions as Array<{ name?: string }>).map((a) => a.name).filter(Boolean).join(', ') : '';
      return t.step(s(ev.n), s(ev.goal || ev.evaluation || t.analyzing), actions);
    }
    case 'needs_approval': return t.askedApproval(s(ev.target || ev.action || t.paymentAction));
    case 'approval_granted': return t.granted;
    case 'approval_denied': return ev.category === 'write' ? t.deniedWrite : t.deniedPayment;
    case 'needs_user_input': return t.question(s(ev.question));
    case 'needs_secret': return t.fillingSecret(s(ev.name || t.credential), s(ev.host));
    case 'secret_filled': return t.secretFilled(s(ev.name));
    case 'needs_totp': return t.totp(s(ev.name), s(ev.host));
    case 'totp_filled': return t.totpFilled;
    case 'page_read': return t.pageRead(s(ev.chars));
    case 'takeover': return ev.active ? t.takeover : t.released;
    case 'done': return t.done(s(ev.result));
    case 'input_timeout': return t.timeout;
    default: return null;
  }
}

/** Linhas dos passos, mais recentes primeiro. `lang` só com a flag (ver describeNavigatorEvent). */
export function navigatorStepLines(events: NavigatorEvent[], max = 40, lang?: NavLang | null): Array<{ seq: number; text: string }> {
  return events
    .map((ev) => ({ seq: ev.seq, text: describeNavigatorEvent(ev, lang) }))
    .filter((l): l is { seq: number; text: string } => !!l.text)
    .slice(-max)
    .reverse();
}

/** Plano que o agente escreveu no 1º passo (fase 4: "planeje antes de agir"). */
export function navigatorPlanOf(events: NavigatorEvent[]): string | null {
  const first = events.find((e) => e.type === 'step');
  const goal = first && typeof first.goal === 'string' ? first.goal.trim() : '';
  return goal || null;
}
