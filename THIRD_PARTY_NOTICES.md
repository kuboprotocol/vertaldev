# Third-party notices

Este arquivo lista código de terceiros incorporado (ou adaptado) neste repositório e as respectivas licenças.

## PR-Agent

- Projeto: PR-Agent — https://github.com/The-PR-Agent/pr-agent
- Versão de referência: commit `e49163c25383184f87c90bd99d983eb2c9a3349f` (novembro de 2026)
- Licença: MIT
- O que foi adaptado (reescrito em TypeScript, sem copiar o código Python):
  - Prompts de `pr_agent/settings/pr_reviewer_prompts.toml`, `code_suggestions/pr_code_suggestions_prompts.toml`,
    `code_suggestions/pr_code_suggestions_reflect_prompts.toml`, `pr_description_prompts.toml` e
    `pr_questions_prompts.toml` → `supabase/functions/_shared/vibeReviewPrompts.ts`
  - Estrutura de findings, autorreflexão com nota 0–10, formato de código numerado (`__new hunk__`) e
    reindentação da substituição (`pr_agent/algo/findings.py`, `code_replacement.py`, `git_patch_processing.py`)
    → `supabase/functions/_shared/vibeReviewEngine.ts`
  - Comandos `/review`, `/improve`, `/describe`, `/ask` (`pr_agent/agent/command_registry.py`)
    → `supabase/functions/vibe-code-agent/review.ts` e `src/lib/vibeReview/slashCommands.ts`

```
MIT License

Copyright (c) 2026 The PR Agent

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Plandex

- Projeto: Plandex — https://github.com/plandex-ai/plandex
- Versão de referência: commit `e2d772072efadbe41d2946d97d79be55532dbab5`
- Licença: MIT
- O que foi adaptado (reescrito em TypeScript, sem copiar o código Go):
  - Níveis de autonomia (`app/shared/plan_config.go`), pacotes de modelos por papel
    (`app/shared/ai_models_packs.go`), mudanças pendentes revisadas antes de aplicar, rewind e
    auto-debug com limite de tentativas → `supabase/functions/_shared/vibePlandexEngine.ts`,
    `supabase/functions/vibe-code-agent/plan.ts` e `src/lib/vibePlan/`

```
MIT License

Copyright (c) 2025 PlandexAI Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Grafo de tarefas (inspirado no Task Master — sem código de terceiros)

O grafo de tarefas (`supabase/functions/_shared/vibeTaskGraph.ts`, prompts do planejador em
`supabase/functions/_shared/vibePlanPrompts.ts`) é uma implementação própria (clean-room) inspirada no
**conceito** do Task Master (https://github.com/eyaltoledano/claude-task-master): tarefas com prioridade,
dependências, subtarefas e "próxima tarefa". Não contém código, prompts nem texto do Task Master. Nada
dele foi copiado porque a licença do Task Master é MIT acrescida da Commons Clause, que proíbe vender o
software ou um serviço cujo valor venha substancialmente dele.

## Hallmark — guia de design do Vibe Code / Vertal Chat

- Projeto: Hallmark (Together AI) — https://github.com/Nutlope/hallmark
- Versão de referência: commit `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` (novembro de 2026), skill v2.0.0
- Licença: MIT — Copyright (c) 2026 Hallmark contributors (mesmo projeto creditado na seção "Hallmark" do redesign do site, PR #352)
- O que foi adaptado (sem copiar scripts nem imagens do projeto), atrás da flag `VERTAL_HALLMARK_DESIGN_ENABLED`
  (ver `docs/VERTAL-HALLMARK-DESIGN.md`):
  - A lista de clichês do "Floor" e dos gates (`skills/hallmark/SKILL.md`, `references/gates.md`), reescrita em
    português → `supabase/functions/_shared/vertalHallmarkDesign.ts`
  - Cabeçalho, tokens `:root` e links de fonte dos 50 temas (`references/themes/*.md`) →
    `supabase/functions/_shared/vertalHallmarkThemes.generated.ts` (gerado por `scripts/vertal-hallmark-design/build-themes.mjs`)

## Atomic CRM (base do Vertal CRM)

- Projeto: Atomic CRM (Marmelab) — https://github.com/marmelab/atomic-crm
- Versão de referência: commit `bfcb138bd549b03fa7c4a8c03c8212b6fd08b8bf` (novembro de 2026)
- Licença: MIT (texto completo também em `src/components/vertal-crm/LICENSE.atomic-crm.md`)
- O que foi adaptado: modelo de dados (contatos, empresas, negócios, notas, tarefas, etiquetas), status de contato,
  tipos de tarefa, agrupamento/reordenação do Kanban, formato CSV e organização das telas →
  `supabase/functions/_shared/vertalCrm/core.ts`, `supabase/migrations/20261125160000_vertal_crm.sql`, `src/components/vertal-crm/*`.
  Na interface o produto aparece só como “Vertal CRM”.

```
The MIT License (MIT)

Copyright (c) 2024-present, Francois Zaninotto, Marmelab

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NON INFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Hallmark

- Projeto: Hallmark (Together AI) — https://github.com/Nutlope/hallmark
- Versão de referência: commit `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` (novembro de 2026), skill v2.0.0
- Licença: MIT — Copyright (c) 2026 Hallmark contributors
- O que foi adaptado (sem copiar scripts nem imagens do projeto):
  - Tokens do tema **Console** (`skills/hallmark/references/themes/console.md`) e as regras do "Floor"
    (`skills/hallmark/SKILL.md`, `references/gates.md`) → `src/styles/hallmark-site.css`,
    `src/components/site/siteUi.tsx` (redesign do site vertal.dev, ver `docs/VERTAL-HALLMARK-SITE.md`)

## Karpathy-Inspired Coding Guidelines (Vertal Karpathy Rules)

- Project: andrej-karpathy-skills by forrestchang — https://github.com/forrestchang/andrej-karpathy-skills
  (now served from https://github.com/multica-ai/andrej-karpathy-skills), derived from Andrej Karpathy's
  observations on LLM coding pitfalls
- Reference version: commit `2c606141936f1eeef17fa3043a72095b4765b9c2` (April 2026), `CLAUDE.md`
- License: MIT (stated in the project's README; the repository ships no separate LICENSE file)
- What was adapted (condensed and rewritten, the file itself is not copied): the four principles (Think Before
  Coding, Simplicity First, Surgical Changes, Goal-Driven Execution) → `supabase/functions/_shared/vertalKarpathyRules.ts`,
  the coding-rules guide for Vibe Code / Vertal Chat behind `VERTAL_KARPATHY_RULES_ENABLED`
  (see `docs/VERTAL-KARPATHY-RULES.md`)

## MediaPipe Tasks Vision + EfficientDet-Lite0 (Vigia de Mesas)

- Projeto: MediaPipe (Google) — https://github.com/google-ai-edge/mediapipe, pacote `@mediapipe/tasks-vision@1.3.0`
- Licença: Apache-2.0
- Modelo: EfficientDet-Lite0 (float16) do MediaPipe Object Detector, classes do COCO, Apache-2.0
  (https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite)
- Uso: carregado do CDN (jsDelivr) só no navegador, quando a pessoa liga uma câmera em `/creative/vigia-mesas`
  (flag `VITE_VERTAL_VIGIA_MESAS`). Não entra no `package.json` nem no bundle. Nenhum quadro sai do aparelho.
  Ver `docs/vigia-mesas/README.md`.

## go2rtc (Vertal Camera Bridge)

- Projeto: go2rtc por Alexey Khit (AlexxIT) — https://github.com/AlexxIT/go2rtc, versão de referência `v1.10.0`
- Licença: MIT (verificada no repositório em 05/12/2026)
- Uso: **não é copiado para este repositório.** Os instaladores de `tools/vertal-camera-bridge/` (`install.sh`,
  `install.ps1`) baixam o binário oficial da página de releases do projeto, e o `docker-compose.yml` usa a imagem
  oficial `alexxit/go2rtc:1.10.0`. O agente da Ponte só fala com a API local do go2rtc (`/api/webrtc`, `/api/streams`,
  `/api/onvif`). Ver `tools/vertal-camera-bridge/README.md`. Uma distribuição empacotada da Ponte (fase 2) deve levar
  o texto da licença MIT do go2rtc junto do binário.
- O detector de pessoas do "Mapear" (Vertal Câmeras) é o mesmo MediaPipe + EfficientDet-Lite0 do Vigia de Mesas (acima).

## Kokoro-82M (vozes prontas do Vertal Chat)

- Projeto: Kokoro-82M por hexgrad — https://huggingface.co/hexgrad/Kokoro-82M (pesos e vozes); geração feita com
  `kokoro-onnx` 0.4.9 (MIT) — https://github.com/thewh1teagle/kokoro-onnx
- Licença: Apache-2.0
- Uso: **não roda no Vertal.** Foi usado uma vez (07/12/2026) para gerar as 6 referências curtas em
  `public/voices/presets/*.mp3` (vozes sintéticas `pf_dora`, `pm_alex`, `af_heart`, `am_michael`, `ef_dora`, `em_alex`),
  que dão o timbre das "vozes prontas" do Vertal Chat no motor Chatterbox (app Modal `vertal-voice`). Detalhes em
  `public/voices/presets/LICENSE.md`.
- Atribuição Creative Commons pedida pelo cartão do modelo (áudios CC BY usados no treino do Kokoro v1.0):
  - Koniwa (`tnc`) — https://github.com/koniwa/koniwa — CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/)
  - SIWIS French Speech Synthesis Database — https://datashare.ed.ac.uk/handle/10283/2353 — CC BY 4.0
    (https://creativecommons.org/licenses/by/4.0/)

## MuseTalk 1.5 (Vertal Avatar AI na GPU própria)

- Projeto: MuseTalk — https://github.com/TMElyralab/MuseTalk (Lyra Lab, Tencent Music Entertainment), commit
  `c7513c27150a86d8c11222a5058940269fd06196`; pesos `TMElyralab/MuseTalk` (`musetalkV15/unet.pth`) no Hugging Face.
- Licença do código: MIT ("Copyright (c) 2024 Tencent Music Entertainment Group"). Pesos: segundo o README oficial,
  "available for any purpose, even commercially" (o modelo foi treinado também no HDTF; o README pede para falar com
  os donos do HDTF sobre comercialização — ponto registrado para decisão do Laércio).
- Uso: roda só no servidor, no app Modal `vertal-avatar` (`infra/vertal-gpu-modal/vertal_avatar.py`), clonado no
  build da imagem; nenhum arquivo do MuseTalk é copiado para este repositório. A caixa do rosto foi reescrita a partir
  de `musetalk/utils/preprocessing.py` usando os 68 pontos do face-alignment (sem DWPose/mmpose).
- Componentes usados no app (todos permitem uso comercial):
  - `stabilityai/sd-vae-ft-mse` — MIT.
  - `openai/whisper-tiny` — MIT (só o encoder, para os recursos de áudio).
  - Face parsing BiSeNet `79999_iter.pth` (zllrunning/face-parsing.PyTorch, MIT; baixado do espelho
    `ManyOtherFunctions/face-parse-bisent`) + `resnet18-5c106cde.pth` (torchvision, BSD-3-Clause).
  - face-alignment 1.4.1 (Adrian Bulat, BSD-3-Clause), detector S3FD e 2D-FAN.
- Não usado (licenças não comerciais): InsightFace, Wav2Lip, Basel Face Model.

```
MIT License

Copyright (c) 2024 Tencent Music Entertainment Group

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Vertal Linux (app Android, modo Local) — binários em `android/app/src/main/jniLibs/{arm64-v8a,x86_64}/`

- **proot** 5.1.107 (pacote Termux `proot 5.1.107.105`): `libproot.so`, `libproot-loader.so`, `libproot-loader32.so`.
  Licença **GPL-2.0**. Código-fonte: https://github.com/termux/proot (executado como programa separado, não ligado ao app).
- **talloc** 2.5.0 (pacote Termux `libtalloc`): `libtalloc.so`. Licença **LGPL-3.0**. Fonte: https://talloc.samba.org
- **libandroid-shmem** 0.7 (pacote Termux): `libandroid-shmem.so`. Licença **BSD-3-Clause**. Fonte: https://github.com/termux/libandroid-shmem
- Os binários vieram de packages.termux.dev, ajustados com patchelf (`libtalloc.so.2` → `libtalloc.so`, RUNPATH removido).
- **Alpine Linux** minirootfs 3.25.0: baixado pelo próprio app na primeira vez (não vai no APK), conferido por SHA-256.
