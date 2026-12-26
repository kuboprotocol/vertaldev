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
4. Wan2.2-Animate-14B anima cada pessoa (pose redirecionada às proporções dela; 544×960, 16 fps, 20 passos, 5 quadros de emenda).
5. Recorte: chave de cor do fundo chroma + SAM 2.1/esqueleto para escolher os pedaços da pessoa.
6. Montagem: palco + pessoas lado a lado + reflexo + sombra + logo Vertal Company + "Gerado por IA", música -14 LUFS, 30 fps, metadados "Gerado por IA".

## v2 (qualidade) — o que mudou
- **Retrato em fundo chroma** (verde; azul se a roupa tiver verde): o Wan anima a pessoa num fundo liso e o recorte vira
  **chave de cor** (alfa suave, sem manchas pretas, mão rápida e cabelo inteiros, *despill* nas bordas). O SAM 2.1 e o esqueleto
  só escolhem quais pedaços são da pessoa (antes eles cortavam a forma: braço cortado, "mancha preta" na mão).
- **Rosto estável**: a expressão que guia o rosto vem do próprio retrato da pessoa (antes vinha do rosto do dançarino-guia,
  que às vezes "derretia" e passava isso para o rosto dela). Recorte do rosto com caixa suavizada no tempo.
- **Sem tremor**: poses do clipe-guia suavizadas no tempo (corpo, mãos, rosto) com peso pela confiança.
- **Pessoa maior no quadro**: retrato mais justo + 544×960 (era 480×832) → rosto com ~1,4× mais pixels.
- **Emendas**: 5 quadros do segmento anterior guiam o próximo (era 1) → menos "pulo" a cada ~5 s.
- **4–5 pessoas em duas fileiras** (de trás menor, pintada antes) → braços não entram no corpo do vizinho.
- **Moderação**: "figura pública" só bloqueia quando o modelo diz QUEM é (nome). Sem nome era palpite e barrava gente comum.
  Testado: selfie comum passa; foto do Obama → bloqueada ("Barack Obama"); quadro do vídeo de referência → bloqueado (nome dado).
  Menores e nudez continuam bloqueando só pela marcação (falha fechada).
- Custo: ~+55% de GPU por pessoa (≈550 s por pessoa para 13 s, H100). Ver custo medido abaixo.
- Descartados nesta rodada: CodeFormer (licença não comercial S-Lab), GFPGAN (o próprio repositório declara trechos de
  StyleGAN2 sob licença NVIDIA "non-commercial" e DFDNet CC-BY-NC — não dá para usar comercialmente com segurança),
  InsightFace (modelos não comerciais).

## v3 (estabilidade) — o que mudou
- **Membros inteiros**: a v2 fazia `min(alfa, mediana de 3 quadros)`; tudo que se mexe rápido (antebraço, canela) não fica
  no mesmo lugar em 2 de 3 quadros e era apagado → braço/perna "quebrados" e transparentes. O Wan desenhava os braços
  certos; o defeito era do recorte. Agora `temporal_clean`: mediana só onde o pixel está parado + remoção de cisco isolado.
- **Decisão chave/híbrido por quadro** (antes uma para o vídeo todo): quadro em que o Wan ignorou o fundo chroma usa o SAM
  para limitar; os outros continuam na chave de cor.
- **Borda sem halo**: `edge_decontam` — a cor da borda vem do interior sólido da pessoa (média ponderada só de pixels
  sólidos) + despill. **Pele com reflexo verde** (perna na sombra amarelo-esverdeada): verde ≤ R − 0,4·(R − B) em tons de
  pele; roupa amarela de verdade (B baixo) não muda.
- **SAM com mais pontos**: cotovelos, punhos e tornozelos entram como pontos positivos (até 10).
- **Expressão viva da própria pessoa**: o Qwen-Image-Edit faz o mesmo retrato sorrindo; o rosto que guia o Wan alterna
  neutro/sorriso (`face_schedule`: sorri a maior parte, volta ao neutro ~0,6 s a cada ~3 s, transição de 5 quadros).
  Continua sem usar o rosto do dançarino-guia. (`refs` com `smile:false` desliga.)
- **Nota automática por segmento** (`segment_qa`: cobertura do chroma, pulos de área, pedaços soltos). Se algum trecho
  sai ruim e cabe no teto, `make_dance` refaz aquela pessoa uma vez com outra semente e fica com a melhor nota
  (`retries` no status). Refazer só o segmento exigiria passar ao pipeline os quadros do segmento anterior (o diffusers
  não expõe isso) — por isso é a pessoa inteira, com teto de custo.
- Custo extra estimado: +1 edição Qwen por pessoa (~24 passos, ≈ 8–10 s de H100). Recorte v3 em CPU dentro do contêiner.
- Validado em CPU sobre os vídeos crus que o próprio motor (Wan) gerou na v2: sem braço/perna quebrados, notas 3/3 ok.
  Render v3 completo pela GPU **pendente** (limite de gasto do workspace Modal atingido em dez/2026).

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
