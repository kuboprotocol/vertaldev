// Gmail no ecossistema Vertal: allowlist, consulta e extração de código/link do e-mail de confirmação.
import { describe, expect, it } from 'vitest';
import {
  buildWaitQuery, cleanDomain, extractCode, extractLink, extractVerification, gmailEcosystemAllowed, loadGmailEcosystemConfig, waitSatisfied,
} from '../../supabase/functions/_shared/gmailEcosystem';
import { parseAgentAction, TOOL_COSTS, buildAgentSystemPrompt, AGENT_PROMPT_BUDGET } from '../../supabase/functions/_shared/chatAgent';
import { EMAIL_RULES } from '../../supabase/functions/_shared/emailRouting';
import { isParallelSafe } from '../../supabase/functions/_shared/chatOrchestrator';

describe('gmailEcosystem: config', () => {
  it('desligado por padrão (nada muda para ninguém)', () => {
    const cfg = loadGmailEcosystemConfig({});
    expect(cfg.enabled).toBe(false);
    expect(gmailEcosystemAllowed(cfg, 'kuboprotocol@gmail.com')).toBe(false);
  });
  it('ligado no VERTAL_GPU_CONFIG: só as contas do Laércio (+ kuboprotocol+*)', () => {
    const cfg = loadGmailEcosystemConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_GMAIL_ECOSYSTEM_ENABLED: 'true' }) });
    for (const e of ['kuboprotocol@gmail.com', 'BORGESSUMENT@gmail.com', 'brazilverde@gmail.com', 'kuboprotocol+picucho1@gmail.com']) expect(gmailEcosystemAllowed(cfg, e)).toBe(true);
    for (const e of ['alguem@gmail.com', 'kuboprotocol@outlook.com', null]) expect(gmailEcosystemAllowed(cfg, e)).toBe(false);
  });
  it('lista explícita e "*"; o segredo avulso vence', () => {
    const a = loadGmailEcosystemConfig({ VERTAL_GMAIL_ECOSYSTEM_ENABLED: 'true', VERTAL_GMAIL_ECOSYSTEM_EMAILS: 'x@y.com' });
    expect(gmailEcosystemAllowed(a, 'x@y.com')).toBe(true);
    expect(gmailEcosystemAllowed(a, 'kuboprotocol@gmail.com')).toBe(false);
    const b = loadGmailEcosystemConfig({ VERTAL_GMAIL_ECOSYSTEM_ENABLED: 'false', VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_GMAIL_ECOSYSTEM_ENABLED: 'true' }) });
    expect(b.enabled).toBe(false);
    const c = loadGmailEcosystemConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_GMAIL_ECOSYSTEM_ENABLED: true, VERTAL_GMAIL_ECOSYSTEM_EMAILS: '*' }) });
    expect(gmailEcosystemAllowed(c, 'qualquer@x.com')).toBe(true);
  });
});

describe('gmailEcosystem: consulta', () => {
  const now = Date.UTC(2026, 11, 21, 12, 0, 0);
  it('domínio, remetente e assunto', () => {
    expect(cleanDomain('https://www.GitHub.com/signup')).toBe('github.com');
    expect(cleanDomain('não é domínio')).toBe('');
    const q = buildWaitQuery({ domain: 'accounts.example.com.br', subject: 'Seu código' }, now);
    expect(q).toContain(`after:${Math.floor((now - 600_000) / 1000) - 60}`);
    expect(q).toContain('(from:example.com.br OR "example.com.br")');
    expect(q).toContain('subject:"Seu código"');
    expect(buildWaitQuery({ from: 'noreply@github.com', domain: 'github.com' }, now)).toContain('from:noreply@github.com');
    expect(buildWaitQuery({ from: 'a"b\n' }, now)).toContain('from:ab');
  });
});

describe('gmailEcosystem: extração', () => {
  it('código de 6 dígitos perto da palavra código', () => {
    expect(extractCode('Seu código de verificação', 'Olá!\nSeu código é 482913.\nVálido por 10 minutos. Pedido 2026.')).toBe('482913');
    expect(extractCode('Verify your email', 'Your verification code:\n\n731 044\n\nThanks')).toBe('731044');
    expect(extractCode('GitHub launch code', 'Here is your GitHub launch code: 12345678')).toBe('12345678');
  });
  it('código alfanumérico só perto da palavra código', () => {
    expect(extractCode('Confirmation', 'Your confirmation code is K7P2QX')).toBe('K7P2QX');
  });
  it('sem código → null (não chuta valores e anos soltos)', () => {
    expect(extractCode('Newsletter', 'Promoção de dezembro 2026, até 50% off em R$ 1.299')).toBeNull();
  });
  it('link de confirmação (pula descadastro e imagens)', () => {
    const html = '<a href="https://x.com/foo">X</a><a href="https://site.com/unsubscribe?u=1">Sair</a><a href="https://site.com/img/logo.png">logo</a><a href="https://site.com/account/confirm?token=abc&amp;u=9">Confirmar e-mail</a>';
    expect(extractLink('', html)).toBe('https://site.com/account/confirm?token=abc&u=9');
    expect(extractLink('Clique: https://app.io/verify-email/ZXCV1234567890', '')).toBe('https://app.io/verify-email/ZXCV1234567890');
    expect(extractLink('Veja https://blog.site.com/post', '')).toBeNull();
  });
  it('extractVerification usa o HTML quando não há texto; waitSatisfied por tipo', () => {
    const f = extractVerification({ subject: 'Ative sua conta', bodyHtml: '<p>Seu código: <b>903311</b></p><a href="https://s.com/activate?t=1">Ativar conta</a>' });
    expect(f).toEqual({ code: '903311', link: 'https://s.com/activate?t=1' });
    expect(waitSatisfied({ code: null, link: 'x' }, 'code')).toBe(false);
    expect(waitSatisfied({ code: null, link: 'x' }, 'link')).toBe(true);
    expect(waitSatisfied({ code: '1', link: null }, 'any')).toBe(true);
  });
});

describe('Vertal Chat: gmail_labels e gmail_wait_code', () => {
  it('parse', () => {
    expect(parseAgentAction({ tool: 'gmail_labels' })).toEqual({ tool: 'gmail_labels' });
    expect(parseAgentAction({ tool: 'gmail_wait_code', domain: 'github.com', kind: 'link', seconds: 99 }))
      .toEqual({ tool: 'gmail_wait_code', domain: 'github.com', kind: 'link', seconds: 45 });
    expect(parseAgentAction({ tool: 'gmail_wait_code' })).toEqual({ tool: 'gmail_wait_code', kind: 'any', seconds: 40 });
  });
  it('custos, paralelo e regras', () => {
    expect(TOOL_COSTS.gmail_labels).toMatch(/créditos/);
    expect(TOOL_COSTS.gmail_wait_code).toMatch(/créditos/);
    expect(isParallelSafe({ tool: 'gmail_labels' })).toBe(true);
    expect(isParallelSafe({ tool: 'gmail_wait_code', kind: 'any', seconds: 40 })).toBe(false);
    expect(EMAIL_RULES).toContain('"tool":"gmail_wait_code"');
    const p = buildAgentSystemPrompt({ secretNames: [], email: 'gmail' });
    expect(p.length).toBeLessThanOrEqual(AGENT_PROMPT_BUDGET);
    const n = buildAgentSystemPrompt({ secretNames: [], navigator: true });
    expect(n).toContain('gmail_wait_code');
    expect(n.length).toBeLessThanOrEqual(AGENT_PROMPT_BUDGET);
  });
});
