// @vitest-environment node
// Postagem automática no X (SOCIAL_READY): o Vertal Chat recebe o estado real (flag + conexão do X) e diz o que falta.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SOCIAL_READY_FLAGGED, SOCIAL_READY_LINE, socialReadyAllow } from '../../../scripts/vertal-code-ai/engine-guard.mjs';
import { NAV_LOGIN_CARD_CHAT_RULE, NAV_LOGIN_CARD_OWNER_IDS } from '../../../supabase/functions/_shared/navLoginCard';
import {
  SOCIAL_ALWAYS_RULES, socialReadiness, socialReadinessLine, socialReadyEnabled, xConnectionOf,
} from '../../../supabase/functions/_shared/socialPosts/readiness';

const OWNER = { id: NAV_LOGIN_CARD_OWNER_IDS[0], email: 'dono@example.com' };
const OTHER = { id: '11111111-2222-3333-4444-555555555555', email: 'cliente@example.com' };
const env = (o: Record<string, string>) => (k: string) => o[k];
const ON = env({ SOCIAL_POSTS_ENABLED: 'true', SOCIAL_POSTS_USER_IDS: OWNER.id });
const OFF = env({});
const X_OK = [{ app_key: 'twitter', status: 'connected', screen_name: '@Vertaldev' }];
const X_PENDING = [{ app_key: 'twitter', status: 'pending', screen_name: 'Twitter · x' }];

describe('postagem automática no X · estado real (SOCIAL_READY)', () => {
  it('lê a conexão do X do Vertal Fluxos (connected > pending > missing)', () => {
    expect(xConnectionOf(X_OK)).toEqual({ x: 'connected', account: '@Vertaldev' });
    expect(xConnectionOf(X_PENDING).x).toBe('pending');
    expect(xConnectionOf([{ app_key: 'facebook', status: 'connected' }]).x).toBe('missing');
    expect(xConnectionOf([...X_PENDING, ...X_OK]).x).toBe('connected');
  });

  it('pronta só com a flag ligada para a conta E o X conectado', () => {
    expect(socialReadiness(ON, OWNER, X_OK)).toMatchObject({ ready: true, owner: true, missing: [] });
    expect(socialReadiness(ON, OWNER, X_PENDING)).toMatchObject({ ready: false, missing: ['x_pending'] });
    expect(socialReadiness(OFF, OWNER, X_PENDING).missing).toEqual(['server_flag', 'x_pending']);
    expect(socialReadiness(ON, OTHER, []).missing).toEqual(['allowlist', 'x_missing']);
  });

  it('pronta → manda usar a série com aprovação única e proíbe lembrete / "não consigo"', () => {
    const line = socialReadinessLine(socialReadiness(ON, OWNER, X_OK), ON)!;
    expect(line).toMatch(/PRONTA/);
    expect(line).toContain('{"tool":"social","op":"schedule","networks":["x"]');
    expect(line).toMatch(/aprovação única/);
    expect(line).toMatch(/NÃO crie lembrete no Agendador/);
    expect(line).toMatch(/NÃO diga que não consegue/);
    expect(line).toMatch(/@Vertaldev/);
    expect(line).toContain(SOCIAL_ALWAYS_RULES);
  });

  it('faltando → lista o que falta, em ordem, sem "não consigo" genérico (caso real 24/12)', () => {
    const line = socialReadinessLine(socialReadiness(OFF, OWNER, X_PENDING), OFF)!;
    expect(line).toMatch(/AINDA NÃO PRONTA/);
    expect(line).toMatch(/1\) ligar a postagem automática no servidor.*SOCIAL_POSTS_ENABLED=true/);
    expect(line).toMatch(/2\) terminar de conectar o X em vertal\.dev\/connectors/);
    expect(line).toMatch(/3\) ter saldo na API do X/);
    expect(line).toMatch(/US\$ 0,015 .* US\$ 0,20/);
    expect(line).toMatch(/LEMBRETE no Agendador só se o usuário quiser/);
  });

  it('cliente comum não vê nome de segredo nem custo da API do dono', () => {
    const line = socialReadinessLine(socialReadiness(OFF, OTHER, []), OFF)!;
    expect(line).not.toMatch(/SOCIAL_POSTS_|console\.x\.com|US\$/);
    expect(line).toMatch(/ainda não foi liberada para esta conta/);
    expect(line).toMatch(/conectar o X em vertal\.dev\/connectors/);
  });

  it('sempre recusa engajamento falso e não promete série pelo navegador', () => {
    expect(SOCIAL_ALWAYS_RULES).toMatch(/Seguidores, curtidas/);
    expect(SOCIAL_ALWAYS_RULES).toMatch(/proíbem automatizar o site por script/);
    expect(SOCIAL_ALWAYS_RULES).toMatch(/Um post AGORA pelo navegador/);
  });

  it('kill switch VERTAL_SOCIAL_READY=off → null', () => {
    const offEnv = env({ VERTAL_SOCIAL_READY: 'off', SOCIAL_POSTS_ENABLED: 'true', SOCIAL_POSTS_USER_IDS: '*' });
    expect(socialReadyEnabled(offEnv)).toBe(false);
    expect(socialReadinessLine(socialReadiness(offEnv, OWNER, X_OK), offEnv)).toBeNull();
    expect(socialReadyEnabled(OFF)).toBe(true);
  });

  it('a regra do login no chat não manda mais dizer "não consigo"; aponta para o estado real', () => {
    expect(NAV_LOGIN_CARD_CHAT_RULE).not.toMatch(/não consigo publicar sozinho/);
    expect(NAV_LOGIN_CARD_CHAT_RULE).toMatch(/Postagem automática no X/);
    expect(NAV_LOGIN_CARD_CHAT_RULE).toMatch(/LEMBRETE/);
  });
});

describe('engine guard (só linhas novas marcadas SOCIAL_READY no creative-router)', () => {
  const root = path.resolve(__dirname, '../../..');
  it('lista fechada e as linhas marcadas no Vertal Chat', () => {
    expect(SOCIAL_READY_FLAGGED).toEqual(['supabase/functions/creative-router/index.ts']);
    const src = readFileSync(path.join(root, 'supabase/functions/creative-router/index.ts'), 'utf8');
    expect(src.split('\n').filter((l) => SOCIAL_READY_LINE.test(l)).length).toBe(3);
  });
  it('socialReadyAllow só tira linhas novas do recurso nesse arquivo', () => {
    const v = [
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const socialReadyLine = 1',
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const outra = 1',
      'supabase/functions/_shared/chatAgent.ts: linha nova fora do x: SOCIAL_READY',
      'supabase/functions/creative-router/index.ts: linha existente removida/alterada: SOCIAL_READY',
    ];
    expect(socialReadyAllow([...v])).toEqual([v[1], v[2], v[3]]);
  });
});
