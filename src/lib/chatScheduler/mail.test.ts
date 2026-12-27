import { describe, expect, it } from 'vitest';
import {
  MAIL_LIMITS, buildReferences, chooseAccount, cleanLabelNames, digestDue, isAutomatedAddress, isOwnMessage, isReconnectError, localDate,
  mailSummaryLines, parseAddressList, parseGmailAccounts, parseMailActions, pickTaskAccounts, replyClaimKey, replySubject, replyTarget,
  threadAnsweredAfter,
} from '../../../supabase/functions/_shared/chatSchedulerMail';
import { parseSchedulerAction, sanitizeChangesInput, sanitizeSpecInput } from '../../../supabase/functions/_shared/chatScheduler';

const TZ = 'America/Sao_Paulo';
const ACC = [
  { id: 'b', email: 'splittpecas@gmail.com', created_at: '2026-12-15T01:56:02Z' },
  { id: 'a', email: 'kuboprotocol@gmail.com', created_at: '2026-11-23T11:36:26Z' },
  { id: 'c', email: 'wwtviptv2t@gmail.com', created_at: '2026-12-15T03:26:58Z' },
];

describe('contas Gmail da tarefa', () => {
  it('sem escolha: só a 1ª conta ligada (comportamento antigo)', () => {
    const r = pickTaskAccounts(ACC, undefined);
    expect(r.explicit).toBe(false);
    expect(r.accounts.map((a) => a.email)).toEqual(['kuboprotocol@gmail.com']);
  });
  it('com escolha: qualquer conta ligada, na ordem pedida, e aponta as que faltam', () => {
    const r = pickTaskAccounts(ACC, ['SplittPecas@gmail.com', 'nao@ligada.com', 'wwtviptv2t@gmail.com']);
    expect(r.explicit).toBe(true);
    expect(r.accounts.map((a) => a.id)).toEqual(['b', 'c']);
    expect(r.missing).toEqual(['nao@ligada.com']);
  });
  it('escolhe a conta da chamada só entre as da tarefa', () => {
    const accs = pickTaskAccounts(ACC, ['splittpecas@gmail.com']).accounts;
    expect(chooseAccount(accs, '')?.id).toBe('b');
    expect(chooseAccount(accs, 'SPLITTPECAS@gmail.com')?.id).toBe('b');
    expect(chooseAccount(accs, 'kuboprotocol@gmail.com')).toBeNull();
  });
  it('valida a lista de contas e as ações (sem lixeira)', () => {
    expect(parseGmailAccounts('a@b.com; ruim, A@B.com c@d.org')).toEqual(['a@b.com', 'c@d.org']);
    expect(parseGmailAccounts(Array.from({ length: 9 }, (_, i) => `u${i}@x.com`))).toHaveLength(MAIL_LIMITS.maxAccounts);
    expect(parseMailActions(['reply', 'trash', 'delete', 'LABEL', 'archive', 'reply'])).toEqual(['reply', 'label', 'archive']);
    expect(parseMailActions('trash')).toEqual([]);
  });
});

describe('spec do Agendador aceita os campos novos', () => {
  it('create guarda conta(s), ações, resumo diário e simulação', () => {
    const spec = sanitizeSpecInput({
      kind: 'task', title: 'Atendimento', prompt: 'responder clientes', repeat: { every: 'hour', interval: 1 },
      gmail_accounts: ['splittpecas@gmail.com', 'x'], mail_actions: ['reply', 'label', 'archive', 'trash'], daily_digest: '18h', mail_dry_run: true,
      digest_last: '2026-12-27',
    });
    expect(spec).toMatchObject({ gmail_accounts: ['splittpecas@gmail.com'], mail_actions: ['reply', 'label', 'archive'], daily_digest: '18:00', mail_dry_run: true });
    expect(spec).not.toHaveProperty('digest_last');
  });
  it('aceita gmail_account no singular e campos vazios somem', () => {
    const a = parseSchedulerAction({ tool: 'agendador', op: 'create', prompt: 'p', gmail_account: 'a@b.com', mail_actions: [] });
    expect(a).toMatchObject({ gmail_accounts: ['a@b.com'] });
    expect(a).not.toHaveProperty('mail_actions');
  });
  it('update pode trocar a conta', () => {
    expect(sanitizeChangesInput({ gmail_accounts: ['splittpecas@gmail.com'] })).toEqual({ gmail_accounts: ['splittpecas@gmail.com'] });
  });
  it('tarefa antiga (sem campos novos) continua igual', () => {
    const spec = sanitizeSpecInput({ kind: 'task', title: 'X', prompt: 'P', repeat: { every: 'hour', interval: 1 } });
    expect(spec).toEqual({ kind: 'task', title: 'X', prompt: 'P', repeat: { every: 'hour', interval: 1 } });
  });
});

describe('responder na conversa', () => {
  it('vai para o Reply-To quando houver, senão para o remetente', () => {
    expect(replyTarget({ from: 'Erik <erik@sesc.org.br>' })).toBe('erik@sesc.org.br');
    expect(replyTarget({ from: 'Loja <loja@x.com>', replyTo: 'Atendimento <sac@x.com>, outro@x.com' })).toBe('sac@x.com');
    expect(replyTarget({ from: 'sem endereço' })).toBeNull();
    expect(parseAddressList('"A, B" <a@b.com>, c@d.com.')).toEqual(['a@b.com', 'c@d.com']);
  });
  it('não responde a endereços automáticos', () => {
    expect(isAutomatedAddress('no-reply@accounts.google.com')).toBe(true);
    expect(isAutomatedAddress('mailer-daemon@googlemail.com')).toBe(true);
    expect(isAutomatedAddress('noreply+abc@github.com')).toBe(true);
    expect(isAutomatedAddress('cliente@gmail.com')).toBe(false);
  });
  it('assunto e References para o threading', () => {
    expect(replySubject('Reclamação')).toBe('Re: Reclamação');
    expect(replySubject('RE: Pedido 12')).toBe('RE: Pedido 12');
    expect(replySubject('')).toBe('Re: (sem assunto)');
    expect(buildReferences('<a@x> <b@x>', '<c@x>')).toBe('<a@x> <b@x> <c@x>');
    expect(buildReferences('<a@x>', '<a@x>')).toBe('<a@x>');
    expect(buildReferences(null, 'lixo')).toBe('');
  });
  it('não responde duas vezes: a conversa já tem resposta da conta depois da mensagem', () => {
    const msgs = [
      { id: 'm1', internalDate: 100, labelIds: ['INBOX'], from: 'Erik <erik@sesc.org.br>' },
      { id: 'm2', internalDate: 200, labelIds: ['SENT'], from: 'Splitt <splittpecas@gmail.com>' },
      { id: 'm3', internalDate: 300, labelIds: ['INBOX'], from: 'Erik <erik@sesc.org.br>' },
    ];
    expect(threadAnsweredAfter(msgs, 'm1', 'splittpecas@gmail.com')).toBe(true);
    expect(threadAnsweredAfter(msgs, 'm3', 'splittpecas@gmail.com')).toBe(false);
    // Sem rótulo SENT, reconhece pelo endereço da conta.
    expect(threadAnsweredAfter([msgs[0], { ...msgs[1], labelIds: [] }], 'm1', 'splittpecas@gmail.com')).toBe(true);
    expect(isOwnMessage(msgs[1], 'splittpecas@gmail.com')).toBe(true);
    expect(isOwnMessage(msgs[0], 'splittpecas@gmail.com')).toBe(false);
    expect(replyClaimKey('abc')).toBe('reply:abc');
  });
  it('rótulos: limpa nomes e bloqueia rótulos de sistema (lixeira/spam/entrada)', () => {
    expect(cleanLabelNames(['RECLAMAÇÃO', 'RESOLVIDOS', 'TRASH', 'Lixeira', 'spam', 'INBOX', 'RESOLVIDOS', ' Pedido '])).toEqual(['RECLAMAÇÃO', 'RESOLVIDOS', 'Pedido']);
    expect(cleanLabelNames('NAO RESOLVIDOS, ESPERANDO UM AGENTE ATENDER')).toEqual(['NAO RESOLVIDOS', 'ESPERANDO UM AGENTE ATENDER']);
  });
});

describe('resumo diário', () => {
  const at = (iso: string) => Date.parse(iso);
  it('sai uma vez por dia a partir do horário local', () => {
    expect(digestDue('18:00', null, at('2026-12-27T20:59:00Z'), TZ)).toBe(false); // 17:59 em SP
    expect(digestDue('18:00', null, at('2026-12-27T21:00:00Z'), TZ)).toBe(true); // 18:00 em SP
    expect(digestDue('18:00', '2026-12-27', at('2026-12-27T23:00:00Z'), TZ)).toBe(false);
    expect(digestDue('18:00', '2026-12-26', at('2026-12-28T02:30:00Z'), TZ)).toBe(true); // 23:30 do dia 27 em SP
    expect(digestDue(undefined, null, at('2026-12-27T23:00:00Z'), TZ)).toBe(false);
    expect(localDate(at('2026-12-28T02:30:00Z'), TZ)).toBe('2026-12-27');
  });
});

describe('cartão e erros', () => {
  it('linhas do cartão em português', () => {
    expect(mailSummaryLines({ gmail_accounts: ['splittpecas@gmail.com'], mail_actions: ['reply', 'archive'], daily_digest: '18:00' }, 'pt-BR')).toEqual([
      'Conta(s) Gmail: splittpecas@gmail.com',
      'Pode, nessa(s) conta(s): responder ao remetente na mesma conversa, arquivar (tirar da Caixa de entrada)',
      'Resumo diário às 18:00',
    ]);
    expect(mailSummaryLines({}, 'pt-BR')).toEqual([]);
  });
  it('reconhece token vencido/revogado', () => {
    expect(isReconnectError('refresh_failed: invalid_grant')).toBe(true);
    expect(isReconnectError('refresh_failed: invalid_token')).toBe(true);
    expect(isReconnectError('refresh_failed: 503')).toBe(false);
  });
});
