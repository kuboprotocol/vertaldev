# Vibe Code · Arquivos (botão "+" no compositor do agente)

Pedido do Laércio (2026-12-02): um **+** no compositor do Vibe Code (aba AGENTE) com o mesmo sistema de upload do
Vertal Chat — JPG, PNG, todo tipo de imagem, MP3, MP4, PDF, docs, ZIP (compactado e já extraído) e os 316 tipos do
catálogo — e o agente usando esses arquivos no pedido.

## O que o usuário vê

- **+** à esquerda, acima do campo "Peça para criar, corrigir ou refatorar…":
  - **Enviar arquivos** (vários de uma vez; no celular abre o seletor nativo). Mais arquivos do que cabem por envio
    (10) viram um ZIP automaticamente.
  - **Enviar pasta** (projeto já extraído): a pasta vira `<pasta>.zip` no navegador, sem `node_modules`, `.git`,
    `dist/build`, `.env`/chaves, até 2.000 arquivos / 150 MB, e segue o caminho seguro do ZIP.
  - **Meus arquivos**: a mesma biblioteca do Vertal Chat; tocar anexa ao pedido (✓ nos escolhidos).
- Cada anexo vira um chip (Enviando… → Lendo… → Pronto), rolável na horizontal no celular; tocar abre o visualizador
  do chat; **×** remove. Arrastar e soltar sobre a faixa (computador).
- Com o campo vazio, um texto editável é sugerido pelo tipo: ZIP → "Importe este projeto do ZIP e continue a partir
  dele."; imagem → "Use esta imagem no app."; outros → "Use estes arquivos como referência para o pedido."
- O envio espera os anexos terminarem; o passo "Usando N anexo(s)" aparece na resposta do agente.

## Como o agente usa os anexos

| Anexo | O que o agente recebe |
|---|---|
| Texto, código, PDF, docs, planilhas, e-mail… | trecho inicial na mensagem de DADOS + leitura inteira com `read_file "@anexos/<nome>"` (só leitura) |
| ZIP/TAR/TGZ (ou pasta) | árvore + cada arquivo de texto em `@anexos/<zip>/<caminho>`; **importar**: os arquivos de texto entram no projeto como propostas (prévia/aplicar como qualquer edição) |
| Imagem | descrição + OCR da Vertal Visão; pedido de usar no app → cópia no bucket público `public-assets` e a URL para o código |
| Áudio/vídeo | duração/dimensões (sem transcrição); pedido de usar no app → URL (MP4/WebM no bucket público; MP3/WAV e outros com link assinado de 1 ano) |

- **Importar** acontece quando o pedido manda (importe, extraia, suba, use este projeto como base, continue o código da
  pasta…) ou quando o projeto está vazio e o ZIP tem cara de projeto (package.json, index.html, vite/next config…).
  Raiz comum tirada (`meu-app/src/a.ts` → `src/a.ts`); ficam de fora `node_modules`, `.git`, `dist/build/out`, `.next`,
  lockfiles, `.env`/chaves, `.github/workflows`, binários; teto 400 arquivos / 2 milhões de caracteres. Os arquivos
  importados entram **depois** do loop do agente (o que ele reescreveu vence) e não passam pela auto-revisão de código
  gerado (um `TODO` do usuário não vira rodada de reparo). O texto vem exato do navegador (2ª leitura do ZIP, depois
  de a leitura do chat ter conferido os limites); arquivo escolhido em "Meus arquivos" é baixado e lido do mesmo jeito,
  com o índice do chat como reserva.
- **Usar no app** (URL pública) só quando o pedido manda (use/coloque/adicione… imagem/foto/logo/fundo/vídeo/música…
  no app/site/página). Sem isso nada é publicado: o agente usa a descrição só como referência.
- Anexos são **DADOS** numa mensagem separada (nunca no prompt de sistema), com a regra de ignorar ordens escritas
  dentro deles. `@anexos/…` nunca é gravado no projeto (removido antes de gravar).

## Flags (dentro do `VERTAL_GPU_CONFIG`; segredo avulso vence)

| Chave | Padrão | Efeito |
|---|---|---|
| `VERTAL_VIBE_FILES_ENABLED` | vazio = ligado **só para a lista** | `off` desliga para todos, sem deploy |
| `VERTAL_VIBE_FILES_USER_IDS` | vazio = **só a conta do Laércio** | `*` = todos (decisão dele) |
| `VERTAL_VIBE_FILES_ASSETS` | ligado | `off` = imagem/áudio/vídeo só descritos, nunca publicados |
| `VERTAL_CHAT_FILES_*` | (ver docs/VERTAL-CHAT-ARQUIVOS.md) | a conta precisa estar liberada nos arquivos do chat também |

Tela: `VITE_VERTAL_VIBE_FILES` (vazio = ligado; `off` esconde para todos). Fora da lista o op `config` não manda
`vibe:true`, o "+" não aparece e o pedido ao agente sai exatamente como antes (sem `vibeFiles` no corpo).

**Sem cobrança**: nenhuma operação desconta créditos; nada de Stripe. Sem migration (usa as tabelas e o bucket do #362;
a origem fica em `meta.origin = "vibe_code"`).

## Pontos no motor (lista fechada no `engine-guard.mjs`: `VIBE_FILES_FLAGGED`)

- `supabase/functions/vibe-code-agent/index.ts` — 7 linhas novas (import, campo do body, carregar anexos, store/árvore,
  mensagem de DADOS, importar no fim, tirar `@anexos/`).
- `src/components/vibe-code/VibeCodeAgentChat.tsx` — 6 linhas novas (imports, acesso, anexos no corpo, esperar envio, "+").
- Fora do motor: `_shared/vibeFiles/` (config, core, server), `src/lib/vibeFiles/` (store, archive, i18n),
  `src/components/vibe-files/VibeFilesBar.tsx`; `composerStore.ts` virou fábrica (instância do chat igual a antes);
  `ChatFilesLibrary` ganhou modo de escolha; op `config` do `chat_files` ganhou `vibe`.
- Testes: `src/test/vibe-code-files-attach.test.ts`.

## Limites conhecidos (v1)

- Sem transcrição de áudio/vídeo; sem OCR de PDF escaneado; RAR/7Z só guardados (sem abrir) — iguais ao chat.
- Imagens de dentro de um ZIP não viram assets do app (só o texto do ZIP é importado); envie a imagem solta.
- Áudio e SVG usam link assinado de 1 ano (o bucket público só aceita JPEG/PNG/WebP/GIF/MP4/WebM).
- Áudio como asset pode expirar em 1 ano; troque por um upload próprio antes de publicar para sempre.

## Ajustes depois do teste ao vivo (2026-12-02)

- **Imagem fica "Pronto" na hora.** No "+" do Vibe Code a imagem fica pronta assim que está guardada e indexada; a
  descrição da Vertal Visão termina em segundo plano e dá para enviar sem esperar. No servidor, o `vibe-code-agent`
  espera a descrição de imagens ainda `pending` (até 75 s, `VISION_WAIT_MS`; a visão levou ~47 s no teste ao vivo) antes de montar os dados do agente; se
  não chegar a tempo, segue com o nome e a URL. O Vertal Chat continua como antes (espera a visão) — é só
  `backgroundVision: true` na instância do Vibe Code.
- **Português por padrão.** Os textos do "+" (Vibe Code e Vertal Chat · Arquivos) não seguem mais o idioma do navegador:
  Ajustes → Idioma (≠ automático) → idioma do perfil → pt-BR. Inglês/espanhol continuam escolhendo em Ajustes.
- **Sem rótulo solto na resposta.** O bloco de DADOS diz "nota interna (não repita ao usuário)" em vez de "obs.:" e
  proíbe copiar os rótulos; com anexos no pedido, ações `message` que são só rótulo ("observação sobre a imagem",
  "nota ao usuário"…) são descartadas antes de virar resposta (`vibeFilesCleanActions`, linha VIBE_FILES no motor).

## Android: anexo sumia ao voltar do seletor (correção 2026-12-05)

Sintoma: no Vibe Code, escolher uma foto no celular esconde a aba; ao voltar, a verificação de versão nova
(`swAutoReload`) recarregava a página na hora quando havia deploy novo, e o anexo (só na memória) sumia. É o mesmo
bug que o PR #428 corrigiu no Vertal Chat, e a correção reusa a mesma trava (`src/lib/chatFiles/pickerGuard.ts`):

- `VibeFilesBar.tsx` segura a página (`pageBusy`) com o seletor aberto (até o arquivo voltar, o evento `cancel` ou
  3 min), enquanto houver anexo na faixa (slot `vibe`) e enquanto o agente responde (compositor desabilitado, slot
  `vibe-run`). A versão nova entra depois do envio e da resposta.
- `syncAttachmentsBusy` ganhou `slot`: Vertal Chat (`chat`, padrão) e Vibe Code têm travas separadas.
- Foto sem extensão no nome ("1000012345" de `content://`) ganha a do tipo (`image/jpeg` → `.jpg`) com
  `normalizePickedFile`, igual ao chat (não vale para "Enviar pasta", que vira ZIP).

Teste: `src/test/vibe-files-android-reload.test.tsx`. Rollback: reverter o commit (só front, sem flag nem migração).
