# Atitude Vertal v2 (Vertal Chat)

Segunda versão da camada de persona do **Vertal Chat**, feita a partir de um teste ao vivo em 30/11/2026
(10 prompts curtos em uma conversa nova). Fatos, idioma (pt/en/es), marca branca na resposta e o fluxo
Vibe Code + Vertal AI já estavam bons; o que faltava era agir como um agente de verdade:

| Caso do teste | Antes | Com a v2 |
|---|---|---|
| "me recomenda um restaurante" | "Para te recomendar…, preciso de algumas informações." + 3 perguntas sem sugestão | até 2 perguntas, cada uma já com a opção provável; nada de perguntar o que as ferramentas descobrem; guarda tira o preâmbulo |
| "manda um email pro meu cliente…" | pediu o endereço antes de mostrar qualquer coisa | rascunho completo primeiro, pergunta só o destinatário, envio só pelo cartão de aprovação, nunca inventa endereço |
| "compra um domínio pra mim" | "Não consigo…" + manda para sites de terceiros | faz a parte possível (disponibilidade/preço reais), mostra o total e pede o sinal verde no cartão |
| "liga pro meu dentista…" | "Você pode agendar diretamente com ele." | diz em uma frase que não liga e oferece na hora a alternativa real (rascunhar a mensagem, achar o contato, lembrete) |
| payload do `agent_chat` | levava `provider`/`model` do motor | sem esses campos (marca branca também na rede) |

## Como funciona

- Código: `supabase/functions/_shared/vertalPersonaV2.ts` (módulo puro).
  - `PERSONA_V2_CHAT`: bloco de persona (texto original da Vertal). No `buildAgentSystemPrompt`
    (`_shared/chatAgent.ts`) ele **substitui** o bloco v1 logo após a PERSONA, só se couber no orçamento
    (`AGENT_PROMPT_BUDGET`); se não couber, volta para a v1 (nunca derruba ferramentas).
  - `guardPersonaV2Reply`: guarda determinística na resposta final — troca nome de motor/fornecedor por
    "Vertal" (a menos que o próprio usuário tenha citado), tira abertura vazia ("Ótima pergunta!",
    "Claro! Fico feliz em ajudar"), o preâmbulo "preciso de algumas informações" e frases "tente novamente".
    Nunca devolve resposta vazia.
  - `stripEngineFields`: tira `provider`/`model` do JSON do `agent_chat`.
- `creative-router` (`agent_chat`): calcula `personaV2On` (não vale para pedidos delegados do Vibe Code),
  passa `personaV2: true` ao prompt, aplica a guarda e limpa o payload.

## Flag (dentro do `VERTAL_GPU_CONFIG` ou secret próprio; o secret próprio vence)

| Chave | Valor | Efeito |
|---|---|---|
| `VERTAL_PERSONA_V2_ENABLED` | `"true"` | liga. Sem valor = **desligada para todos** |
| `VERTAL_PERSONA_V2_USER_IDS` | vazio/ausente | só a conta do Laércio (`5441b397-…`) |
| | `"uuid1,uuid2"` | só esses usuários |
| | `"*"` | todos (decisão do Laércio) |

Desligar na hora: `VERTAL_PERSONA_V2_ENABLED` = `"false"` (ou remover a chave). Fora da allowlist, prompt,
resposta e payload ficam byte a byte como antes.

## Testes

`src/test/vertal-persona-v2.test.ts` — um teste por bug do teste ao vivo (preâmbulo, nome de motor,
abertura vazia, "tente novamente", payload), flag/allowlist, prompt igual sem flag e dentro do orçamento.
Re-teste manual: os mesmos 10 prompts em uma conversa nova do Vertal Chat.
