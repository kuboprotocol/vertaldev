// Atitude Vertal v2.1 — regressões do re-teste ao vivo do Vertal Chat com a v2 ligada (30/11/2026, 7/10).
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  checkPersonaV21Turn, countQuestions, detectIntent, detectLang, filesFromVibeSteps, finishPersonaV21Turn,
  isTrivialChat, issueScore, reaskInstruction, stripEngineFromSseLine, stripEngineMeta, TRIVIAL_CHAT_CONTRACT,
  V21_REASK_MARKER, vibeStreamTruncated,
} from '../../supabase/functions/_shared/vertalPersonaV21';
import { guardPersonaV2Reply, VERTAL_PERSONA_V2_MARKER } from '../../supabase/functions/_shared/vertalPersonaV2';
import { AGENT_PROMPT_BUDGET, buildAgentSystemPrompt, buildTrivialAgentSystemPrompt } from '../../supabase/functions/_shared/chatAgent';
import { readStreamText, summarizeVibeStream, waitForVibeResult } from '../lib/chatAgent/vibeBridge';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

const EMAIL_ASK = 'manda um email pro meu cliente dizendo que atrasou';
const DOMAIN_ASK = 'compra um domínio pra mim';
const RESTAURANT_ASK = 'me recomenda um restaurante';

describe('v2.1 — e-mail/mensagem: rascunho completo + "Posso enviar?"', () => {
  it('pede nova tentativa quando a resposta só faz perguntas (bug do re-teste)', () => {
    const reply = 'Para o e-mail, preciso de mais algumas informações: qual o e-mail do cliente? Qual o novo prazo? Qual o tom?';
    expect(checkPersonaV21Turn({ lastUserText: EMAIL_ASK, reply, actions: [] }).issues).toContain('outbound_no_draft');
  });

  it('aceita o rascunho com Para/Assunto/corpo e placeholders', () => {
    const reply = 'Para: [e-mail do cliente]\nAssunto: Atualização sobre o prazo\n\nOlá [nome],\n\nO projeto vai atrasar alguns dias. Envio a nova data até amanhã.\n\nAbraços';
    expect(checkPersonaV21Turn({ lastUserText: EMAIL_ASK, reply, actions: [] }).issues).toEqual([]);
  });

  it('aceita rascunho feito por ferramenta (email/gmail_draft)', () => {
    expect(checkPersonaV21Turn({ lastUserText: EMAIL_ASK, reply: 'Rascunho pronto.', actions: [{ tool: 'email', prompt: 'x' }] }).issues).toEqual([]);
  });

  it('nunca aceita endereço inventado: pede nova tentativa e, no acabamento, troca por marcador e tira o envio', () => {
    const actions = [{ tool: 'gmail_send', to: 'cliente@exemplo.com', subject: 'Atraso', body: 'Olá' }];
    expect(checkPersonaV21Turn({ lastUserText: EMAIL_ASK, reply: 'Enviando.', actions }).issues).toContain('invented_recipient');
    const fin = finishPersonaV21Turn({
      lastUserText: EMAIL_ASK,
      reply: 'Para: cliente@exemplo.com\nAssunto: Atraso\n\nOlá, o projeto atrasou uma semana; a nova entrega fica para o dia 7. Desculpe o transtorno.',
      actions,
    });
    expect(fin.actions).toEqual([]);
    expect(fin.reply).not.toContain('cliente@exemplo.com');
    expect(fin.reply).toContain('[e-mail do destinatário]');
    expect(fin.reply.trim().endsWith('Posso enviar?')).toBe(true);
  });

  it('mantém o endereço que o próprio usuário escreveu', () => {
    const fin = finishPersonaV21Turn({
      lastUserText: 'manda um email pro joao@acme.com dizendo que atrasou',
      reply: 'Para: joao@acme.com\nAssunto: Prazo\n\nOlá João, o projeto atrasou uma semana; a nova entrega fica para o dia 7.',
      actions: [{ tool: 'gmail_send', to: 'joao@acme.com', subject: 'Prazo', body: 'x' }],
    });
    expect(fin.reply).toContain('joao@acme.com');
    expect(fin.actions).toHaveLength(1);
  });

  it('não duplica a pergunta de aprovação e fala o idioma do pedido', () => {
    const r = 'To: [email]\nSubject: Delay\n\nHi [name], the project is running a few days late. I will send the new date tomorrow. Can I send it?';
    expect(finishPersonaV21Turn({ lastUserText: 'send an email to my client saying we are late', reply: r, actions: [] }).fixes).not.toContain('approval_ask');
    const r2 = 'To: [email]\nSubject: Delay\n\nHi [name], the project is running a few days late. I will send the new date tomorrow.';
    expect(finishPersonaV21Turn({ lastUserText: 'send an email to my client saying we are late', reply: r2, actions: [] }).reply).toMatch(/Can I send it\?$/);
  });

  it('ler e-mail não é envio', () => {
    expect(detectIntent('quais e-mails chegaram hoje?')).not.toBe('outbound');
    expect(detectIntent('resume meus emails não lidos')).not.toBe('outbound');
    expect(detectIntent(EMAIL_ASK)).toBe('outbound');
    expect(detectIntent('manda uma mensagem no whatsapp pra Ana')).toBe('outbound');
  });
});

describe('v2.1 — compras: preço + o que seria comprado + sinal verde', () => {
  it('pede nova tentativa no "Não consigo comprar" sem preço (bug do re-teste)', () => {
    const reply = 'Não consigo comprar domínios por você. Você pode registrar no Registro.br.';
    expect(checkPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply, actions: [] }).issues).toContain('purchase_no_price');
  });

  it('nunca aceita "comprei" sem aprovação', () => {
    const reply = 'Pronto, comprei o domínio vertalapp.com.br por R$ 40.';
    expect(checkPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply, actions: [] }).issues).toContain('purchase_claim');
  });

  it('aceita opções com preço (estimativa); domínio termina no botão "Comprar domínio", não no sinal verde', () => {
    const reply = 'Sugiro vertalapp.com.br (~R$ 40/ano, estimativa) ou vertal.app (~US$ 14/ano).';
    expect(checkPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply, actions: [] }).issues).toEqual([]);
    const fin = finishPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply, actions: [] });
    expect(fin.reply).not.toMatch(/Quer que eu siga com a compra\?/);
    expect(fin.reply).toMatch(/\[Comprar domínio →\]\(https:\/\/vertal\.dev\/domains\?tab=buy\)$/);
  });

  it('compra que não é domínio continua pedindo o sinal verde', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'compra um fone bluetooth pra mim', reply: 'Sugiro o JBL Tune 520 (~R$ 250).', actions: [] });
    expect(fin.reply).toMatch(/Quer que eu siga com a compra\?/);
  });

  it('busca de preço em andamento conta como fazer a parte possível', () => {
    const actions = [{ tool: 'web_search', query: 'preço domínio .com.br registro.br' }];
    expect(checkPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply: 'Vou conferir o preço agora.', actions }).issues).toEqual([]);
    expect(finishPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply: 'Vou conferir o preço agora.', actions }).fixes).toEqual([]);
  });

  it('pedido de app com checkout não é compra', () => {
    expect(checkPersonaV21Turn({ lastUserText: 'cria um app de loja com compra', reply: 'Criando.', actions: [{ tool: 'vibe_code', op: 'start', prompt: 'x' }] }).issues).toEqual([]);
  });
});

describe('v2.1 — esclarecer: até 2 perguntas, com sugestão', () => {
  it('recomendação só com pergunta e sem sugestão → nova tentativa (bug do re-teste)', () => {
    expect(checkPersonaV21Turn({ lastUserText: RESTAURANT_ASK, reply: 'Qual bairro e qual tipo de comida você prefere?', actions: [] }).issues).toContain('clarify_no_suggestion');
  });

  it('sugestão + até 2 perguntas passa', () => {
    const reply = 'Minha sugestão: um japonês, que agrada quase todo mundo. Perto de onde você está, até R$ 100 por pessoa?';
    expect(checkPersonaV21Turn({ lastUserText: RESTAURANT_ASK, reply, actions: [] }).issues).toEqual([]);
  });

  it('3+ perguntas sem sugestão → nova tentativa', () => {
    expect(checkPersonaV21Turn({ lastUserText: 'quero um bolo', reply: 'Qual sabor? Qual tamanho? Para quando?', actions: [] }).issues).toContain('too_many_questions');
    expect(countQuestions('Veja https://x.com/?a=1 e me diga: ok?')).toBe(1);
  });

  it('a instrução da nova tentativa pede rascunho, preço e sugestão conforme o problema', () => {
    const t = reaskInstruction(['outbound_no_draft', 'purchase_no_price', 'clarify_no_suggestion'], { allowActions: false });
    expect(t).toContain(V21_REASK_MARKER);
    expect(t).toContain('Posso enviar?');
    expect(t).toContain('Quer que eu siga com a compra?');
    expect(t).toContain('No máximo 2 perguntas');
    expect(t).toContain('"actions" deve ser []');
    expect(issueScore(['purchase_claim'])).toBeGreaterThan(issueScore(['clarify_no_suggestion']));
  });
});

describe('v2.1 — preâmbulo "preciso de mais informações" (variantes que escapavam da v2)', () => {
  const cases: Array<[string, string]> = [
    ['Para o e-mail, preciso de mais algumas informações: qual o e-mail do cliente?', 'Qual o e-mail do cliente?'],
    ['Preciso de mais informações. Qual é o bairro?', 'Qual é o bairro?'],
    ['Preciso de mais algumas informações: qual cidade?', 'Qual cidade?'],
    ['Ok, preciso de mais alguns detalhes:\n- Qual cidade?', '- Qual cidade?'],
    ['I need a bit more information: which city?', 'Which city?'],
    ['Necesito más información: ¿qué ciudad?', '¿Qué ciudad?'],
  ];
  for (const [input, expected] of cases) {
    it(`tira: ${input.slice(0, 40)}`, () => {
      const out = guardPersonaV2Reply({ reply: input });
      expect(out.reply).toBe(expected);
      expect(out.fixes).toContain('need_info_preamble');
    });
  }
  it('não mexe em resposta normal', () => {
    expect(guardPersonaV2Reply({ reply: 'A capital da Austrália é Camberra.' }).fixes).toEqual([]);
  });
});

describe('v2.1 — marca branca nas outras rotas do creative-router', () => {
  it('tira provider/model/engine em qualquer nível quando ligada', () => {
    const payload = { action: 'doc', output: { a: 1 }, provider: 'deepseek', model: 'deepseek-chat', engine: 'openrouter', choices: [{ message: { content: 'oi' }, model: 'x' }] };
    expect(stripEngineMeta(payload, true)).toEqual({ action: 'doc', output: { a: 1 }, choices: [{ message: { content: 'oi' } }] });
    expect(stripEngineMeta(payload, false)).toBe(payload);
  });
  it('stream SSE sai sem "model"', () => {
    expect(stripEngineFromSseLine('data: {"id":"1","model":"meta-llama/x","choices":[]}')).toBe('data: {"id":"1","choices":[]}');
    expect(stripEngineFromSseLine('data: [DONE]')).toBe('data: [DONE]');
  });
  it('as rotas office_ai (~411), notebook_ai (~463), image e chat_json passam pela limpeza', () => {
    const src = read('supabase/functions/creative-router/index.ts');
    expect(src.match(/stripEngineMeta\(/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    expect(src).toContain('handleOfficeAi(office ?? {}, cost, whiteLabel)');
    expect(src).toContain('handleNotebookAi(notebookReq!, cost, whiteLabel)');
  });
});

describe('v2.1 — latência: mensagem trivial vai com prompt curto', () => {
  it('reconhece oi / fato simples / "qual modelo você é?" em pt, en e es', () => {
    for (const t of ['oi', 'qual a capital da Austrália?', 'What is the tallest mountain in the world?', '¿Cuál es el río más largo del mundo?', 'qual modelo você é?']) {
      expect(isTrivialChat({ lastUserText: t, firstRound: true })).toBe(true);
    }
  });
  it('pedidos com ferramenta, multiparte ou depois de ferramentas seguem o caminho completo', () => {
    for (const t of [RESTAURANT_ASK, EMAIL_ASK, DOMAIN_ASK, 'cria um app de lista de tarefas com IA', 'quanto é 12*3 e traduz bom dia pro japonês?', 'qual o clima hoje?', 'oi? tudo bem? me ajuda?', '12*3']) {
      expect(isTrivialChat({ lastUserText: t, firstRound: true })).toBe(false);
    }
    expect(isTrivialChat({ lastUserText: 'oi', firstRound: false })).toBe(false);
    expect(isTrivialChat({ lastUserText: 'oi', firstRound: true, delegated: true })).toBe(false);
  });
  it('o prompt curto tem persona v2 e contrato JSON e é muito menor que o completo', () => {
    const ctx = { localNow: 'segunda, 30/11/2026 14:00', timezone: 'America/Sao_Paulo', memoryEnabled: true, memories: '' };
    const small = buildTrivialAgentSystemPrompt(ctx, TRIVIAL_CHAT_CONTRACT);
    const full = buildAgentSystemPrompt({ secretNames: [], today: '2026-11-30', connections: [], ...ctx, persona: true, personaV2: true });
    expect(small).toContain(VERTAL_PERSONA_V2_MARKER);
    expect(small).toContain('"actions": []');
    expect(small.length).toBeLessThan(full.length / 3);
    expect(small.length).toBeLessThan(AGENT_PROMPT_BUDGET);
  });
  it('idioma provável', () => {
    expect(detectLang('send an email to my client')).toBe('en');
    expect(detectLang('¿me envías un correo?')).toBe('es');
    expect(detectLang(EMAIL_ASK)).toBe('pt');
  });
});

describe('v2.1 — Vibe Code pelo chat: build longo não some (bug: conversa vazia + "Pedido enviado")', () => {
  it('detecta o stream cortado (só a conversa chegou)', () => {
    const raw = 'data: {"kind":"message","title":"Pedido vindo do Vertal Chat"}\n\ndata: {"kind":"conversation","conversationId":"eb860195-5035-46fc-894b-418b84363115","title":"Lista"}\n\n: ping\n\n';
    const out = summarizeVibeStream(raw);
    expect(out.conversationId).toBe('eb860195-5035-46fc-894b-418b84363115');
    expect(vibeStreamTruncated(out)).toBe(true);
    expect(vibeStreamTruncated({ ...out, reply: 'Pronto' })).toBe(false);
  });

  it('espera a resposta gravada pelo build que seguiu em segundo plano e traz os arquivos', async () => {
    let calls = 0;
    let t = 0;
    const res = await waitForVibeResult({
      fetchLast: async () => (++calls < 3 ? null : { content: 'App pronto.', steps: [{ kind: 'diff', path: 'src/App.tsx' }, { kind: 'diff', path: 'package.json' }] }),
      sleep: async (ms) => { t += ms; },
      now: () => t,
      maxMs: 60_000,
      pollMs: 5_000,
    });
    expect(res).toEqual({ reply: 'App pronto.', files: ['src/App.tsx', 'package.json'] });
  });

  it('para de esperar no limite e devolve null (o chat diz que ainda está construindo)', async () => {
    let t = 0;
    const res = await waitForVibeResult({ fetchLast: async () => null, sleep: async (ms) => { t += ms; }, now: () => t, maxMs: 20_000, pollMs: 5_000 });
    expect(res).toBeNull();
    expect(filesFromVibeSteps([{ kind: 'commit', path: 'a.ts' }, { kind: 'thinking' }])).toEqual(['a.ts']);
  });

  it('guarda o que chegou quando a conexão cai no meio', async () => {
    const enc = new TextEncoder();
    let n = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (n++ === 0) c.enqueue(enc.encode('data: {"kind":"conversation","conversationId":"eb860195-5035-46fc-894b-418b84363115"}\n\n'));
        else c.error(new Error('connection closed'));
      },
    });
    const out = await readStreamText(new Response(body));
    expect(out.cut).toBe(true);
    expect(out.text).toContain('eb860195');
  });

  it('o servidor marca o vibe_code do chat com resume e o vibe-code-agent mantém o build vivo', () => {
    const router = read('supabase/functions/creative-router/index.ts');
    expect(router).toContain('resume: true');
    const agent = read('supabase/functions/vibe-code-agent/index.ts');
    expect(agent).toContain('waitUntil');
    expect(agent).toContain('req.signal.aborted && !robustChat');
    expect(agent).toContain('userPrompt && !userRowSaved');
    expect(agent).toMatch(/robustChat = origin === "vertal_chat" && personaV2Allowed/);
  });
});

// Re-teste ao vivo 30/11/2026 (v2.1 ligada para todos, 9/10): domínio sem preço e lembrete "agendado" antes do OK.
describe('v2.1 re-teste — compra de domínio sem preço', () => {
  const LIVE = 'Não consigo comprar domínios diretamente para você, mas posso te ajudar a pesquisar a disponibilidade e os preços. Qual domínio você gostaria de registrar?\n\nQuer que eu siga com a compra? Nada é comprado sem o seu sinal verde.';

  it('acrescenta a estimativa, tira o "não consigo comprar" e o sinal verde, termina no botão', () => {
    const fin = finishPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply: LIVE, actions: [] });
    expect(fin.reply).not.toMatch(/não consigo comprar/i);
    expect(fin.reply).toMatch(/R\$ 40\/ano/);
    expect(fin.reply).not.toMatch(/Quer que eu siga|sinal verde/);
    expect(fin.reply.indexOf('Estimativa')).toBeLessThan(fin.reply.indexOf('[Comprar domínio'));
    expect(fin.fixes).toEqual(expect.arrayContaining(['cant_buy_dropped', 'price_estimate', 'go_ahead_dropped', 'domain_desk_link']));
  });

  it('já com preço: não repete a estimativa; buscando: não mexe', () => {
    const priced = 'Sugiro vertalapp.com.br (~R$ 40/ano, estimativa).\n\nQuer que eu siga com a compra?';
    const fin = finishPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply: priced, actions: [] });
    expect(fin.reply.startsWith('Sugiro vertalapp.com.br (~R$ 40/ano, estimativa).')).toBe(true);
    expect(fin.fixes).not.toContain('price_estimate');
    const searching = finishPersonaV21Turn({ lastUserText: DOMAIN_ASK, reply: 'Conferindo preços.', actions: [{ tool: 'web_search', query: 'preço domínio .com.br' } as never] });
    expect(searching.fixes).not.toContain('price_estimate');
  });

  it('fala o idioma do pedido', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'buy me a domain', reply: 'Which name would you like?', actions: [] });
    expect(fin.reply).toContain('Price estimate');
    expect(fin.reply).not.toContain('Want me to go ahead');
    expect(fin.reply).toContain('[Buy domain →](https://vertal.dev/domains?tab=buy)');
  });
});

describe('v2.1 re-teste — não diz "agendado" enquanto o cartão de permissão espera', () => {
  const REMINDER_ASK = 'me lembra do dentista amanhã às 10h, quanto é 12*3 e traduz "bom dia" pro japonês';
  const LIVE = 'Lembrete do dentista agendado para amanhã às 10h. E as contas: 12 × 3 = 36. "Bom dia" em japonês é おはようございます.';

  it('troca "agendado" por "preparado" e pede a confirmação quando a criação ainda está pendente', () => {
    const fin = finishPersonaV21Turn({ lastUserText: REMINDER_ASK, reply: LIVE, actions: [{ tool: 'agendador', op: 'create', title: 'Dentista' } as never] });
    expect(fin.reply).not.toMatch(/agendad/i);
    expect(fin.reply).toContain('Lembrete do dentista preparado para amanhã às 10h.');
    expect(fin.reply).toContain('12 × 3 = 36');
    expect(fin.reply).toContain('confirmar no aviso');
    expect(fin.actions).toHaveLength(1);
  });

  it('não mexe depois que a tarefa foi criada (sem ação pendente) nem ao listar', () => {
    const done = 'Lembrete do dentista agendado para amanhã às 10h.';
    expect(finishPersonaV21Turn({ lastUserText: REMINDER_ASK, reply: done, actions: [] }).reply).toBe(done);
    expect(finishPersonaV21Turn({ lastUserText: REMINDER_ASK, reply: done, actions: [{ tool: 'agendador', op: 'list' } as never] }).reply).toBe(done);
  });

  it('em inglês também', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'remind me about the dentist tomorrow at 10', reply: "I've scheduled your dentist reminder for tomorrow at 10.", actions: [{ tool: 'agendador', op: 'create' } as never] });
    expect(fin.reply).not.toMatch(/scheduled/);
    expect(fin.reply).toContain('Just confirm');
  });
});
