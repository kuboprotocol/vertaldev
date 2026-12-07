import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { safeFrom, sendViaResend } from '../../../../supabase/functions/_shared/vertalEmail/resend';
import {
  bearerIs,
  modeNeedsServiceRole,
  testAllowed,
  welcomeMode,
  WELCOME_TEST_TEMPLATE,
} from '../../../../supabase/functions/_shared/vertalWelcome/welcomeRequest';
import { welcomeConfig } from '../../../../supabase/functions/_shared/vertalWelcome/welcomeEmail';
import { runWelcomeV2, type WelcomeDeps } from '../../../../supabase/functions/_shared/vertalWelcome/welcomeFlow';

const ME = '5441b397-7be8-44fc-87e8-8057fdb79a0e';

describe('e-mail · Resend (sem Lovable)', () => {
  it('remetente só no domínio verificado (vertalrun.com); kubovibe.dev cai no padrão', () => {
    expect(safeFrom('Vertal', 'ola@vertalrun.com')).toBe('Vertal <ola@vertalrun.com>');
    expect(safeFrom('Vertal', 'noreply@kubovibe.dev')).toBe('Vertal <ola@vertalrun.com>');
    expect(safeFrom('Ver<tal>', null)).toBe('Vertal <ola@vertalrun.com>');
  });

  it('chama a API do Resend com idempotency-key e devolve o id', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ id: 'em_1' }) }));
    const r = await sendViaResend(
      'k',
      { from: 'Vertal <ola@vertalrun.com>', to: 'a@example.test', subject: 's', html: '<p>h</p>', text: 't', replyTo: 'contato@vertal.dev', idempotencyKey: 'x', tags: { kind: 'vertal_welcome' } },
      fetchImpl,
    );
    expect(r).toEqual({ sent: true, id: 'em_1' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers['idempotency-key']).toBe('x');
    expect(JSON.parse(init.body)).toMatchObject({ to: ['a@example.test'], reply_to: 'contato@vertal.dev' });
  });

  it('sem chave não envia; erro do provedor vira exceção (a função responde 502, não 500 sem explicação)', async () => {
    const never = vi.fn();
    expect(await sendViaResend('', { from: 'a', to: 'b', subject: 's', html: 'h', text: 't' }, never)).toEqual({ sent: false, reason: 'no_provider_key' });
    expect(never).not.toHaveBeenCalled();
    const bad = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ message: 'domain not verified' }) }));
    await expect(sendViaResend('k', { from: 'a', to: 'b', subject: 's', html: 'h', text: 't' }, bad)).rejects.toThrow('resend_403');
  });
});

describe('send-welcome-email · modos', () => {
  it('dry_run e test exigem service role; signup/session não', () => {
    expect(welcomeMode({ mode: 'dry_run' })).toBe('dry_run');
    expect(welcomeMode({ mode: 'test' })).toBe('test');
    expect(welcomeMode({ trigger: 'session' })).toBe('session');
    expect(welcomeMode({})).toBe('signup');
    expect(modeNeedsServiceRole('dry_run')).toBe(true);
    expect(modeNeedsServiceRole('test')).toBe(true);
    expect(modeNeedsServiceRole('signup')).toBe(false);
  });

  it('teste só para conta listada explicitamente (allowlist vazia = todos, NÃO vale para teste)', () => {
    expect(testAllowed([ME], ME)).toBe(true);
    expect(testAllowed([], ME)).toBe(false);
    expect(testAllowed(['99999999-2222-4333-8444-555555555555'], ME)).toBe(false);
  });

  it('bearerIs compara a service role sem aceitar vazio', () => {
    expect(bearerIs('Bearer abc', 'abc')).toBe(true);
    expect(bearerIs('Bearer abd', 'abc')).toBe(false);
    expect(bearerIs(null, 'abc')).toBe(false);
    expect(bearerIs('Bearer ', '')).toBe(false);
  });

  it('modo teste: conta antiga recebe 1 cópia, sem consultar "já enviado", log como vertal_welcome_test', async () => {
    const cfg = welcomeConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_WELCOME_EMAIL: { enabled: true, userIds: [ME] } }) })!;
    const sends: Parameters<WelcomeDeps['send']>[0][] = [];
    const logs: Parameters<WelcomeDeps['log']>[0][] = [];
    const alreadySent = vi.fn(async () => true);
    const deps: WelcomeDeps = {
      alreadySent,
      send: async (i) => {
        sends.push(i);
        return { sent: true, id: 'em_t' };
      },
      log: async (e) => {
        logs.push(e);
      },
      now: () => 1_765_000_000_000,
    };
    const out = await runWelcomeV2(
      cfg,
      { id: ME, email: 'kuboprotocol@gmail.com', createdAt: '2026-09-15T00:00:00Z', emailConfirmedAt: '2026-09-15T00:00:00Z', meta: null },
      deps,
      { test: { template: WELCOME_TEST_TEMPLATE } },
    );
    expect(out).toEqual({ status: 'sent' });
    expect(alreadySent).not.toHaveBeenCalled();
    expect(sends[0]).toMatchObject({ to: 'kuboprotocol@gmail.com', fromAddress: 'ola@vertalrun.com', label: 'vertal_welcome_test' });
    expect(sends[0].idempotencyKey).toBe(`vertal-welcome-test-${ME}-1765000000000`);
    expect(logs).toEqual([{ status: 'sent', recipient: 'kuboprotocol@gmail.com', template: 'vertal_welcome_test', messageId: 'em_t' }]);
  });

  it('regressão: a função não depende mais da Lovable nem do domínio kubovibe.dev (fora do ar)', () => {
    const src = readFileSync('supabase/functions/send-welcome-email/index.ts', 'utf8');
    expect(src).not.toMatch(/LOVABLE_API_KEY|@lovable\.dev\/email-js|kubovibe\.dev/);
    // sem v2 para a conta: responde "disabled" (antes: 500 em todo cadastro)
    expect(src).toContain("reason: 'disabled'");
  });

  it('regressão: links do GitHub e e-mails não apontam para kubovibe.dev', () => {
    for (const f of [
      'supabase/functions/github-signin-initiate/index.ts',
      'supabase/functions/github-signin-callback/index.ts',
      'supabase/functions/github-callback/index.ts',
      'supabase/functions/_shared/vertalWelcome/welcomeEmail.ts',
      'supabase/functions/_shared/transactional-email-templates/welcome.tsx',
      'supabase/functions/stripe-checkout/index.ts',
    ]) {
      expect(readFileSync(f, 'utf8'), f).not.toContain('kubovibe.dev');
    }
  });
});
