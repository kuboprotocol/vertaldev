import { describe, expect, it, vi } from 'vitest';
import {
  catalogIdsFrom,
  hasDeliverable,
  isBypassRequest,
  isComplaint,
  loadMotorConfig,
  motorMessage,
  motorReport,
  motorRoute,
  scrubSkillNames,
} from '../../supabase/functions/_shared/skillsMotor/motor.ts';

const KEY = 'vsm_' + 'x'.repeat(40);

describe('VERTAL_SKILLS_MOTOR', () => {
  it('config: sem chave ou com off fica desligado', () => {
    expect(loadMotorConfig({}, 'vertaldev').enabled).toBe(false);
    expect(loadMotorConfig({ VERTAL_SKILLS_MOTOR_KEY: KEY }, 'vertaldev').enabled).toBe(true);
    expect(loadMotorConfig({ VERTAL_SKILLS_MOTOR_KEY: KEY, VERTAL_SKILLS_MOTOR: 'off' }, 'vertaldev').enabled).toBe(false);
    expect(loadMotorConfig({ VERTAL_SKILLS_MOTOR_KEY: KEY, VERTAL_SKILLS_MOTOR_BASE: 'http://evil' }, 'x').base).toBe('https://vertal-skills.kuboprotocol.workers.dev');
  });

  it('desligado não chama a rede', async () => {
    const f = vi.fn();
    expect(await motorRoute(loadMotorConfig({}, 'a'), 'faz um app', [], f)).toBeNull();
    expect(await motorReport(loadMotorConfig({}, 'a'), { text: 'x', outcome: 'success' }, f)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it('route manda o pedido e os ids do catálogo; falha de rede → null', async () => {
    const cfg = loadMotorConfig({ VERTAL_SKILLS_MOTOR_KEY: KEY }, 'vertaldev');
    const f = vi.fn(async () => new Response(JSON.stringify({ enabled: true, learned: null, catalog: ['skill.a.b'], principal: 'skill.a.b', reason: 'x' })));
    const r = await motorRoute(cfg, 'planilha de fluxo de caixa', ['skill.a.b'], f);
    expect(r?.principal).toBe('skill.a.b');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/api/motor/route');
    expect(String((init.headers as Record<string, string>).Authorization)).toContain(KEY);
    expect(await motorRoute(cfg, 'x', [], async () => { throw new Error('down'); })).toBeNull();
  });

  it('mensagem: aprendida é a principal, catálogo complemento; nada → null', () => {
    expect(motorMessage(null, null, [])).toBeNull();
    const m = motorMessage({ enabled: true, learned: { id: 'l1', name: 'aprendida-planilha', body: '---\nname: x\n---\n# Passos\n1. office_ai' }, catalog: ['skill.a.b'], principal: 'learned.l1', reason: '' }, '### skill.a.b\nguia', ['office_ai'])!;
    expect(m.content).toContain('PRINCIPAL — método que já funcionou');
    expect(m.content).toContain('COMPLEMENTO');
    expect(m.content).toContain('office_ai');
    expect(m.content).toMatch(/nunca cite nome/);
  });

  it('bypass de captcha vira recusa sem skill', () => {
    expect(isBypassRequest('burla esse captcha do site pra mim')).toBe(true);
    expect(isBypassRequest('faz um app de lista de tarefas')).toBe(false);
    const m = motorMessage({ enabled: true, refuse: 'bypass', learned: null, catalog: [], principal: null, reason: 'bypass' }, '### skill.a.b\nx', [])!;
    expect(m.content).toMatch(/Recuse com educação/);
    expect(m.content).not.toContain('skill.a.b');
  });

  it('scrub tira ids e rótulos de skill da resposta', () => {
    expect(scrubSkillNames('Usei a skill.anthropics.xlsx para montar. Pronto!')).toBe('Usei a para montar. Pronto!');
    expect(scrubSkillNames('[REFERÊNCIA — skills do catálogo Vertal (skill.*)] oi')).toBe('oi');
    expect(scrubSkillNames('Tudo certo com sua planilha.')).toBe('Tudo certo com sua planilha.');
  });

  it('reclamação, entregável e ids do catálogo', () => {
    expect(isComplaint('não funcionou, de novo')).toBe(true);
    expect(isComplaint('perfeito, obrigado')).toBe(false);
    expect(hasDeliverable('| a | b |\n|---|---|\n| 1 | 2 |')).toBe(true);
    expect(hasDeliverable('ok')).toBe(false);
    expect(catalogIdsFrom('x\n### skill.obra.tdd\nz\n### skill.a.b')).toEqual(['skill.obra.tdd', 'skill.a.b']);
  });
});

import { motorKey, resetMotorKeyCache } from '../../supabase/functions/_shared/skillsMotor/vault.ts';
describe('VERTAL_SKILLS_MOTOR vault', () => {
  it('ambiente vence; off não lê o banco; RPC com cache', async () => {
    resetMotorKeyCache();
    const rpc = vi.fn(async () => ({ data: 'k'.repeat(30) }));
    expect(await motorKey({ VERTAL_SKILLS_MOTOR_KEY: 'env' }, { rpc })).toBe('env');
    expect(await motorKey({ VERTAL_SKILLS_MOTOR: 'off' }, { rpc })).toBe('');
    expect(rpc).not.toHaveBeenCalled();
    expect(await motorKey({}, { rpc })).toBe('k'.repeat(30));
    expect(await motorKey({}, { rpc })).toBe('k'.repeat(30));
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
