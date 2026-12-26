# Receitas de projeto do Vertal Chat (PROJECT_RECIPES)

Os 20 projetos de código aberto que mais cresceram no GitHub no fim de 2026 (vídeo "TOP 20 FREE GitHub Projects That
EXPLODED at the End of 2026", canal NOVA ONDA, 23/12/2026) viraram 20 receitas que o agente do **Vertal Chat** e do
**Vibe Code** usa quando o cliente pede algo parecido. O cliente não precisa saber o nome de nenhum projeto: pede do jeito
dele e o agente faz.

Cada receita diz:

- **Fazer agora**: o que o Vertal Chat entrega na hora, com as ferramentas que já existem (`document`, `spreadsheet`,
  `slides`, `app`, `download`, `timer`, `clips`, `notebook_feed`, `web_search`, `vibe_code`…).
- **Montar o app**: o pedido pronto para o Vibe Code criar um app próprio do cliente com a mesma ideia.
- **Limites**: o que o agente nunca faz naquela receita.

Nada do código, marca ou arte dos projetos originais é copiado. Quem quiser o original recebe o caminho da página oficial.

## Os 20

| # | Receita | Inspirada em | Situação |
|---|---|---|---|
| 20 | Tela inicial limpa para Smart TV (100 linhas de TV) | Aerial | faz agora + app |
| 19 | Escritório com IA (Word, Excel, PowerPoint, PDF) | GenOffice | faz agora + app |
| 18 | Jogo de blocos (voxel) **original** | Horizon | em parte (não refaz jogo existente) |
| 17 | Celular velho como painel do PC | PhoneBox | app |
| 16 | Editor de texto estilo Word | WordCraft | faz agora + app |
| 15 | CAD 3D paramétrico para impressão 3D | SolidCraft | faz agora + app |
| 14 | Foto vira objeto 3D em código | img2threejs | faz agora + app |
| 13 | Explorador de arquivos rápido | Arke | app (código para o cliente instalar) |
| 12 | Documento vira texto limpo | anydoc | faz agora + app |
| 11 | Ajudante que pesquisa, escreve e organiza | OpenWorker | em parte (pastas do PC do cliente ficam fora) |
| 10 | Biblioteca de jogos do PC no Android | DroidDeck | guia |
| 9 | Gerenciador de downloads | Mister Download Manager | faz agora + app |
| 8 | Diário de treino | openGym | faz agora + app |
| 7 | Editor de vídeo no lugar do CapCut | Concat | faz agora + app |
| 6 | Explicação interativa que se mexe | Anatomy | faz agora + app |
| 5 | Gerenciador de tarefas | Argus | app |
| 4 | Você fala e ele clica | Freefall | em parte (chat na nuvem não clica no PC) |
| 3 | Estuda um app e faz a **sua** versão | Craft Anything | faz agora + app (só versão original) |
| 2 | IA grande em computador comum | Strata | guia + app de conversa |
| 1 | Globo 3D com dados públicos ao vivo | God's Eye View | em parte (sem câmeras, sem rastrear pessoas) |

## Smart TVs (receita nº 20)

`supabase/functions/_shared/projectRecipes/tvModels.ts` tem **100 linhas de modelos** de 55 fabricantes (Xiaomi, TCL,
Hisense, Sony, Philips, Samsung, LG, Panasonic, Sharp, Toshiba, Philco, AOC, Semp TCL, Multilaser, Britânia, Amazon,
Google, Roku, Nvidia e outros), cada uma com o sistema e o caminho:

- **Android TV / Google TV**: tela limpa como app (APK feito pelo Vibe Code), sem root e reversível.
- **Fire OS**: instala como app, mas a tela inicial não troca.
- **Tizen, webOS, VIDAA, Titan OS e sistemas fechados**: tela limpa como página web no navegador da TV.
- **Roku**: o agente diz com honestidade que não dá e sugere um aparelho Google TV.

O sistema muda por país e por ano; o agente sempre pede para conferir em **Configurações > Sobre**. A conversa lembra a TV:
"é uma TCL linha P" logo depois de falar da tela da TV traz o caminho certo.

## Como entra no agente (sem atrito com o Input Universal)

- `_shared/projectRecipes/core.ts` lê o pedido (pt, en, es) e monta uma mensagem de DADOS separada
  (`[DADOS — Receitas de projeto do Vertal]`), no máximo 2 receitas por pedido, ou a lista dos 20 quando o cliente pede.
- O **Input Universal** continua mandando na ferramenta de cada peça; a mensagem da receita diz ao modelo para usar a ação
  do Input Universal quando os dois apontarem caminhos diferentes. As duas mensagens são independentes: desligar uma não
  muda a outra.
- Vertal Chat (`creative-router`): entra só na 1ª rodada do turno e fora de delegação, logo depois do Input Universal.
- Vibe Code (`vibe-code-agent`): só a parte "como montar" e os limites.
- Não muda preço, créditos, cobrança, confirmações, persona nem segurança. O agente não cita "receita" nem nomes de projetos
  do GitHub para o cliente.
- Motor protegido: no `creative-router` e no `vibe-code-agent` entram só linhas novas marcadas `PROJECT_RECIPES`
  (allow-rule `projectRecipesAllow` no `scripts/vertal-code-ai/engine-guard.mjs`).

## Interruptores

Supabase → Edge Functions → Secrets (nenhum é obrigatório):

- `VERTAL_PROJECT_RECIPES`: ligado por padrão; `off` desliga na hora, sem deploy.
- `VERTAL_PROJECT_RECIPES_USER_IDS`: vazio ou `*` = todos; lista separada por vírgula = só essas contas.

## Documentação pública

Seção **"20 ready-made projects"** em `/docs#project-recipes` (lê o mesmo catálogo de `src/lib/projectRecipes`).

## Testes

`src/test/project-recipes.test.ts`: 20 receitas, 100 linhas de TV sem repetição, leitura em pt/en/es, sem falso positivo
em conversa comum, mensagem com tamanho máximo, convivência com o Input Universal, flag e engine guard.
