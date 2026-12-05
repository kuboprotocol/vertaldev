# Vigia de Mesas · landing pública de SEO (pt-BR, en, es)

Objetivo: quem pesquisa "câmera com IA para restaurante", "controle de mesas restaurante", "monitorar mesas
restaurante", "tempo de espera garçom" (e o equivalente em inglês/espanhol) encontra a Vertal Dev.
Pedido do Laércio em 05/12/2026 14:31, junto com a liberação da ferramenta para todos.

## URLs

| Idioma | Página | Botão (cadastro → ferramenta) |
|---|---|---|
| Português (Brasil), x-default | `/monitoramento-de-mesas-restaurante` | `/auth?redirect=/creative/vigia-mesas&mode=signup&lang=pt` |
| English | `/en/ai-restaurant-table-monitoring` | `…redirect=/creative/vigia-mesas?lang=en…&lang=en` |
| Español | `/es/monitoreo-de-mesas-restaurante` | telas da ferramenta em inglês (`?lang=en`), login em espanhol |

A ferramenta (`/creative/vigia-mesas`) pede login. A tela `/auth` aceita voltar para ela
(`src/lib/vigiaMesas/redirect.ts`, só com `VITE_VERTAL_VIGIA_MESAS` ligado) e `?mode=signup` abre na aba "Criar conta".
Login com GitHub passa pela edge function `github-signin-initiate`, que tem lista própria de retornos; se ela não
aceitar o caminho, a pessoa cai no `/dashboard` (o Painel Criativo tem o cartão da ferramenta).

## Como é gerado

- Textos: `src/config/vigiaMesasSeo.ts` (três idiomas). Render: `vite-plugins/vigiaMesasSeo.ts`, chamado por
  `vite-plugins/seo.ts` no `writeBundle` → `dist/<caminho>.html`, servido pela Cloudflare como as outras páginas estáticas.
- Cada página: `<html lang>`, title/description/H1 próprios, canonical, hreflang recíproco + x-default (pt-BR),
  Open Graph/Twitter, JSON-LD `WebPage`, `SoftwareApplication` (preço 0), `FAQPage`, `BreadcrumbList`. Sem JavaScript.
- Visual no piso do Hallmark (grafite, acento âmbar, sem gradiente, sem `transition: all`).
- Sitemap: entradas com `<xhtml:link hreflang>`; o workflow IndexNow (push na `main`) envia tudo que está no sitemap.
- Link interno: rodapé do site ("Restaurant table monitoring") e troca de idioma entre as três páginas.
- Interruptor: `VERTAL_VIGIA_MESAS_SEO=false` tira as páginas e as entradas do sitemap (ligado por padrão).

## Regras de texto

Só o que o código faz (`docs/vigia-mesas/README.md`): a detecção do garçom é uma **estimativa** e a página diz isso;
modelo baixado na 1ª vez (~20 MB); câmera IP só com CORS; dados no navegador. Sem notas, avaliações, número de
usuários nem preços de concorrentes. Usar a ferramenta não gasta créditos; criar um app pelo Vertal Chat gasta.
Teste: `src/test/vigia-mesas-seo.test.ts`.

## Buscadores

- IndexNow: automático. Google: propriedade de domínio `vertal.dev` no Search Console já tem o sitemap
  `https://vertal.dev/sitemap.xml`; o Google relê sozinho. Pedir indexação das 3 URLs à mão acelera (opcional).
