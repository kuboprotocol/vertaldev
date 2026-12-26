// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) }, auth: { getSession: vi.fn() } } }));
import {
  VERTAL_AUTOCUT_DEFAULT_USER_IDS, autocutOutPath, autocutPathBelongsTo, filterVertalAutocut, parseVertalAutocutAction,
  vertalAutocutAllowed, vertalAutocutEnvFrom, vertalAutocutToolPrompt, wantsVertalAutocut,
} from '../../supabase/functions/_shared/vertalAutocut/autocutChat';
import { parseAgentAction, TOOL_COSTS } from '../../supabase/functions/_shared/chatAgent';
import { runVertalAutocutAction, vertalAutocutMessage } from '@/lib/vertalAutocut/chatAutocut';

const LAERCIO = VERTAL_AUTOCUT_DEFAULT_USER_IDS[0];
const OTHER = '00000000-0000-0000-0000-000000000001';

describe('VERTAL_AUTOCUT — edição profissional de vídeo falado nos agentes', () => {
  beforeEach(() => invoke.mockReset());

  it('liberado só para a conta do Laércio por padrão; =false desliga; lista e "*" valem; avulso > GPU_CONFIG > Vault', () => {
    expect(vertalAutocutAllowed({}, LAERCIO)).toBe(true);
    expect(vertalAutocutAllowed({}, OTHER)).toBe(false);
    expect(vertalAutocutAllowed({}, null)).toBe(false);
    expect(vertalAutocutAllowed({ VERTAL_AUTOCUT_ENABLED: 'false' }, LAERCIO)).toBe(false);
    expect(vertalAutocutAllowed({ VERTAL_AUTOCUT_USER_IDS: '*' }, OTHER)).toBe(true);
    expect(vertalAutocutAllowed({ VERTAL_AUTOCUT_USER_IDS: OTHER }, LAERCIO)).toBe(false);
    const vault = { enabled: 'false', url: 'https://v', token: 't' };
    expect(vertalAutocutAllowed(vertalAutocutEnvFrom({}, vault), LAERCIO)).toBe(false);
    const env = vertalAutocutEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_AUTOCUT_URL: 'https://cfg' }) }, vault);
    expect(env.VERTAL_AUTOCUT_URL).toBe('https://cfg');
    expect(env.VERTAL_AUTOCUT_TOKEN).toBe('t');
    expect(vertalAutocutEnvFrom({ VERTAL_AUTOCUT_URL: 'https://own' }, vault).VERTAL_AUTOCUT_URL).toBe('https://own');
  });

  it('reconhece pedidos de editar vídeo falado e ignora o resto', () => {
    expect(wantsVertalAutocut('edita esse vídeo pra mim, tira os silêncios')).toBe(true);
    expect(wantsVertalAutocut('corta e legenda o vídeo que mandei')).toBe(true);
    expect(wantsVertalAutocut('deixa profissional esse reels')).toBe(true);
    expect(wantsVertalAutocut('autocut')).toBe(true);
    expect(wantsVertalAutocut('faz um vídeo meu dançando')).toBe(false);
    expect(wantsVertalAutocut('qual a previsão do tempo')).toBe(false);
  });

  it('ação: campos limpos, padrões ligados, file_id só se for id', () => {
    const a = parseVertalAutocutAction({ file_id: '1234abcd-0000-4000-8000-000000000000', title: 'Dona Maria Pix', highlight: 'dona maria, pix', fillers: false });
    expect(a).toMatchObject({ tool: 'video_autocut', title: 'Dona Maria Pix', highlight: ['dona maria', 'pix'], fillers: false, captions: true });
    expect(parseVertalAutocutAction({ file_id: '../../etc' }).file_id).toBe('');
    expect(parseAgentAction({ tool: 'video_autocut' })).toMatchObject({ tool: 'video_autocut', fillers: true });
    expect(TOOL_COSTS.video_autocut).toMatch(/sem cobrança/);
    expect(vertalAutocutToolPrompt()).toContain('"tool":"video_autocut"');
  });

  it('conta fora da lista nunca recebe a ação', () => {
    const acts = [{ tool: 'video_autocut' }, { tool: 'weather' }];
    expect(filterVertalAutocut(acts, false)).toEqual([{ tool: 'weather' }]);
    expect(filterVertalAutocut(acts, true)).toHaveLength(2);
  });

  it('caminho do resultado sempre na pasta do dono', () => {
    const p = autocutOutPath(LAERCIO, 'abc-123/../x');
    expect(p.startsWith(`${LAERCIO}/out/`)).toBe(true);
    expect(autocutPathBelongsTo(p, LAERCIO)).toBe(true);
    expect(autocutPathBelongsTo(p, OTHER)).toBe(false);
    expect(autocutPathBelongsTo(`${LAERCIO}/../x.mp4`, LAERCIO)).toBe(false);
  });

  it('cliente: envia, acompanha e devolve o vídeo editado como artefato', async () => {
    invoke
      .mockResolvedValueOnce({ data: { id: 'fc-ABC123', out_path: `${LAERCIO}/out/x.mp4` }, error: null })
      .mockResolvedValueOnce({ data: { status: 'pending', stage: 'transcrevendo' }, error: null })
      .mockResolvedValueOnce({ data: { status: 'completed', video_url: 'https://s/v.mp4', source: 55, duration: 38, cuts: 21, title: 'Dona Maria Pix' }, error: null });
    const out = await runVertalAutocutAction(parseVertalAutocutAction({}), { userId: LAERCIO, newId: () => 'n1' }, { pollMs: 1 });
    expect(out.result.ok).toBe(true);
    expect(out.artifact).toMatchObject({ kind: 'video', videoUrl: 'https://s/v.mp4' });
    expect(out.result.summary).toContain('De 55 s para 38 s');
    expect(invoke.mock.calls[0][1].body.mode).toBe('agent_autocut');
  });

  it('cliente: sem vídeo → pede o vídeo; falha do motor → mensagem clara', async () => {
    invoke.mockResolvedValueOnce({ data: { error: 'no_video' }, error: null });
    const a = await runVertalAutocutAction(parseVertalAutocutAction({}), { userId: LAERCIO, newId: () => 'n' }, { pollMs: 1 });
    expect(a.result.ok).toBe(false);
    expect(a.error).toBe(vertalAutocutMessage('no_video'));
    invoke
      .mockResolvedValueOnce({ data: { id: 'fc-ABC123', out_path: `${LAERCIO}/out/x.mp4` }, error: null })
      .mockResolvedValueOnce({ data: { status: 'failed', error: 'no_speech' }, error: null });
    const b = await runVertalAutocutAction(parseVertalAutocutAction({}), { userId: LAERCIO, newId: () => 'n' }, { pollMs: 1 });
    expect(b.error).toBe(vertalAutocutMessage('no_speech'));
  });
});
