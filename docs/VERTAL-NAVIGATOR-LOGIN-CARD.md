# Vertal Navigator — login no cartão seguro em vez de parar (NAV_LOGIN_CARD)

Pedido e OK do Laércio em 09/12/2026 01:36 ("Sim"). Ligado só para a conta dele.

## O problema (09/12, X da Vertal Dev)
No Vertal Chat ("Entre na conta do X e a cada 4 horas poste…") todo run do Navigator terminava com
"A tarefa foi interrompida porque uma tela de login foi detectada…". O próprio chat escrevia na tarefa
"Se aparecer tela de login ou captcha, parar e aguardar o usuário assumir o controle", então os cartões seguros
de login/senha/2FA (PR #205) nunca apareciam e não havia onde digitar o código 2FA. O agendamento "Postar no X"
era só um lembrete, sem dizer isso. No KYC no celular, a página do Navigator mudou e o link /k/ morreu
("O site mudou de página"), e o documento foi como PDF quando o X pedia foto.

## O que mudou (com a flag)
1. **Login no cartão.** O Worker tira da tarefa as frases "pare/aguarde na tela de login" (pt/en/es; captcha na mesma
   frase vira só a regra de captcha de quebra-cabeça) e acrescenta no fim a regra de login. O navd recebe `loginCard:true`:
   - regra `LOGIN_CARD_RULE`: clicar em Entrar/Log in, `fill_secret` (login salvo no Cofre por site) ou `request_login`
     um campo por etapa (usuário → senha, como o X), código 2FA com `request_user_code`, e **continuar a tarefa original**;
   - `done` que "desiste por causa do login" sem ter pedido o login no cartão volta com erro (no máximo 2 vezes por tarefa);
   - "Entrar com Google/Apple/Microsoft/Facebook/GitHub/X": o cartão mostra a opção; o agente só clica depois do toque;
     página só com esses botões → cartão sem campos;
   - "Abrir navegador ao vivo" no cartão: toma o controle e o agente espera a pessoa entrar à mão.
   - Captcha de caixinha continua com NAV_HUMAN_CHECK; quebra-cabeça para e avisa.
2. **Sessão guardada.** Além do fim de cada tarefa (todos), com a flag os cookies são salvos logo depois de login,
   senha, código ou escolha de provedor (`navigator_profiles`, cifrado). A próxima sessão/rotina abre já logada.
3. **Postar a cada N horas.** O chat recebe a regra: sem a ferramenta `social` ligada, dizer com todas as letras que não
   publica sozinho e oferecer publicar agora (com aprovação) ou um LEMBRETE. O cartão do Agendador de uma tarefa de
   "postar na rede" mostra "Atenção: isto é só um LEMBRETE…" e o resultado manda o chat dizer isso.
   (Postagem real pelo navegador = PR #467, não mesclado; flags SOCIAL_POSTS_* desligadas.)
4. **KYC no celular.** O mesmo link /k/ re-arma para o campo de arquivo da página nova (Worker confere a página a cada
   ~10 s e no envio; navd procura o campo da página atual). Campo que só aceita imagem: o celular converte a 1ª página
   do PDF em JPEG (pdf.js) e mostra antes de enviar; se não der, pede uma foto (`needs_photo`).

## Flags
- Servidor: `VERTAL_NAV_LOGIN_CARD_ENABLED` (ausente = ligado para a allowlist; `"false"` = desligado para todos) e
  `VERTAL_NAV_LOGIN_CARD_USER_IDS` (vazio = só a conta do Laércio; `"*"` = todos, decisão dele). Lidas pelo
  creative-router (tool `nav_login_card_access`); o Worker pergunta e cacheia 60 s.
- Front: `VITE_VERTAL_NAV_LOGIN_CARD=true` + `VITE_VERTAL_NAV_LOGIN_CARD_USER_IDS=` (vazio = só ele) em `.env.production`.
- KYC: as melhorias usam as flags que já existem (`VERTAL_KYC_HANDOFF_*`, `VITE_VERTAL_KYC_HANDOFF`).

## Rollback
- Imediato, sem deploy de código: `VERTAL_NAV_LOGIN_CARD_ENABLED="false"` no VERTAL_GPU_CONFIG (ou segredo avulso).
- Front: `VITE_VERTAL_NAV_LOGIN_CARD=false`.
- Total: reverter o squash do PR e reconstruir o template `vertal-browser` com o navd anterior.

## Arquivos
`supabase/functions/_shared/navLoginCard.ts`, `worker/navLoginCard.ts`, `infra/vertal-browser/navd_login.py`
(+ fiação em `navd.py`, `navd_kyc.py`, `worker/navigatorRoutes.ts`, `worker/kycRoutes.ts`, `_shared/kycHandoff.ts`,
`_shared/navigatorAuthForms.ts`, `_shared/navigatorCore.ts`, `src/components/navigator/NavigatorSecureForms.tsx`,
`src/lib/chatScheduler/runScheduler.ts`, `src/pages/KycPhonePage.tsx`, `src/lib/kyc/pdfToPhoto.ts`), 4 linhas marcadas no
creative-router (engine guard `navLoginCardAllow`). Testes: `src/test/nav-login-card.test.ts`,
`src/components/navigator/__tests__/NavigatorLoginCard.test.tsx`, `infra/vertal-browser/test_navd_login.py`
(casos comuns em `infra/vertal-browser/login_card_cases.json`).
