// @vitest-environment node
// Input Universal como ferramenta do agente da Vertal AI (UNIVERSAL_INPUT_AGENT): Vertal Chat + Vibe Code.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { CONNECTORS, interpret as clientInterpret } from '@/lib/universalInput';
import { interpret as sharedInterpret } from '../../supabase/functions/_shared/universalInput/interpret';
import {
  CAPABILITY_ROUTES,
  catalogSkillIdsFrom,
  notebookTitlesFrom,
  planIsTrivial,
  universalAgentMessage,
  universalAgentPlan,
  UNIVERSAL_AGENT_CLOSE,
  UNIVERSAL_AGENT_OPEN,
} from '../../supabase/functions/_shared/universalInput/agentTool';
import { SKILLS_DATA_OPEN } from '../../supabase/functions/_shared/notebookSkills/core';
import {
  loadUniversalAgentConfig,
  NOTEBOOK_SKILLS_BLOCK_OPEN,
  resetUniversalAdminCache,
  universalAgentAllowed,
  universalInputAgentMessage,
} from '../../supabase/functions/_shared/universalInput/server';
import { catalogIdsFrom, scrubSkillNames } from '../../supabase/functions/_shared/skillsMotor/motor';
// @ts-expect-error módulo .mjs sem tipos
import { UNIVERSAL_INPUT_AGENT_FLAGGED, UNIVERSAL_INPUT_AGENT_LINE, universalInputAgentAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

const fakeAdmin = (rows: Array<{ kind: string; key: string }>, fail = false) => ({
  from: () => ({
    select: () => ({
      eq: () => ({
        limit: async () => (fail ? { data: null, error: { message: 'relation does not exist' } } : { data: rows, error: null }),
      }),
    }),
  }),
});

describe('uma fonte só: a tela e o agente entendem o pedido igual', () => {
  it('o interpret do navegador é o mesmo do servidor', () => {
    expect(clientInterpret).toBe(sharedInterpret);
    const r = 'Crie uma campanha com 3 posts, uma música instrumental e um vídeo para minha padaria';
    expect(clientInterpret(r)).toEqual(sharedInterpret(r));
  });

  it('toda capacidade tem rota, e os conectores da rota existem no catálogo da tela com a mesma capacidade', () => {
    const caps = new Set(CONNECTORS.map((c) => c.capability));
    for (const cap of caps) expect(CAPABILITY_ROUTES[cap], cap).toBeDefined();
    for (const route of Object.values(CAPABILITY_ROUTES)) {
      expect(route.connectorIds.length, route.capability).toBeGreaterThan(0);
      for (const id of route.connectorIds) {
        const c = CONNECTORS.find((x) => x.id === id);
        expect(c, `${route.capability}:${id}`).toBeDefined();
        expect(c!.capability).toBe(route.capability);
      }
    }
  });

  it('conector da tela sem rota no agente não existe (todo conector entra no Input Universal do agente)', () => {
    const routed = new Set(Object.values(CAPABILITY_ROUTES).flatMap((r) => r.connectorIds));
    expect(CONNECTORS.filter((c) => !routed.has(c.id)).map((c) => c.id)).toEqual([]);
  });

  it('transcrição continua pendente no agente, como na tela', () => {
    expect(CONNECTORS.find((c) => c.id === 'voice_transcription')!.baseStatus).toBe('pending');
    expect(CAPABILITY_ROUTES.voice_transcription.chat).toBeNull();
  });
});

describe('Vertal Chat: o pedido vira passos com a ação exata', () => {
  it('campanha: conceito, artes ×3 no formato pedido, música instrumental', () => {
    const plan = universalAgentPlan('Crie uma campanha com 3 stories e uma música instrumental para minha padaria', { surface: 'chat' });
    const caps = plan.steps.map((s) => s.capability);
    expect(caps).toEqual(expect.arrayContaining(['marketing', 'design', 'music']));
    const design = plan.steps.find((s) => s.capability === 'design')!;
    expect(design.quantity).toBe(3);
    expect(design.how).toContain('"format":"story"');
    expect(plan.steps.find((s) => s.capability === 'music')!.how).toContain('"instrumental":true');
    const msg = universalAgentMessage(plan)!;
    expect(msg.role).toBe('user');
    expect(msg.content.startsWith(UNIVERSAL_AGENT_OPEN)).toBe(true);
    expect(msg.content.endsWith(UNIVERSAL_AGENT_CLOSE)).toBe(true);
    expect(msg.content).toContain('"tool":"design"');
    expect(msg.content).toContain('"tool":"music"');
    expect(msg.content).toContain('arte de divulgação ×3');
    expect(msg.content).toContain('não muda preços, cobrança, confirmações');
  });

  it('planilha, apresentação, ebook, download e planta usam as ferramentas do chat', () => {
    const m = (r: string) => universalAgentMessage(universalAgentPlan(r, { surface: 'chat' }))!.content;
    expect(m('faça uma planilha de vendas')).toContain('"tool":"spreadsheet"');
    expect(m('monte uma apresentação sobre IA')).toContain('"tool":"slides"');
    expect(m('escreva um ebook com 8 capítulos sobre jardinagem')).toContain('"chapters":8');
    expect(m('baixar video https://example.com/v/1')).toContain('"url":"https://example.com/v/1"');
    expect(m('desenhe a planta baixa de uma casa de 3 quartos')).toContain('"tool":"cad"');
  });

  it('conversa e texto simples não ganham mensagem (o chat fica igual)', () => {
    expect(universalAgentMessage(universalAgentPlan('oi, tudo bem?', { surface: 'chat' }))).toBeNull();
    expect(universalAgentMessage(universalAgentPlan('escreva um texto sobre gatos', { surface: 'chat' }))).toBeNull();
  });

  it('pergunta "o que você sabe fazer" mostra o catálogo do Input Universal', () => {
    const plan = universalAgentPlan('O que você sabe fazer?', { surface: 'chat' });
    expect(planIsTrivial(plan)).toBe(false);
    const c = universalAgentMessage(plan)!.content;
    expect(c).toContain('Catálogo do Input Universal');
    expect(c).toContain('transcrição de áudio (pendente)');
    expect(c).toContain('planilha (sim)');
  });

  it('capacidade pendente aparece como pendente e nunca vira ação', () => {
    const plan = universalAgentPlan('transcrever o áudio da reunião', { surface: 'chat' });
    const step = plan.steps.find((s) => s.capability === 'voice_transcription')!;
    expect(step.status).toBe('pending');
    expect(step.how).toBe('');
    expect(universalAgentMessage(plan)!.content).toContain('Ainda sem conector');
  });

  it('o que a equipe desligou em /admin/conectores fica de fora', () => {
    const admin = { disabledConnectors: new Set(['music_ai']), disabledAgents: new Set<string>() };
    const plan = universalAgentPlan('crie uma música e 2 posts para meu salão', { surface: 'chat', admin });
    expect(plan.steps.find((s) => s.capability === 'music')!.status).toBe('disabled');
    expect(plan.steps.find((s) => s.capability === 'design')!.status).toBe('ready');
    const c = universalAgentMessage(plan, { admin })!.content;
    expect(c).toContain('Desligado agora pela equipe Vertal');
    expect(c).not.toContain('"tool":"music"');
    const offAgent = { disabledConnectors: new Set<string>(), disabledAgents: new Set(['design']) };
    expect(universalAgentPlan('3 posts', { surface: 'chat', admin: offAgent }).steps[0].status).toBe('disabled');
  });
});

describe('Vibe Code: o que vira código e o que é do Vertal Chat', () => {
  it('só o próprio app: nada muda', () => {
    expect(universalAgentMessage(universalAgentPlan('crie um site para minha padaria', { surface: 'vibe' }))).toBeNull();
  });

  it('peças junto do app viram recurso do app', () => {
    const plan = universalAgentPlan('crie um app de despertador com música', { surface: 'vibe' });
    const music = plan.steps.find((s) => s.capability === 'music')!;
    expect(music.how).toBe('recurso dentro do app que está sendo construído');
    expect(music.outside).toBe(false);
  });

  it('pedido que não é código: diz que o Vertal Chat faz', () => {
    const plan = universalAgentPlan('faça uma música para o meu canal', { surface: 'vibe' });
    const music = plan.steps.find((s) => s.capability === 'music')!;
    expect(music.outside).toBe(true);
    expect(universalAgentMessage(plan)!.content).toContain('Vertal Chat faz isso');
  });
});

describe('skills sincronizadas com o Input Universal', () => {
  it('cada skill já escolhida vai para o passo em que ajuda; o resto vale para o pedido todo', () => {
    const plan = universalAgentPlan('faça uma planilha de vendas e uma campanha de marketing', {
      surface: 'chat',
      skills: { catalogIds: ['skill.anthropic.xlsx', 'skill.marketing.seo-audit', 'skill.misc.thinking'], notebookTitles: ['Planilha de vendas da loja'], learnedId: null },
    });
    const sheet = plan.steps.find((s) => s.capability === 'spreadsheet')!;
    expect(sheet.skills).toEqual(expect.arrayContaining(['skill.anthropic.xlsx', 'caderno "Planilha de vendas da loja"']));
    expect(plan.steps.find((s) => s.capability === 'marketing')!.skills).toContain('skill.marketing.seo-audit');
    expect(plan.generalSkills).toEqual(['skill.misc.thinking']);
    const c = universalAgentMessage(plan)!.content;
    expect(c).toContain('guia: skill.anthropic.xlsx');
    expect(c).toContain('Nunca cite skill');
  });

  it('lê os ids do catálogo no mesmo formato que o motor e os títulos do Notebook', () => {
    const catalog = '[REFERÊNCIA]\n### skill.anthropic.pptx\nx\n### skill.a.b\ny';
    expect(catalogSkillIdsFrom(catalog)).toEqual(catalogIdsFrom(catalog));
    expect(notebookTitlesFrom('[DADOS — skills do Vertal Notebook]\n### Roteiro de vídeo (guia)\nresumo\n### Outra\n')).toEqual(['Roteiro de vídeo', 'Outra']);
  });

  it('id de skill que escapar para a resposta some com o filtro do motor', () => {
    expect(scrubSkillNames('Pronto, usei skill.anthropic.xlsx para montar.')).not.toContain('skill.anthropic');
  });
});

describe('servidor: flag, allowlist e ajustes da admin', () => {
  beforeEach(() => resetUniversalAdminCache());

  it('ligado por padrão para todos; off desliga; lista limita', () => {
    expect(universalAgentAllowed(loadUniversalAgentConfig({}), 'u1')).toBe(true);
    expect(universalAgentAllowed(loadUniversalAgentConfig({ VERTAL_UNIVERSAL_INPUT_AGENT: 'off' }), 'u1')).toBe(false);
    expect(universalAgentAllowed(loadUniversalAgentConfig({ VERTAL_UNIVERSAL_INPUT_AGENT_USER_IDS: 'u2,u3' }), 'u1')).toBe(false);
    expect(universalAgentAllowed(loadUniversalAgentConfig({ VERTAL_UNIVERSAL_INPUT_AGENT_USER_IDS: 'u2, u1' }), 'u1')).toBe(true);
    expect(universalAgentAllowed(loadUniversalAgentConfig({ VERTAL_UNIVERSAL_INPUT_AGENT_USER_IDS: '*' }), 'u9')).toBe(true);
  });

  it('lê os conectores desligados da tabela e monta a mensagem', async () => {
    const msg = await universalInputAgentMessage(fakeAdmin([{ kind: 'connector', key: 'office_sheets' }]), {}, 'u1', 'faça uma planilha e uma apresentação', { surface: 'chat' });
    expect(msg!.content).toContain('Desligado agora pela equipe Vertal');
    expect(msg!.content).toContain('"tool":"slides"');
    expect(msg!.content).not.toContain('"tool":"spreadsheet"');
  });

  it('sem tabela, sem admin ou com flag desligada: nunca quebra', async () => {
    expect(await universalInputAgentMessage(fakeAdmin([], true), {}, 'u1', 'faça uma planilha', { surface: 'chat' })).not.toBeNull();
    expect(await universalInputAgentMessage(null, {}, 'u1', 'faça uma planilha', { surface: 'vibe' })).not.toBeNull();
    expect(await universalInputAgentMessage(fakeAdmin([]), { VERTAL_UNIVERSAL_INPUT_AGENT: 'false' }, 'u1', 'faça uma planilha', { surface: 'chat' })).toBeNull();
    expect(await universalInputAgentMessage(fakeAdmin([]), {}, 'u1', '   ', { surface: 'chat' })).toBeNull();
  });

  it('acha as skills do Vertal Notebook na janela do modelo pelo mesmo cabeçalho', async () => {
    expect(NOTEBOOK_SKILLS_BLOCK_OPEN).toBe(SKILLS_DATA_OPEN);
    const window = [{ role: 'user', content: `${SKILLS_DATA_OPEN}\n### Planilha de custos (planilha)\nresumo\n[FIM DAS SKILLS]` }, { role: 'assistant', content: 'oi' }];
    const msg = await universalInputAgentMessage(fakeAdmin([]), {}, 'u1', 'faça uma planilha de custos', { surface: 'chat', window });
    expect(msg!.content).toContain('guia: caderno "Planilha de custos"');
  });

  it('passa as skills das outras peças para os passos', async () => {
    const msg = await universalInputAgentMessage(fakeAdmin([]), {}, 'u1', 'monte uma apresentação de vendas', {
      surface: 'chat', catalogContent: '### skill.anthropic.pptx\nguia', learnedId: 'learned.vertal.deck-vendas',
    });
    expect(msg!.content).toContain('guia: learned.vertal.deck-vendas, skill.anthropic.pptx');
  });
});

describe('engine guard (só linhas novas marcadas UNIVERSAL_INPUT_AGENT no motor)', () => {
  const root = path.resolve(__dirname, '../..');
  it('lista fechada e as linhas marcadas no Chat e no Vibe Code', () => {
    expect(UNIVERSAL_INPUT_AGENT_FLAGGED).toEqual(['supabase/functions/creative-router/index.ts', 'supabase/functions/vibe-code-agent/index.ts']);
    const count = (f: string) => readFileSync(path.join(root, f), 'utf8').split('\n').filter((l) => UNIVERSAL_INPUT_AGENT_LINE.test(l)).length;
    expect(count('supabase/functions/creative-router/index.ts')).toBe(3);
    expect(count('supabase/functions/vibe-code-agent/index.ts')).toBe(3);
  });
  it('universalInputAgentAllow só tira linhas novas do recurso nesses arquivos', () => {
    const v = [
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const universalInputAgentMsg = 1',
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const outra = 1',
      'supabase/functions/_shared/chatAgent.ts: linha nova fora do x: UNIVERSAL_INPUT_AGENT',
      'supabase/functions/vibe-code-agent/index.ts: linha existente removida/alterada: UNIVERSAL_INPUT_AGENT',
    ];
    expect(universalInputAgentAllow([...v])).toEqual([v[1], v[2], v[3]]);
  });
});
