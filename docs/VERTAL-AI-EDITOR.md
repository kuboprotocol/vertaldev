# Vertal AI Editor — o "Opus" da Vertal (VERTAL_EDITOR)

Pedido do Laércio (18/12/2026, depois do short do Fernando Miranda sobre o agente do OpusClip): "que os agentes Vertal
Dev o chat, MABUX, Picucho e Louca venha ter isso … como um Opus". Evolução do Vertal AI Autocut (docs/VERTAL-AI-AUTOCUT.md),
que continua igual quando nenhuma opção nova é pedida.

## O que faz (vídeo falado bruto do celular → até 3 vídeos prontos)
| Opção | Como |
|---|---|
| Limpeza de fala | vícios/gaguejos/frases recomeçadas (lista + LLM da Vertal), **pausas** (silêncio) e **respirações** (buraco entre palavras pela transcrição) — cada uma liga/desliga (`cleanup`) |
| Legendas | estilos `pop` (caixa alta que salta), `karaoke` (palavra acende na hora em que é dita), `box` (caixa escura), `minimal`, `none`; posição embaixo/meio; cor de destaque |
| Gancho (hook) | texto nos primeiros ~2,8 s, biblioteca de modelos `pergunta`, `alerta`, `numero`, `segredo`, `lista`; texto escrito pela LLM da Vertal a partir da fala (número só se estiver na fala); sem LLM = texto de reserva |
| Números → gráfico | número falado ("30%", "R$ 2.500 reais", "vinte mil clientes", "milhões de comerciantes") vira contagem animada + barra; dois números da mesma unidade a ≤5 s viram gráfico comparando |
| B-roll | imagens do motor **próprio** de imagem (app Modal `vertal-image`, FLUX próprio) nos momentos que a LLM escolhe, com movimento lento; imagens/vídeos próprios por link (`broll_urls`); sem motor = **cartão de palavra-chave** animado (CPU). Nada de banco de imagens de terceiros |
| Variantes A/B/C | até 3: A = receita; B = gancho `alerta` + `karaoke` + ritmo rápido + zoom 1,16; C = gancho `numero` + `box` + ritmo calmo + zoom 1,06 (nunca repete gancho) |
| Formatos | `9:16`, `1:1`, `4:5`, `16:9`, `original` — corte centrado (rosto a 38% da altura) ou fundo desfocado quando cortar perderia >45% (ex.: vertical → 16:9); nunca amplia a pessoa |
| Receitas | estilo salvo por nome (tabela `vertal_video_recipes`), aplicado com `recipe_name`; `save_as` salva o estilo do pedido |
| Copiar referência | mede um vídeo de referência (formato, cortes/min, "pulos" de zoom, fala/s, legenda e posição, texto no topo nos 3 primeiros s, saturação) → receita (marcada como estimativa) |
| Contato visual | **não feito** (precisa de GPU) — ver "Próximo passo" |

## Onde mora
| Parte | Arquivo |
|---|---|
| Núcleo puro (Python) | `infra/vertal-gpu-modal/editor_core.py` · testes `test_editor_helpers.py` (13) |
| Motor Modal (o mesmo app `vertal-autocut`, só CPU) | `infra/vertal-gpu-modal/vertal_autocut.py` — rotas novas `POST /edit`, `POST /analyze`, `GET /result?id=&v=0..2` |
| Regras puras (TS) | `supabase/functions/_shared/vertalEditor/editor.ts` · testes `src/test/vertal-editor.test.ts` |
| Serviço (Deno) | `supabase/functions/_shared/vertalEditor/service.ts` (motor, Storage, receitas) |
| API pública | `supabase/functions/vertal-ai-api/editor.ts` |
| Vertal Chat / Vibe Code | ferramenta `video_autocut` com campos novos → `creative-video {mode:"agent_edit"}` (`src/lib/vertalAutocut/chatAutocut.ts`) |
| MCP (Claude/ChatGPT) | `supabase/functions/mcp/editorTools.ts` — `video_edit`, `video_edit_status`, `video_recipes`, `video_recipe_save`, `video_recipe_from_reference` |
| Banco | migração aditiva `20261218060000_vertal_video_recipes.sql` |
| Storage | bucket privado `video-autocut` (já existe): `{dono}/api-in/…` (entrada), `{dono}/edits/[u_{end_user}/]{job}/v{0..2}.mp4` |

## API pública (Bearer `vtl_ai_…`)
```
POST   /v1/video-edits/uploads                 → {video_path, upload_url}  (PUT do MP4, 2 h, até 200 MB)
POST   /v1/video-edits                         {video_url | video_path, recipe? | campos soltos, recipe_name?, save_as?,
                                                variants?, title?, highlight?, context?, hook_text?, broll_urls?, language?, end_user?}
                                               → 202 {id: "ved_…", status:"processing", variants, recipe, price:{charged:false}}
GET    /v1/video-edits/{id}                    → processing (stage) | completed {variants:[{label, video_url (7 dias), duration,
                                                hook, captions, numbers, broll, size, format}], timings, cost_usd,
                                                price:{charged:false, proposed_credits}} | failed {error}
GET    /v1/video-edits/recipes[?end_user=]     POST /v1/video-edits/recipes {name, recipe}   DELETE /v1/video-edits/recipes/{name}
POST   /v1/video-edits/recipes/from-reference  {name, video_url | video_path} → 202 {id}; GET /v1/video-edits/{id} → receita (já salva)
```
Base: `https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/vertal-ai-api`. `end_user` separa as receitas e a pasta de
cada usuário de um app (LOUCA/Picucho/MABUX usam a chave do app). Motor pausado → `503 engine_paused` (nada cobrado).

## Ligar / desligar
- API: por chave — `update vertal_ai_api_keys set features = features || '{"video_edit":true}' where id = …;`
  (ou `VERTAL_EDITOR_API_KEY_IDS` no `VERTAL_GPU_CONFIG`). `VERTAL_EDITOR_API_ENABLED=false` desliga tudo.
- Vertal Chat e MCP: mesma lista do Autocut (`VERTAL_AUTOCUT_USER_IDS`; vazio = só a conta do Laércio).
- B-roll com imagem: `VERTAL_IMAGE_URL` + `VERTAL_IMAGE_TOKEN` no segredo Modal `vertal-autocut-auth`
  (`VERTAL_EDITOR_BROLL_IMAGES=false` força só cartões).

## Teste (18/12/2026, sandbox, ffmpeg + faster-whisper small, LLM da Vertal de verdade, 2 vCPU)
Gravação real de 55,1 s (Dona Maria Pix), 3 variantes + B-roll (cartões; motor de imagem fora com o Modal pausado):
- A 35,1 s (22 cortes, pop, gancho "Já viu a dona Maria aceitando Pix?") · B 33,0 s (26 cortes, karaoke, ritmo rápido,
  "Atenção: ainda anotam tudo no caderno") · C 37,2 s (19 cortes, caixa, ritmo calmo, "Milhões de pequenos comerciantes").
- Ganchos, título, destaques e 13 correções de nomes pela LLM `vertal-code-ai-fast`; número "MILHÕES · pequenos comerciantes" animado.
- Tempo: transcrição 21 s, LLM 7 s, 3 variantes 99 s → 127 s no total (195 s de CPU) em 2 vCPU.
- Formatos (trecho de 16 s): 1:1 720×720 corte; 16:9 1280×720 fundo desfocado. Referência: vídeo bruto → receita sem
  legenda/calma; vídeo editado → legenda pop embaixo, ritmo rápido; vídeo do editor → gancho detectado.

## Custo e preço (cobrança DESLIGADA — o Laércio aprova)
Modal `vertal-autocut`: 4 núcleos + 6 GB ≈ US$0,0000657/s ligado (+20 s ocioso).
- Estimativa no Modal (4 núcleos ≈ 3–4× o sandbox): 1 variante ≈ 50 s → **≈US$0,004/min de gravação**; 3 variantes ≈ 70 s →
  **≈US$0,005/min**. Teto (se o Modal fosse tão lento quanto o sandbox): 1 variante US$0,006/min, 3 variantes US$0,011/min.
- Preço proposto pela fórmula (custo × 1,69 ÷ US$0,03, para cima), usando o teto: **1 variante = 2 créditos por bloco de até
  4 min; 3 variantes = 3 créditos por bloco de 4 min; copiar referência = 1 crédito; B-roll com imagem do motor próprio = +2
  créditos por imagem** (preço de imagem própria já aprovado). Medir no Modal de verdade quando ele reativar e ajustar.

## Deploy do motor (depois que o Modal for reativado)
```bash
modal secret create vertal-autocut-auth --force VERTAL_AUTOCUT_TOKEN=… VERTAL_AI_API_KEY=… VERTAL_AI_API_URL=… \
  VERTAL_AUTOCUT_LLM_MODEL=vertal-code-ai-fast VERTAL_IMAGE_URL=https://kuboprotocol--vertal-image-….modal.run VERTAL_IMAGE_TOKEN=…
modal deploy infra/vertal-gpu-modal/vertal_autocut.py      # mesmo app/URL; /autocut continua igual
```
Teste ao vivo: `POST /v1/video-edits` com uma chave com `features.video_edit` e conferir `GET /v1/video-edits/{id}`.

## Próximo passo: contato visual (GPU, não construído)
Melhor opção aberta: **LivePortrait** (KwaiVGI, MIT) com redirecionamento só dos olhos (`eye retargeting`) quadro a quadro,
com detecção de rosto do InsightFace (o modelo de detecção tem licença só não-comercial — trocar por um detector MIT/Apache,
ex. MediaPipe/YuNet, antes de vender). Alternativa: Gaze-correction por warping (DeepWarp/"Eye Contact" de código aberto),
mais leve e menos realista. Custo estimado: LivePortrait em L4 a ~25–30 qps ≈ 1 min de vídeo 30 fps em ~1,2 min de GPU
≈ **US$0,016/min** (L4 ≈ US$0,80/h) + CPU; preço pela fórmula ≈ 1 crédito por minuto. Precisa do OK dele para gasto de GPU.
