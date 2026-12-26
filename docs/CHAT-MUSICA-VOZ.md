# Vertal Chat · música com a voz clonada e voz que não some (CHAT_MUSIC_FIX, 18/12/2026)

Mesmo conserto do Picucho 1.14.14, adaptado ao Vertal Chat (que já tinha as ferramentas `music` e `voice_clone` op `sing`).

## Problema
1. "cria uma música com a minha voz clonada" → o modelo respondia "vou criar sua música" e **não chamava ferramenta nenhuma**:
   nada era entregue. O prompt só ensinava `voice_clone sing` para música **já existente**, então "música nova com a minha voz" não tinha caminho.
2. Voz das respostas (Ouvir): com o motor de voz fora do ar, cada "Ouvir" esperava de novo; e no aparelho sem voz própria
   (WebView do app Android, alguns navegadores) o `speechSynthesis` existe mas não tem voz → ficava mudo, sem aviso.

## O que mudou
- `supabase/functions/_shared/chatMusic.ts` (rede de segurança no `creative-router`, 1ª rodada):
  pedido de criar música (pt/en/es) ou resposta que promete música → a ação `music` sai na mesma resposta.
  "com a minha voz"/"voz clonada" (conta com o Clonador liberado) → `{"tool":"music","voice":true}`.
  `music` + `voice_clone sing` no mesmo turno viram uma `music` com `voice`. "essa música com a minha voz" continua `voice_clone sing`.
- Prompt: com a conversa falando de música, a linha da `music` ganha "nunca prometa música em texto"; com o Clonador, a linha
  da música nova com voz (preço: 1 crédito música + preço do canto do Clonador, hoje 3 → total 4, devolvidos se falhar). Sem preço novo.
- Cliente `src/lib/chatMusic/runChatMusic.ts`: compõe (`creative-music generate` → `status`), depois canta (`voice_clone sing`
  sobre essa música). Resultado: a versão cantada primeiro + a original. Se só o canto falhar, a música fica e a dica é pedir
  "canta essa música com a minha voz" (refaz só o canto). Motor fora do ar (Modal desligado → 502 `provider_error`) →
  "O motor de música está fora do ar agora. Nada foi cobrado…". Falha no motor → "crédito devolvido" (antes dizia "não ficou pronta a tempo").
- Voz (`src/lib/chatVoice/player.ts`): queda do motor lembrada por 3 min (os próximos Ouvir vão direto para a voz do aparelho,
  sem esperar nem cobrar); a voz do aparelho só é usada se existir (espera até 1,5 s pela lista de vozes); vigia de 5 s para
  fala muda; sem nenhuma voz → nota `voiceOff` ("A voz do Vertal está fora do ar agora e este aparelho não tem voz própria…").
  O toque em Ouvir/Enviar já destravava o `<audio>` antes da espera.

## Desligar
- Servidor: `VERTAL_CHAT_MUSIC_FIX=false` (rede e regra do prompt saem; `voice` continua bloqueado para conta sem o Clonador).
- Cliente: `VITE_VERTAL_CHAT_MUSIC_FIX=false` (volta ao `runMusic` antigo).

## Testes
`src/test/chat-music-fix.test.ts` (detecção, rede, contrato/prompt, fluxo do cliente, engine guard) e
`src/lib/chatVoice/outage.test.ts` (queda lembrada, aparelho sem voz).
Motor: o guard (`scripts/vertal-code-ai/engine-guard.mjs`, `chatMusicFixAllow`) aceita só linhas novas com `CHAT_MUSIC_FIX`.
