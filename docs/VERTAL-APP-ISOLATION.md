# Isolamento dos apps publicados (`/app/<id>`)

Correção de segurança achada durante o PR #465 (Vertal Apps · Instalar como app). Data: 06/12/2026.

## O problema

A página pública `vertal.dev/app/<id>` (`src/pages/PublicAppPage.tsx`) mostra o app publicado num `iframe` com `srcdoc` e
`sandbox="… allow-same-origin …"`. Um iframe `srcdoc` com `allow-same-origin` roda **na origem do vertal.dev**. Resultado:
o código de qualquer app publicado conseguia ler o `localStorage` do site — inclusive a sessão (token do Supabase) de quem
estivesse logado no Vertal Dev e abrisse o link. Quem publica um app malicioso poderia roubar a conta de quem abre.

## A correção

Mesma URL, mesmo `srcdoc`, mesmo visual, mesmo selo "Built with". Só muda o `sandbox`:

| | Antes | Isolado (flag ligada) |
|---|---|---|
| `sandbox` | `allow-scripts allow-forms allow-popups allow-same-origin allow-modals` | `allow-scripts allow-forms allow-popups allow-modals allow-popups-to-escape-sandbox` (sem `allow-same-origin`) |
| Origem do app | `https://vertal.dev` | opaca (`null`) |
| Lê a sessão do Vertal Dev | **sim** | não |
| `localStorage` / `sessionStorage` | o do vertal.dev (misturado com o do site) | próprio do app, guardado pela página no aparelho (`vertal:apps:data:<id>`, até 2 MB, mesma chave do Vertal Apps instalado) |
| `document.cookie` | cookies do vertal.dev | cookie em memória, só do app |
| Microfone / localização | herdados do site | delegados pelo `allow` do iframe (continua funcionando) |
| Câmera | bloqueada (`camera=()`) | bloqueada (igual) |
| CSP dentro do app | nenhuma | `<meta>` com `object-src 'none'; base-uri 'self' https:; upgrade-insecure-requests` |

Como funciona: `src/lib/vertalApps/isolation.ts` injeta, antes de qualquer script do app, uma ponte pequena que dá ao app
`localStorage`, `sessionStorage` e `document.cookie`. Cada `setItem/removeItem/clear` vira um `postMessage` para a página;
a página só aceita mensagens do próprio iframe (`e.source`), valida e corta tudo (`parseStorageMessage`), e grava no aparelho.
O documento do app é montado uma vez; gravar dados não recarrega o app.

Reforço opcional por header (Worker, `worker/vertalAppIsolation.ts`): com `VERTAL_APP_ISOLATION_CSP=true`, `/app/<id>` e
`/app/<id>/<slug>` recebem `Content-Security-Policy: <frame-ancestors do site>; object-src 'none'; base-uri 'self' https:; upgrade-insecure-requests`.
Vale para todo visitante (o Worker não sabe quem está logado), por isso começa desligado.

## Flags e rollback

| Onde | Chave | Valor neste PR | Efeito |
|---|---|---|---|
| `.env.production` | `VITE_VERTAL_APP_ISOLATION` | `true` | Liga o código. `false` = página exatamente como antes. |
| `.env.production` | `VITE_VERTAL_APP_ISOLATION_USER_IDS` | vazio | Vazio = só a conta do Laércio (`5441b397-…`) vê apps publicados isolados. `*` = todo visitante, logado ou não. |
| `wrangler.jsonc` (vars) | `VERTAL_APP_ISOLATION_CSP` | vazio | `true` = CSP reforçada em `/app/<id>` para todos. |

Rollback: `VITE_VERTAL_APP_ISOLATION=false` (novo build) ou reverter o squash. Nenhuma migração, nenhum dado apagado.

## Recomendação: ligar para todos

Como é uma falha de segurança, o certo é `VITE_VERTAL_APP_ISOLATION_USER_IDS=*` (e depois `VERTAL_APP_ISOLATION_CSP=true`)
assim que o Laércio conferir os apps dele. Com a lista só dele, **os outros visitantes continuam expostos**.

O que pode quebrar em apps publicados (raro em apps de uma página do Vertal Chat):

1. **Dados já salvos pelo app no navegador de quem usa** (`localStorage` antigo) não aparecem no app isolado: o app começa
   "zerado" uma vez naquele aparelho. Não dá para copiar os dados antigos com segurança, porque eles estavam misturados com
   as chaves do próprio vertal.dev (inclusive a sessão).
2. **IndexedDB, Cache API e service worker dentro do app** não existem numa origem opaca (o app recebe erro de segurança).
3. **Login de terceiros dentro do app** que dependia de cookies/`localStorage` do vertal.dev (por exemplo, o app usando a
   sessão do Vertal Dev de quem abriu) deixa de funcionar — é exatamente o que a correção bloqueia.
4. Apps que liam `window.parent`/`top` com a mesma origem (ex.: mexer na página do vertal.dev) passam a receber erro.
5. Com a CSP do Worker ligada: `<object>`/`<embed>` (ex.: PDF embutido por `<embed>`) deixam de carregar; `<base>` só https.

O que não muda: scripts e estilos de CDN, chamadas a APIs (`fetch` com CORS), Supabase do próprio app (a sessão dele
vai para o `localStorage` da ponte), formulários, popups/links, `alert/confirm`, microfone e localização, o `?debug=1`.

## Onde mais o código do usuário roda (verificado)

- `/embed` (`src/embed/app/EmbedRoot.tsx`): prévia em `srcdoc` **sem** `allow-same-origin` (já isolada). A aba "Live site"
  abre o endereço publicado no `*.workers.dev` (outra origem), então `allow-same-origin` ali dá a origem do próprio site, não a do vertal.dev.
- Vertal Apps instalado (`/apps/<id>/`), Vertal Chat (prévias), Preview instantâneo do Vibe Code: já sem `allow-same-origin`.
- Apps publicados com "Publish" vão para `*.workers.dev` (Cloudflare, outra origem): não leem o vertal.dev.
- **Fora deste PR (arquivos travados pelo engine-guard):** `src/components/builder/PreviewFrame.tsx` e
  `src/components/vibe-code/VibeLivePreview.tsx` ainda usam `allow-same-origin`. Ali roda o código do PRÓPRIO dono, no editor
  dele; o risco é menor (só um app/template malicioso aberto pelo próprio dono), mas o certo é isolar também. Exige
  exceção aprovada no engine-guard.

## Testes

- `src/test/vertal-app-isolation.test.ts`: flag (desligada / só ele / `*`), sandbox sem `allow-same-origin`, caminho antigo
  intacto, ponte (`localStorage`/`sessionStorage`/cookie, só posta para o pai, `</script>` escapado), validação e limite de dados.
- `worker/vertalAppIsolation.test.ts`: rotas `/app/<id>`, CSP desligada por padrão, ligada só em `/app/<id>`.
