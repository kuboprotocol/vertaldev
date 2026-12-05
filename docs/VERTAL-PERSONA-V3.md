# Atitude Vertal v3 (Vertal Chat + Vibe Code)

Pedido do Laércio em 05/12/2026: o Vertal Chat e o Vibe Code devem se comportar como um assistente caprichado,
com pequenas melhorias, **sem mudar a arquitetura nem o jeito como a Vertal funciona**. A v3 é uma camada
**aditiva** por cima da v2/v2.1/v2.2 (`docs/VERTAL-PERSONA-V2.md`), com flag própria. Texto e regras originais da Vertal.

## O que o teste ao vivo de 05/12 mostrou (antes da v3)

| Item | Antes | Com a v3 |
|---|---|---|
| Agendador: "me lembra do dentista amanhã às 10h" | "Anotado: …" antes do cartão; depois de **Não permitir** o modelo mandava a criação de novo: o cartão voltou 3 vezes, "Preparando a tarefa agendada…" empilhou e "Parar resposta" nunca saiu | ação pendente: "Anotado/Agendado/Enviado" vira "Preparei"; depois de uma recusa a mesma ferramenta não volta no pedido (servidor tira a ação; o cliente também não abre o cartão de novo) e a resposta diz em uma frase que nada foi feito |
| Vertal Chat → Vibe Code | um passo fixo "Trabalhando no Vibe Code (pode levar alguns minutos)" | primeira frase diz o que vai fazer e quanto leva; o passo mostra o progresso real ("Vibe Code: escrevendo src/App.tsx · 2 arquivo(s) pronto(s)") |
| CONVERSAS do Vibe Code | a conversa aberta pelo chat ganha o projeto do app (vínculo de projeto, 05/12) e sumia da lista com outro projeto aberto | com a v3, toda conversa vinda do chat (`agent_state.handoff.origin = vertal_chat`) aparece em qualquer projeto: dá para abrir e apagar |
| Marca branca nos passos do Vibe Code | só quem estava no modo rápido tinha o nome do motor tirado ("Modelo escolhido: DeepSeek Reasoner", "Troquei de modelo: …", "Vibe Reviewer (PR-Agent)") | quem está na v3 tem os passos limpos em qualquer modo |
| Resumo final do Vibe Code | o texto do modelo podia citar arquivo que não foi gravado | o resumo só cita arquivos gravados (apply) ou preparados (preview) nesta rodada; nada gravado + "criei/implementei" → "Nenhum arquivo foi alterado nesta rodada." |
| Erro passageiro do chat | "Não foi possível responder agora. Tente de novo." | o cliente tenta de novo uma vez sozinho; se falhar de novo, avisa sem pedir "tente novamente" |
| Prompt | v2 | + bloco curto "Atitude Vertal v3": resposta primeiro no idioma, 1 recomendação + no máximo 1 alternativa, até 2 perguntas com sugestão, rascunho inteiro antes do OK, preço antes do sinal verde, "preparei" antes do cartão, status curto em trabalho longo, uma próxima ação natural, design sem cara de IA |

## Código

- `supabase/functions/_shared/vertalPersonaV3.ts` (puro): flag, bloco de prompt (`withPersonaV3`), `finishPersonaV3Turn`
  (recusa, "preparei", linha de status), `personaV3ScrubVibeStep`, `vibeProgressLabel`, `guardVibeFileClaims`.
- `creative-router` (`agent_chat`): `personaV3On = personaV2On && personaV3Allowed(...)`; bloco no fim do prompt;
  acabamento depois da v2.1; resposta leva `persona_v3: true`.
- `vibe-code-agent`: `personaV3User`; marca branca no `send()`; `guardVibeFileClaims` no resumo final.
- Cliente: `src/lib/chatAgent/personaV3Client.ts`; `useVertalChat` (recusa vale no pedido, progresso, 1 nova tentativa),
  `runAction.runVibeCode` (`onProgress`), `vibeBridge.readStreamText` (`onChunk` opcional), `vibeConversationScope`
  (`includeChatHandoffs`), `useVibeConversations`.
- Nada muda em `/builder` (VERTAL FLOW AI, `generate-code`), no roteamento de modelos, nos preços ou nas tabelas (sem migração).

## Flags

| Onde | Chave | Valor | Efeito |
|---|---|---|---|
| Edge (secret próprio ou `VERTAL_GPU_CONFIG`; o secret vence) | `VERTAL_PERSONA_V3_ENABLED` | `"true"` | liga. Sem valor = desligada para todos |
| | `VERTAL_PERSONA_V3_USER_IDS` | vazio | só a conta do Laércio (`5441b397-…`) |
| | | `"*"` | todos (decisão do Laércio) |
| Cliente (`.env.production`) | `VITE_VERTAL_PERSONA_V3` | `true` | liga no navegador |
| | `VITE_VERTAL_PERSONA_V3_USER_IDS` | vazio / `*` | só ele / todos |

No chat a v3 só vale para quem também está na v2.

**Desligar na hora (sem deploy):** `VERTAL_PERSONA_V3_ENABLED` = `"false"` no `VERTAL_GPU_CONFIG`. No navegador:
`VITE_VERTAL_PERSONA_V3=false` no `.env.production` (um PR de uma linha). Desligada, prompt, resposta, passos e lista ficam
como antes.

## Testes

`src/test/vertal-persona-v3.test.ts`: um teste por bug do teste ao vivo (recusa repetida, "Anotado" antes do OK,
progresso, marca branca nos passos, resumo com arquivo não gravado, "tente de novo", conversa do chat fora da lista),
flag/allowlist no servidor e no cliente, "desligada = igual".

## v3.1 — ajustes do re-teste ao vivo (05/12/2026 ~15:30)

Re-teste com a v3 ligada (10 prompts): 11 de 14 comportamentos ok. O que a v3.1 ajusta (mesma flag):

- Pergunta em inglês respondida em português ("what's the capital of Australia?" → "Canberra — não Sydney…"): fora do
  português, o fim do prompt ganha a linha de idioma (`personaV3LangHint`).
- Compra de domínio sem preço: depois de uma busca que não trouxe valor, a resposta final ficava sem preço. Agora entra
  "Preço estimado: .com.br ~R$ 40/ano · .com ~US$ 12/ano (o valor exato aparece na página antes de pagar)." antes de
  "Quem compra é você…"; sai "Não consigo finalizar a compra…" (o botão leva à compra).
- Pergunta por detalhe que falta sem sugestão ("quero um lembrete" → só exemplo): o bloco do prompt pede a opção sugerida
  na própria pergunta ("Lembrete de quê? Sugiro amanhã às 9h — pode ser?").
- Rótulo de progresso mostrava o texto do plano do modelo; agora "Vibe Code: planejando".

Fora do escopo da v3 (anotado, não mudado): /creative/chat reabre a última conversa (comportamento do PR #408, pedido
dele); conversa do Vibe Code vinda do chat sem projeto adota o projeto ativo do navegador (vínculo de projeto #415/#416).
