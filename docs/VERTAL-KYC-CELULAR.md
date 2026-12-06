# KYC no celular (Vertal Navigator) — "Continuar no celular"

Quando o Vertal Navigator (navegador na nuvem, E2B) chega numa etapa de **verificação de identidade** — selfie,
prova de vida, "envie seu documento", campo de arquivo para RG/CNH/passaporte, pedido de permissão de câmera ou
um iframe de fornecedor de KYC (Unico, idwall, Onfido, Veriff, Sumsub, Persona, Jumio, CAF) — o agente **pausa** e
o cartão ao vivo (Vertal Chat e Vibe Code) mostra **"Continuar no celular"**: QR code + link curto assinado, de
**uso único**, que **expira em 10 min** e está **preso à sessão**, mais "Abrir aqui" para quem já está no celular.
A etapa é feita no aparelho do próprio usuário, com a câmera real dele.

## Regra dura: nada de câmera falsa

**Nunca** injetamos, transmitimos ou emulamos câmera no navegador remoto: sem câmera virtual, sem MediaStream
falso, sem `--use-fake-device-for-media-stream`, sem v4l2loopback. Prova de vida detecta isso e seria um vetor de
injeção. Um teste do navd garante que essas flags não aparecem e que a sonda da página nunca toca em `getUserMedia`.

O que acontece, por tipo de etapa:

| Etapa | No celular |
|---|---|
| Fornecedor oferece o próprio "continuar no celular" (sessão cross-device oficial, ou link visível na página) | Botão para o **link oficial do fornecedor** + "Terminei". |
| Upload comum (`<input type=file>`) | Selfie (oval + dicas) ou documento (retângulo + bordas) com a câmera do celular, ou "Escolher do celular". Mostra exatamente o que vai, só envia no toque, e o Navigator coloca o arquivo no campo do site (`DOM.setFileInputFiles`). |
| Só câmera ao vivo, sem link do fornecedor | "Abrir o site neste celular" (URL sem query/fragmento) + "Terminei". Nada é enviado ao navegador remoto. |

O envio do formulário no site continua passando pela **aprovação de escrita** que o Navigator já tem.

## Selfie e documento (só nas nossas páginas)

`src/components/kyc/KycCamera.tsx` + guias puros `src/lib/kyc/faceGuide.ts` e `src/lib/kyc/docGuide.ts`:

- **Selfie:** câmera frontal, oval, MediaPipe Tasks Vision (BlazeFace short range, Apache-2.0, carregado do CDN só
  quando a câmera abre, como no Vigia de Mesas). Dicas ao vivo: centralize, aproxime/afaste, mais luz, luz forte,
  tire os óculos (heurística de armação, só depois de vários quadros), olhe para a câmera (yaw/roll pelos olhos e
  nariz). Tira sozinha quando alinhado e parado por 10 quadros; "Tirar agora" sempre disponível.
- **Documento:** câmera traseira, retângulo na proporção ID-1, bordas por gradiente nas 4 faixas, nitidez
  (variância do Laplaciano), luz e reflexo; tira sozinha com 8 quadros alinhados.
- **Sem retoque:** a foto é o quadro da câmera no tamanho nativo, sem filtro, sem suavização, sem espelho (o espelho
  da selfie é só no CSS da prévia). PNG sem perda quando cabe em 4 MB; senão JPEG qualidade 1.0. Reduzir/recortar
  só se a pessoa tocar em "Reduzir o tamanho" — e ela vê a versão nova antes de enviar. Padrão: original.
- Nenhum quadro sai do aparelho para análise: a detecção roda no navegador do celular.

## Arquivos e privacidade

- O arquivo **não é guardado no banco**: o celular envia, o Worker confere tipo (assinatura do arquivo) e tamanho
  (≤ 4 MB) e repassa **na mesma requisição, em memória**, ao navd, em pedaços.
- No sandbox ele existe só como arquivo temporário (`/tmp/vtl-kyc-*`, 0600) para a página consumir; é apagado ao fim
  da tarefa, ao encerrar a sessão ou em 15 min (o sandbox inteiro morre em ≤ 60 min).
- O registro da passagem guarda **só metadados** (tipo, campos, status, nome/tamanho do arquivo enviado), cifrado com
  AES-256-GCM (`NAVIGATOR_ENC_KEY`/`CONNECTOR_ENC_KEY`) em `ai_gateway_cache` (só service role), validade de 30 min,
  limpeza dos vencidos a cada passagem nova. Nunca vai para log, evento ou auditoria em claro.
- O link curto (32 caracteres = id + HMAC) vale para **um aparelho**: o primeiro que abre recebe uma chave de
  aparelho (guardada só naquela aba); outro aparelho recebe "já foi aberto em outro aparelho".
- A página `/k/<token>` é a **única** com `Permissions-Policy: camera=(self)` (o resto do site continua `camera=()`),
  `Referrer-Policy: no-referrer`, `noindex`, e fica fora do fallback do service worker.

## Retomada e fim

- Todos os campos preenchidos ou "Terminei" → o navd recebe `done`/`uploaded`, o agente retoma e observa a página de novo.
- Cancelar (no cartão ou no celular), link vencido (10 min) ou falha → o agente **para** com uma frase clara
  ("Parei: …. Nada foi enviado.") e o cartão mostra o status final; nada fica girando.
- O passo do browser-use tem teto de 180 s, por isso o navd **não bloqueia o passo**: abre o pedido, pausa o agente
  (`agent.pause()`, que não conta no teto) e recusa as ações planejadas para aquela página.

## Idioma e visual

pt-BR (padrão), en e es (`src/lib/kyc/i18n.ts`). O idioma segue a **conversa**: o idioma em que o usuário escreve
no Vertal Chat / Vibe Code (`src/lib/kyc/chatLangDetect.ts`, mesmo detector do Agendador; links não contam; mensagem
curta como "ok" não decide) → idioma salvo da conta (`vertal-ui-lang`) → navegador (só reserva) → pt-BR
(`pickKycLang`). O chat avisa o idioma só com a flag do cliente (`useKycChatLangSync`); fica na aba
(`sessionStorage`), então vale depois de recarregar. O idioma vai no `/api/kyc/watch` e fica **gravado com a passagem**:
o cartão, a página `/k/<token>` (inclusive erros sem `view`, como "aberto em outro aparelho", e `<html lang>`), as
frases de fim ("Parei: …" do navd, sempre pt-BR, trocadas inteiras no cliente por `localizeKycStopText`) e a aprovação
de envio que vem logo depois (até 30 min depois da passagem; sem passagem os textos do Navigator são os de sempre)
saem no mesmo idioma. As frases pt de `KYC_STOP_TEXTS` têm de ser iguais às de `kyc_stop_text()` no navd (teste).
Ainda em pt: o resto do cartão do Navigator ("Trabalhando…", "Passos do agente") e o cartão de pagamento.
Visual sóbrio (Hallmark): uma superfície, texto curto, um botão principal, sem gradiente nem brilho.

**Depois de cancelar/expirar (navd, `REOPEN_COOLDOWN_S` = 45 s):** na **mesma tarefa**, a página onde a passagem acabou
não abre outro cartão sozinha (o agente para com a frase "Parei: …"). Numa **tarefa nova** (cada `/task` é uma tarefa)
o fim anterior **nunca para** nada: o cartão só não reabre sozinho naquela página até o intervalo passar, e se a tarefa
nova nomeia outro site (ex.: "leia example.com") o fim anterior é esquecido. Antes (bug de 05/12), a tarefa nova feita
logo depois do cancelamento parava na hora com "Parei: você cancelou…", porque a sonda rodava na página antiga antes
de o agente navegar.
Também numa tarefa nova que nomeia **outro site**, a página que sobrou da tarefa anterior (onde o agente ainda está no
1º passo) não abre cartão nenhum, nem depois dos 45 s (teste real 06/12: "leia example.com" abria um cartão novo na
página de KYC antiga). Depois que o agente navega, uma etapa de KYC de verdade abre o cartão normalmente.

## Peças

| Arquivo | O quê |
|---|---|
| `supabase/functions/_shared/kycHandoff.ts` | Núcleo puro: flag, fornecedores, detecção, link assinado, estado, arquivo, idioma. |
| `infra/vertal-browser/navd_kyc.py` + trechos em `navd.py` | Sonda fixa e só leitura, pausa, ferramenta `request_kyc_handoff`, `/kyc/arm`, `/kyc/probe`, `/kyc/file`. |
| `infra/vertal-browser/kyc_cases.json` | Casos de detecção compartilhados (vitest + unittest). |
| `worker/kycRoutes.ts` | `/api/kyc/access|watch|cancel` (dono) e `/api/kyc/h/<token>/open|upload|done|cancel` (celular). |
| `worker/index.ts` | Rota `/api/kyc/*` e Permissions-Policy só em `/k/`. |
| `supabase/functions/creative-router/index.ts` | 1 linha: `tool: "kyc_access"` (lê a flag; fora da allowlist = 404). |
| `src/components/kyc/*`, `src/lib/kyc/*`, `src/pages/KycPhonePage.tsx` | Cartão, câmera, página do celular. |
| `src/components/vertal-chat/VertalNavigatorCard.tsx`, `src/components/vibe-code/VibeNavigatorCard.tsx` | 1 linha cada: `<KycNavigatorSlot …/>` (null com a flag desligada). |

## Flags (tudo desligado por padrão)

| Onde | Chave | Valor |
|---|---|---|
| `VERTAL_GPU_CONFIG` (servidor) | `VERTAL_KYC_HANDOFF_ENABLED` | `"true"` liga. Ausente/qualquer outro = desligado. |
| `VERTAL_GPU_CONFIG` (servidor) | `VERTAL_KYC_HANDOFF_USER_IDS` | Vazio = só a conta do Laércio. `"*"` = todos (decisão dele). |
| `.env.production` (cliente) | `VITE_VERTAL_KYC_HANDOFF` | `false` neste PR. `true` registra `/k/:token` e monta o cartão. |
| `.env.production` (cliente) | `VITE_VERTAL_KYC_HANDOFF_USER_IDS` | Vazio = só a conta do Laércio. |

Desligado: o cartão não monta (nenhuma chamada), `/k/:token` não existe, `/api/kyc/*` do dono responde 404, o navd
nunca recebe `/kyc/arm` — então nenhuma sonda, pausa ou ferramenta nova roda. O Navigator, a persona v3, o
preview/vínculo do Vibe Code e o Agendador ficam exatamente como estão.

**Rollback sem deploy:** `VERTAL_KYC_HANDOFF_ENABLED` = `"false"` no `VERTAL_GPU_CONFIG`. Em até 60 s o Worker
responde 404 e para de renovar o "arm"; o arm do navd vence sozinho em 6 min (depois disso nenhuma pausa nova, e uma
pausa aberta é solta com "Parei na etapa de verificação…"). Cliente: `VITE_VERTAL_KYC_HANDOFF=false`.

## Para ligar (precisa do OK do Laércio)

1. Merge deste PR (Workers Builds + Supabase GitHub integration redeploya `creative-router`). Sem migração.
2. **Rebuild do template E2B `vertal-browser`** (leva `navd_kyc.py` e o `navd.py` novo) — mesmo comando da fase 1 em
   `docs/VERTAL_NAVIGATOR.md`, na VM `ubuntu@132.226.249.211`. Sem o rebuild o Worker responde `supported:false`
   (template antigo) e nada aparece.
3. `VERTAL_GPU_CONFIG`: `VERTAL_KYC_HANDOFF_ENABLED="true"` (sem `_USER_IDS` = só a conta dele). Comparar o digest
   vivo antes de editar (outros projetos mexem neste segredo).
4. `.env.production`: `VITE_VERTAL_KYC_HANDOFF=true` (lista vazia) → deploy do front.
5. Teste: página pública de teste com `<input type=file accept="image/*">` e o texto "Envie seu documento" →
   cartão → QR no celular → foto → "Enviar ao site" → o arquivo aparece no campo; cancelar e deixar expirar.

Opcional (não aplicado): limpeza agendada dos registros vencidos, se quiser garantia além da limpeza por uso:
`select cron.schedule('kyc-handoff-sweep', '*/30 * * * *', $$delete from public.ai_gateway_cache where key like 'kyc:%' and expires_at < now()$$);`

## Correções do teste real (05/12/2026)

1. **Arquivo apagado depois do upload.** O navd guarda quais campos o celular preencheu (rótulo + nome do
   arquivo, por página). Ao retomar, o próximo passo do agente lê "o arquivo JÁ ESTÁ no campo «…» = nome.png;
   não mexa" (no lugar dos erros da pausa). `input`/`click` num `<input type=file>` preenchido (ou no
   "Escolher arquivo") é recusado; na 3ª tentativa o agente para com "Parei: o arquivo … já está no campo".
   Se a página esvaziar o campo, o navd recoloca o arquivo (até 2 vezes). O botão final daquela página
   (Continuar/Enviar/Próximo… ou Enter) pede a **aprovação de escrita** do usuário antes.
2. **Turno sumindo ao recarregar.** Com a flag do cliente, o Vertal Chat grava o turno assim que a tarefa do
   navegador começa (texto já mostrado + cartão "ao vivo" com `live: {sessionId, runId}`) e troca pelo turno
   final no fim. Recarregar: o cartão volta ao vivo (com o "Continuar no celular") se a sessão ainda roda,
   mostra o resultado se terminou, ou "interrompida" — nunca some.
3. **2º cartão "esperando".** Fim explícito (cancelado/vencido/falha) não reabre sozinho na mesma página por
   45 s (navd); no mesmo pedido o chat não manda outra tarefa do navegador depois de um fim de KYC; o resultado
   diz ao modelo "NÃO repita". O Worker encerra (`cancelled/run_stopped`) uma passagem aberta sem pedido no navd,
   e o cartão mostra "A tarefa parou. Este link não vale mais." quando o agente para.
4. **Chat recusando.** Com a flag do servidor, pedido de documento/selfie/prova de vida liga o Navigator e
   a regra `KYC_CHAT_RULE` (no fim do prompt): não recusar, oferecer o "Continuar no celular", nunca gerar ou
   inventar documento, nunca mandar o navegador "criar imagem de teste".

## Continuação (05/12/2026, noite) — link, painel e recusa no idioma da conversa

Só atrás das flags que já estão ligadas só para o Laércio (`VERTAL_PERSONA_V3_*` / `VERTAL_KYC_HANDOFF_*` no servidor,
`VITE_VERTAL_KYC_HANDOFF` no cliente). `VERTAL_GPU_CONFIG` não mudou; navd não mudou (sem rebuild do template).

- **Link → Navigator.** "Open https://… and upload a photo of my ID on this test page" abria o cartão de compra de
  domínio: o "page" inglês casava com "pag[ae]" (pagar) e o link contava como domínio. Com a flag, o roteamento é
  estrito (`supabase/functions/_shared/navigatorIntentRouting.ts`): abrir/agir num link vai para o Navigator; o cartão
  só sai para comprar, registrar ou consultar um domínio ("is x.com available?", "compra o domínio x.com.br",
  "¿está disponible x.com?"). Vale no Vertal Chat e no Vibe Code (o /builder não muda).
- **Painel do Navigator** (status "Trabalhando…", "Passos do agente", som, assumir controle, fechar, recibos) no
  idioma da conversa, na mesma ordem do #441: conversa → idioma salvo da conta → navegador → pt-BR
  (`src/lib/navigator/navLang.ts` + `navText.ts`). Flag desligada: textos de sempre. A sub-página /navegar/:id fica em pt.
- **Recusa.** A linha do passo diz o tipo certo: formulário/envio ("Form submission/confirmation declined: nothing was
  sent.") × pagamento ("Payment action declined."), em pt/en/es. O navd já manda `category: "write"` na recusa do envio.
- **Resumo final** depois da recusa no idioma da conversa: linha de idioma no fim dos resultados das ferramentas
  (persona v3, só fora do português) + dica no resultado do Navigator (cliente, flag).

Rollback: reverter o squash do PR (sem migration, sem config). Ou desligar as flags acima.

## Limites conhecidos

- Detecção por palavras (pt/en/es) + domínios de fornecedor + campos de arquivo + vídeo ao vivo: conservadora (frase
  sozinha não pausa). Iframes de outra origem não são lidos por dentro; campos de arquivo dentro deles não são preenchidos.
- "Abrir o site neste celular" pode pedir login de novo no celular (os cookies da nuvem não vão para o aparelho).
- A heurística de óculos é só uma dica; o oval é aproximado quando a câmera entrega proporção diferente da tela.
- Não há sessão de emulador Android hoje; o Vibe Code preview roda no aparelho do próprio usuário (câmera real dele),
  então não precisa de passagem. Quando existir sessão de emulador, ela usa o mesmo `/api/kyc/*`.

## Continuação 2 (05/12/2026, só nas flags do Laércio)

- **Resumo final do agente no idioma da conversa.** O navd aceita `lang` ("en"/"es") no `POST /task`; sem ele (ou qualquer outro valor) a regra continua "responda e resuma em português do Brasil". O cliente manda o idioma da conversa (mesma ordem do #441: conversa → conta → navegador → pt-BR) só com a flag do painel ligada; o Worker só repassa ao navd se `kycAccess` (VERTAL_KYC_HANDOFF_*) for verdadeiro para o usuário. Exige template `vertal-browser` reconstruído.
- **Linha de status do chat** ("Navegando no site (você acompanha ao vivo)…", abrir/fechar o navegador, "Conferindo o domínio e o preço", "Preparando o pedido do domínio") no idioma da conversa com a flag; sem ela, os textos de sempre.
- Fora do escopo (abertos): composer e diálogo de pagamento do Vibe Code.
- Reteste 05/12 ~23:00: a tarefa enquadrada pelo Worker (`framedNavigatorTask`) dizia "na resposta final (done), responda em português" e vencia a regra do navd; agora ela segue o mesmo `replyLang` (só com a flag).
