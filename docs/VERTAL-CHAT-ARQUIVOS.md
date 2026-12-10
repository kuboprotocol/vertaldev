# Vertal Chat · Arquivos

Botão **+ → Enviar arquivos** no compositor do Vertal Chat: o usuário envia ZIP, PDF, JPG/JPEG e mais **473 tipos**
(catálogo único em `supabase/functions/_shared/chatFiles/catalog.ts`), abre/pré-visualiza qualquer um deles no próprio
chat, os arquivos ficam guardados, e o chat consulta esses arquivos (e os documentos que ele mesmo cria) sempre que
precisar, em qualquer conversa.

Status: **PR em draft**. Nada aplicado, nada publicado. Ver "Para ligar".

## O que o usuário vê

- **+ → Enviar arquivos** (seleção múltipla; no Android abre o seletor nativo) e **+ → Meus arquivos** (biblioteca).
- Arrastar e soltar em qualquer lugar da tela do chat (computador).
- Cada arquivo vira um cartão acima do campo de texto: *Enviando… → Lendo… → Pronto* (ou *Guardado para baixar*,
  *Bloqueado por segurança*). Com o campo vazio, o chat sugere um texto editável ("Leia este arquivo e me diga o que tem nele.").
- Na conversa, a mensagem mostra os cartões dos arquivos; tocar abre o visualizador, com **Baixar** e **Apagar**.
- Textos da tela em pt-BR/en/es, seguindo o idioma do app (mesma regra do Clonador de voz).

## Visualizador (abre tudo, com "Baixar" de reserva)

| Tipo | Como abre |
|---|---|
| PDF | páginas desenhadas com o pdfjs (funciona no Android, onde iframe de PDF não abre) |
| Imagens (jpg, png, gif, webp, avif, bmp, ico, svg) | `<img>`; SVG em `<img>` não roda scripts. HEIC/TIFF: aviso + Baixar quando o navegador não decodifica |
| Texto e código (~120 extensões) | destaque de sintaxe próprio (spans, nunca `innerHTML`) |
| Markdown | `ChatMarkdown` do chat |
| CSV/TSV/XLSX/XLS/ODS | tabela (200 linhas, 40 colunas da 1ª aba) |
| Word/PowerPoint (docx, pptx) | importadores do Vertal Office (mesmos do Notebook/Office) |
| ODT/ODP | texto do `content.xml` |
| HTML | iframe com `sandbox=""` (sem scripts, sem mesma origem) + CSP `default-src 'none'` |
| Áudio e vídeo | players nativos |
| ZIP/TAR/GZ/TGZ/EPUB | árvore com os arquivos de dentro; os lidos abrem (imagem/PDF de dentro de ZIP saem do próprio ZIP) |
| E-mail (.eml) | cabeçalhos + texto |
| Fontes | amostra com a fonte |
| Outros (psd, dwg, 7z, rar, exe…) | aviso claro + Baixar |

## Como funciona

```
navegador                                   creative-router (tool "chat_files", grátis)        Postgres / Storage
─────────                                   ──────────────────────────────────────────        ──────────────────
upload → bucket chat-files/<user_id>/…  ─►  register: confere dono do caminho, tamanho real,  vertal_chat_files
lê o texto (pdfjs, xlsx, jszip,              primeiros bytes (programa disfarçado → apaga),    vertal_chat_file_chunks
importadores do Office, EPUB, EML, RTF)      cota, limites; lê sozinho txt/código/html/eml/rtf  (tsvector 'simple')
imagem → JPEG reduzido ───────────────►  describe_image: Vertal Visão (descrição + OCR)
compactado → arquivos de dentro ─────────►  register (parent_id): filhos pesquisáveis
agente: {"tool":"files",…} ──────────────►  list / search (BM25) / read (por partes)
artefato criado pelo chat ───────────────►  register source=chat_generated (mesma linha a cada edição)
```

- **Por que o texto é lido no navegador**: edge functions têm teto de CPU/memória por pedido; PDF grande ou ZIP
  estouraria. O navegador faz isso de graça com as bibliotecas que o app já tem (pdfjs-dist, xlsx, jszip). O servidor não
  confia no navegador para segurança (ver abaixo); o texto só pode "envenenar" os arquivos do próprio usuário.
- **Nenhuma edge function nova** (projeto no teto): tudo é a rota `chat_files` dentro do `creative-router`
  (`if (body?.tool === "chat_files")`, antes da cobrança).
- **Reuso**: catálogo único compartilhado front/servidor (padrão do `chatAgent.ts`), importadores do Vertal Office,
  extração de planilha do PR #300, Vertal Visão (`multimodalChat` de `vertalCodeAi/senses.ts`), índice de texto como na
  memória do chat (`tsvector`), limite por usuário (`enforceRateLimit`), padrão de flags no `VERTAL_GPU_CONFIG`.
- **Busca**: não há caminho de embeddings no projeto hoje, então é palavras-chave: o Postgres filtra (`tsvector 'simple'`,
  vale para qualquer idioma) e o servidor ordena com **BM25** (+ bônus pelo nome do arquivo). Reserva com `ilike` para
  pedaços de código/números.
- **Orçamento do prompt**: a ferramenta `files` (≈ 500 caracteres) só entra no prompt com a flag ligada para a conta E a
  conversa falando de arquivos. Leitura devolve ≤ 5.000 caracteres por vez; busca 6 trechos de ≤ 700. A mensagem atual
  leva até 3 trechos iniciais de 1.200 caracteres (o agente responde sobre um arquivo pequeno sem rodada extra).
- **Sem "diga continue"** (regras do PR #361): arquivo longo é lido em partes pelo próprio agente (`"part": N`); a regra
  do prompt proíbe pedir ao usuário para continuar.
- **Criados pelo chat**: documento → `.md`, planilha → `.csv`, apresentação/ebook → `.md`, e-mail → `.txt`, app → `.html`,
  Canvas → `.json`, resposta de API → `.txt`, imagem/design → `.txt` com o pedido. Editar o mesmo artefato (mesmo id)
  substitui a versão anterior. Ficam pesquisáveis em todas as conversas.

## Segurança

- **Isolamento por usuário**: bucket privado; política RLS só deixa o navegador enviar/ler/apagar em `<user_id>/…`;
  tabelas com RLS (o usuário só lê as próprias linhas; escrita só pelo service role). O servidor filtra `user_id` em toda
  consulta e confere `ownsPath` em todo registro.
- **MIME sniffing** (`sniff.ts`): programa (MZ/ELF/Mach-O/WASM) com extensão de foto/documento/texto → **apagado**;
  conteúdo que não bate com a extensão → só para baixar; executáveis declarados → só para baixar.
- **Nada é executado**: HTML/SVG viram texto para a IA; HTML abre em iframe sem scripts; SVG em `<img>`; código é só
  texto colorido.
- **Zip bomb** (`archive.ts` + `extract.ts`): limite de arquivos (500), total descompactado (200 MB), profundidade (2),
  taxa de compressão por arquivo (200×; 2000× ou total declarado 20× acima do limite = bomba, nada é lido), caminhos
  perigosos (`..`, absolutos) ignorados, e um contador de bytes descompactados **de verdade** (o cabeçalho pode mentir).
- Cota por conta (2 GB), tamanho por arquivo (50 MB; o bucket também limita), 10 arquivos por envio, limite de pedidos
  por minuto. Antivírus de assinatura não foi adicionado (não há serviço no projeto): ver decisões.

## Flags

Servidor — chaves dentro do segredo `VERTAL_GPU_CONFIG` (o projeto está no teto de 100 segredos; segredo avulso com o
mesmo nome vence):

| Chave | Padrão | Efeito |
|---|---|---|
| `VERTAL_CHAT_FILES_ENABLED` | vazio = ligado **só para a allowlist** | `off` desliga para todos na hora |
| `VERTAL_CHAT_FILES_USER_IDS` | vazio = **só a conta do Laércio** | lista de uuids; `*` = todos (decisão dele) |
| `VERTAL_CHAT_FILES_MAX_MB` | 50 | por arquivo (teto 500; o bucket está em 50 MB) |
| `VERTAL_CHAT_FILES_MAX_FILES` | 10 | por envio |
| `VERTAL_CHAT_FILES_QUOTA_MB` | 2048 | espaço por conta |
| `VERTAL_CHAT_FILES_MAX_TEXT_CHARS` | 400000 | texto guardado por arquivo |
| `VERTAL_CHAT_FILES_VISION` | ligado | `off` = imagens só guardadas |
| `VERTAL_CHAT_FILES_VISION_MODEL` | o da Vertal Visão | modelo da reserva (OpenRouter) |
| `VERTAL_CHAT_FILES_VISION_ORDER` | `fast` | `fast` = reserva rápida primeiro, GPU própria só se ela falhar; `own` = própria primeiro (antigo) |
| `VERTAL_CHAT_FILES_VISION_TIMEOUT_S` | 20 | prazo de cada tentativa da visão (5–60 s) |
| `VERTAL_CHAT_FILES_ZIP_MAX_ENTRIES` / `_ZIP_MAX_MB` / `_ZIP_MAX_DEPTH` / `_ZIP_MAX_RATIO` | 500 / 200 / 2 / 200 | limites de compactados |

Tela — `VITE_VERTAL_CHAT_FILES` (vazio = ligado; quem decide é a allowlist do servidor; `off` esconde para todos).
Fora da allowlist o servidor responde `{enabled:false}`/404 e **nada muda** no chat: sem botão, prompt byte a byte igual,
ação `files` removida.

**Custo**: nenhuma operação cobra créditos. Custo real para a Vertal: Storage (~US$ 0,021/GB/mês) e leitura de imagem
pela Vertal Visão (modelo próprio quando configurado; senão a reserva barata, ~US$ 0,0002–0,001 por imagem).
**Proposta de preço** (decisão do Laércio): enviar, abrir e buscar grátis até a cota; leitura de imagem pela Vertal Visão
no Pricing v2 (custo × 1,69 com piso) ≈ 1 crédito a cada 20 imagens; acima de 2 GB, 1 crédito por GB/mês.

## Arquivos

- `supabase/functions/_shared/chatFiles/` — `catalog.ts` (tipos), `sniff.ts`, `config.ts`, `text.ts` (partes/BM25),
  `archive.ts` (ZIP/TAR/EML/RTF/HTML), `prompt.ts` (ferramenta + anexos), `handler.ts` (ops), `store.ts` (Supabase),
  `server.ts` (Deno).
- `src/lib/chatFiles/` — `client.ts`, `extract.ts`, `composerStore.ts`, `agentTool.ts`, `autosave.ts`, `i18n.ts`,
  `paths.ts`, `highlight.ts`.
- `src/components/vertal-chat/files/` — compositor, visualizador, biblioteca, cartões na mensagem.
- Motor (só linhas novas, todas marcadas `CHAT_FILES`, lista fechada no `engine-guard.mjs`): `creative-router/index.ts`
  (7), `_shared/chatAgent.ts` (7), `src/lib/chatAgent/runAction.ts` (3), `VertalChat.tsx` (5). `useVertalChat.ts` não é
  protegido (anexos, nota ao agente, gravação dos artefatos).
- Migration `supabase/migrations/20261129150000_vertal_chat_files.sql` (bucket `chat-files` + 2 tabelas + RLS).
- Testes: `src/test/vertal-chat-files.test.ts` (41).

## Para ligar (precisa do OK do Laércio)

1. Merge do PR → a integração Supabase aplica a migration e o deploy das edge functions sobe o `creative-router`.
2. Pronto para a conta dele (padrões já são "só ele"); nada a mudar no `VERTAL_GPU_CONFIG`.
3. Desligar sem deploy: `VERTAL_CHAT_FILES_ENABLED=off` no `VERTAL_GPU_CONFIG`.

## Limites conhecidos

- RAR/7Z/BZ2/XZ: guardados e baixáveis, sem abrir (sem biblioteca no app).
- .doc/.ppt/.msg antigos: texto parcial (sequências legíveis), sem visualizador.
- Áudio/vídeo: só duração/dimensões (sem transcrição: o caminho "Vertal Ouvir" exige WAV curto; ficou para depois).
- HEIC/TIFF: guardados; visão e prévia só onde o navegador decodifica.
- PDF escaneado (sem texto): guardado, marcado `scanned`; OCR de PDF ficou para depois (a Visão lê imagens, não PDFs).

## Visão rápida (2026-12-03)

Antes, a leitura de qualquer imagem levava ~47 s (até uma de 64×64 px): a GPU própria (Omni no Modal, escala a zero)
era tentada primeiro com prazo de 45 s e, fria, estourava o prazo; só então a reserva respondia em ~2 s. Agora a
reserva rápida vai primeiro (prazo de 20 s por tentativa), a própria fica de reserva, e o tempo de cada tentativa
aparece no log (`[chat-files] visão tentativas …`) e em `meta.vision.ms`. No Vertal Chat o chip da imagem fica
"Pronto" assim que o arquivo está guardado (como no Vibe Code); o envio espera a descrição por no máximo 30 s.

## Android: upload que não segurava (correção 2026-12-05)

Sintoma (Realme/Android, Chrome e app Vertal Dev): no Vertal Chat o "+" → Enviar arquivos não abria o seletor, ou
a foto escolhida sumia do compositor. Causas e correção (`src/lib/chatFiles/pickerGuard.ts`):

1. O menu "+" era um Popover (portal) que chamava `input.click()` num `<input type=file>` com `display:none` e
   fechava no mesmo toque. Agora o menu é próprio (sem portal), as opções são `<label htmlFor>` de inputs sempre
   montados e só visualmente escondidos (`sr-only`), e o menu fecha depois do toque. No celular há também
   "Fotos e vídeos" (`accept="image/*,video/*"`). Mesmo padrão do Vibe Code (PR #411).
2. Ao voltar do seletor, `swAutoReload` pedia atualização do service worker e, com deploy novo, recarregava a página
   na hora: os anexos (só na memória) sumiam. Agora a página fica ocupada (`pageBusy`) com o seletor aberto (até
   `change`/`cancel` ou 3 min) e enquanto houver anexo no compositor; a versão nova entra depois do envio.
3. Foto sem extensão no nome (ex.: `1000012345`, vinda de `content://`) com tipo conhecido ganha a extensão do tipo
   (`image/jpeg` → `.jpg`) para ter prévia e leitura.

Teste: `src/test/vertal-chat-files-android-upload.test.tsx`. Sem migração, sem flag nova, sem mudança no servidor.

## Catálogo v2 + transcrição (2026-12-09)

- Catálogo: 316 → **473 extensões** (RAW de câmera como CR3/RAF/PEF…, JXL/JP2/TGA/EXR, design XCF/KRA/Procreate/Affinity/VSDX,
  3D PLY/DAE/USDZ/3DS/C4D/SKP/IFC, fontes EOT/TTC, áudio APE/WV/AC3/CAF, vídeo VOB/MXF/RM/F4V, compactados LZH/ARJ/LZ4/WIM,
  ebooks LIT/KFX, ~40 linguagens de código a mais, dados científicos Parquet/NPY/HDF5/MAT). Tipos sem leitor ficam guardados e baixáveis.
  `.ts`/`.mts` continuam TypeScript.
- Transcrição de áudio/vídeo: op `transcribe` (Whisper na Groq se um dia houver GROQ_API_KEY — hoje não há; na prática usa o multimodal barato da Vertal Visão, áudio/vídeo inline;
  centavos por hora de áudio, **grátis para o usuário**). Formatos: mp3, m4a, wav, ogg/opus, flac, webm, mp4/m4v, mpeg.
  Até 15 MB (VERTAL_CHAT_FILES_TRANSCRIBE_MAX_MB, teto 100). Desliga com VERTAL_CHAT_FILES_TRANSCRIBE="off".
  Vale para Vertal Chat, Vibe Code e LOUCA (mesmo compositor): o chip mostra "Lendo…/Transcrevendo…" até o texto chegar.
- Ainda fora: abrir RAR/7z (ficam guardados), OCR de PDF escaneado, MOV/MKV/AVI sem transcrição, HEIC sem visão no navegador.
