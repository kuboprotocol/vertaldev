# Vibe Code · edição por trechos

Pedido do Laércio (2026-11-29): "Edite só o trecho que muda". Num app que já existe e é grande
(ex.: SunkAI, ~25 mil caracteres), o agente do Vibe Code passa a mandar **só os trechos que mudam**
em vez de reescrever o arquivo inteiro.

## Por quê

- No smoke do #349, reescrever o app de 25k caracteres estourou o teto de saída do modelo duas vezes
  antes de uma terceira chamada dar certo (custo e tempo dobrados).
- O ponto de partida vindo do Vertal Chat era cortado em 16 mil caracteres: o agente reconstruía sozinho
  o resto do app e podia perder seções.

## Como funciona (flag ligada)

1. **Ação nova `patch_file`** (mensagem separada para o modelo, fora do prompt de sistema):
   `{"type":"patch_file","path":"index.html","reason":"…","edits":[{"search":"trecho atual exato","replace":"trecho novo"}]}`.
   Arquivo existente com mais de `MIN_CHARS` (padrão 8000) → `patch_file`. `edit_file` (arquivo completo)
   continua para arquivo novo ou pequeno.
2. **O servidor aplica** as edições em ordem: busca exata; se não achar, tolera só espaço no começo/fim das
   linhas e CRLF. Trecho que aparece mais de uma vez nunca casa (pede mais contexto).
3. **Trecho que não casou → UMA nova chamada** ao modelo, só com aquele trecho, o que ele queria trocar e as
   linhas mais parecidas do arquivo atual. Ainda falhou → aquele arquivo fica **exatamente como estava**
   (nada de patch pela metade) e o chat mostra "arquivo original preservado".
4. **Guarda de reescrita**: se o modelo reescrever um arquivo grande inteiro e a versão nova perder seções
   (ids HTML, landmarks como `<section>`/`<footer>`, funções/classes/componentes), parecer cortada
   (`<!-- ... -->`, "resto do código", `</html>` faltando) ou encolher pela metade sem o pedido falar em
   remover, a reescrita é desfeita e o modelo é chamado (na mesma única nova chamada) para mandar trechos.
5. **Ponto de partida do Chat sem corte**: o app inteiro (`projects.generated_code`) fica guardado no servidor
   como base do `index.html`; o modelo vê o app inteiro até `SEED_MAX_CHARS` (padrão 120000) ou, acima disso,
   um índice de seções + as seções ligadas ao pedido. O que não aparece continua intacto, porque o patch é
   aplicado contra o original inteiro. `index.html` só entra no diff quando o modelo muda algo nele.
6. **Leitura de arquivo grande inteira**: `read_file` chega inteiro até `READ_MAX_CHARS` (padrão 80000;
   o motor corta em 12000).
7. Auto-reparo: a mensagem de "corrija" ganha a dica de corrigir arquivo grande por trechos.

Saída cortada no limite de tokens: o último `patch_file` (pela metade) é descartado, nunca aplicado.

## Flags (secret avulso ou chave dentro de `VERTAL_GPU_CONFIG`; o avulso vence)

| Chave | Padrão | O que faz |
| --- | --- | --- |
| `VERTAL_VIBE_PATCH_EDIT_ENABLED` | off | liga o modo |
| `VERTAL_VIBE_PATCH_EDIT_USER_IDS` | (vazio = só a conta do Laércio) | lista de uuids; `*` = todos (decisão dele) |
| `VERTAL_VIBE_PATCH_EDIT_MIN_CHARS` | 8000 | a partir daqui o arquivo é "grande" |
| `VERTAL_VIBE_PATCH_EDIT_SEED_MAX_CHARS` | 120000 | app do Chat mostrado inteiro até aqui |
| `VERTAL_VIBE_PATCH_EDIT_READ_MAX_CHARS` | 80000 | leitura inteira por arquivo até aqui (total 2×) |

Flag desligada, usuário fora da lista ou qualquer erro no módulo → o motor se comporta exatamente como hoje.
Rollback sem deploy: `VERTAL_VIBE_PATCH_EDIT_ENABLED=false`.

## Onde está

- Módulo puro: `supabase/functions/_shared/vibePatchEdit.ts`.
- Motor (`supabase/functions/vibe-code-agent/index.ts`): 8 linhas novas, todas com `VIBE_PATCH_EDIT`,
  nenhuma linha existente alterada. Engine guard: lista fechada `VIBE_PATCH_EDIT_FLAGGED` em
  `scripts/vertal-code-ai/engine-guard.mjs`.
- Testes: `src/test/vibe-patch-edit.test.ts` (só mocks, zero chamada real).

## Fora do escopo deste PR

- O executor de plano (`plan.ts`, grafo de tarefas) e o `generate-code` (/builder) continuam com arquivo completo.
- A cobrança por pedido não muda (continua a estimativa por tier).
