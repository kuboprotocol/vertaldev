/**
 * Política de cookies e dados do vertal.dev (/cookies), em português e inglês.
 * Fonte única: a página (src/pages/CookiesPage.tsx) e os testes leem daqui.
 * Mesma versão do banner (CONSENT_TEXT_VERSION em src/lib/vertal-consent.ts): mudou o texto ou as categorias,
 * suba as duas juntas, e todo mundo vê o banner de novo.
 */
import { CONSENT_TEXT_VERSION } from '@/lib/vertal-consent'

export type PolicyLang = 'pt' | 'en'

export interface PolicySection {
  id: string
  heading: string
  paragraphs?: string[]
  items?: { title: string; text: string }[]
}

export interface CookiePolicy {
  title: string
  updated: string
  intro: string
  sections: PolicySection[]
  preferencesButton: string
  switchLabel: string
}

export const COOKIE_POLICY_VERSION = CONSENT_TEXT_VERSION

export const COOKIE_POLICY: Record<PolicyLang, CookiePolicy> = {
  pt: {
    title: 'Cookies e dados',
    updated: `Versão ${CONSENT_TEXT_VERSION} · atualizada em 27 de dezembro de 2026`,
    intro:
      'Esta página explica, em português direto, o que o aviso de cookies do Vertal pergunta, o que cada escolha liga e como mudar de ideia. Você pode usar o site normalmente qualquer que seja a sua escolha.',
    sections: [
      {
        id: 'troca',
        heading: 'A troca, sem rodeios',
        paragraphs: [
          'Parte dos benefícios do Vertal, como cashback, créditos grátis e preços baixos, é paga por anúncios e pela venda de estatísticas de uso agregadas e anônimas para empresas parceiras.',
          'Por isso pedimos a sua permissão. Ela é opcional: no aviso, as opções vêm marcadas e você desmarca o que não quiser em "Ver detalhes"; nada é ligado antes de você tocar em "Aceitar", "Não" recusa tudo em um toque, ignorar o aviso não liga nada, recusar não bloqueia nada no site, e você pode mudar a qualquer momento.',
        ],
      },
      {
        id: 'categorias',
        heading: 'As categorias',
        items: [
          {
            title: 'Essenciais (sempre ativos)',
            text: 'Mantêm você conectado, protegem a conta e lembram a sua escolha de cookies. Sem eles o site não funciona, por isso não dependem de aceite.',
          },
          {
            title: 'Análise',
            text: 'Ligam o pixel de medição do Vertal (vertal.js), que conta visitas e etapas como cadastro e compra de créditos. Ele recebe o nome do evento, um identificador da conta em hash, valor e moeda e o IP truncado; nunca prompts, código, e-mail ou senhas. Os apps que você publica (/app, /embed) não recebem o pixel.',
          },
          {
            title: 'Publicidade',
            text: 'Ligam anúncios e a medição de anúncios, hoje pelo Google AdSense. O Google e outros fornecedores podem usar cookies para mostrar anúncios com base nas suas visitas a este e a outros sites. Sem esta categoria, o script de anúncios não é carregado.',
          },
          {
            title: 'Dados de uso agregados para parceiros',
            text: 'Permite incluir o seu uso em estatísticas somadas e anônimas (por exemplo: quantas pessoas usaram um recurso por semana, por região aproximada e tipo de aparelho) que vendemos a empresas parceiras. Ninguém é identificado. Nunca entram: dados sensíveis (origem racial ou étnica, religião, opinião política, filiação sindical, saúde, vida sexual, dados genéticos ou biométricos, como define o art. 5º, II, da LGPD), o seu conteúdo (prompts, código, mensagens, arquivos), localização precisa, documentos (CPF, RG e afins), nome, e-mail ou telefone, nem dados de menores de 18 anos. Hoje ainda não vendemos dados: esta categoria só registra a sua escolha. Antes de começar, publicaremos aqui a lista de empresas parceiras.',
          },
        ],
      },
      {
        id: 'internet',
        heading: 'Compartilhar internet é outra coisa',
        paragraphs: [
          'Aceitar cookies nunca liga o compartilhamento da sua conexão de internet. Isso só acontece no app nativo Vertal Node (Dephin), com uma tela própria de aceite, um interruptor para desligar e o seu toque explícito. Nada no site liga esse compartilhamento.',
        ],
      },
      {
        id: 'escolha',
        heading: 'Como guardamos a sua escolha',
        paragraphs: [
          'A escolha fica no cookie vertal_prefs, com a versão deste texto, as categorias ligadas e a data. Ele dura 12 meses e é renovado a cada visita. O cookie vertal_consent repete só a categoria Análise, para o servidor saber se pode registrar eventos.',
          'Não perguntamos de novo enquanto este texto não mudar. Quando ele mudar (nova versão nesta página), o aviso aparece uma vez para você escolher outra vez.',
          'Se o seu navegador envia o sinal Global Privacy Control, tratamos como "Não" e não mostramos o aviso.',
        ],
      },
      {
        id: 'revogar',
        heading: 'Como mudar ou revogar',
        paragraphs: [
          'Toque em "Preferências de cookies" (nesta página ou na Política de Privacidade), desmarque o que quiser e salve. A mudança vale na hora, daqui para a frente.',
          'Você também pode apagar os cookies no navegador; o aviso volta na próxima visita.',
          'Para pedir acesso, correção, exclusão ou outros direitos da LGPD (art. 18), use o contato da Política de Privacidade.',
        ],
      },
    ],
    preferencesButton: 'Preferências de cookies',
    switchLabel: 'Read in English',
  },
  en: {
    title: 'Cookies and data',
    updated: `Version ${CONSENT_TEXT_VERSION} · updated December 27, 2026`,
    intro:
      'This page explains, in plain words, what the Vertal cookie notice asks, what each choice turns on, and how to change your mind. You can use the site normally whatever you choose.',
    sections: [
      {
        id: 'trade',
        heading: 'The trade, plainly',
        paragraphs: [
          'Part of what Vertal gives you, like cashback, free credits and low prices, is paid for by ads and by selling aggregated, anonymous usage statistics to partner companies.',
          'That is why we ask for your permission. It is optional: in the notice the options come ticked and you untick anything you do not want under "See details"; nothing is turned on before you tap "Accept", "No" refuses everything in one tap, ignoring the notice turns nothing on, saying no blocks nothing on the site, and you can change it anytime.',
        ],
      },
      {
        id: 'categories',
        heading: 'The categories',
        items: [
          {
            title: 'Essential (always on)',
            text: 'Keep you signed in, protect your account and remember your cookie choice. The site does not work without them, so they do not depend on consent.',
          },
          {
            title: 'Analytics',
            text: 'Turn on the Vertal measurement pixel (vertal.js), which counts visits and steps such as sign-up and credit purchases. It receives the event name, a hashed account ID, amount and currency, and a truncated IP; never prompts, code, email or passwords. Apps you publish (/app, /embed) never get the pixel.',
          },
          {
            title: 'Advertising',
            text: 'Turn on ads and ad measurement, currently through Google AdSense. Google and other vendors may use cookies to show ads based on your visits to this and other sites. Without this category, the ad script is not loaded.',
          },
          {
            title: 'Aggregated usage data for partners',
            text: 'Lets us include your usage in summed, anonymous statistics (for example: how many people used a feature per week, by approximate region and device type) that we sell to partner companies. No one is identified. Never included: sensitive data (racial or ethnic origin, religion, political opinion, union membership, health, sex life, genetic or biometric data, as defined in art. 5, II of Brazil\'s LGPD), your content (prompts, code, messages, files), precise location, ID documents, name, email or phone, or data about anyone under 18. We do not sell any data yet: this category only records your choice. Before we start, we will list the partner companies on this page.',
          },
        ],
      },
      {
        id: 'internet',
        heading: 'Sharing your internet is a different thing',
        paragraphs: [
          'Accepting cookies never turns on sharing of your internet connection. That only happens in the native Vertal Node (Dephin) app, on its own consent screen, with a switch to turn it off and your explicit tap. Nothing on the website turns it on.',
        ],
      },
      {
        id: 'choice',
        heading: 'How we keep your choice',
        paragraphs: [
          'Your choice is stored in the vertal_prefs cookie, with the version of this text, the categories you turned on and the date. It lasts 12 months and is renewed on each visit. The vertal_consent cookie repeats only the Analytics category, so our server knows whether it may record events.',
          'We do not ask again until this text changes. When it does (a new version on this page), the notice shows once so you can choose again.',
          'If your browser sends the Global Privacy Control signal, we treat it as "No" and do not show the notice.',
        ],
      },
      {
        id: 'withdraw',
        heading: 'How to change or withdraw',
        paragraphs: [
          'Tap "Cookie preferences" (on this page or in the Privacy Policy), untick what you want and save. The change applies at once, from then on.',
          'You can also delete cookies in your browser; the notice comes back on your next visit.',
          'To ask for access, correction, deletion or your other rights, use the contact in the Privacy Policy.',
        ],
      },
    ],
    preferencesButton: 'Cookie preferences',
    switchLabel: 'Ler em português',
  },
}

/** Idioma inicial da página: ?lang=pt|en, senão o do navegador (pt* = português, o resto inglês). */
export function policyLang(search: string, langs?: readonly string[] | null): PolicyLang {
  const q = new URLSearchParams(search).get('lang')
  if (q === 'pt' || q === 'en') return q
  const first = (langs || []).find(Boolean) || ''
  return first.toLowerCase().startsWith('pt') ? 'pt' : 'en'
}
