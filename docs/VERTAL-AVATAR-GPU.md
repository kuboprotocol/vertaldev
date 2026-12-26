# Vertal Avatar AI na GPU própria

Pedido do Laércio (2026-12-07): "Arrume totalmente o Avatar" — sem a chave do fal.ai o Avatar dava 503
`avatar_ai_not_configured` e a tela mostrava "Em breve" (#479).

## Como funciona

1. A tela (Painel Criativo → Vertal Avatar AI) pergunta `capabilities` ao `creative-video`. Quem está liberado recebe
   `avatar_engine: "own"`, as 6 vozes prontas e as vozes clonadas (se o Clonador estiver liberado para a conta).
2. Envio (`mode: "avatar"`): foto do usuário (bucket `uploads`, link assinado) **ou** rosto gerado pela Vertal Imagem
   (FLUX próprio → reserva) guardado em `public-assets/<user>/avatar/`; texto (até 800 caracteres) com voz pronta ou
   "Minha voz", **ou** um áudio enviado (até 60 s).
3. Cobrança na hora, pela regra de sempre (`avatarConfig.ts`): voz por caracteres + 4 créditos por segundo de vídeo
   (tamanho estimado com 15% de margem, ou os segundos medidos do áudio). Admins não são cobrados, salvo
   `VERTAL_OWN_AVATAR_CHARGE_ADMINS=true`.
4. O app Modal `vertal-avatar` (`infra/vertal-gpu-modal/vertal_avatar.py`) baixa a foto, fala o texto no app
   `vertal-voice` (Chatterbox, chamada direta entre apps) e anima o rosto com o MuseTalk 1.5 numa L4. Leve movimento
   de câmera para a foto não parecer congelada.
5. A tela consulta `action: "status"` a cada 5 s e mostra o andamento ("Gerando a voz…", "Animando o rosto…", com
   aviso de partida a frio). Pronto: MP4 em `public-assets/<user>/avatar/<asset>.mp4`, áudio em `uploads` (link de
   30 dias), asset `creative_assets` (tool `avatar`) `completed`. Vídeo mais curto que o cobrado → devolve a
   diferença. Falhou, sem rosto na foto ou passou de 20 min → devolve tudo.

## Liga/desliga

`VERTAL_GPU_CONFIG.VERTAL_OWN_AVATAR_ENABLED="true"` liga; sem `VERTAL_OWN_AVATAR_USER_IDS` vale só a conta do
Laércio; `"*"` = todos os usuários (aberto para todos com o OK dele em 2026-12-07 ~19:58 BRT). URL/token são opcionais (padrão: `https://kuboprotocol--vertal-avatar-web.us-east.modal.run`
e o `VERTAL_OWN_VOICE_TOKEN` do Clonador). Quem não está liberado continua no caminho antigo (fal.ai só se `FAL_KEY`
existir; sem ela, "Em breve"). Desligar: `VERTAL_OWN_AVATAR_ENABLED="false"` (sem deploy).

## Custos (Modal, L4 ≈ US$ 0,80/h)

Medido em 2026-12-07: vídeo de 8 s a frio = 78 s de GPU (subida + carga 15 s + render); vídeo de 4,7 s quente = 20 s
de GPU + 30 s da voz (motor de voz frio). Cada acordada paga também 60 s ociosos de cada app. Estimativa: ~US$ 0,01
(quente) a ~US$ 0,05 (tudo frio) por avatar de 5–10 s; o preço ao usuário (≥ 21 créditos ≈ US$ 0,63) cobre com folga.
Limite do workspace Modal: US$ 30/mês (não aumentar).

## Licenças

Ver `THIRD_PARTY_NOTICES.md` → "MuseTalk 1.5". Sem InsightFace/Wav2Lip (não comerciais).
