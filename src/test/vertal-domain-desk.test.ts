// Vertal Chat → página de compra de domínio (pedido do Laércio, 30/11/2026 21:25: "E vai depois para a página de compra de domínio").
// Bug: com a persona v2.1, "compra um domínio pra mim" respondia "Quer que eu siga com a compra?" (o chat não compra domínio)
// e às vezes indicava registrador de terceiro (Cloudflare Registrar). Agora: estimativa + botão "Comprar domínio" → /domains?tab=buy.
import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOMAIN_DESK_URL, domainBuyLink, domainDeskUrlFrom, domainFromText, finishDomainPurchase,
} from '../../supabase/functions/_shared/vertalDomainDesk';
import { finishPersonaV21Turn, isDomainPurchase, reaskInstruction } from '../../supabase/functions/_shared/vertalPersonaV21';
import { isDomainBuyLink } from '../components/vertal-chat/ArtifactViews';
import { initialDomainsTab } from '../lib/entri';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

// Resposta real do re-teste de 30/11 (v2.1 para todos): sugeria Cloudflare Registrar e pedia o sinal verde.
const LIVE_CLOUDFLARE = 'Sugiro registrar pelo Cloudflare Registrar, que cobra preço de custo.\n\nOpções: vertaldev.com.br (~R$ 40/ano) ou vertaldev.com (~US$ 12/ano).\n\nQuer que eu siga com a compra? Nada é comprado sem o seu sinal verde.';

describe('domínio no Vertal Chat → página de compra', () => {
  it('não indica Cloudflare/GoDaddy e não pede "Quer que eu siga com a compra?" (bug do re-teste 30/11)', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'compra um domínio pra mim', reply: LIVE_CLOUDFLARE, actions: [] });
    expect(fin.reply).not.toMatch(/cloudflare|godaddy|registro\.br/i);
    expect(fin.reply).not.toMatch(/Quer que eu siga|sinal verde/);
    expect(fin.reply).toContain('vertaldev.com.br (~R$ 40/ano)');
    expect(fin.reply).toMatch(/Quem compra é você, na página de domínios da Vertal/);
    expect(fin.reply).toMatch(/\[Comprar domínio →\]\(https:\/\/vertal\.dev\/domains\?tab=buy\)$/);
  });

  it('nome dito pelo usuário vai preenchido no link', () => {
    expect(isDomainPurchase('quero comprar vertalteste.com.br')).toBe(true);
    expect(domainFromText('quero comprar vertalteste.com.br')).toBe('vertalteste.com.br');
    const fin = finishPersonaV21Turn({ lastUserText: 'quero comprar vertalteste.com.br', reply: 'Ótima escolha: vertalteste.com.br.', actions: [] });
    expect(fin.reply).toContain('**vertalteste.com.br**');
    expect(fin.reply).toContain('(https://vertal.dev/domains?tab=buy&domain=vertalteste.com.br)');
    expect(fin.reply).toMatch(/R\$ 40\/ano/);
  });

  it('nunca deixa "comprei"/"registrei"', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'compra vertalteste.com.br', reply: 'Pronto, registrei vertalteste.com.br por R$ 40.', actions: [] });
    expect(fin.reply).not.toMatch(/registrei|comprei/i);
  });

  it('modo "em breve" (VERTAL_DOMAIN_DESK_URL=off): sem botão, diz a verdade e oferece guardar o nome', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'quero comprar vertalteste.com.br', reply: 'Sugiro vertalteste.com.br.', actions: [], domainDeskUrl: null });
    expect(fin.reply).not.toContain('[Comprar domínio');
    expect(fin.reply).toMatch(/chega em breve — por enquanto eu não consigo comprar\. Quer que eu guarde \*\*vertalteste\.com\.br\*\* pra você\?$/);
  });

  it('busca de preço em andamento: sem botão ainda (vem na resposta final)', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'compra um domínio pra mim', reply: 'Conferindo.', actions: [{ tool: 'web_search', query: 'x' } as never] });
    expect(fin.reply).toBe('Conferindo.');
  });

  it('config: padrão, secret, VERTAL_GPU_CONFIG, off e só https', () => {
    expect(domainDeskUrlFrom({})).toBe(DEFAULT_DOMAIN_DESK_URL);
    expect(domainDeskUrlFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_DOMAIN_DESK_URL: 'https://vertal.app/dominios' }) })).toBe('https://vertal.app/dominios');
    expect(domainDeskUrlFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_DOMAIN_DESK_URL: 'off' }) })).toBeNull();
    expect(domainDeskUrlFrom({ VERTAL_DOMAIN_DESK_URL: '', VERTAL_GPU_CONFIG: '{"VERTAL_DOMAIN_DESK_URL":"https://x.dev/d"}' })).toBeNull();
    expect(domainDeskUrlFrom({ VERTAL_DOMAIN_DESK_URL: 'http://inseguro.dev' })).toBe(DEFAULT_DOMAIN_DESK_URL);
    expect(domainDeskUrlFrom({ VERTAL_GPU_CONFIG: '{quebrado' })).toBe(DEFAULT_DOMAIN_DESK_URL);
    expect(domainBuyLink('https://vertal.app/dominios', 'a.com')).toBe('https://vertal.app/dominios?tab=buy&domain=a.com');
  });

  it('e-mail não é domínio; outras compras seguem como antes', () => {
    expect(domainFromText('manda pra joao@acme.com')).toBeNull();
    expect(isDomainPurchase('compra um fone pra mim')).toBe(false);
    expect(isDomainPurchase('qual o melhor domínio pro meu app?')).toBe(false);
  });

  it('instrução de nova tentativa para domínio: sem registradores, sem sinal verde, sem link', () => {
    const t = reaskInstruction(['purchase_no_price'], { allowActions: false, domain: true });
    expect(t).toContain('Você NÃO compra domínio');
    expect(t).toContain('Não indique registradores de terceiros');
    expect(t).not.toContain('termine pedindo o sinal verde');
    expect(t).toContain('não escreva link');
  });

  it('o link vira botão no chat só com o texto "Comprar domínio"/"Buy domain" e https', () => {
    expect(isDomainBuyLink('https://vertal.dev/domains?tab=buy', 'Comprar domínio →')).toBe(true);
    expect(isDomainBuyLink('https://vertal.dev/domains?tab=buy', ['Buy domain →'])).toBe(true);
    expect(isDomainBuyLink('javascript:alert(1)', 'Comprar domínio')).toBe(false);
    expect(isDomainBuyLink('https://vertal.dev/domains', 'veja aqui')).toBe(false);
  });

  it('/domains?tab=buy abre a aba Comprar; valor estranho cai no padrão', () => {
    expect(initialDomainsTab('buy')).toBe('buy');
    expect(initialDomainsTab('BUY')).toBe('buy');
    expect(initialDomainsTab('hack')).toBeNull();
    expect(initialDomainsTab(null)).toBeNull();
    const page = read('src/pages/DomainsPage.tsx');
    expect(page).toContain('initialDomainsTab(params.get("tab"))');
    expect(page).toContain('initialQuery={linkDomain}');
  });

  it('o creative-router passa a URL configurável (só no caminho da persona v2)', () => {
    const src = read('supabase/functions/creative-router/index.ts');
    expect(src).toContain('domainDeskUrl: domainDeskUrlFrom(Deno.env.toObject())');
    expect(src).toMatch(/const v21Finish = v2Guard \? finishPersonaV21Turn\(/);
  });

  it('finishDomainPurchase não deixa linha pendurada de lista removida', () => {
    const r = finishDomainPurchase({ reply: 'Você pode registrar em:\n- GoDaddy\n- Cloudflare', lastUserText: 'compra um domínio', lang: 'pt', deskUrl: DEFAULT_DOMAIN_DESK_URL });
    expect(r.reply.startsWith('Quem compra é você')).toBe(true);
  });
});
