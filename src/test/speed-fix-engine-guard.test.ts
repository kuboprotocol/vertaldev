// SPEED_FIX (07/12/2026, "Deixe o agente mais rápido"): regressões + engine guard.
// 1) Vibe Code: no loop antigo o tier "flash" caía em deepseek-reasoner (18 000 tokens pensando, 60–70 s por volta,
//    cortado e repetido no "pro") → build direto ~5 min. Com VERTAL_VIBE_FAST_FLASH_CHAT (desligado por padrão) o flash
//    usa primeiro deepseek-chat.
// 2) Vertal Chat: diagnóstico opcional da saída vazia (onDiag), só linhas novas marcadas no motor.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadVibeFastConfig, preferChatOnFlash, vibeFastFlashChatOn, VIBE_FAST_OWNER_IDS } from '../../supabase/functions/_shared/vibeFastBuild';
// @ts-expect-error módulo .mjs sem tipos
import { SPEED_FIX_FLAGGED, SPEED_FIX_LINE, speedFixAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

const ROOT = resolve(__dirname, '../..');
const OWNER = VIBE_FAST_OWNER_IDS[0];
const OTHER = '11111111-2222-3333-4444-555555555555';
const ds = (model: string) => ({ name: model, url: 'https://api.deepseek.com/chat/completions', key: 'k', model });

describe('Vibe Code · flash sem raciocínio', () => {
  it('desligado por padrão (nada muda)', () => {
    const cfg = loadVibeFastConfig({ VERTAL_VIBE_FAST_ENABLED: 'true' });
    expect(cfg.flashChat).toBe(false);
    expect(vibeFastFlashChatOn(cfg, OWNER)).toBe(false);
  });
  it('ligado no VERTAL_GPU_CONFIG: só para quem tem o Vibe Code rápido', () => {
    const cfg = loadVibeFastConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FAST_ENABLED: 'true', VERTAL_VIBE_FAST_FLASH_CHAT: 'true' }) });
    expect(vibeFastFlashChatOn(cfg, OWNER)).toBe(true);
    expect(vibeFastFlashChatOn(cfg, OTHER)).toBe(false);
    const off = loadVibeFastConfig({ VERTAL_VIBE_FAST_FLASH_CHAT: 'true' });
    expect(vibeFastFlashChatOn(off, OWNER)).toBe(false);
  });
  it('reasoner vai para o fim; deepseek-chat na frente', () => {
    const r = preferChatOnFlash({ routedProviders: [ds('deepseek-reasoner'), ds('deepseek-chat')], chosen: 'x' });
    expect(r.routedProviders!.map((p) => p.model)).toEqual(['deepseek-chat', 'deepseek-reasoner']);
    expect(r.chosen).toBe('x');
  });
  it('só reasoner: cria deepseek-chat com a mesma chave', () => {
    const r = preferChatOnFlash({ routedProviders: [ds('deepseek-reasoner')] });
    expect(r.routedProviders!.map((p) => p.model)).toEqual(['deepseek-chat', 'deepseek-reasoner']);
    expect(r.routedProviders![0].key).toBe('k');
  });
  it('sem reasoner: igual', () => {
    const route = { routedProviders: [ds('deepseek-chat')] };
    expect(preferChatOnFlash(route)).toBe(route);
    expect(preferChatOnFlash({})).toEqual({});
  });
});

describe('engine guard · SPEED_FIX', () => {
  it('lista fechada e marcador', () => {
    expect(SPEED_FIX_FLAGGED).toEqual(['supabase/functions/creative-router/index.ts', 'supabase/functions/_shared/aiGateway.ts', 'supabase/functions/vibe-code-agent/index.ts']);
    expect(SPEED_FIX_LINE.test('/* SPEED_FIX */ x')).toBe(true);
  });
  it('só remove violação de linha nova marcada; alteração continua falhando', () => {
    const v = [
      'supabase/functions/creative-router/index.ts: linha nova fora do X: /* SPEED_FIX */ onDiag',
      'supabase/functions/creative-router/index.ts: linha nova fora do X: outra coisa',
      'supabase/functions/creative-router/index.ts: linha existente removida/alterada: x',
    ];
    expect(speedFixAllow([...v], null)).toEqual(v.slice(1));
  });
  it('linhas no motor têm o marcador', () => {
    for (const f of SPEED_FIX_FLAGGED) {
      const src = readFileSync(resolve(ROOT, f), 'utf8');
      const lines = src.split('\n').filter((l) => /onDiag|vibeFastFlashChatOn|agentEmptyDiag/.test(l));
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect(l).toMatch(/SPEED_FIX/);
    }
  });
});
