# Vertal Cantar — desenho/foto cantando de verdade (VERTAL_SING)

Aprovado pelo Laércio em 08/12/2026 00:25 BRT ("Sim"). Caso de origem: SunkAI, "Está dando erro ao pedir para criar um
desenho cantando" (07/12) — o app só tinha vídeo sem voz e o Vertal Chat devolvia uma imagem parada.

## O que faz

Foto do usuário (ou um personagem desenhado pelo Vertal) + letra + estilo → **MP4 com a música cantada e a boca
sincronizada** (10 a 30 s).

| Etapa | Motor | Licença |
|---|---|---|
| Personagem (sem foto) | Vertal Imagem (FLUX próprio → reserva) | — |
| Música com voz cantada | app Modal `vertal-music` (ACE-Step 1.5) | MIT |
| Boca sincronizada | app Modal `vertal-avatar` (MuseTalk 1.5) | MIT |

O `vertal-avatar` recebe `song` no `/submit`, chama o `vertal-music` direto (Modal → Modal, sem token), anima a boca
sobre a banda da voz (180–3800 Hz) e devolve o MP4 com a música inteira (estéreo). Mesmo app, mesma GPU, `max_containers=1`,
scale-to-zero. O teto mensal do Modal (US$ 30) não muda.

## Onde aparece

1. **API / apps de clientes** — `POST /v1/sing` e `GET /v1/sing/{id}` no `vertal-ai-api` (e pelo proxy do projeto
   `/p/vapp_…/v1/sing`). Helper do app (`src/lib/vertalAi.ts`, gerado pelo conector):
   ```ts
   const { videoUrl } = await sing({ lyrics, image: file /* ou link https */, character: "gatinho de óculos", style: "funk animado", onProgress });
   ```
   Sem `image`, o Vertal desenha o personagem de `character`. `startSing`/`getSing` para barra de progresso.
2. **Vibe Code** — o prompt do conector ensina `sing()`; a auto-revisão troca `generateVideo` usado para "cantar" por `sing()`.
3. **Vertal Chat** — "crie um desenho cantando" / "esta foto cantando" / "make a singing cartoon" → ferramenta `sing`
   (rede de segurança no servidor troca `image`/`open_panel avatar` por `sing`). Foto enviada pelo "+" vira o rosto.
   "Crie um **app** de desenho cantando" continua indo para o Vibe Code.

## Preço (regras de sempre, cobrança v2 — nada novo)

`max(custo real medido, piso do vídeo US$ 0,05) × markup`, nunca acima do teto do pior caso.

- Custo real = GPU da música (segundos medidos × preço da GPU que rodou) + GPU do rosto + CPU do orquestrador (+ US$ 0,003 da imagem, se desenhada).
- **API / apps de clientes (atacado × 1,20)**: medido ao vivo 15 s a frio ≈ US$ 0,03 → piso → **US$ 0,06 = 2 créditos**. Só cobra o que fica pronto.
- **Dentro do Vertal Dev (varejo × 1,69)**: piso → US$ 0,0845 = 2,82 → **3 créditos** (débito inteiro). O Chat segura o teto (até 10 créditos no pior caso de 30 s com personagem desenhado) e devolve a diferença quando fica pronto; falhou = devolve tudo.

## Limites e interruptores (dentro do `VERTAL_GPU_CONFIG`)

| Chave | Padrão | Efeito |
|---|---|---|
| `VERTAL_SING_API_ENABLED` | ligado | `"false"` desliga `/v1/sing` para todas as chaves |
| (por chave) `features.video` | — | só chave com vídeo (como a do conector) canta; `features.sing=false` desliga uma chave |
| `VERTAL_SING_CHAT_ENABLED` | ligado | `"false"` desliga no Vertal Chat |
| `VERTAL_SING_CHAT_USER_IDS` | vazio = só a conta do Laércio | `"*"` = todos (decisão dele) |
| `VERTAL_SING_MAX_PER_HOUR` | 6 | trabalhos por chave (API) / por conta (Chat) por hora |
| `VERTAL_SING_CHARGE_ADMINS` | desligado | admins não pagam no Chat (como o Avatar) |

Além disso: rpm da chave, teto mensal da chave (200 créditos no conector) e saldo pré-pago (zero → 402).

## Arquivos

- `supabase/functions/_shared/singing/singCore.ts` (regras puras), `singEngine.ts` (cliente do motor), `singChat.ts` (ferramenta do Chat)
- `supabase/functions/vertal-ai-api/sing.ts`, `supabase/functions/creative-video/sing.ts`
- `infra/vertal-gpu-modal/vertal_avatar.py` (`song`), `vertal_music.py` (devolve a GPU usada)
- `src/lib/vertalSing/chatSing.ts`, artefato `video` em `src/lib/chatAgent/artifacts.ts` / `ArtifactViews.tsx`
- Testes: `src/test/vertal-sing.test.ts`, `infra/vertal-gpu-modal/test_avatar_helpers.py`
