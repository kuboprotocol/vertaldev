// Incidente 27/12: a tarefa de login que o PRÓPRIO app gera ("código de verificação: request_user_code") era recusada
// pelo filtro anti-senha (looksLikeCredentials) e o agente repetia a chamada bloqueada e dizia que tinha aberto o login.
// Aqui: (1) as tarefas que o app gera passam no filtro, do jeito que chegam ao cliente, ao Worker e ao navd;
// (2) senha/código de verdade continuam bloqueados; (3) o chat não repete a tarefa bloqueada; (4) o resumo é honesto.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({
  startNavigator: vi.fn(async () => ({ ok: true })),
  runNavigatorTask: vi.fn(async () => ({ ok: false, message: 'não devia rodar', steps: 0 })),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('@/lib/navigator/store', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  startNavigator: nav.startNavigator,
  runNavigatorTask: nav.runNavigatorTask,
}));

import { browserLoginTask } from './runSocial';
import { findCredentialSpans, framedNavigatorTask, looksLikeCredentials, NAVIGATOR_MESSAGES, redactCredentials } from '../../../supabase/functions/_shared/navigatorCore';
import { NAV_LOGIN_CARD_TASK_RULE } from '../../../supabase/functions/_shared/navLoginCard';
import { isRetryableFailure } from '../../../supabase/functions/_shared/chatOrchestrator';
import { loginCardFramedTask, loginCardUserTask } from '../../../worker/navLoginCard';
import {
  CRED_BLOCK_MAX_PER_TURN, CRED_BLOCK_REPEAT_SUMMARY, NAV_CREDENTIALS_BLOCKED_SUMMARY,
  credBlockRepeatOutcome, credBlockedAgain, honestSocialLogin, newCredBlockGuard, recordCredBlock,
} from '@/lib/navigator/credentialBlockGuard';
import { runNavigator } from '@/lib/chatAgent/runAction';

const LOGIN_URLS: Record<string, string> = {
  x: 'https://x.com/i/flow/login',
  instagram: 'https://www.instagram.com/accounts/login/',
  facebook: 'https://www.facebook.com/login',
  linkedin: 'https://www.linkedin.com/login',
  threads: 'https://www.threads.net/login',
  bluesky: 'https://bsky.app',
  tiktok: 'https://www.tiktok.com/login',
  youtube: 'https://accounts.google.com',
};

/** O que o Worker manda ao navd: tarefa do usuário + moldura + regra do cartão de login. */
const asSentToNavd = (task: string, url: string) => loginCardFramedTask(framedNavigatorTask(loginCardUserTask(task, true), url), true);

describe('tarefas geradas pelo app passam no filtro anti-senha', () => {
  for (const [network, url] of Object.entries(LOGIN_URLS)) {
    it(`browserLoginTask(${network}) não parece credencial (cliente, Worker e navd)`, () => {
      const task = browserLoginTask(network, url);
      expect(task).toMatch(/request_login/);
      expect(task).toMatch(/request_user_code/);
      expect(looksLikeCredentials(task)).toBe(false);
      expect(redactCredentials(task)).toBe(task);
      expect(findCredentialSpans(asSentToNavd(task, url))).toEqual([]);
    });
  }

  it('a regra do cartão de login que o Worker acrescenta não parece credencial', () => {
    expect(looksLikeCredentials(NAV_LOGIN_CARD_TASK_RULE)).toBe(false);
    expect(NAV_LOGIN_CARD_TASK_RULE).toMatch(/request_user_code/);
  });

  it('nenhuma tarefa do app usa "palavra-chave + :" antes do nome da ferramenta', () => {
    for (const [network, url] of Object.entries(LOGIN_URLS)) {
      expect(browserLoginTask(network, url)).not.toMatch(/(senha|c[oó]digo[^.]*?|password|2fa|otp)\s*[:=]\s*request_/iu);
    }
    expect(NAV_LOGIN_CARD_TASK_RULE).not.toMatch(/(senha|c[oó]digo[^.;]*?|password|2fa|otp)\s*[:=]\s*request_/iu);
  });

  it('o texto antigo (27/12) era bloqueado: é por isso que mudou', () => {
    expect(looksLikeCredentials('Se a página pedir usuário e senha, chame request_login; código de verificação: request_user_code.')).toBe(true);
  });
});

describe('senha e código de verdade continuam bloqueados', () => {
  const leaks = [
    'senha: Abc123!',
    'entre no x com usuário vertaldev e senha: minhaSenha',
    'código de verificação: 482913',
    'código: 482913',
    'password=hunter2!',
    "a senha é 'Ab12 !x'",
    'PIN 1234',
    'OTP 123456',
    `${browserLoginTask('x', LOGIN_URLS.x)} A senha é Vertal@2026.`,
    `${browserLoginTask('x', LOGIN_URLS.x)} Código de verificação: 551203`,
  ];
  for (const text of leaks) {
    it(`bloqueia: ${text.slice(-40)}`, () => {
      expect(looksLikeCredentials(text)).toBe(true);
      expect(redactCredentials(text)).toMatch(/\[senha removida\]/);
    });
  }
  it('frases sem valor seguem livres', () => {
    expect(looksLikeCredentials('faça login com a senha do cofre X_PASSWORD')).toBe(false);
    expect(looksLikeCredentials('se pedir código de verificação, chame request_user_code')).toBe(false);
  });
});

describe('chat: tarefa bloqueada pelo filtro não entra em laço', () => {
  beforeEach(() => {
    nav.startNavigator.mockClear();
    nav.runNavigatorTask.mockClear();
  });

  it('runNavigator recusa antes de abrir o navegador e diz que nenhum cartão abriu', async () => {
    const out = await runNavigator({ tool: 'navigator', op: 'run', task: 'entre no x, senha: Abc123!', url: 'https://x.com' } as never, { newId: () => 'a1' });
    expect(out.credentialsBlocked).toBe(true);
    expect(out.result.ok).toBe(false);
    expect(out.result.summary).toBe(NAV_CREDENTIALS_BLOCKED_SUMMARY);
    expect(out.result.summary).toMatch(/NENHUM cartão de login abriu/);
    expect(out.error).toBe(NAVIGATOR_MESSAGES.credentials_in_task);
    expect(out.artifact).toBeUndefined();
    expect(nav.startNavigator).not.toHaveBeenCalled();
    expect(nav.runNavigatorTask).not.toHaveBeenCalled();
    // 1ª recusa: o agente ganha UMA rodada para reescrever.
    expect(isRetryableFailure(out.result)).toBe(true);
  });

  it('login da rede que falha não diz "Abrindo o navegador"', async () => {
    const social = 'Série criada e PAUSADA esperando o login no X (nada publicado). Abrindo o navegador no login: …';
    const navOut = await runNavigator({ tool: 'navigator', op: 'run', task: 'senha: Abc123!', url: LOGIN_URLS.x } as never, { newId: () => 'a2' });
    const out = honestSocialLogin(social, { ...navOut, result: { ...navOut.result, summary: `${social}\n${navOut.result.summary}` } });
    expect(out.result.ok).toBe(false);
    expect(out.result.tool).toBe('social');
    expect(out.result.summary).toMatch(/^O cartão de login NÃO abriu/);
    expect(out.result.summary).toMatch(/PAUSADA/);
    expect(out.result.summary).not.toMatch(/Abrindo o navegador/);
    expect(out.result.summary).toMatch(/NENHUM cartão de login abriu/);
    expect(out.credentialsBlocked).toBe(true);
    // Com sucesso, nada muda.
    const ok = { result: { tool: 'navigator', ok: true, summary: `${social}\nTarefa concluída` } };
    expect(honestSocialLogin(social, ok)).toBe(ok);
  });

  it('a mesma chamada bloqueada não roda de novo; depois de 2 recusas o chat para', () => {
    const g = newCredBlockGuard();
    const a = { tool: 'navigator', op: 'run', task: 'entre no X, senha: Abc123!' };
    const loginX = { tool: 'social', op: 'browser_login', args: { network: 'x' } };
    expect(credBlockedAgain(g, a)).toBe(false);
    recordCredBlock(g, a, { credentialsBlocked: true });
    expect(credBlockedAgain(g, { ...a, task: '  entre no x,   SENHA: Abc123! ' })).toBe(true);
    expect(credBlockedAgain(g, loginX)).toBe(false); // outra tarefa: 1 chance de reescrever
    recordCredBlock(g, loginX, { credentialsBlocked: true });
    expect(g.count).toBe(CRED_BLOCK_MAX_PER_TURN);
    expect(credBlockedAgain(g, loginX)).toBe(true);
    expect(credBlockedAgain(g, { tool: 'navigator', op: 'run', task: 'abra https://x.com/home' })).toBe(true);
    expect(credBlockedAgain(g, { tool: 'web_search', op: 'search' })).toBe(false);
    // Só a 1ª barrada devolve uma rodada ao agente (para dizer o erro de verdade); e não é "corrigível".
    const first = credBlockRepeatOutcome(g, 'navigator');
    const second = credBlockRepeatOutcome(g, 'navigator');
    expect(first.needsFollowUp).toBe(true);
    expect(second.needsFollowUp).toBeUndefined();
    expect(first.result.summary).toBe(CRED_BLOCK_REPEAT_SUMMARY);
    expect(isRetryableFailure(first.result)).toBe(false);
  });

  it('falha comum (sem filtro) não conta como bloqueio', () => {
    const g = newCredBlockGuard();
    const a = { tool: 'navigator', op: 'run', task: 'abra https://x.com/home' };
    recordCredBlock(g, a, {});
    expect(credBlockedAgain(g, a)).toBe(false);
  });
});
