# Vertal Chat · lembrar e retomar projetos

Pedido do Laércio (02/12/2026): "recupera o SunkAI, o primeiro que eu fiz" → o chat precisa achar o projeto,
carregar o código mais recente e o histórico, e continuar dele.

## O que estava errado
- **Erro vermelho**: em algumas rodadas o DeepSeek devolve resposta vazia nos dois tiers; o resgate pelo OpenRouter
  usava `google/gemini-2.5-flash`, que saiu do catálogo e responde **404**. Sem resgate, a 1ª rodada voltava
  `502 invalid_model_output` → banner vermelho. Logs: `resgate OpenRouter falhou provider_rejected:openrouter_rescue:404`
  (17:32 e 19:32 UTC de 02/12).
- **Sem memória de projetos**: o agente do chat (`creative-router` → `agent_chat`) não tinha nenhuma consulta a
  `public.projects` nem ao GitMoon. A memória entre conversas (`vertal_chat_memories`) só grava o que o modelo
  decide gravar — na conta dele havia 3 linhas, a última de 24/11. Resultado: "recuperar" virava app novo inventado.

## O que mudou
1. `_shared/aiGateway.ts`: resgate com lista `google/gemini-3.5-flash` → `~google/gemini-flash-latest`
   (`CHAT_EMPTY_FALLBACK_MODEL` aceita lista separada por vírgula; `off` desliga). Vale para todos (só troca um id morto).
2. `_shared/chatProjectRecall.ts` (puro) + `_shared/chatProjectRecallStore.ts` (banco/GitMoon):
   - detecta "recupera / retoma / continua / abre / cadê / o primeiro / o último / meus projetos" (pt/en/es)
     e nome de projeto citado (aproximado: SunkAI = SunKAI = Sunk AI = sunkia);
   - acha o projeto pelo nome do repo GitMoon, nomes no título e `<title>`; "o primeiro" = o mais antigo com esse
     nome, senão o mais recente; projetos criados a partir de um pedido "recupere…" nunca são escolhidos;
   - monta um bloco de DADOS no prompt: id, datas, link publicado, repo GitMoon + commits, esqueleto do código
     salvo, resumo do Vibe Code, últimos pedidos sobre ele (chat e Vibe Code), memórias, outras versões;
   - regra no bloco: não criar app novo para "recuperar"; mudanças vão por `vibe_code` com `project_id` (o Vibe Code
     abre o código salvo desse projeto);
   - grava uma memória curta "Projeto X: id …, repositório GitMoon …" (insere/atualiza, nunca apaga).
3. `creative-router`: com a flag, a 1ª rodada vazia não dá mais 502: tenta uma resposta em texto simples e, se
   nada vier, uma frase curta pedindo o próximo passo.

## Flag (só a conta do Laércio por padrão)
- `VERTAL_CHAT_PROJECT_RECALL_ENABLED` — vazio = ligado para a allowlist; `off` desliga para todos (sem deploy, dentro do `VERTAL_GPU_CONFIG`).
- `VERTAL_CHAT_PROJECT_RECALL_USER_IDS` — vazio = só `5441b397-…` (Laércio); `*` = todos (decisão dele).
Fora da allowlist o prompt e os erros ficam exatamente como antes.

Testes: `src/test/chat-project-recall.test.ts`, `supabase/functions/_shared/aiGateway_test.ts`.
