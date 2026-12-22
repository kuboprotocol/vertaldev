# Layout novo do Vertal Dev (VERTAL_APP_SHELL)

Pedido do Laércio (22/12/2026): o Vertal Chat vira a tela principal do Vertal Dev, com o campo de mensagem sendo o
Input Universal, e todas as ferramentas (Painel Criativo, Canvas, SniperPay, Trader AI, Vibe Code…) ficam como botões
no menu do perfil.

## O que muda para o cliente

- **Navegação em pílula** no topo: Início · Chat · Projetos. O avatar, à direita, abre o menu do perfil.
- **Chat** (`/inicio/chat`) é a tela principal: é o Vertal Chat de sempre (mesmos painéis, agente, comandos,
  arquivos e voz) com a marca Vertal Dev. O agente lê cada pedido pelo Input Universal (ferramenta do agente desde o
  PR #678, também no Vibe Code), então o campo de mensagem já é o Input Universal.
- **Início** (`/inicio`): saudação, campo do Input Universal (o pedido vai para o chat e é enviado sozinho), as
  ferramentas principais e os projetos recentes.
- **Projetos** (`/inicio/projetos`): projetos do Dev Code com busca, Novo app e Vibe Code.
- **Menu do perfil**: nome, e-mail, plano e créditos, todas as ferramentas em grupos (Criar · Dinheiro e mercado ·
  Crescer e automatizar) e a conta (Perfil, Conexões, Segurança e segredos, Domínios, Recompensas, Painel completo,
  Suporte, Sobre, Sair).
- `/dashboard` sem query abre o chat. Com qualquer query (ex.: `?checkout=success` do Stripe) abre o painel de antes;
  `/dashboard?classico=1` é o link "Painel completo" do menu.

## Sem atrito

- Nenhuma tela antiga muda de rota: `/creative`, `/creative/chat`, `/canvas`, `/vibe-code`, `/builder`, `/pay`, `/trade`…
  continuam iguais.
- Cada botão com liberação usa o MESMO interruptor e a MESMA liberação do servidor que a própria tela
  (`useSniperPayAccess`, `useVertalTradeAccess`, `canAccessVibePay`…). Carregando, negado ou erro = o botão não aparece
  (falha fechada), então o menu nunca leva a uma tela de "sem acesso".
- Painéis que vivem dentro do chat (Notebook, Office, Design Premium, figCraft, Video Studio, Música, Ebook) abrem com
  `?tool=` no próprio chat do layout novo.

## Interruptor

`VITE_VERTAL_APP_SHELL` (ligado por padrão). `false` desliga: as rotas `/inicio` somem e o `/dashboard` volta a ser a
tela principal, exatamente como antes.

## Código

- `src/lib/vertalShell` (interruptor, rotas, catálogo de ferramentas, textos do chat, usuário)
- `src/components/vertal-shell` (barra em pílula, avatar, menu do perfil, ferramentas liberadas, projetos)
- `src/pages/VertalHomePage.tsx`
- Motor: só linhas NOVAS marcadas `VERTAL_APP_SHELL` no `App.tsx` e uma no `VertalChat.tsx` (a barra, só com o preset da
  tela principal); regra `vertalAppShellAllow` no `scripts/vertal-code-ai/engine-guard.mjs`.
- Testes: `src/test/vertal-app-shell.test.tsx`, `src/test/vertal-app-shell-engine.test.ts`.
