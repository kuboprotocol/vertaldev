# Vertal AI · Dança (foto → pessoas dançando no ritmo)

`POST /v1/videos/generations` com `mode:"dance"` (API Vertal, marca branca). Motor: app Modal **vertal-dance**
(`infra/vertal-gpu-modal/vertal_dance.py`), GPU própria H100, scale-to-zero (20 s), max_containers 1 por GPU.

## Pedido
```json
{ "mode": "dance", "image_url": "https://…/foto.jpg", "consent": true, "duration_seconds": 12,
  "aspect": "9:16", "choreo": "mix", "audio_url": "https://…/faixa.mp3" }
```
- `image_url` ou `image_b64`: 1 a 5 pessoas. `consent:true` obrigatório (o app mostra "Tenho autorização de todas as pessoas da foto").
- `choreo`: `pop` · `festa` · `celebracao` · `mix` (biblioteca própria: dançarino fictício gerado pelo nosso FLUX+Wan2.2-5B).
- `motion_url` (vídeo de movimento do usuário) só com `motion_rights:true`.
- Sem `audio_url`, a Vertal AI cria a trilha (ACE-Step, `music:{prompt,bpm}`).
- `GET /v1/videos/dnc_…` acompanha; pronto → `video_url`, `poster_url`, `cost_usd`, `suggested_retail_price_usd`.

## Fluxo do motor
1. Moderação com Qwen2.5-VL-7B (vem no Qwen-Image-Edit): bloqueia menores, figuras públicas, nudez (falha fechada).
2. Separa as pessoas (DETR-R50) e gera corpo inteiro fiel no palco (Qwen-Image-Edit-2509).
3. Coreografia → pose (ViTPose-H wholebody, sem YOLO) → **no compasso**: batidas da música (librosa + grade pelo BPM)
   × paradas do movimento (mínimos de velocidade) → o tempo do clipe é esticado/encolhido por trechos.
4. Wan2.2-Animate-14B anima cada pessoa (pose redirecionada às proporções dela; 480×832, 16 fps, 20 passos).
5. SAM 2.1 recorta cada pessoa (caixa + pontos das juntas, limitado ao envelope do esqueleto).
6. Montagem: palco + pessoas lado a lado + reflexo + sombra + logo Vertal Company + "Gerado por IA", música -14 LUFS, 30 fps, metadados "Gerado por IA".

## Licenças (conferidas no texto)
Wan2.2-Animate-14B Apache-2.0 · Qwen-Image-Edit-2509 Apache-2.0 · SAM 2.1 Apache-2.0 · ViTPose (ONNX do Wan-Animate) Apache-2.0 ·
DETR-R50 Apache-2.0 · FLUX.1-schnell Apache-2.0 · Wan2.2-TI2V-5B Apache-2.0 · ACE-Step MIT · librosa ISC.
Descartados: MimicMotion (base SVD/Stability), StableAnimator/Animate-X (InsightFace não comercial), FLUX Kontext/Fill dev (não comercial),
YOLOv10 do pré-processamento do Wan (AGPL), UniAnimate-DiT (não avaliado a fundo; o Animate cobre).

## Liga / desliga
- Por chave: `vertal_ai_api_keys.features.dance = true` (ligado em MūskAI ef936d7f, Vertal padrão 0e31e529, Picucho f398a315, LOUCA 07a9f3d4).
- Geral: `VERTAL_VIDEO_API_DANCE_ENABLED=false` no VERTAL_GPU_CONFIG.
- **Cobrança desligada** (`VERTAL_VIDEO_API_DANCE_CHARGE` ausente): devolve custo e preço proposto (custo × 4,333), sem debitar.
- Teto por vídeo: `VERTAL_VIDEO_API_DANCE_MAX_COST_USD` (padrão US$4).

## Custo medido (dez/2026, H100 US$0,001097/s)
- 2 pessoas, 13 s: ≈ US$0,97 (≈ US$4,48/min) — refs 88 s, coreografia 76 s, ~355 s de GPU por pessoa.
- Cada pessoa a mais ≈ +US$0,40 por 13 s.
