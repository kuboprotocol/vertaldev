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

## Vibe Code dentro da LOUCA (pedido do Laércio, 09/12/2026: "Que o Vibe Code entre na Louca")

Quando o dono pede para **construir** um app, site, jogo ou projeto de código ("cria um app de tarefas", "build me a snake
game", "hazme una página") — ou toca no botão **Vibe Code** (ícone `</>` ao lado do Enviar) — a LOUCA responde na voz dela
("Deixa comigo, vou construir isso agora, e não reclama do resultado.") e o **Vibe Code de sempre** constrói ali mesmo, com
um cartão na conversa: andamento ao vivo ("Gerando index.html…"), quantos arquivos e **Abrir no Vibe Code**. No fim ela fecha
com outra fala ("Pronto. Tá aí, do jeito que você pediu (ou quase)…"); em erro, "Deu ruim no Vibe Code: … Não foi culpa minha".

| Parte | Como funciona |
|---|---|
| Detecção | No servidor (ação `louca`, op `chat`): verbo de criar + app/site/jogo/página/bot/API/script… (pt, en, es). Pergunta "como crio um app?" não conta. Mensagem de crise nunca vira build. A passagem volta **sem chamar o modelo** (`handoff: {prompt, lang}`). |
| Botão | Com texto: manda direto para o Vibe Code (`vibe: true`). Vazio: escreve "Constrói pra mim: " e foca a caixa. |
| Build | Mesma ponte do Vertal Chat → Vibe Code (`vibeBridge`: origin `vertal_chat`, `mode: "preview"`, leitura do stream, espera do build longo). Nada muda no motor (`vibe-code-agent`). |
| Projeto novo | Cada passagem abre conversa **e** projeto novos: sem `conversationId`, `chatConversationId` ou `projectId` (evita os bugs de reaproveitar app velho: `shouldSeedFromProjectApp` / `attachChatProject` / continuidade do chat). |
| Idioma | O do pedido do dono (mesma detecção do Vibe Code; sem pistas, o do navegador), mandado explícito em `lang`. Não herda o idioma da última conversa do Vertal Chat. |
| Créditos | Os de sempre do Vibe Code, cobrados no servidor dele. A LOUCA não cria preço novo. Sem crédito, o erro do Vibe Code aparece na fala dela e o Modo Créditos Baixos segue valendo. |
| GitMoon | Igual ao Vibe Code de hoje (envio automático da conta, quando ligado). |
| Celular / APK | Tudo na mesma aba (WebView do APK, sem pop-up): o cartão e o link abrem `/vibe-code?conversation=<id>&from=louca`; no Vibe Code aparece o botão flutuante **Voltar pra LOUCA** (fica na aba até ele voltar). |
| Página recarregada | O build segue no Vibe Code; o cartão vira "interrompido" com o link da conversa (se ela já tinha aberto). |
| Um de cada vez | Pedido novo de build com outro rodando: "Um build de cada vez, dono. Espera esse terminar." |
| Pixel | `LoucaVibeHandoff` (só o nome do evento). |

Interruptores (dentro do `VERTAL_GPU_CONFIG`; exige a LOUCA liberada para a pessoa):

| Chave | Valor | Efeito |
|---|---|---|
| `VERTAL_LOUCA_VIBECODE_ENABLED` | `"true"` liga | sem a chave/`"false"`: a LOUCA conversa como antes, sem botão e sem passagem |
| `VERTAL_LOUCA_VIBECODE_USER_IDS` | vazio | vazio/ausente = só a conta do Laércio; `"*"` = todos (decisão dele) |

Sem flag nova no front: o botão só aparece quando o servidor diz `vibeCode: true` no `status`.
Desligar sem deploy: `VERTAL_LOUCA_VIBECODE_ENABLED` = `"false"`.

Código: `supabase/functions/_shared/louca/vibe.ts` (flag, detecção, falas pt/en/es), `src/lib/louca/vibe.ts` (chamada ao
Vibe Code), `src/components/louca/LoucaBackBar.tsx` (volta), `src/pages/VibeCodePage.tsx` (1 linha: monta a volta).
Testes: `src/test/louca-vibecode.test.tsx`.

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

## "+" de anexos (2026-12-09)

Botão **+** ao lado do campo: Câmera (capture), Foto/Imagem, Vídeo, Documento, Arquivo (qualquer um dos 473 tipos) e
Meus arquivos; vários arquivos por vez; chips com Enviando → Lendo/Transcrevendo → Pronto. Reaproveita o Vertal Chat ·
Arquivos inteiro (bucket privado chat-files, mesmo "Meus arquivos", limites 50 MB/arquivo, 2 GB/conta, 10 por envio).
O servidor (ação `louca`, `files:[ids]`) monta um bloco de DADOS com o texto dos anexos (PDF/Office/código, descrição
das imagens pela Vertal Visão, arquivos de dentro do ZIP, transcrição de áudio/vídeo) e cola na última mensagem; a
persona continua. Com anexo, só o botão Vibe Code manda para o Vibe Code (ela lê o arquivo em vez de virar build).
Flags: VERTAL_LOUCA_FILES_ENABLED ("off" desliga) / VERTAL_LOUCA_FILES_USER_IDS (vazio = só a conta do Laércio),
mais VERTAL_CHAT_FILES_*. Sem cobrança. Código: _shared/louca/files.ts, src/lib/louca/files.ts, LoucaFilesBar.tsx.

## Navegador na nuvem (VERTAL_LOUCA_NAVIGATOR_*)
A LOUCA usa **o mesmo Vertal Navigator** do Vertal Chat e do Vibe Code (Worker `/api/navigator/*`, sandbox E2B
`vertal-browser`, navd, tela ao vivo, várias abas, leitura da página, Cofre, cookies guardados, código 2FA, caixinha
“Não sou um robô”, “Assumir controle” e a trava de pagamento). Sem navegador novo, sem template novo, sem preço novo:
os minutos de sempre do Navigator.

- Flags no `VERTAL_GPU_CONFIG`: `VERTAL_LOUCA_NAVIGATOR_ENABLED` (`"true"` liga) e `VERTAL_LOUCA_NAVIGATOR_USER_IDS`
  (vazio = só a conta do Laércio; `"*"` = todos que a LOUCA libera — decisão dele). Sem flag de build no front.
- Pedido: `/navegar …` ou verbo de abrir/acessar/ler + site (“abra example.com e me diga o título”), ou as pistas do
  Vertal Chat (“navegue”, “entre no site…”). Pedido de construir continua indo para o Vibe Code. Crise, anexos e o botão
  `</>` nunca abrem o navegador. Lógica: `supabase/functions/_shared/louca/navigator.ts`.
- A ação `louca` só faz a passagem quando a tela diz que mostra o cartão (`navigator: true`, enviado por vertal.dev/louca).
  Ela responde SEM chamar o modelo, com a fala do modo (pt/en/es) e `navigator: { task, url?, lang }`; a página roda
  `runNavigatorTask` (store de sempre) e mostra o `VibeNavigatorCard` (o mesmo cartão ao vivo do Vibe Code) na mensagem
  dela. Cartão rodando ao recarregar vira “cancelado” (a sessão segue no Vertal; Atividade mostra tudo).
- Os apps próprios (louca.vertal.dev e Picucho) não mandam `navigator: true` pelo proxy: eles detectam o pedido e chamam o
  Navigator pela ponte deles (`/api/navegador/*` → service binding para o Worker `vertaldev`, com a sessão Vertal do
  usuário). Ver `app/docs/NAVEGADOR.md` no repo GitMoon `louca` e `docs/NAVEGADOR.md` no repo GitMoon `picucho`.
- Desligar: `VERTAL_LOUCA_NAVIGATOR_ENABLED` = `"false"` (ou remover a chave).

## Agente de jogos (GAME_AGENTS, 2026-12-11)

Um pedido de construir que é um jogo ("faz um jogo de aventura com uma tartaruga"; não jogo da velha/quiz/2D) volta com
`handoff.game` quando o agente de jogos está liberado para a LOUCA (`VERTAL_GAME_AGENT_*` + a allowlist da LOUCA, só as contas
do Laércio). A tela chama o agente de jogos (`src/lib/louca/game.ts`, agente `louca`): Vibe Code de sempre com o Vertal Game
Kit, espera o build, roda o self-test do servidor e mostra o mesmo cartão do Vibe Code com a linha do self-test. Créditos: os do
Vibe Code de sempre (as contas admin dele não pagam, como hoje). Fora da lista → a passagem de sempre. Ver docs/GAME-AGENTS.md.
