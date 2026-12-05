// Atitude Vertal v3 — um teste por bug do teste ao vivo de 05/12/2026 + flag/allowlist + "desligada = igual".
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  deniedTools, denialAck, finishPersonaV3Turn, guardVibeFileClaims, isDenialResult, loadPersonaV3Config,
  PERSONA_V3_CHAT, personaV3Allowed, personaV3ScrubVibeStep, rewritePendingClaimsV3, scrubEngineText,
  VERTAL_PERSONA_V3_MARKER, vibeProgressLabel, withPersonaV3, personaV3LangHint,
} from '../../supabase/functions/_shared/vertalPersonaV3';
import {
  callWithOneRetry, createVibeProgressParser, deniedAgain, PERSONA_V3_AGENT_ERROR, personaV3ClientAllowed,
} from '../lib/chatAgent/personaV3Client';
import { vibeConversationScope } from '../lib/vibeConversationScope';
import { readStreamText } from '../lib/chatAgent/vibeBridge';

const ME = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const OTHER = '00000000-0000-4000-8000-000000000001';
const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

const DENTIST = 'me lembra do dentista amanhã às 10h';
const CREATE = { tool: 'agendador', op: 'create', kind: 'reminder', title: 'Dentista', when: 'amanhã às 10h' };
const DENIED = { tool: 'agendador', ok: false, summary: 'O usuário não confirmou a criação da tarefa.' };

describe('v3 — flag e allowlist (servidor)', () => {
  it('sem flag: desligada para todos', () => {
    expect(personaV3Allowed(loadPersonaV3Config({}), ME)).toBe(false);
  });
  it('flag ligada sem lista: só a conta do Laércio', () => {
    const cfg = loadPersonaV3Config({ VERTAL_PERSONA_V3_ENABLED: 'true' });
    expect(personaV3Allowed(cfg, ME)).toBe(true);
    expect(personaV3Allowed(cfg, OTHER)).toBe(false);
  });
  it('lê de dentro do VERTAL_GPU_CONFIG e o secret próprio vence', () => {
    const gpu = JSON.stringify({ VERTAL_PERSONA_V3_ENABLED: 'true', VERTAL_PERSONA_V3_USER_IDS: '*' });
    expect(personaV3Allowed(loadPersonaV3Config({ VERTAL_GPU_CONFIG: gpu }), OTHER)).toBe(true);
    expect(personaV3Allowed(loadPersonaV3Config({ VERTAL_GPU_CONFIG: gpu, VERTAL_PERSONA_V3_ENABLED: 'false' }), ME)).toBe(false);
  });
});

describe('v3 — flag e allowlist (cliente)', () => {
  it('desligada sem VITE_VERTAL_PERSONA_V3', () => {
    expect(personaV3ClientAllowed(ME, {})).toBe(false);
  });
  it('ligada: lista vazia = só ele; "*" = todos', () => {
    expect(personaV3ClientAllowed(ME, { VITE_VERTAL_PERSONA_V3: 'true' })).toBe(true);
    expect(personaV3ClientAllowed(OTHER, { VITE_VERTAL_PERSONA_V3: 'true' })).toBe(false);
    expect(personaV3ClientAllowed(OTHER, { VITE_VERTAL_PERSONA_V3: 'true', VITE_VERTAL_PERSONA_V3_USER_IDS: '*' })).toBe(true);
  });
  it('.env.production liga só para a conta dele (sem "*")', () => {
    const envProd = read('.env.production');
    expect(envProd).toMatch(/^VITE_VERTAL_PERSONA_V3=true$/m);
    expect(envProd).not.toMatch(/^VITE_VERTAL_PERSONA_V3_USER_IDS=\*/m);
  });
});

describe('v3 — Agendador: "Não permitir" encerra o pedido (bug do teste ao vivo)', () => {
  it('reconhece a recusa do cartão', () => {
    expect(isDenialResult(DENIED)).toBe(true);
    expect(isDenialResult({ tool: 'gmail_send', ok: false, summary: 'O usuário não autorizou o envio.' })).toBe(true);
    expect(isDenialResult({ tool: 'agendador', ok: false, summary: 'Não consegui criar a tarefa: horário inválido' })).toBe(false);
    expect(deniedTools([DENIED, { tool: 'web_search', ok: true, summary: 'ok' }])).toEqual(new Set(['agendador']));
  });

  it('o modelo repete a criação depois da recusa: a ação sai e a resposta diz que nada foi feito', () => {
    const out = finishPersonaV3Turn({
      lastUserText: DENTIST,
      reply: 'O lembrete não foi preparado: a confirmação no cartão não foi concluída. Reenviei — aprova no cartão que aparece aí.\n\nÉ só confirmar no aviso que eu crio.',
      actions: [CREATE],
      toolResults: [DENIED],
    });
    expect(out.actions).toEqual([]);
    expect(out.reply).toBe('Tudo bem, não criei nada. Se quiser outro dia ou horário, é só me dizer.');
    expect(out.fixes).toEqual(expect.arrayContaining(['denied_action_dropped', 'denial_ack']));
  });

  it('recusa em inglês e espanhol responde no idioma', () => {
    expect(denialAck(new Set(['agendador']), 'en')).toMatch(/didn't create anything/);
    expect(denialAck(new Set(['gmail_send']), 'es')).toMatch(/no envié nada/);
  });

  it('consultar a lista depois de recusar ainda vale', () => {
    const out = finishPersonaV3Turn({ lastUserText: DENTIST, reply: 'Suas tarefas:', actions: [{ tool: 'agendador', op: 'list' }], toolResults: [DENIED] });
    expect(out.actions).toHaveLength(1);
  });

  it('cliente: a mesma ferramenta recusada não abre o cartão de novo no mesmo pedido', () => {
    const denied = new Set(['agendador']);
    expect(deniedAgain(CREATE, denied)).toBe(true);
    expect(deniedAgain({ tool: 'agendador', op: 'list' }, denied)).toBe(false);
    expect(deniedAgain({ tool: 'gmail_send' }, denied)).toBe(false);
  });
});

describe('v3 — nada de "Anotado/Agendado" antes do OK', () => {
  it('"Anotado:" com o cartão pendente vira "Preparei:"', () => {
    const out = finishPersonaV3Turn({
      lastUserText: DENTIST,
      reply: 'Anotado: lembrete do dentista amanhã (domingo, 6/12) às 10h. Confirma no cartão que aparece aí.',
      actions: [CREATE],
    });
    expect(out.reply.startsWith('Preparei: lembrete do dentista')).toBe(true);
    expect(out.actions).toHaveLength(1);
    expect(out.fixes).toContain('pending_claim');
  });
  it('"já está agendado" vira condicional', () => {
    expect(rewritePendingClaimsV3('O lembrete já está agendado para amanhã.', 'pt')).toBe('O lembrete fica pronto assim que você confirmar para amanhã.');
    expect(rewritePendingClaimsV3('Done: reminder for tomorrow.', 'en')).toBe('Prepared: reminder for tomorrow.');
  });
  it('sem ação pendente nada muda', () => {
    const out = finishPersonaV3Turn({ lastUserText: 'oi', reply: 'Pronto: aqui está.', actions: [] });
    expect(out.reply).toBe('Pronto: aqui está.');
    expect(out.fixes).toEqual([]);
  });
});

describe('v3 — trabalho longo diz o que está fazendo', () => {
  it('vibe_code sem texto ganha a linha de status no idioma', () => {
    const out = finishPersonaV3Turn({ lastUserText: 'cria um app de tarefas com IA', reply: '', actions: [{ tool: 'vibe_code', op: 'start', prompt: 'x' }] });
    expect(out.reply).toMatch(/^Vou montar isso no Vibe Code agora/);
  });
  it('progresso do stream: rótulos curtos, sem motor, contando arquivos', () => {
    const labels: string[] = [];
    const feed = createVibeProgressParser((l) => labels.push(l));
    const sse = [
      { kind: 'estimate', title: 'Modelo escolhido: DeepSeek Reasoner · 1 crédito(s)' },
      { kind: 'edit_file', status: 'running', title: 'Editando src/App.tsx', path: 'src/App.tsx' },
      { kind: 'diff', status: 'success', path: 'src/App.tsx' },
      { kind: 'review', status: 'success', title: 'Auto-revisão: código aprovado' },
    ].map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + ': ping\n\n';
    feed(sse.slice(0, 40));
    feed(sse.slice(40));
    expect(labels).toEqual([
      'Vibe Code: escrevendo src/App.tsx',
      'Vibe Code: src/App.tsx pronto · 1 arquivo(s) pronto(s)',
      'Vibe Code: revisando o código · 1 arquivo(s) pronto(s)',
    ]);
    expect(labels.join(' ')).not.toMatch(/deepseek/i);
  });
  it('vibeProgressLabel ignora passos sem valor para o usuário', () => {
    expect(vibeProgressLabel({ kind: 'credits', title: '-1 créditos' }, { files: new Set() })).toBeNull();
  });
  it('readStreamText entrega os pedaços (aditivo: sem onChunk é igual)', async () => {
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: {"kind":"edit_file","path":"a.ts"}\n\n'));
        c.close();
      },
    });
    const seen: string[] = [];
    const out = await readStreamText(new Response(body), (p) => seen.push(p));
    expect(out.cut).toBe(false);
    expect(seen.join('')).toBe(out.text);
  });
});

describe('v3 — marca branca nos passos do Vibe Code (qualquer modo)', () => {
  it('estimativa com motor vira só o custo', () => {
    expect(personaV3ScrubVibeStep({ kind: 'estimate', title: 'Modelo escolhido: DeepSeek Reasoner · 2 crédito(s)', detail: 'Escolhi DeepSeek Reasoner porque…', estimatedCost: 2 }))
      .toEqual({ kind: 'estimate', title: 'Estimativa: 2 crédito(s)', estimatedCost: 2 });
  });
  it('troca de motor não cita fornecedor', () => {
    const s = personaV3ScrubVibeStep({ kind: 'estimate', title: 'Troquei de modelo: Qwen Coder não respondeu, segui com deepseek-chat', detail: 'a · b' });
    expect(JSON.stringify(s)).not.toMatch(/qwen|deepseek/i);
  });
  it('Vibe Reviewer sem nome de terceiro', () => {
    expect(scrubEngineText('Vibe Reviewer (PR-Agent) · modelo flash')).not.toMatch(/pr-agent/i);
  });
  it('passo sem motor fica igual', () => {
    expect(personaV3ScrubVibeStep({ kind: 'plan', title: 'Analisando o pedido' })).toEqual({ kind: 'plan', title: 'Analisando o pedido' });
  });
});

describe('v3 — resumo do Vibe Code só cita arquivos gravados', () => {
  it('tira arquivo que não saiu e mantém o que saiu', () => {
    const reply = 'Criei src/App.tsx e src/components/Lista.tsx com o botão.\n\nPreparei 1 arquivo(s) para você revisar: src/App.tsx.';
    const out = guardVibeFileClaims(reply, ['src/App.tsx']);
    expect(out.unwritten).toEqual(['src/components/Lista.tsx']);
    expect(out.reply).not.toMatch(/Lista\.tsx/);
    expect(out.reply).toMatch(/src\/App\.tsx/);
  });
  it('linha só sobre arquivo não gravado sai inteira', () => {
    const out = guardVibeFileClaims('Adicionei src/lib/api.ts para falar com o servidor.\nO resto ficou igual.', ['index.html']);
    expect(out.reply).toBe('O resto ficou igual.');
  });
  it('nenhum arquivo gravado e o resumo diz que fez: frase honesta no começo', () => {
    const out = guardVibeFileClaims('Implementei o botão de limpar lista.', []);
    expect(out.reply.startsWith('Nenhum arquivo foi alterado nesta rodada.')).toBe(true);
  });
  it('resumo correto fica byte a byte igual (caso do teste ao vivo)', () => {
    const reply = 'Corrigido: .field agora preserva o outline de foco.\n\nPreparei 1 arquivo(s) para você revisar: index.html. Toque numa caixinha de código para abrir o arquivo.';
    expect(guardVibeFileClaims(reply, ['index.html']).reply).toBe(reply);
  });
  it('nome sem pasta vale quando o caminho completo foi gravado', () => {
    expect(guardVibeFileClaims('Atualizei App.tsx.', ['src/App.tsx']).unwritten).toEqual([]);
  });
});

describe('v3 — erro passageiro: 1 nova tentativa sozinha, sem "tente novamente"', () => {
  const noSleep = async () => undefined;
  it('segunda tentativa resolve', async () => {
    let n = 0;
    const out = await callWithOneRetry(async () => {
      n++;
      if (n === 1) throw new Error('Não foi possível responder agora. Tente de novo.');
      return 'ok';
    }, { isStop: () => false, sleep: noSleep });
    expect(out).toBe('ok');
    expect(n).toBe(2);
  });
  it('falhou duas vezes: mensagem sem pedir para tentar de novo', async () => {
    await expect(callWithOneRetry(async () => { throw new Error('x'); }, { isStop: () => false, sleep: noSleep })).rejects.toThrow(PERSONA_V3_AGENT_ERROR);
    expect(PERSONA_V3_AGENT_ERROR).not.toMatch(/tente (de novo|novamente)/i);
  });
  it('créditos/sessão e "Parar" não são repetidos', async () => {
    let n = 0;
    await expect(callWithOneRetry(async () => { n++; throw new Error('Seus créditos acabaram.'); }, { isStop: () => false, sleep: noSleep })).rejects.toThrow(/créditos/);
    expect(n).toBe(1);
  });
});

describe('v3 — conversa do Vertal Chat aparece no CONVERSAS do Vibe Code', () => {
  const P = '6c8b09cb-1f5f-46c3-929b-1c3a4532cf22';
  it('com a v3: inclui as conversas de origem vertal_chat de qualquer projeto', () => {
    expect(vibeConversationScope(P, { includeChatHandoffs: true })).toBe(`project_id.eq.${P},project_id.is.null,agent_state->handoff->>origin.eq.vertal_chat`);
  });
  it('sem a v3: filtro igual ao de antes', () => {
    expect(vibeConversationScope(P)).toBe(`project_id.eq.${P},project_id.is.null`);
    expect(vibeConversationScope(null, { includeChatHandoffs: true })).toBeNull();
  });
});

describe('v3 — prompt', () => {
  it('bloco curto, idempotente, só com a flag', () => {
    expect(withPersonaV3('BASE', false)).toBe('BASE');
    const once = withPersonaV3('BASE', true);
    expect(once).toContain(VERTAL_PERSONA_V3_MARKER);
    expect(withPersonaV3(once, true)).toBe(once);
    expect(PERSONA_V3_CHAT.length).toBeLessThan(2200);
  });
  it('sem nome de motor nem de assistente de terceiros no bloco', () => {
    expect(PERSONA_V3_CHAT).not.toMatch(/deepseek|openai|claude|gemini|qwen|hark|chatgpt/i);
  });
  it('servidor só liga a v3 por cima da v2 e atrás da flag', () => {
    const cr = read('supabase/functions/creative-router/index.ts');
    expect(cr).toMatch(/const personaV3On = personaV2On && personaV3Allowed\(/);
    const va = read('supabase/functions/vibe-code-agent/index.ts');
    expect(va).toMatch(/if \(personaV3User\) personaV3ScrubVibeStep\(full\)/);
  });
});

describe('v3.1 — ajustes do re-teste ao vivo (05/12 ~15:30)', () => {
  it('pergunta em inglês ganha a linha de idioma no prompt (foi respondida em português)', () => {
    expect(personaV3LangHint("what's the capital of Australia?")).toMatch(/INGLÊS/);
    expect(personaV3LangHint('qual a capital da Austrália?')).toBe('');
    expect(withPersonaV3('BASE', true, "what's the capital of Australia?")).toMatch(/INGLÊS/);
    expect(withPersonaV3('BASE', false, "what's the capital of Australia?")).toBe('BASE');
  });
  it('compra de domínio sem preço na resposta final: entra a estimativa antes de "Quem compra é você"', () => {
    const reply = 'Quer que eu verifique se vertalteste.com.br está disponível agora?\n\nQuem compra é você, na página de domínios da Vertal: lá você confere se vertalteste.com.br está livre, vê o preço exato e paga. Eu não compro nada sozinho.\n\n[Comprar domínio →](https://vertal.dev/domains?tab=buy&domain=vertalteste.com.br)';
    const out = finishPersonaV3Turn({ lastUserText: 'compra o domínio vertalteste.com.br', reply, actions: [] });
    expect(out.reply).toMatch(/Preço estimado: \.com\.br ~R\$ 40\/ano/);
    expect(out.reply.indexOf('Preço estimado')).toBeLessThan(out.reply.indexOf('Quem compra é você'));
    expect(out.reply).toMatch(/Comprar domínio →/);
  });
  it('com preço já na resposta, nada entra; com busca pendente, espera a próxima rodada', () => {
    const priced = 'O .com.br custa R$ 40/ano.\n\nQuem compra é você.';
    expect(finishPersonaV3Turn({ lastUserText: 'compra o domínio vertalteste.com.br', reply: priced, actions: [] }).reply).toBe(priced);
    const searching = 'Não consigo finalizar a compra de um domínio. Vou checar o preço.';
    expect(finishPersonaV3Turn({ lastUserText: 'compra o domínio vertalteste.com.br', reply: searching, actions: [{ tool: 'web_search', query: 'x' }] }).reply).toBe(searching);
  });
  it('tira "Não consigo finalizar a compra…" (o botão leva à compra)', () => {
    const out = finishPersonaV3Turn({ lastUserText: 'compra o domínio vertalteste.com.br', reply: 'Não consigo finalizar a compra de um domínio — não tenho acesso a registrador. O .com.br custa R$ 40/ano.', actions: [] });
    expect(out.reply).not.toMatch(/Não consigo finalizar/);
    expect(out.reply).toMatch(/R\$ 40/);
  });
  it('rótulo do plano não mostra o texto do plano do modelo', () => {
    expect(vibeProgressLabel({ kind: 'plan', title: 'Vou montar um app de tarefas em pt-BR com criar/editar…' }, { files: new Set() })).toBe('Vibe Code: planejando');
  });
  it('prompt pede a opção sugerida junto da pergunta', () => {
    expect(PERSONA_V3_CHAT).toMatch(/Sugiro amanhã às 9h/);
  });
});
