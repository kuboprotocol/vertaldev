# LOUCA · Crazy Woman Chat (Fase 1)

"The Sweetest Angel with a Devilish Personality." Personagem de chat da Vertal Company, pedida pelo Laércio em 09/12/2026
("Sim" às 20:33 para a Fase 1 dentro do Vertal Dev, só na conta dele). Fonte: Documentação Oficial da LOUCA v1.0.

Rota: `/louca` (vertal.dev/louca). Landing pública: vertal.app/_pages/louca/. Espelho do código: repo privado GitMoon `louca`.

## O que tem na Fase 1

| Parte | Como funciona | Reaproveita |
|---|---|---|
| Chat | Conversa com a LOUCA; histórico só no navegador (localStorage da conta, até 60 mensagens; 16 vão ao modelo). | cadeia de modelos da Vertal AI (opção `code` com esforço baixo + `livre` de reserva, a mesma do Picucho) |
| 5 modos | Anjo Doce, A Louca, Diaba, Dramática, Profissional, com a arte de cada modo (`public/louca/*.webp`). `?modo=diaba` abre direto. | Persona Kit (`PersonaModePicker`) |
| 27 humores | surtada, bipolar, amante, crente, anjo, demônio, extrovertida, chata, gata, medrosa, malandra, mimada, xarope, doida, louca, santa, briguenta, apaixonada, hacker, doutora, engenheira, matemática, linguista, dondoca, abestalhada, rebelde, filósofa. "Surpresa" = ela sorteia a cada resposta. | |
| Controle de personalidade (§14.9, parte) | Humor 0–100, Sarcasmo 0–100, Modo. No Profissional humor e sarcasmo ficam desligados. | Persona Kit (`ToneSlider`) |
| Sempre obedece | Reclama, faz drama, zoa o dono… e entrega. Pedido com cara de tarefa (código, contas, contrato, saúde, estudo) liga o modo sério: resolve primeiro, piada no máximo no fim. | |
| Bíblia e Alcorão | Cita com respeito, com referência; se não tiver certeza da referência, diz. | |
| Idioma | pt-BR por padrão; responde no idioma da mensagem. | |
| Voz | Botão "Ouvir" em cada resposta, com a voz escolhida no Vertal Chat (presets ou Minha voz). Mesmo preço de sempre da voz do chat. | `ChatVoiceReplyButton` (flag VERTAL_CHAT_VOICE_*) |
| Pixel | Só nomes de evento: `LoucaMessage`, `LoucaTopUpClick`. Nunca texto. | `vtrackCustom` |

## Modo Créditos Baixos ("aqueles dias", §14.8)

O servidor lê o saldo que já existe (`subscriptions.edits_limit - edits_used`) e a recarga de referência (maior entrada
positiva dos últimos 30 dias em `credit_transactions`, sem `refund:`/`reward:`; sem nenhuma, o limite do plano).

| Nível | Quando | Ela diz (pt-BR) |
|---|---|---|
| low | saldo ≤ 20% da referência | "Seus créditos estão acabando e você aí achando o quê? Coloca mais créditos, ou quando precisar de mim eu não vou poder te servir." |
| critical | ≤ 5% | "Amor, é sério agora: tá quase zerado…" |
| empty | ≤ 0 | "Acabou. Zero. Nada…" |

Sempre com um toque para a recarga existente (`/pricing`). Também em inglês e espanhol. A LOUCA não cobra nada nesta fase,
então nunca corta uma resposta no meio: o aviso vem junto. Limiares: `VERTAL_LOUCA_LOW_PCTS` (padrão `20,5`).

## Segurança (da documentação)

Sem conteúdo sexual; sem se passar por pessoas reais, empresas ou autoridades; sem assédio, ameaça ou ataque a grupos;
apelidos são de personagem fictícia e nunca zombam de saúde mental real; nada de golpe/malware; não inventa fatos.
Mensagem de crise (autoagressão) larga a personagem e indica CVV 188 / emergência local.

Fora da Fase 1: ligações, Prank Studio, trading, cobrador, ferramentas de cibersegurança, modo sem filtro.

## Servidor

Ação `louca` da edge function `vertal-code-ai` (sem função nova, sem segredo novo, sem migração, sem cobrança):
`status` → `{enabled, modes, moods, credit}`; `chat` (`messages[]`, `mode`, `mood`, `humor`, `sarcasm`, `lang`, `ownerName`)
→ `{reply, mode, mood, serious, crisis, credit, model}`. Código em `supabase/functions/_shared/louca/`
(config, persona, handler); núcleo genérico do crédito baixo em `supabase/functions/_shared/personaKit/lowCredit.ts`.

## Interruptores

| Onde | Chave | Valor | Efeito |
|---|---|---|---|
| `VERTAL_GPU_CONFIG` | `VERTAL_LOUCA_ENABLED` | `"true"` liga | sem a chave: 404 para todos |
| `VERTAL_GPU_CONFIG` | `VERTAL_LOUCA_USER_IDS` | vazio | vazio/ausente = só a conta do Laércio; `"*"` = todos (decisão dele, nunca no `.env.production`) |
| `VERTAL_GPU_CONFIG` | `VERTAL_LOUCA_LOW_PCTS` | (ausente = `20,5`) | limiares do Modo Créditos Baixos |
| `.env.production` | `VITE_VERTAL_LOUCA` | `true` | rota `/louca` (a tela ainda pede liberação do servidor) |

Desligar sem deploy: `VERTAL_LOUCA_ENABLED` = `"false"`.

## Persona Kit (reutilizável no Vertal Chat e no Vibe Code)

`src/components/persona-kit/PersonaKit.tsx`: `PersonaModePicker` (troca de modo com arte), `ToneSlider` (tom 0–100),
`PersonaAvatar` (arte do modo no cabeçalho e nas mensagens), `LowCreditBanner` (aviso + um toque para `/pricing`),
`friendlyError()` (erros comuns em pt-BR com frases próprias por cima). Servidor: `personaKit/lowCredit.ts`
(`lowCreditLevel`, `referenceTopUp`). Nenhuma peça cobra, chama servidor ou depende de flag.

## Arquivos compartilhados tocados (só linhas novas)

- `src/App.tsx`: 2 linhas de import + 1 rota (`isLoucaEnabled()`), marcadas "VERTAL Code AI".
- `supabase/functions/vertal-code-ai/index.ts`: imports + bloco `action === "louca"` antes do Picucho.
- `.env.production`: `VITE_VERTAL_LOUCA`.

Testes: `src/test/louca.test.tsx` (flags, persona, créditos baixos, ação com LLM falso, Persona Kit) + engine-guard.

## Persona Kit no Vertal Chat: aviso de crédito baixo (PR separado)

`<ChatLowCreditSlot>` no fim da conversa do Vertal Chat: relê o saldo depois de cada envio (no máximo 1x por minuto) e, abaixo
de 20% / 5% da recarga de referência ou zerado, mostra o `LowCreditBanner` em voz neutra da Vertal com "Recarregar" → `/pricing`.
Servidor: ação `persona_kit` (op `credit`) do `vertal-code-ai`, só leitura (`readCreditState`, o mesmo da LOUCA).
Interruptores: `VERTAL_CHAT_LOW_CREDIT_ENABLED` / `_USER_IDS` (vazio = só a conta do Laércio) / `_PCTS` no `VERTAL_GPU_CONFIG`;
front `VITE_VERTAL_CHAT_LOW_CREDIT`. Testes: `src/test/chat-low-credit.test.tsx`.
