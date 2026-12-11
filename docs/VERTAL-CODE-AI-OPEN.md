# VERTAL Code AI aberto a todos, com cobrança (VCA_OPEN) + vídeo por segundo (VIDEO_PER_SECOND)

Decisão do Laércio (10/12/2026): 22:12 "Positivo" (abrir a página para todos); 22:21 "bora colocar um valor de créditos que a
Vertal Company não saia no prejuízo, cobre os preços que estão cobrando hoje"; 22:22 "coloque 15 créditos por cada vídeo de
10 segundos descontados".

## Quem entra
- `VERTAL_CODE_AI_USER_IDS` (segredo avulso): acesso completo, **como antes** (sem cobrança nova).
- Demais contas: entram como "abertas" com `VERTAL_GPU_CONFIG.VERTAL_CODE_AI_OPEN = "all"` (ou só as de
  `VERTAL_CODE_AI_OPEN_TEST_IDS`). Admin (`is_admin`) não é cobrado.
- Conta aberta só usa as ações da tela (`run`, `apply`, `models`, `image`, `video*`, `senses`, `novela`, `decide*`, memória,
  `status`). Prospector, Growth, carteira, Trade, LOUCA, Picucho, Mail, DNS, domínios, Equipe etc. seguem 404 (listas próprias).

## Preços (créditos; 1 crédito ≈ US$0,03; margem 1,69 sobre o custo real)
| Recurso | Créditos | Custo estimado |
|---|---|---|
| Texto nos modelos grátis / própria da VM | 0 | ~0 |
| Texto que usou GPU própria (Qwen 14B) ou modelo pago | máx(1, ⌈custo real × 1,69 ÷ 0,03⌉) — cobrado no fim | GPU quente ~US$0,006/chamada; pago = medido |
| Imagem (própria FLUX) | 1 | quente ~US$0,002; fria até ~US$0,08 |
| Imagem (reserva paga) | 3 | ~US$0,04 |
| Decide | 1 | centavos |
| Foto (Visão) / quadros / Ouvir | 2 | ~US$0,035 (frio) |
| Falar (voz) | 1 | CPU |
| Novela (envio) | 4 | ~US$0,06 medido (44 s) |
| Vídeo | 1,5 por segundo, arredondado para cima (4 s = 6, 10 s = 15) | 4 s ~US$0,06 quente / até ~US$0,20 frio; 10 s ≈ US$0,14 (2 cenas L40S + subida) |

Sem saldo → 402 `insufficient_credits` com `needed`, `balance`, `missing`, `recharge_url`. Texto: com saldo abaixo de 1 a
cadeia fica só com os grátis/VM. Imagem: só tenta modelos que o saldo paga. Sentidos/Novela/Decide: cobra antes, devolve se a
resposta for erro. A tela mostra a tabela (`status` devolve `open` + `prices`).

Trocar preços sem deploy: `VERTAL_GPU_CONFIG.VERTAL_CODE_AI_OPEN_PRICES` (JSON parcial: textMin, gpuTextUsd, imageOwn,
imagePaid, decide, photo, frames, hear, speak, novela; nunca abaixo de 1).

## Vídeo por segundo
`VERTAL_GPU_CONFIG.VERTAL_VIDEO_PRICE_CREDITS_PER_SECOND = "1.5"` (vence `VERTAL_VIDEO_PRICE_CREDITS`). Duração 2–10 s
(`seconds` no `video_quote`/`video`; padrão 4). Até 5 s: própria `/submit`; 6–10 s: própria `/video` (cenas de 5 s, teto de
GPU do planVideo); modelos pagos de reserva só para 4 s. Plano grátis segue 1 vídeo do dia (até 10 s), cobrado.

## Desligar
- Fechar de novo: `VERTAL_CODE_AI_OPEN = ""` (volta a 404 para quem não está na lista).
- Vídeo: tirar `VERTAL_VIDEO_PRICE_CREDITS_PER_SECOND` (volta aos 6 fixos).
