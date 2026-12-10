# Vertal AI · Vídeo Cinema + Música Estúdio (dez/2026)

Motor próprio (GPU Modal, scale-to-zero, modelos abertos com licença comercial). Sem API paga por uso.

## Vídeo cinema — `POST /v1/videos/generations` com `mode: "cinema"`

```json
{ "mode": "cinema", "prompt": "Mãe descobre que a filha escondeu uma carta", "duration_seconds": 30,
  "style": "micro_serie", "aspect": "9:16", "language": "pt",
  "characters": [{ "id": "rita", "name": "Rita", "description": "50-year-old woman, short grey hair, red blouse", "voice": "pt-br-feminina" }],
  "series": { "title": "Segredos", "episode": 2, "previously": "Rita achou a carta." },
  "music": { "quality": "studio" } }
```

- Estilos: `realista`, `animacao_3d`, `animacao_2d`, `avatar` (boca sincronizada), `micro_serie` (9:16, gancho + cliffhanger).
- Sem `shots`: a LLM da Vertal escreve roteiro + decupagem (planos com câmera: plano geral, médio, americano, close,
  primeiríssimo, detalhe, contra-plongée, plongée, travelling, dolly, panorâmica, drone, ombro, subjetiva, holandês).
  Ou mande `shots: [{camera, seconds, action, characters, dialogue:{speaker,text}}]` / `script` (roteiro livre).
- Personagens: descrição fixa + semente fixa em todos os planos; a resposta devolve `plan.characters` com `seed` —
  reenvie no próximo episódio para manter os mesmos rostos.
- Pipeline (app `vertal-cinema`): FLUX.1-schnell (quadro-chave) → Wan2.2-TI2V-5B (imagem → vídeo, 24 fps) →
  Real-ESRGAN compacto → 1920×1080 / 1080×1920 → trilha `vertal-music` + falas `vertal-voice` (+ MuseTalk no avatar)
  → montagem ffmpeg (cor por estilo, fades, sidechain, -14 LUFS).
- `GET /v1/videos/cin_…` → `processing` (com `stage`) | `completed` (`video_url`, `poster_url`, `cost_usd`,
  `suggested_retail_price_usd`, `billing`) | `failed` (nada cobrado).
- Trava: custo real ≤ `VERTAL_VIDEO_API_CINEMA_MAX_COST_USD_PER_MIN` (3,00) × max(min, 0,25). Cobrança da API = regra
  de sempre (custo medido × 1,20, piso "video"). Preço de varejo proposto = custo × `VERTAL_VIDEO_API_CINEMA_RETAIL_MARKUP`
  (4,333, margem do "vídeo de verdade") — só informativo, nada cobra por ele.
- Liga por chave: `vertal_ai_api_keys.features.cinema = true`. Interruptor: `VERTAL_VIDEO_API_CINEMA_ENABLED=false`.
- Os modos baratos (`ai`, `cover`) não mudaram (trava US$0,30/min).

## Música estúdio — `POST /v1/music/generations`, `GET /v1/music/{id}`

`{prompt, lyrics?, instrumental?, duration_seconds (10–240), language?, bpm?, key?, quality: "studio"|"standard", stems?, write_lyrics?}`

- `studio`: ACE-Step 1.5 XL **SFT** (MIT), 50 passos + guidance 7, letra estruturada ([intro]/[verse]/[chorus]/[bridge]/[outro];
  sem letra a LLM escreve), masterização (EQ, compressão, estéreo, limitador, -14 LUFS/-1 dBTP, MP3 320k), stems Demucs (zip).
- `standard`: ACE-Step Turbo de antes (rápido).
- Cobrança: custo de GPU medido × 1,20 (piso "singing"). Liga por chave: `features.music = true`; interruptor `VERTAL_MUSIC_API_ENABLED=false`.

## Helpers no app gerado (conector Vertal AI)

`generateMovie({prompt, durationSeconds, style, aspect, characters, series, onProgress})` e
`generateMusic({prompt, lyrics?, instrumental?, durationSeconds?, stems?})` — funcionam quando a chave do projeto tem
`cinema` / `music` (desligado por padrão nas chaves de projeto).

## Custos medidos (10/12/2026, Modal)

Ver relatório do teste: H100 ~127 s por plano de 5 s (30 passos + nitidez), ≈ US$1,7–1,9 por minuto de filme pronto
(quente), US$0,56 para 15 s com subida a frio. Música estúdio 60 s: ~9 s de geração, ~75 s de L40S com subida (~US$0,04).
