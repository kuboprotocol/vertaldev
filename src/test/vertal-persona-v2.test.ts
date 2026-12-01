// Atitude Vertal v2 — regressões do teste ao vivo do Vertal Chat (30/11/2026).
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  PERSONA_V2_CHAT, VERTAL_PERSONA_V2_MARKER, VERTAL_PERSONA_V2_OWNER_IDS, guardPersonaV2Reply,
  loadPersonaV2Config, personaV2Allowed, stripEngineFields,
} from '../../supabase/functions/_shared/vertalPersonaV2';
import { AGENT_PROMPT_BUDGET, buildAgentSystemPrompt } from '../../supabase/functions/_shared/chatAgent';
import { VERTAL_PERSONA_MARKER, vertalPersonaBlock } from '../../supabase/functions/_shared/vertalPersona';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const OWNER = VERTAL_PERSONA_V2_OWNER_IDS[0];
const OTHER = '11111111-2222-3333-4444-555555555555';

const baseCtx = {
  secretNames: [] as string[],
  today: '2026-11-30',
  localNow: 'segunda-feira, 30/11/2026 13:00',
  timezone: 'America/Sao_Paulo',
  connections: [],
  memoryEnabled: true,
  memories: [],
};

describe('Persona v2 — flag', () => {
  it('fica desligada para todos sem valor explícito', () => {
    expect(personaV2Allowed(loadPersonaV2Config({}), OWNER)).toBe(false);
    expect(personaV2Allowed(loadPersonaV2Config({ VERTAL_GPU_CONFIG: '{}' }), OWNER)).toBe(false);
  });

  it('ligada no VERTAL_GPU_CONFIG sem USER_IDS vale só para a conta do Laércio', () => {
    const cfg = loadPersonaV2Config({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_PERSONA_V2_ENABLED: 'true' }) });
    expect(personaV2Allowed(cfg, OWNER)).toBe(true);
    expect(personaV2Allowed(cfg, OTHER)).toBe(false);
    expect(personaV2Allowed(cfg, null)).toBe(false);
  });

  it('"*" libera todos; lista explícita só os listados; secret próprio vence o JSON', () => {
    expect(personaV2Allowed(loadPersonaV2Config({ VERTAL_PERSONA_V2_ENABLED: 'on', VERTAL_PERSONA_V2_USER_IDS: '*' }), OTHER)).toBe(true);
    const list = loadPersonaV2Config({ VERTAL_PERSONA_V2_ENABLED: '1', VERTAL_PERSONA_V2_USER_IDS: OTHER });
    expect(personaV2Allowed(list, OTHER)).toBe(true);
    expect(personaV2Allowed(list, OWNER)).toBe(false);
    const off = loadPersonaV2Config({
      VERTAL_PERSONA_V2_ENABLED: 'off',
      VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_PERSONA_V2_ENABLED: 'true' }),
    });
    expect(personaV2Allowed(off, OWNER)).toBe(false);
  });

  it('JSON quebrado no VERTAL_GPU_CONFIG não liga nada nem quebra', () => {
    expect(personaV2Allowed(loadPersonaV2Config({ VERTAL_GPU_CONFIG: '{oops' }), OWNER)).toBe(false);
  });
});

describe('Persona v2 — prompt do Vertal Chat', () => {
  it('sem a flag o prompt é byte a byte o de antes', () => {
    expect(buildAgentSystemPrompt({ ...baseCtx, persona: true, personaV2: false })).toBe(buildAgentSystemPrompt({ ...baseCtx, persona: true }));
  });

  it('com a flag troca o bloco v1 pelo v2, mantém o resto e cabe no orçamento', () => {
    const v1 = buildAgentSystemPrompt({ ...baseCtx, persona: true });
    const v2 = buildAgentSystemPrompt({ ...baseCtx, persona: true, personaV2: true });
    expect(v2).toContain(VERTAL_PERSONA_V2_MARKER);
    expect(v2).not.toContain(`${VERTAL_PERSONA_MARKER} (vale`);
    expect(v2.length).toBeLessThanOrEqual(AGENT_PROMPT_BUDGET);
    expect(v2.replace(PERSONA_V2_CHAT, vertalPersonaBlock('chat'))).toBe(v1);
  });

  it('cobre os buracos do teste: sugerir opção provável, rascunho antes do envio, dinheiro, alternativa real', () => {
    expect(PERSONA_V2_CHAT).toMatch(/sugerindo a opção provável/);
    expect(PERSONA_V2_CHAT).toMatch(/rascunho COMPLETO/);
    expect(PERSONA_V2_CHAT).toMatch(/Nunca invente endereço/);
    expect(PERSONA_V2_CHAT).toMatch(/sinal verde/);
    expect(PERSONA_V2_CHAT).toMatch(/alternativa real mais próxima/);
    expect(PERSONA_V2_CHAT).toMatch(/nunca peça "tente novamente"/);
    expect(PERSONA_V2_CHAT).toMatch(/Cofre/);
    expect(PERSONA_V2_CHAT).not.toMatch(/DeepSeek|OpenRouter|Qwen|Claude|GPT|Gemini/);
  });
});

describe('Persona v2 — guarda da resposta (bugs do teste ao vivo)', () => {
  it('não abre com "Para te recomendar..., preciso de algumas informações" (caso restaurante)', () => {
    const r = guardPersonaV2Reply({
      reply: 'Para te recomendar um restaurante, preciso de algumas informações. Você tem preferência de culinária ou bairro?',
    });
    expect(r.reply).toBe('Você tem preferência de culinária ou bairro?');
    expect(r.fixes).toContain('need_info_preamble');
  });

  it('nunca mostra o nome do motor (caso estimativa "DeepSeek Reasoner")', () => {
    const r = guardPersonaV2Reply({ reply: 'Estimativa: 12 créditos com DeepSeek Reasoner. Uso o GPT-4o e o Claude.' });
    expect(r.reply).not.toMatch(/DeepSeek|GPT|Claude|Reasoner/);
    expect(r.fixes.some((f) => f.startsWith('engine:'))).toBe(true);
  });

  it('mantém o nome quando o próprio usuário citou o fornecedor', () => {
    const r = guardPersonaV2Reply({ reply: 'Dá para integrar a API do Gemini no seu app.', userTexts: ['quero usar o Gemini no meu app'] });
    expect(r.reply).toContain('Gemini');
  });

  it('tira abertura vazia e "tente novamente", sem apagar a resposta', () => {
    expect(guardPersonaV2Reply({ reply: 'Ótima pergunta! A capital é Camberra.' }).reply).toBe('A capital é Camberra.');
    expect(guardPersonaV2Reply({ reply: 'Claro! Fico feliz em ajudar. São 206 ossos.' }).reply).toBe('São 206 ossos.');
    expect(guardPersonaV2Reply({ reply: 'Deu erro na busca. Tente novamente mais tarde.' }).reply).toBe('Deu erro na busca.');
    expect(guardPersonaV2Reply({ reply: 'Tente novamente.' }).reply).toBe('Tente novamente.');
  });

  it('resposta já boa passa intacta', () => {
    const ok = 'A capital da Austrália é Camberra.';
    expect(guardPersonaV2Reply({ reply: ok })).toEqual({ reply: ok, fixes: [] });
  });

  it('payload do agent_chat sem provider/model só com a flag', () => {
    const p = { reply: 'oi', provider: 'x', model: 'y', creditsCharged: 0 };
    expect(stripEngineFields(p, false)).toBe(p);
    expect(stripEngineFields(p, true)).toEqual({ reply: 'oi', creditsCharged: 0 });
  });
});

describe('Persona v2 — ligação no creative-router', () => {
  const src = read('supabase/functions/creative-router/index.ts');
  it('lê a flag, passa personaV2 ao prompt, limpa a resposta e o payload', () => {
    expect(src).toMatch(/personaV2Allowed\(loadPersonaV2Config\(Deno\.env\.toObject\(\)\), user\.id\)/);
    expect(src).toMatch(/personaV2On \? \{ personaV2: true \}/);
    expect(src).toMatch(/guardPersonaV2Reply\(/);
    expect(src).toMatch(/stripEngineFields\(\{[\s\S]*\}, personaV2On\)\)/);
  });
});
