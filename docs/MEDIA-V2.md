# MEDIA_V2 — fotos e vídeos nos chats (09/12/2026)

Pedido do Laércio (09/12 21:54): "Melhore o sistema de criação de fotos e vídeos também no Vertal AI para refletir nos nossos chats".

## O que muda (só com a flag)
- **Um módulo de mídia** para todos os chats:
  - servidor: `supabase/functions/_shared/media/mediaV2.ts` (flag, proporção, foto de referência, melhoria do pedido, erros, prazos);
  - cliente: `src/lib/media/mediaClient.ts` (`createImage`, `pollUntil`, "fazer vídeo desta imagem", download);
  - telas: `src/components/media/MediaResultCard.tsx` (prévia + Baixar + Fazer vídeo) e `ChatMediaComposer.tsx` (pedido + 1:1/9:16/16:9 + editar foto).
- **Vertal Chat**: ação `image` aceita `aspect` (1:1, 9:16, 16:9) e `use_photo` (edita a última foto enviada pelo "+"). O cartão mostra a imagem na proporção certa, o pedido usado e os botões Baixar / Fazer vídeo desta imagem (abre o Video Studio com a imagem como 1ª cena).
- **creative-router `tool:"image"`** (Vertal Chat, LOUCA, Vibe Code…): melhora o pedido no idioma do usuário (aceita só se mantém o assunto; 8 s no máximo; senão vai o original), proporção, foto de referência; devolve `prompt_used`, `aspect`, `asset_id`.
- **vertal-code-ai `action:"image"`** (Vertal Imagem, Picucho): `aspect` opcional (GPU própria no tamanho certo; Nano Banana com `image_config`).
- **LOUCA** (`/louca`): botão de imagem no compositor; ela cria e comenta o resultado na voz dela (modo/humor atuais); Fazer vídeo leva ao Video Studio.
- **Esperas que nunca ficam presas**: Avatar fecha em 15 min no servidor (antes 20) e os avatares esquecidos em "processing" são fechados (entrega ou devolve) na próxima visita; o cliente do Avatar para em 22 min com mensagem clara; o Video Studio para em 15 min (antes esperava para sempre).

## Preços
Nenhum preço novo. Imagem = o mesmo de antes (creative-router `image`); falha devolve o crédito (withRefundOnFailure). A melhoria do pedido não cobra nada.

## Flags
- Servidor: `VERTAL_MEDIA_V2_ENABLED` / `VERTAL_MEDIA_V2_USER_IDS` (env ou `VERTAL_GPU_CONFIG`). Sem nada = só a conta do Laércio. `"false"` = ninguém. Nunca `"*"` sem decisão dele.
- Front: `VITE_VERTAL_MEDIA_V2=true` (.env.production). Desligar: `false`.
- Rollback sem deploy: `VERTAL_MEDIA_V2_ENABLED="false"` no `VERTAL_GPU_CONFIG`.

## Testes
`src/test/media-v2.test.ts`.
