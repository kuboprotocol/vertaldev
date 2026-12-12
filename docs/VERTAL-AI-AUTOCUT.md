# Vertal AI · Autocut — edição profissional de vídeo falado (VERTAL_AUTOCUT)

Pedido do Laércio (11/12/2026 21:24): "que o Vertal Dev e os outros agentes consigam fazer o mesmo" — o mesmo corte
profissional de um vídeo de celular com alguém falando que o Hark fez à mão.

## O que faz
Vídeo bruto do celular → vídeo pronto para Reels/Shorts/TikTok:
1. **transcrição com tempo por palavra** (faster-whisper `small` int8 na CPU);
2. **revisão do texto pela LLM da Vertal** (API Vertal AI, chave própria "Vertal Autocut (motor)"): corrige nomes,
   marcas e siglas (ex.: "Lássio Boj" → "Laércio Borges", "A" → "IA") e escolhe frases de enchimento para cortar
   ("cujo qual", "e é isso", gaguejos, frase recomeçada). Trava: um corte da LLM só vale se todas as palavras dele forem
   vício/muleta ou se repetir as palavras seguintes; no máximo 6 palavras por corte e 15% do texto. LLM fora = segue sem ela;
3. **cortes**: silêncios (silencedetect −33 dB, ≥0,35 s, folga 0,13 s), vícios ("né", "ahn", "hum", "tipo"…), cortes da
   LLM e trechos pedidos; começo e fim colados na primeira e na última palavra;
4. **zoom alternado** 1,0 / 1,12 a cada corte (disfarça o pulo);
5. **cor** (eq + unsharp + vinheta) e **áudio** (passa-alta 80 Hz, redução de ruído, compressor, −14 LUFS / −1,5 dBTP);
6. **legenda** em CAIXA ALTA que "salta", até 4 palavras, palavras-chave em amarelo, frase destacada nunca quebra;
7. **cartão final** com título (e subtítulo) + fades; H.264 crf 20, 30 fps, lado menor até 1080 px.

## Onde mora
| Parte | Arquivo |
|---|---|
| Motor (Modal, **só CPU**, scale-to-zero, máx. 2 contêineres) | `infra/vertal-gpu-modal/vertal_autocut.py` (app `vertal-autocut`) |
| Núcleo puro (cortes, legenda, revisão) | `infra/vertal-gpu-modal/autocut_core.py` · testes `test_autocut_helpers.py` |
| Edge (envio/acompanhamento) | `supabase/functions/creative-video/autocut.ts` (`{mode:"agent_autocut"}`) |
| Ferramenta do agente | `supabase/functions/_shared/vertalAutocut/autocutChat.ts` (prompt, ação, flag) |
| Cliente do Vertal Chat | `src/lib/vertalAutocut/chatAutocut.ts` (ação `video_autocut`) |
| Storage | bucket privado `video-autocut` (200 MB, pasta de cada conta) — migração `20261212000000_video_autocut_bucket.sql` |

Endpoint do motor: `https://kuboprotocol--vertal-autocut-web.us-east.modal.run`
(`POST /autocut`, `GET /status?id=`, `GET /result?id=`, `GET /health`), Bearer = `VERTAL_AUTOCUT_TOKEN` do segredo Modal
`vertal-autocut-auth` (que também guarda `VERTAL_AI_API_URL`, `VERTAL_AI_API_KEY` e `VERTAL_AUTOCUT_LLM_MODEL`).

## Ligar / desligar (flag)
- `VERTAL_AUTOCUT_ENABLED` — `false` desliga tudo.
- `VERTAL_AUTOCUT_USER_IDS` — vazio = **só a conta do Laércio** (5441b397…); `*` = todos (decisão dele).
- `VERTAL_AUTOCUT_URL` / `VERTAL_AUTOCUT_TOKEN` — endereço e Bearer do motor.

Lidos nesta ordem: segredo avulso → `VERTAL_GPU_CONFIG` → **Supabase Vault** (`video_autocut_enabled`,
`video_autocut_user_ids`, `video_autocut_url`, `video_autocut_token`, via `public.get_video_autocut_config()`, só
service_role). O projeto passou do teto de segredos das Edge Functions, por isso o Vault.

Liberar para todos (quando ele decidir): `select vault.create_secret('*','video_autocut_user_ids');`
Desligar: `select vault.create_secret('false','video_autocut_enabled');`

## Como usar (Vertal Chat)
Mandar o vídeo pelo **+** e pedir: "edita esse vídeo, tira os silêncios e põe legenda". Opcional: título do cartão
final, palavras a destacar, e quem fala ("sou o Laércio Borges, da Vertal") para os nomes saírem certos — sem isso o
motor usa o nome da conta e escolhe título/destaques pelo texto. Em 1 a 3 min o vídeo editado aparece no chat
(link válido por 7 dias).

Limites: até 15 min e 400 MB no motor; **pelo + do chat o arquivo ainda está limitado a 50 MB** (bucket `chat-files`).
Para vídeos maiores, o cliente envia direto para `video-autocut/{user_id}/in/…` e chama `{mode:"agent_autocut", video_path}`.

## Custo e preço (cobrança DESLIGADA)
Medido no Modal (4 núcleos, 6 GB, inclui 20 s ociosos): vídeo de 55 s → **US$0,0035**, ~33 s de processamento
(transcrição 9 s, montagem 15 s) ≈ **US$0,004 por minuto de vídeo**. A revisão pela LLM sai de graça/centavos de crédito
pela chave do motor.
Preço proposto pela fórmula aprovada (custo × 1,69 ÷ US$0,03, para cima): **1 crédito por vídeo de até 4 min de
gravação, +1 crédito a cada 4 min a mais** (US$0,0038/min × 4 min × 1,69 ÷ 0,03 ≈ 0,86 → 1). Não está ligado — o Laércio aprova preços.

## Deploy
```bash
modal secret create vertal-autocut-auth VERTAL_AUTOCUT_TOKEN=... VERTAL_AI_API_KEY=vtl_ai_... \
  VERTAL_AI_API_URL=https://<projeto>.supabase.co/functions/v1/vertal-ai-api VERTAL_AUTOCUT_LLM_MODEL=vertal-code-ai-fast
modal deploy infra/vertal-gpu-modal/vertal_autocut.py
modal run infra/vertal-gpu-modal/vertal_autocut.py::download   # pesos do whisper no Volume vertal-hf-cache
```
Resultados ficam também no Volume `vertal-autocut-out`; a função agendada `sweep` apaga os de mais de 7 dias.

## Modelo da revisão
Padrão `vertal-code-ai-fast`. No teste, `vertal-code-ai` (própria primeiro) respondeu fora do formato / com cortes de
conteúdo; o `-fast` acertou nomes e vícios. Trocável sem deploy de código: `VERTAL_AUTOCUT_LLM_MODEL` no segredo Modal.

## Testes
`python -m pytest infra/vertal-gpu-modal -q` · `src/test/vertal-autocut-chat.test.ts` · engine-guard (`VERTAL_AUTOCUT_FLAGGED`).
