// Peças de texto/estilo compartilhadas pelo painel do Vertal Navigator (Vertal Chat)
// e pelo cartão do navegador dentro do chat do Vibe Code (fase 4).

export const navBtn = 'inline-flex items-center gap-1.5 rounded-lg border border-border/60 px-3 py-1.5 text-sm font-medium hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50';
export const navPrimary = 'inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50';
export const navInput = 'w-full rounded-lg border border-border/60 bg-background px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/** Versões compactas (cartão no chat). */
export const navBtnSm = 'inline-flex items-center gap-1 rounded-md border border-border/60 px-2 py-1 text-[11px] font-medium hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50';
export const navPrimarySm = 'inline-flex items-center gap-1 rounded-md bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50';

export const NAV_STATUS_LABEL: Record<string, string> = {
  none: 'Fechado', idle: 'Pronto', running: 'Trabalhando…', paused: 'Pausado (você no controle)', waiting: 'Esperando você',
  done: 'Concluído', failed: 'Falhou', stopped: 'Parado',
};

export function hostOf(url?: string | null): string {
  try {
    return url ? new URL(url).host : '';
  } catch {
    return '';
  }
}

/**
 * KYC no celular: a aprovação de envio que vem logo depois do "Continuar no celular" sai no idioma da passagem
 * (o da conversa). Sem `lang` (ou pt), os textos são exatamente os de sempre.
 */
export interface WriteDetailsCopy { content: string; field: string; noFields: string; button: string; warn: string; shotAlt: string }
export const WRITE_DETAILS_PT: WriteDetailsCopy = {
  content: 'Conteúdo que será enviado (lido dos campos da página)', field: 'Campo',
  noFields: 'Não consegui ler os campos desta página: confira o conteúdo na captura.', button: 'Botão',
  warn: 'Só aprove se o destinatário e o texto estiverem certos. Se tiver dúvida, recuse e assuma o controle.',
  shotAlt: 'Página no momento do pedido de aprovação',
};
const WRITE_DETAILS: Record<'en' | 'es', WriteDetailsCopy> = {
  en: {
    content: 'Content that will be sent (read from the page fields)', field: 'Field',
    noFields: "I couldn't read the fields on this page: check the content in the screenshot.", button: 'Button',
    warn: "Only approve if the recipient and the text are right. If in doubt, decline and take control.",
    shotAlt: 'Page when approval was requested',
  },
  es: {
    content: 'Contenido que se enviará (leído de los campos de la página)', field: 'Campo',
    noFields: 'No pude leer los campos de esta página: revisa el contenido en la captura.', button: 'Botón',
    warn: 'Aprueba solo si el destinatario y el texto son correctos. Si tienes dudas, rechaza y toma el control.',
    shotAlt: 'Página en el momento de la solicitud de aprobación',
  },
};
/** Rótulos dos detalhes da aprovação de envio (pt = os de sempre). */
export function writeDetailsCopy(lang?: 'pt' | 'en' | 'es' | null): WriteDetailsCopy {
  return lang === 'en' || lang === 'es' ? WRITE_DETAILS[lang] : WRITE_DETAILS_PT;
}

const WRITE_APPROVAL_COPY: Record<'en' | 'es', { title: string; description: string; approveLabel: string; rejectLabel: string; pageLabel: string }> = {
  en: {
    title: 'Approve sending/confirming?',
    description: 'The browser stopped before sending or confirming something on your behalf (email, invite reply, post, deletion or form). Check the exact content below. Nothing has been sent yet.',
    approveLabel: 'Approve and send', rejectLabel: 'Decline', pageLabel: 'Page:',
  },
  es: {
    title: '¿Aprobar envío/confirmación?',
    description: 'El navegador se detuvo antes de enviar o confirmar algo en tu nombre (correo, respuesta a invitación, publicación, eliminación o formulario). Revisa abajo el contenido exacto. Todavía no se envió nada.',
    approveLabel: 'Aprobar y enviar', rejectLabel: 'Rechazar', pageLabel: 'Página:',
  },
};

const PAYMENT_APPROVAL_COPY: Record<'en' | 'es', { title: string; description: string; approveLabel: string; rejectLabel: string; pageLabel: string }> = {
  en: {
    title: 'Approve payment action?',
    description: 'The browser stopped before clicking a button that may pay, buy or confirm an order. Nothing has been clicked yet.',
    approveLabel: 'Approve and click', rejectLabel: 'Decline', pageLabel: 'Page:',
  },
  es: {
    title: '¿Aprobar acción de pago?',
    description: 'El navegador se detuvo antes de hacer clic en un botón que puede pagar, comprar o confirmar un pedido. Todavía no se hizo clic en nada.',
    approveLabel: 'Aprobar y hacer clic', rejectLabel: 'Rechazar', pageLabel: 'Página:',
  },
};

/** Textos do cartão de aprovação: pagamento (padrão) ou ação de escrita (enviar, responder, convite, publicar, excluir). */
export function approvalCopy(
  approval: { category?: string; url?: string },
  lang?: 'pt' | 'en' | 'es' | null,
): { isWrite: boolean; title: string; description: string; approveLabel: string; rejectLabel?: string; pageLabel?: string } {
  if (approval.category === 'write' && (lang === 'en' || lang === 'es')) return { isWrite: true, ...WRITE_APPROVAL_COPY[lang] };
  if (approval.category === 'write') {
    return {
      isWrite: true,
      title: 'Aprovar envio/confirmação?',
      description: 'O navegador parou antes de enviar ou confirmar algo em seu nome (e-mail, resposta a convite, publicação, exclusão ou formulário). Confira abaixo o conteúdo exato. Nada foi enviado ainda.',
      approveLabel: 'Aprovar e enviar',
    };
  }
  if (lang === 'en' || lang === 'es') return { isWrite: false, ...PAYMENT_APPROVAL_COPY[lang] }; // só com idioma (flag/passagem)
  return {
    isWrite: false,
    title: 'Aprovar ação de pagamento?',
    description: 'O navegador parou antes de clicar num botão que pode pagar, comprar ou confirmar um pedido. Nada foi clicado ainda.',
    approveLabel: 'Aprovar e clicar',
  };
}

/** Rota da sub-página dedicada à sessão ("Abrir em outra tela": só abre quando o usuário toca). */
export const navigatorSessionPath = (sessionId: string) => `/navegar/${encodeURIComponent(sessionId)}`;

/** Pedidos do agente que viram cartão seguro inline (login, senha, código, telefone, pergunta). */
export const isRequestCardKind = (kind: string) => kind === 'login' || kind === 'code' || kind === 'phone' || kind === 'text' || kind === 'card';

/** Cartão ao vivo do Vertal Chat: só para tarefas pedidas por este chat. */
export function hasLiveChatNavigatorTask(origin: string | undefined, agentStatus: string): boolean {
  return origin === 'vertal-chat' && agentStatus !== 'none';
}

export { describeNavigatorEvent, navigatorPlanOf, navigatorStepLines } from '@/lib/navigator/describe';
