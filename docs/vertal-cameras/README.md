# Vertal Câmeras (fase 1)

Conector universal de câmeras do Vertal Dev. Qualquer câmera vira uma "câmera Vertal" e o Vertal Chat faz o que o
cliente pede: gravar (vídeo, áudio ou os dois), descrever o que está acontecendo, transcrever, avisar e mandar por
e-mail. Pedido do Laércio em 05/12/2026. Integrado ao Vigia de Mesas (as câmeras conectadas viram fonte dele).

Tudo **aditivo** e **desligado por padrão**. Nada muda no motor/prompts/modelos do Vibe Code.

## Telas

| Rota | O que é | Login |
|---|---|---|
| `/creative/cameras` | Hub: Câmeras (ao vivo, foto, descrever, mapear, gravar), Conectar (QR/código e Ponte), Modelos, Regras, Gravações, Privacidade | sim (allowlist) |
| `/creative/cameras?chat=1` | O mesmo Vertal Chat com sugestões de câmeras | sim |
| `/cameras/transmitir` | Transmissor: o aparelho que vira câmera (celular, PC, notebook, TV com câmera) | **não** (o QR é o convite; o dono aprova) |
| `/creative/vigia-mesas?camera=<id>` | Vigia de Mesas com a câmera conectada como fonte | sim |

## Como cada tipo de câmera entra

1. **Aparelho com navegador** (celular, computador, notebook, TV): o Hub gera um código de 8 letras (10 min) e o QR
   com `/cameras/transmitir?c=CÓDIGO`. O aparelho abre a câmera (`getUserMedia`), manda um pedido e os dois lados
   mostram os mesmos 4 números. O **dono aprova** no Hub. Áudio só é pedido ao aparelho se o dono liberou (e só
   depois da confirmação de áudio).
   - **TV**: a maioria não tem câmera ou bloqueia a câmera no navegador. Funciona em TV Android/Google TV com câmera
     USB e navegador que libere a câmera. A tela diz isso.
2. **Câmeras de segurança / DVR / NVR** (RTSP, ONVIF): a **Vertal Camera Bridge** (`tools/vertal-camera-bridge`)
   roda na mesma rede (Windows, Linux/Raspberry Pi ou Docker). Ela usa o go2rtc (MIT) para ler as câmeras e falar
   WebRTC, descobre câmeras ONVIF, tem modelos de URL (Intelbras, Hikvision, Dahua, Tapo, ONVIF, RTSP genérico) e
   **só conecta para fora** (sem abrir porta). Senhas das câmeras ficam só na Ponte. Pareia com o mesmo código.

## Como funciona por dentro

- **Sinalização**: Supabase Realtime Broadcast (já usado no metaverso). O canal de cada câmera é
  `SHA-256(chave da sala)`; a chave (256 bits) só existe no Hub e na câmera. A câmera só responde a quem prova ter a
  chave (`viewerProof`, nonce de uso único). Nada de imagem passa pelo Realtime.
- **Vídeo**: WebRTC ponta a ponta (DTLS-SRTP). Quem assiste faz a oferta (recvonly); a câmera responde. Sem
  "trickle" (candidatos juntos), o mesmo protocolo serve para o navegador e para o go2rtc
  (`POST /api/webrtc?src=…`, `{type,sdp}`). STUN público (Google + Cloudflare). **Sem TURN**, redes com NAT
  simétrico (parte do 4G/5G e redes corporativas) podem não conectar: `VITE_VERTAL_CAMERAS_TURN` aceita servidores
  TURN (decisão/custo do Laércio; ver abaixo).
- **Gravação**: `MediaRecorder` no navegador do Hub, guardada no IndexedDB **deste navegador**, em trechos de 10 min.
  Baixar/apagar em Gravações. Apagadas sozinhas depois do prazo do checklist (1–90 dias). **Nada sobe para a nuvem.**
- **Mapear**: contagem de pessoas com o mesmo detector do Vigia de Mesas (MediaPipe + EfficientDet-Lite0, no
  aparelho), movimento por diferença de quadros e, com áudio liberado, conversas por volume. Sem rosto, sem identificar.
- **Regras**: "toda conversa → e-mail para X", "avisar quando alguém entrar depois das 22h", "mais de N pessoas",
  "movimento", "resumo de hora em hora". Texto livre vira regra (`parseRuleText`) e passa pelo checklist. Fase 1: as
  regras rodam **enquanto o Hub está aberto** naquele navegador.
- **Descrever / transcrever**: a foto (JPEG ≤ 1024 px) ou o áudio (WAV 16 kHz, pedaços de 2 min) vão uma vez para a
  mesma cadeia da Vertal Visão/Ouvir (`multimodalChat`: GPU própria `VERTAL_OWN_OMNI_*` → reserva paga com
  `VERTAL_CODE_AI_ALLOW_PAID`). O prompt proíbe identificar pessoas. Nada é guardado no servidor.
- **E-mail**: Resend já usado no projeto (`RESEND_API_KEY`), remetente `Vertal <ola@vertalrun.com>`, até 3
  destinatários, limite diário por conta (padrão 20).
- **Vertal Chat**: ferramenta `cameras` (list, status, snapshot, describe, record_start/stop, transcribe_last,
  rule_add/list/remove, open_hub). Só entra no prompt com a flag do servidor ligada para a conta **e** a conversa
  falando de câmera/gravar/vigiar. Executa no navegador: lista e regras saem do cadastro local; ver/gravar/descrever
  vão ao Hub aberto pelo `BroadcastChannel` (Hub fechado → o chat abre o Hub e explica).

## Créditos (proposta; cobrança DESLIGADA)

Medidor por sessão: o navegador manda o uso **acumulado** a cada minuto; o servidor calcula o devido em
micro-créditos e debita **1 crédito inteiro por vez** pela `execute_atomic_credit_deduction` com a chave
`vcam-<sessão>-c<n>` (repetir nunca cobra duas vezes). Saldo abaixo de `VERTAL_CAMERAS_STOP_BELOW` (padrão 2) →
para gravação e mapear com aviso; nada já gravado se perde. Pedidos avulsos (descrever, transcrever, e-mail) cobram
só se deram certo.

| Item | Preço proposto | Equivale |
|---|---|---|
| Ver ao vivo | 0 | P2P, não custa nada à Vertal |
| Gravar vídeo (no aparelho) | 0,05 crédito/min por câmera | 3 créditos/h |
| Gravar áudio | 0,03/min | 1,8/h |
| Vídeo + áudio | 0,06/min | 3,6/h |
| Mapear (contagem + regras) | 0,05/min | 3/h |
| Descrever | 3 por pedido | fórmula do repo: (custo + US$0,05) × 1,5 ÷ US$0,03 |
| Transcrever | 1 por minuto de áudio (mín. 1) | |
| E-mail | 0,5 → 1 crédito por envio | |

Referência: 1 crédito ≈ US$0,03 no varejo. Exemplo: padaria com 2 câmeras gravando 12 h/dia = 72 créditos/dia
(~R$ 11/dia). Gravar localmente não custa nada à Vertal; a cobrança por minuto existe porque foi pedida — vale
considerar gravar grátis e cobrar só IA (descrever/transcrever/mapear). Preços mudam sem código:
`VERTAL_CAMERAS_PRICES` no `VERTAL_GPU_CONFIG`.

## LGPD (embutido, não opcional)

- Checklist por modelo antes de gravar/mapear/descrever (aviso visível, finalidade, nada em área íntima,
  funcionários/moradores informados, prazo de guarda). Ver ao vivo exige pelo menos o aviso visível.
- **Áudio desligado por padrão.** Liga só depois da confirmação com o aviso em pt-BR: gravar ou mandar por e-mail a
  conversa de outras pessoas sem que elas saibam pode ser interceptação ilegal. Mandar conversas por e-mail exige
  uma **segunda** confirmação. O servidor confere o checklist de novo antes de transcrever/mandar.
- Sem reconhecimento facial e sem identificar pessoas: pedidos assim são recusados no chat, nas regras e no prompt
  da visão.
- **Cidade/Prefeitura**: só para uso municipal sob autoridade pública, com a base legal da própria cidade (lei/decreto
  e encarregado de dados). Item obrigatório no checklist e aviso no modelo.
- Prazo de guarda (1–90 dias) com apagamento automático, "Apagar tudo" e **registro de acesso** (quem viu, gravou,
  descreveu, mandou e-mail). O registro fica no navegador; com a tabela proposta aplicada, também no servidor.
- Não afirmamos certificação nenhuma; o dono do local é o controlador dos dados.

## Flags (todas desligadas por padrão)

| Onde | Variável | Efeito |
|---|---|---|
| build do front | `VITE_VERTAL_CAMERAS=true` | Liga `/creative/cameras`, `/cameras/transmitir`, o cartão no Painel Criativo e a fonte no Vigia de Mesas. Desligada: rotas voltam para `/creative` e `/`. |
| build do front | `VITE_VERTAL_CAMERAS_USER_IDS` | Quem vê o Hub. **Vazio = só o Laércio**. `*` = todos. |
| build do front | `VITE_VERTAL_CAMERAS_TURN` | (opcional) JSON de `RTCIceServer[]` com TURN. |
| `VERTAL_GPU_CONFIG` | `VERTAL_CAMERAS_ENABLED: true` | Liga a parte do servidor (créditos, descrever, transcrever, e-mail, ferramenta do chat). Desligado = 404. |
| `VERTAL_GPU_CONFIG` | `VERTAL_CAMERAS_USER_IDS` | Allowlist do servidor. **Vazio = só o Laércio**. |
| `VERTAL_GPU_CONFIG` | `VERTAL_CAMERAS_CHARGE: true` | Debita de verdade. Desligado = só estimativa na tela. |
| `VERTAL_GPU_CONFIG` | `VERTAL_CAMERAS_PRICES`, `_STOP_BELOW`, `_EMAIL_DAILY_CAP`, `_EMAIL_FROM` | Preços e limites. |

Ligar só para o Laércio: `VITE_VERTAL_CAMERAS=true` no build + `"VERTAL_CAMERAS_ENABLED": true` dentro do
`VERTAL_GPU_CONFIG`. Sem a segunda, o Hub funciona (ao vivo, gravação local, mapear) e avisa que descrever/
transcrever/e-mail/créditos estão desligados.

## Arquivos

- Lógica pura (Deno + navegador + vitest): `supabase/functions/_shared/vertalCameras/` — `config.ts`, `pairing.ts`,
  `metering.ts`, `consent.ts`, `templates.ts`, `rules.ts`, `presets.ts`, `chatTool.ts`, `server.ts`, `edge.ts`.
- Navegador: `src/lib/vertalCameras/` (flags, sinalização, pareamento, WebRTC, gravação, medidor, ponte Chat→Hub,
  mapear, cadastro, textos) e `src/components/vertal-cameras/` (Hub, cartão, fonte do Vigia).
- Páginas: `src/pages/creative/CamerasPage.tsx`, `src/pages/cameras/TransmitPage.tsx`.
- Ponte: `tools/vertal-camera-bridge/` (agente Node + instaladores + Docker). Testes: `node --test`.
- Testes: `src/test/vertal-cameras.test.ts`.
- Migração proposta (não aplicada): `docs/vertal-cameras/proposed-migration.sql`.

Arquivos compartilhados tocados (só linhas novas, marcadas `VERTAL_CAMERAS`): `src/App.tsx` (2 imports lazy + 2
rotas), `src/pages/CreativePage.tsx` (cartão que não desenha nada com a flag desligada),
`src/pages/creative/VigiaMesasPage.tsx` + `src/components/vigia-mesas/useVigiaMesas.ts` (fonte "câmera Vertal",
opção `stream`), `supabase/functions/_shared/chatAgent.ts` (ferramenta, só com `ctx.cameras`),
`supabase/functions/creative-router/index.ts` (rota `{tool:"cameras"}` + liga a ferramenta por conta),
`src/lib/chatAgent/runAction.ts` (1 `case` + rótulo), `THIRD_PARTY_NOTICES.md`.

## O que falta (fase 2)

- Binários prontos da Ponte (instalador .exe/.msi, imagem Docker publicada, pacote para Raspberry Pi).
- Regras rodando sem o Hub aberto (servidor ou Ponte) e cadastro no servidor (migração proposta).
- Clipes na nuvem só de eventos, com prazo (custo de storage/saída; nada criado).
- TURN para redes que bloqueiam P2P (Cloudflare Realtime TURN ou coturn próprio: custo por GB).
- Gravação 24/7 na própria Ponte (o go2rtc não grava; usar ffmpeg/Frigate na fase 2).
