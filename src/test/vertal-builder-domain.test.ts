// VERTAL FLOW AI (/builder) — pedido do Laércio, 30/11/2026 21:57 ("Sim, corrija").
// Bug: no /builder, "compra um domínio pra mim" / "quero comprar vertalteste.com.br" gerava um app FALSO de registro
// de domínio. Agora o builder responde como o Vertal Chat (PR #379): sem app, estimativa, "quem compra é você" e o
// botão "Comprar domínio →". Pedido de CRIAR um app de busca de domínios continua gerando o app.
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  builderDomainDeskEnabled, builderDomainReply, builderDomainSse, builderDomainTurn, isBuilderDomainPurchase,
} from '../../supabase/functions/_shared/vertalBuilderDomain';
import { THIRD_PARTY_REGISTRAR_RE, dropCantBuyClause, finishDomainPurchase } from '../../supabase/functions/_shared/vertalDomainDesk';
import { finishPersonaV21Turn, isDomainPurchase } from '../../supabase/functions/_shared/vertalPersonaV21';
import { splitProseAndCode } from '../lib/builderTurn';
import { isDomainBuyLink } from '../lib/domainBuyLink';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const ENV = {}; // sem config → página padrão https://vertal.dev/domains

describe('/builder: compra de domínio não vira app (bug 30/11)', () => {
  it('"compra um domínio pra mim" → resposta curta, sem código, com estimativa e botão', () => {
    const reply = builderDomainTurn(ENV, 'compra um domínio pra mim');
    expect(reply).not.toBeNull();
    expect(splitProseAndCode(reply!).code).toBe(''); // nada de app/preview
    expect(reply).not.toMatch(/</);
    expect(reply).toMatch(/\.com\.br ~R\$ 40\/ano/);
    expect(reply).toMatch(/\.com ~US\$ 12\/ano/);
    expect(reply).toMatch(/Quem compra é você, na página de domínios da Vertal/);
    expect(reply).toMatch(/\[Comprar domínio →\]\(https:\/\/vertal\.dev\/domains\?tab=buy\)$/);
    expect(reply).not.toMatch(THIRD_PARTY_REGISTRAR_RE);
    expect(reply).not.toMatch(/\b(comprei|registrei|compra (realizada|conclu[ií]da))\b/i);
  });

  it('"quero comprar vertalteste.com.br" → nome preenchido no link e preço do .com.br', () => {
    const reply = builderDomainTurn(ENV, 'quero comprar vertalteste.com.br')!;
    expect(reply).toContain('**vertalteste.com.br**');
    expect(reply).toContain('(https://vertal.dev/domains?tab=buy&domain=vertalteste.com.br)');
    expect(reply).toMatch(/~R\$ 40\/ano \(\.com\.br\)/);
  });

  it('responde no idioma do usuário (en/es)', () => {
    expect(builderDomainTurn(ENV, 'buy a domain for me')).toMatch(/You buy it yourself[\s\S]*\[Buy domain →\]/);
    expect(builderDomainTurn(ENV, 'quiero comprar un dominio')).toMatch(/La compra la haces tú[\s\S]*\[Comprar dominio →\]/);
  });

  it('"cria um app de busca de domínios" continua gerando o app (não intercepta)', () => {
    for (const t of [
      'cria um app de busca de domínios',
      'crie um site para comprar domínios',
      'faz um app pra comprar domínio .com.br',
      'build a domain registrar app where users buy domains',
      'cria uma landing page para vertalteste.com.br',
    ]) {
      expect(isBuilderDomainPurchase(t), t).toBe(false);
      expect(builderDomainTurn(ENV, t), t).toBeNull();
    }
  });

  it('VERTAL_DOMAIN_DESK_URL=off → modo em breve, sem botão; outra URL https troca a página', () => {
    const soon = builderDomainTurn({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_DOMAIN_DESK_URL: 'off' }) }, 'compra um domínio pra mim')!;
    expect(soon).toMatch(/chega em breve/);
    expect(soon).not.toMatch(/\]\(https?:/);
    const other = builderDomainTurn({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_DOMAIN_DESK_URL: 'https://vertal.app/dominios' }) }, 'quero comprar vertalteste.com.br')!;
    expect(other).toContain('(https://vertal.app/dominios?tab=buy&domain=vertalteste.com.br)');
  });

  it('VERTAL_BUILDER_DOMAIN_DESK=off desliga (volta ao fluxo antigo)', () => {
    expect(builderDomainDeskEnabled({})).toBe(true);
    expect(builderDomainDeskEnabled({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_BUILDER_DOMAIN_DESK: false }) })).toBe(false);
    expect(builderDomainTurn({ VERTAL_BUILDER_DOMAIN_DESK: 'off' }, 'compra um domínio pra mim')).toBeNull();
  });

  it('anexo no fim da mensagem não confunde o detector', () => {
    expect(isBuilderDomainPurchase('compra um domínio pra mim\n\nAttached files:\n[image: logo.png](https://x.y/logo.png)')).toBe(true);
  });

  it('pedido comum de app não é interceptado', () => {
    for (const t of ['cria uma landing page para minha padaria', 'faça um jogo da cobrinha', 'adiciona um botão de comprar no meu app']) {
      expect(builderDomainTurn(ENV, t), t).toBeNull();
    }
  });

  it('SSE no formato que o streamChat lê', () => {
    const sse = builderDomainSse('oi');
    expect(sse).toBe('data: {"choices":[{"delta":{"content":"oi"}}]}\n\ndata: [DONE]\n\n');
  });

  it('link do botão é reconhecido pelo BuilderChat', () => {
    expect(isDomainBuyLink('https://vertal.dev/domains?tab=buy', ['Comprar domínio →'])).toBe(true);
    expect(isDomainBuyLink('https://example.com', ['saiba mais'])).toBe(false);
  });

  it('generate-code responde antes de chamar o modelo; BuilderChat mostra o botão; não gasta edição', () => {
    const gc = read('supabase/functions/generate-code/index.ts');
    expect(gc.indexOf('builderDomainTurn(Deno.env.toObject()')).toBeGreaterThan(0);
    expect(gc.indexOf('builderDomainTurn(Deno.env.toObject()')).toBeLessThan(gc.indexOf('const KIMI_API_KEY'));
    expect(read('src/components/builder/chat/BuilderChat.tsx')).toMatch(/components=\{proseLinks\}/);
    expect(read('src/pages/BuilderPage.tsx')).toMatch(/if \(!isBuilderDomainPurchase\(input\)\) await incrementEdit\(\)/);
  });
});

describe('Vertal Chat: sem repetir "Não consigo registrar o domínio por você —" (re-teste 30/11)', () => {
  it('a abertura "Não consigo registrar…—" sai (o fim já diz "Eu não compro nada sozinho.")', () => {
    const fin = finishDomainPurchase({
      reply: 'Não consigo registrar o domínio por você — mas aqui vão ideias: vertalteste.com.br (~R$ 40/ano).',
      lastUserText: 'quero comprar vertalteste.com.br', lang: 'pt', deskUrl: 'https://vertal.dev/domains',
    });
    expect(fin.reply).not.toMatch(/Não consigo registrar/);
    expect(fin.reply).toMatch(/^Mas aqui vão ideias: vertalteste\.com\.br/);
    expect(fin.reply.match(/não compro|não consigo/gi)?.length).toBe(1);
    expect(fin.fixes).toContain('cant_buy_repeat_dropped');
  });

  it('pelo caminho completo da persona (finishPersonaV21Turn)', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'compra um domínio pra mim', reply: 'Não consigo registrar o domínio por você — sugestões: vertaldev.com.br (~R$ 40/ano).', actions: [] });
    expect(fin.reply).not.toMatch(/Não consigo registrar/);
    expect(fin.reply).toMatch(/Eu não compro nada sozinho\./);
  });

  it('en: "I can\'t buy domains for you." também sai', () => {
    expect(dropCantBuyClause("I can't buy domains for you. Here are ideas: a.com")).toBe('Here are ideas: a.com');
  });

  it('"cria um app pra comprar domínios" não é compra no chat também', () => {
    expect(isDomainPurchase('cria um app pra comprar domínios')).toBe(false);
    expect(isDomainPurchase('compra um domínio pra mim')).toBe(true);
  });
});
