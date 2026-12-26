# VIDEO_FREE_DAILY — vídeo do dia + aviso de créditos nos chats (10/12/2026)

> **Atualização VIDEO_DAILY_CHARGED (10/12 20:11, correção do Laércio: "Grátis entre aspas é descontado os créditos que a gente dá a eles").**
> O "vídeo do dia" do plano grátis **não é custo zero**: é cobrado no preço normal, descontado dos créditos que a conta tem
> (boas-vindas/presente inclusos). Plano grátis = **1 vídeo por dia, até 10 s**, cobrado; sem saldo → 402 "precisa de X, tem Y" + recarga;
> 2º do dia ou pedido acima de 10 s → **429** `daily_video_used` / `daily_video_too_long` (recarregar vira usuário pago).
> Pago = quantos quiser, mesmo preço. Preço fixo pela config `VERTAL_VIDEO_PRICE_CREDITS` (hoje **6**; vazio = estimativa de sempre arredondada).
> Aberto a todos (`VERTAL_VIDEO_FREE_DAILY_ENABLED="all"`). Campos novos na cotação: `daily` (é o vídeo do dia do plano grátis),
> `blocked` (`daily_used` | `too_long` | null). `free` agora é sempre `false`; `free_today_available` = o vídeo do dia ainda está disponível.
> Falha/timeout devolve os créditos **e** libera o vídeo do dia. O texto antigo abaixo descreve a 1ª versão (grátis de verdade).

Pedido do Laércio (10/12 19:03): no Vertal Dev, na LOUCA e no Picucho, quem nunca pagou ganha **1 vídeo grátis por dia, até 10 s**;
quem já pagou/recarregou faz quantos quiser, **cobrados em créditos com o preço de sempre**. O chat avisa antes quanto custa,
mostra "você precisa de X créditos, tem Y" com botão de recarga, sugere recarregar quando o saldo está acabando e desaconselha vídeo longo com pouco crédito.

## Onde fica
- Regra (pura): `supabase/functions/_shared/media/videoFree.ts` (flag, dia de São Paulo, preço, cotação, textos pt/en/es neutros).
- Banco: `supabase/functions/_shared/media/videoFreeEdge.ts` + tabela `video_charge_jobs` (migração `20261210230000_video_free_daily.sql`).
- Servidor: `vertal-code-ai` — `action:"video_quote"` (novo) e `action:"video"` / `"video_status"` (reserva antes, fecha no fim).
- Tela do Vertal Dev: `src/pages/VertalCodeAIPage.tsx` (opção Vídeo) + `src/components/media/VideoCreditCard.tsx` + `src/lib/media/videoQuote.ts`.
- LOUCA (app próprio) e Picucho: chamam o mesmo `video_quote`/`video` (contrato em `louca-app/docs/VIDEO-CREDITOS.md` no projeto da LOUCA).

## Contrato
`POST functions/v1/vertal-code-ai {action:"video_quote", seconds?}` →
`{ok, cost, price, balance, enough, free, free_today_available, max_free_seconds:10, seconds, paid_user, needed, missing, low_balance, advise_short, recharge_url, free_resets_at, reason}`.
`POST {action:"video", prompt, seconds?, app?}` → 202 `{job, billing, charged, free, …}` ou **402** `{error:"insufficient_credits", needed, balance, missing, recharge_url, free_today_available, free_resets_at, message, quote}`.
`POST {action:"video_status", job}` → no fim, `refunded` / `free_restored` quando falhou; passou de 15 min sem terminar = `{status:"failed", error:"video_timeout"}` com devolução.

## Regras
- Usuário pago = plano ativo diferente de `free`, ou `credit_orders` pago, ou `credit_transactions.reason = 'credit_purchase'`.
- Cota grátis: 1 por usuário por dia de São Paulo (zera 00:00), atômica (índice único parcial). Falhou → a cota volta.
- Pago: débito atômico (`execute_atomic_credit_deduction`, motivo `video_chat`) ANTES do motor; falhou → devolução idempotente (`refund:video_chat`).
- Preço: o de sempre (`retailCredits(mediaCostUsd(modelo))` do 1º modelo da cadeia) arredondado para cima, porque o extrato é inteiro (Vertal Vídeo · Própria 4 s: 4,51 → 5). Se cair no modelo reserva, o preço não sobe.
- Admin: não paga (mesma regra do `deductCredits`).
- O modelo atual gera 4 s; `seconds` só decide a regra dos 10 s grátis.

## Flags (env ou `VERTAL_GPU_CONFIG`)
- `VERTAL_VIDEO_FREE_DAILY_ENABLED` — `"false"` desliga (tudo como antes); `"all"` abre para todos (**só com decisão dele**).
- `VERTAL_VIDEO_FREE_DAILY_USER_IDS` — vazio = só a conta do Laércio.
- `VERTAL_VIDEO_FREE_DAILY_TEST_FREE_IDS` — contas tratadas como grátis com saldo 0 (teste ao vivo sem gastar crédito). Deixar vazio fora de teste.
- `VERTAL_VIDEO_FREE_DAILY_RECHARGE_URL` — padrão `https://vertal.dev/pricing#topup-title`.
- `VERTAL_VIDEO_PRICE_CREDITS` — preço fixo do vídeo em créditos (inteiro); vazio = estimativa de sempre.

Rollback sem deploy: `VERTAL_VIDEO_FREE_DAILY_ENABLED="false"`.

## Fora deste PR
- Video Studio (fotos → clipes, fal.ai) segue com os preços e regras dele.

## Testes
`src/test/video-free-daily.test.ts`.
