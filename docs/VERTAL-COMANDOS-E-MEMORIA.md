# Comandos "/", agente guia e memória que aprende (Vertal Chat e Vibe Code)

Pedido do Laércio (28/11/2026): todo comando que o dev precisa aparece com "/" (como no Claude), o próprio
agente ensina o "/" certo quando o pedido precisa de um conector ou chave, chave de API nunca passa pelo chat,
e uma memória que aprende com os próprios erros e não repete erro já corrigido. Sem atrapalhar.

Tudo é **aditivo** e **desligado por padrão**.

## O que já existia (reaproveitado, nada duplicado)

| Peça | Onde | Uso aqui |
|---|---|---|
| Comandos do Vibe Code `/review /improve /fix /describe /ask` | `src/lib/vibeReview/slashCommands.ts` | aparecem na paleta; execução igual |
| Comandos do plano `/plano /tarefas /proxima /executar /aplicar /rejeitar /voltar /debug /autonomia /pacote /dividir` | `src/lib/vibePlan/planSlashCommands.ts` | idem |
| `/navegar`, `/github` (Vibe Code) e `/crm` (Chat) | `vibeBridge.ts`, `VertalChat.tsx` | idem |
| Conector Vertal AI (um clique, chave por projeto no cofre) | `#333/#335`, `vertalAiConnector*.ts`, `vertal-ai-api/connector` | `/conectar vertal-ai` chama o mesmo `activate` |
| Cofre `kubo_secrets` (AES-GCM, auditoria, máscara) | função `kubo-secrets` (`create`/`rotate`/`list`) | cartão de chave mascarado grava aqui |
| Memória do Vertal Chat (`vertal_chat_memories`, aplicada em produção) | `chatMemory.ts`, `chatBrain.ts`, `MemoryDialog` | `/memoria`, `/esquecer` e o armazenamento das lições |
| Memória Prime do Vibe Code (`prime_memories`) + "Aprendi com um erro" da auto-revisão | `primeMemory.ts`, `vibe-code-agent` | intacta (as lições novas cobrem erros de build/runtime/lint que voltam no pedido seguinte) |
| Memória expansiva do VERTAL Code AI (#273, pgvector) | `vertalCodeAi/memory.ts` | **não** usada: migration `20261126120000` não aplicada |
| Conectores (Spotify OAuth, Gmail, GitHub, Slack, Stripe…) | `connectorsConfig.ts` | alvos do `/conectar` vêm daqui |

## Comandos entregues

| pt | en | es | O que faz (ação real) | Onde |
|---|---|---|---|---|
| `/ajuda` | `/help` | `/ayuda` | lista os comandos + liga/desliga as sugestões do guia | Chat, Vibe Code |
| `/conectar [alvo]` | `/connect` | `/conectar` | sem alvo abre `/connectors`; `vertal-ai` ativa em 1 clique; OAuth (spotify, gmail, github, slack…) abre a página do conector; chave (stripe, resend, supabase…) abre o cartão mascarado | Chat, Vibe Code |
| `/chaves [VARIAVEL]` | `/keys` | `/claves` | sem nome abre o cofre (`/secrets`); com nome abre o cartão mascarado | Chat, Vibe Code |
| `/memoria` | `/memory` | `/memoria` | abre a Memória (inclui as lições) | Chat, Vibe Code |
| `/esquecer <texto\|tudo>` | `/forget` | `/olvidar` | apaga o que combinar (ou tudo, com confirmação) | Chat, Vibe Code |
| `/creditos` | `/credits` | `/creditos` | mostra o saldo (mesma fonte da cobrança) + botão Recarregar | Chat, Vibe Code |
| `/busca-web <assunto>` | `/web` | `/buscar-web` | pede ao chat para pesquisar com fontes (ferramenta `web_search` do chat) | só Chat |
| `/crm` | `/crm` | `/crm` | já existia; só aparece com o CRM liberado | só Chat |

Fora de propósito (sem backend por trás, não entraram): busca web manual no Vibe Code (lá ela é automática, pela flag `VERTAL_VIBE_WEB_SEARCH_*`).

Paleta: digitar `/` abre a lista filtrável (↑ ↓ Enter/Tab, Esc fecha), com descrição curta no idioma da interface
(pt/en/es). `/conectar sp…` completa com os conectores reais. Os nomes funcionam em qualquer idioma.

## Agente guia (não atrapalha)

- Depois de um pedido normal, se ele precisa de um conector/chave (Spotify, Gmail, GitHub, Slack, Stripe,
  Resend, Supabase ou IA no app → Vertal AI) e o alvo **ainda não está conectado**, aparece **uma** dica
  (toast) com 1–2 frases, os passos e o botão "Conectar" (roda o mesmo `/conectar`).
- No máximo 1 por mensagem, some sozinha em 12 s, nunca bloqueia o envio.
- "Não sugerir mais" dispensa aquele alvo; `/ajuda` tem o interruptor geral; `VERTAL_COMMANDS_GUIDE_ENABLED=off` desliga no servidor.

## Chaves de API nunca no chat

1. **Navegador** (primeira barreira): ao enviar, se o texto tem uma chave (Stripe, OpenAI, GitHub, Google,
   Slack, AWS, JWT, chave privada, `vtl_ai_…`, `NOME_KEY=valor aleatório`, token solto de alta entropia), a
   mensagem **não é enviada**. A chave vai para o cartão mascarado (campo senha), que grava direto no cofre
   `kubo_secrets` pela função `kubo-secrets` (cria ou troca; auditado; só volta a máscara). "Descartar" apaga.
   Placeholders (`sk-xxxx…`, `sua_chave_aqui`), URLs e hashes de commit não disparam.
2. **Servidor** (defesa em profundidade): no `vibe-code-agent`, as mensagens do usuário (pedido e histórico)
   passam por `redactSecrets` antes do modelo: a chave vira `[chave removida pela Vertal — guardada só no cofre]`.
3. O agente só vê "conectado". A Vertal AI continua com o clique único de hoje (`/conectar vertal-ai`).
4. A memória nunca guarda segredo (`redactSecrets` + `isSensitive` antes de gravar).

## Memória que aprende com os próprios erros

- **Assinatura do erro** (build / runtime / lint): sem caminho, linha, número, hash, URL ou segredo
  (ex.: `build:TS2304:cannot find name 'formatprice'`).
- **Candidato**: um pedido com erro que termina mudando arquivos guarda "erro + correção" (resumo do agente).
- **Confirmação** no pedido seguinte do mesmo projeto (até 6 h):
  - o erro não voltou → lição "correção que funcionou";
  - o mesmo erro voltou → aviso "esta correção NÃO resolveu (não repetir)" (pesa mais).
- **Antes de gerar/corrigir**: busca as lições que casam com o erro do pedido (mesma assinatura, mensagem contida
  ou parecida; sem erro, só lições do mesmo projeto com palavras em comum), e injeta como **DADOS** numa mensagem
  separada (`<<<VERTAL_LICOES_DADOS>>>`), nunca no system prompt, com teto de tokens
  (`VERTAL_COMMANDS_LESSONS_MAX_TOKENS`, padrão 400). Passo visível: "Lições da Vertal: usando N lição(ões)".
- Respeita o interruptor "Lembrar de mim" da Memória (desligada = não guarda nem usa).
- **Armazenamento sem migration nova** (fallback que já existe em produção):
  lições confirmadas em `vertal_chat_memories` (`kind='note'`, prefixo "Lição Vibe Code", via RPC
  `vertal_chat_memory_upsert`, que já deduplica e respeita o teto de 400); candidato pendente em
  `ai_gateway_cache` (chave `vertal-lesson:<user>:<projeto>`, expira em 6 h, só service role).
- Migration **proposta, não aplicada**: `docs/vertal-code-ai/proposed-migration-vertal-lessons.sql`
  (tabela `vertal_agent_lessons` com `project_id` e contagem). Não é necessária para funcionar.

## Flags (todas desligadas por padrão)

Servidor — chaves **propostas** para dentro do segredo JSON `VERTAL_GPU_CONFIG` (o projeto está no teto de 100 segredos).
**Este PR não altera a config.**

```json
{
  "VERTAL_COMMANDS_ENABLED": "true",
  "VERTAL_COMMANDS_USER_IDS": "5441b397-7be8-44fc-87e8-8057fdb79a0e",
  "VERTAL_COMMANDS_LESSONS_ENABLED": "true",
  "VERTAL_COMMANDS_LESSONS_MAX_TOKENS": "400"
}
```

| Chave | Padrão | Efeito |
|---|---|---|
| `VERTAL_COMMANDS_ENABLED` | off | liga tudo para quem está na lista |
| `VERTAL_COMMANDS_USER_IDS` | só a conta do Laércio | allowlist (`*` = todos, decisão dele) |
| `VERTAL_COMMANDS_GUIDE_ENABLED` | on (com ENABLED) | dicas do guia |
| `VERTAL_COMMANDS_REDACT_ENABLED` | on (com ENABLED) | bloqueio de chave no navegador + redação no motor |
| `VERTAL_COMMANDS_LESSONS_ENABLED` | **off** | memória que aprende com erros |
| `VERTAL_COMMANDS_LESSONS_MAX_TOKENS` | 400 | teto das lições por pedido (50–2000) |

Front: `VITE_VERTAL_COMMANDS=true` no `.env.production` (PR separado de 1 linha, como o #334). Sem ela, nada muda
na tela. Com ela, o navegador pergunta ao servidor (`POST /functions/v1/vertal-ai-api/commands`) se a conta pode
usar; fora da lista, a tela fica exatamente como antes (inclusive a lista antiga de comandos do Vibe Code).

## Como ligar (só para a conta do Laércio)

1. Merge do PR (o deploy das funções `vibe-code-agent` e `vertal-ai-api` sai pela Action de sempre).
2. Adicionar as 4 chaves acima ao `VERTAL_GPU_CONFIG` (conferir o digest ao vivo antes; outros projetos editam este segredo).
3. PR de 1 linha com `VITE_VERTAL_COMMANDS=true` no `.env.production`.
4. Testar: no Chat digite `/`; `/conectar spotify`; cole uma chave falsa (deve abrir o cartão e não enviar);
   no Vibe Code cole um erro de build, peça a correção, faça outro pedido sem o erro e veja a lição em `/memoria`.

## Motor (linhas novas, atrás das flags)

Lista fechada no engine guard (`VERTAL_COMMANDS_FLAGGED` / `VERTAL_COMMANDS_LINE` em
`scripts/vertal-code-ai/engine-guard.mjs`), coberta por `src/test/vertal-commands.test.ts`:

- `supabase/functions/vibe-code-agent/index.ts`: 2 imports, `vertalLessonsForRequest` (antes do prompt),
  `...vertalLessonsMessages(...)` (lições como DADOS), `vertalCommandsRedactForModel` (chave fora do modelo),
  `vertalLessonsAfterRun` (candidato). Flag off → nenhum acesso a banco e mensagens idênticas.
- `src/components/vibe-code/VibeCodeAgentChat.tsx`: imports, hook, interceptação no `send`, paleta (a lista antiga
  só aparece com a flag desligada), diálogos.
- `src/components/vertal-chat/VertalChat.tsx`: import, hook, interceptação no `submit`, paleta + diálogos.

Fora do motor: `supabase/functions/vertal-ai-api/{index.ts,commands.ts}` (rota `/commands`).

## Arquivos

- `supabase/functions/_shared/vertalCommands.ts` — config, detecção/redação de chave, guia (puro).
- `supabase/functions/_shared/vertalLessons.ts` — assinatura, candidato, confirmação, busca, bloco de DADOS (puro).
- `supabase/functions/_shared/vertalLessonsStore.ts` — banco (fallback) + redação no motor.
- `src/lib/vertalCommands/registry.ts` — registro único de comandos (pt/en/es) e alvos do `/conectar`.
- `src/lib/vertalCommands/client.ts` — acesso, cofre, memória, conectores ligados.
- `src/components/vertal-commands/` — paleta, cartão de chave, `/ajuda`, hook.
- Testes: `src/test/vertal-commands.test.ts`, `src/test/vertal-lessons.test.ts`, `src/test/vertal-commands-ui.test.tsx`.

## Limites conhecidos

- O "conectado" do guia é melhor esforço no navegador (Spotify, Vertal AI, cofre, GitHub/Gmail/api_credentials
  quando a RLS deixa ler). Se não der para saber, a dica aparece (e pode ser dispensada).
- Lições só nascem quando o erro vem no texto do pedido (colado, `/fix`, `/debug` que mandam o erro) e o
  pedido seguinte do mesmo projeto chega em até 6 h.
- Lições ficam na mesma memória do Vertal Chat (aparecem em `/memoria` do Chat também e podem ser lembradas lá
  quando o assunto casa). A tabela proposta separa isso.
