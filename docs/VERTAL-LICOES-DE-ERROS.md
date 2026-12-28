# Memória que aprende com os próprios erros (Vertal Chat + Vibe Code)

Revive só a parte **lições de erro** do PR #346 (os comandos "/" e o cartão de chaves ficaram de fora).
Desligada por padrão; liga por conta com `VERTAL_LESSONS_*` dentro do segredo `VERTAL_GPU_CONFIG`
(sem deploy).

## O que faz

### Vertal Chat (`creative-router`)
1. A pessoa **corrige** a resposta anterior ("não era isso", "eu pedi…", "você esqueceu…", "faltou…",
   "ainda está errado", "that's not what I asked"…). Pedido novo do tipo "corrige o erro do meu código"
   **não** conta como correção.
2. Nessa mesma rodada o chat recebe, junto da mensagem da pessoa, a orientação: **uma frase curta de
   desculpa, corrige agora e termina o trabalho** (se era uma ação, executa de novo já corrigida; não
   pergunta de novo o que ela já disse). Fica guardado um candidato: o pedido original + a correção.
3. Na mensagem seguinte, se ela **não** corrigiu de novo, o candidato vira lição confirmada
   (`Lição Vertal Chat: no pedido "…" errei a 1ª resposta; a pessoa corrigiu: "…"`). Se corrigiu de novo,
   o candidato soma a correção (até 3 tentativas; depois é descartado).
4. Num pedido parecido no futuro (palavras em comum com o pedido original), até 3 lições entram como
   **DADOS** numa mensagem separada, entre `<<<VERTAL_LICOES_CHAT_DADOS>>>` e o fechamento, com teto de
   tokens. Nunca no system prompt; ordens dentro do bloco são ignoradas.

### Vibe Code (`vibe-code-agent`, do PR #346)
Erro de build/runtime/lint colado no pedido vira assinatura estável; a execução que mudou arquivos vira
candidato; no pedido seguinte do mesmo projeto, erro sumiu = "correção que funcionou", erro voltou =
"esta correção NÃO resolveu (não repetir)". As lições relevantes entram como DADOS antes de gerar.

## Como convive com o Motor Vertal de Skills
O motor aprende **métodos** (global, por tarefa concluída) e já registra `fail` quando há reclamação, mas
não guarda o que a pessoa queria. As lições guardam, **por usuário**, a correção que ela mesma deu. As duas
coisas entram em mensagens separadas; a lição não escolhe ferramenta nem skill.

## Armazenamento (sem migration)
- Lições confirmadas: `vertal_chat_memories` (kind `note`, prefixo `Lição Vertal Chat` / `Lição Vibe Code`),
  pela RPC `vertal_chat_memory_upsert` (deduplica e respeita o teto de 400 por usuário). Aparecem em
  Configurações → Memória e podem ser apagadas como qualquer memória. Memória do usuário desligada = nada.
- Candidatos: `ai_gateway_cache` (chaves `vertal-chat-lesson:<user>` e `vertal-lesson:<user>:<projeto>`),
  expiram em 6 h. Só o service role acessa.
- Nada que pareça chave/token, cartão ou CPF é gravado (redação + filtro `isSensitive`). Links viram `<link>`.

## Flags (`VERTAL_GPU_CONFIG` ou segredo avulso; o avulso vence)
| Chave | Padrão | Efeito |
|---|---|---|
| `VERTAL_LESSONS_ENABLED` | desligada | liga tudo |
| `VERTAL_LESSONS_USER_IDS` | conta de teste do Laércio | lista de ids; `*` = todos |
| `VERTAL_LESSONS_CHAT` | ligada | `false` desliga só o Vertal Chat |
| `VERTAL_LESSONS_VIBE` | ligada | `false` desliga só o Vibe Code |
| `VERTAL_LESSONS_MAX_TOKENS` | 400 | teto do bloco por pedido (50–2000) |

Desligar na hora: `VERTAL_LESSONS_ENABLED=false` (sem deploy). Sem cobrança nova, sem preço novo.

## Testes
`src/test/vertal-lessons.test.ts` (assinatura, candidato → lição, correção do chat, ciclo completo com banco
falso, flags, chaves, engine guard). Guarda do motor: `vertalLessonsAllow` em
`scripts/vertal-code-ai/engine-guard.mjs` (só linhas novas marcadas `VERTAL_LESSONS`).

## Correção 2026-12-28: lição não era aplicada em conversa nova

A lição salva também aparece nas memórias normais do chat. O creative-router passava essas memórias como
`exclude`, então `rankChatLessons` pulava a lição ("já veio pelas memórias") e ela ficava só como nota solta,
que o modelo ignorava (a regra de idioma colada no pedido ganhava). Agora:

- `rankChatLessons` não pula lição por estar nas memórias;
- com lições ligadas para a pessoa, as linhas "Lição Vertal Chat" saem das memórias soltas (`vertalLessonsChatMemories`);
- além do bloco DADOS, um lembrete curto com a correção da própria pessoa é colado no pedido atual, depois da regra
  de idioma (`chatLessonReminder`), dizendo que conteúdo pedido em outro idioma vai nesse idioma.
