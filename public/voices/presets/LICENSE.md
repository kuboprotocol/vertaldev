# Vozes prontas do Vertal Chat — origem e licença

Arquivos: `pt-br-feminina.mp3`, `pt-br-masculina.mp3`, `en-female.mp3`, `en-male.mp3`, `es-femenina.mp3`, `es-masculina.mp3`.

São **referências curtas (11–14 s)** usadas pelo motor de voz do Vertal (Chatterbox Multilingual, MIT, app Modal
`vertal-voice`) para dar o timbre das "vozes prontas" no Vertal Chat. Não são gravações de pessoas reais.

- Geradas em 07/12/2026 com o **Kokoro-82M** (hexgrad/Kokoro-82M, licença **Apache-2.0**), pelo pacote
  `kokoro-onnx` 0.4.9 (MIT) com os arquivos `kokoro-v1.0.int8.onnx` (sha256 6e742170…) e `voices-v1.0.bin`
  (sha256 bca610b8…) de https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0.
- Vozes do Kokoro usadas (sintéticas, distribuídas com o modelo sob Apache-2.0):
  | arquivo | voz Kokoro | idioma |
  |---|---|---|
  | pt-br-feminina.mp3 | `pf_dora` | pt-BR |
  | pt-br-masculina.mp3 | `pm_alex` | pt-BR |
  | en-female.mp3 | `af_heart` | en-US |
  | en-male.mp3 | `am_michael` | en-US |
  | es-femenina.mp3 | `ef_dora` | es |
  | es-masculina.mp3 | `em_alex` | es |
- Textos lidos: originais do Vertal ("Olá! Eu sou a voz do Vertal Chat…" e traduções), sem obra de terceiros.
- Saída do Kokoro: 24 kHz, convertida para MP3 mono 96 kbps com ffmpeg.

Apache-2.0 permite uso comercial, modificação e redistribuição; o aviso de licença do Kokoro-82M fica neste arquivo
e em THIRD_PARTY_NOTICES.md. A voz do usuário ("Minha voz") nunca fica aqui: ela vem do Clonador de voz, com o
consentimento gravado na tabela `vertal_voice_clones`.

## Vozes de personagem dos jogos (Vertal Game Kit 3.5, 09/12/2026)

Arquivos `game-*.mp3`: referências para o elenco dos jogos (crianças, idosos, narradora), feitas do mesmo jeito
(Kokoro-82M via `kokoro-onnx` 0.4.9, mesmos arquivos de modelo), com o tom ajustado pelo filtro `rubberband` do
ffmpeg (e `atempo` nos idosos). Não são gravações de pessoas reais. Só o Asset Studio dos jogos usa (não aparecem no
seletor de voz do chat).

| arquivo | voz Kokoro | ajuste |
|---|---|---|
| game-en-boy.mp3 | `af_nova` | +2,5 semitons |
| game-en-boy-bold.mp3 | `am_puck` | +7 semitons |
| game-en-boy-small.mp3 | `af_kore` | +4 semitons, 1,03× |
| game-en-girl.mp3 | `af_sky` | +3,5 semitons |
| game-en-elder-male.mp3 | `bm_lewis` | −1 semitom, 0,93× |
| game-en-elder-female.mp3 | `bf_emma` | −1,5 semitom, 0,92× |
| game-en-narrator.mp3 | `bf_isabella` | 0,97× |
| game-pt-br-menino.mp3 | `pm_alex` | +7 semitons |
| game-pt-br-menina.mp3 | `pf_dora` | +3 semitons |
| game-pt-br-idoso.mp3 | `pm_santa` | −1 semitom, 0,94× |
| game-pt-br-idosa.mp3 | `pf_dora` | −2 semitons, 0,92× |

## Atribuição Creative Commons (dados de treino do Kokoro-82M)

Segundo o cartão do modelo (https://huggingface.co/hexgrad/Kokoro-82M, seção "Creative Commons Attribution"),
estes áudios CC BY fizeram parte do conjunto usado para treinar o Kokoro v1.0:

| Dados | Uso | Licença |
|---|---|---|
| Koniwa (`tnc`) — https://github.com/koniwa/koniwa | < 1 h | CC BY 3.0 — https://creativecommons.org/licenses/by/3.0/ |
| SIWIS French Speech Synthesis Database — https://datashare.ed.ac.uk/handle/10283/2353 | < 11 h | CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/ |

As vozes prontas não contêm esses áudios; o crédito é dado por cautela, como o autor do modelo pede.
