# Vertal Navigator · caixinha "Não sou um robô" (NAV_HUMAN_CHECK)

Pedido do Laércio (08/12/2026): no Vertal Chat, ao entrar no Substack pelo navegador, o agente parou em
"Please complete the captcha to continue" (reCAPTCHA v2 do login) e pediu 5× ao usuário até desistir — a regra antiga
do navd era "Não resolva captcha: peça ao usuário".

## O que faz (só com a flag)
- Detecta a caixinha: iframe de `challenges.cloudflare.com` (Turnstile, inclusive a página "Verify you are human"),
  `google.com|recaptcha.net/recaptcha/(api2|enterprise)/anchor` (reCAPTCHA v2), `hcaptcha.com …#frame=checkbox`;
  ou texto "Verify you are human" / "Não sou um robô" / "Please complete the captcha" (pt/en/es).
- Acha o quadradinho dentro do iframe (CDP `DOM.getDocument` com pierce, inclusive shadow root fechado; senão a posição
  padrão do widget), move o mouse em curva e clica UMA vez com desvio de poucos px (eventos reais `Input.dispatchMouseEvent`).
- Espera até 15 s: liberou quando aparece o token (`cf-turnstile-response` / `g-recaptcha-response` / `h-captcha-response`),
  a caixinha fica marcada, o desafio some ou a página muda.
- No máximo 3 cliques por página por tarefa (1 + 2 novas tentativas). O 1º é automático (depois da resposta do modelo);
  os outros pela ferramenta `click_human_check`. `ask_user` pedindo para "resolver o captcha" vira uma tentativa.
- Quebra-cabeça (bframe do reCAPTCHA ou desafio do hCaptcha visível) ou 3 cliques sem liberar → o agente PARA e a resposta
  diz que o site pede um passo humano ("Assumir controle" na tela ao vivo). Texto no idioma da conversa (pt/en/es).
- Nunca: serviço pago/fazenda de captcha, resolver imagem ou áudio, falsificar impressão digital/UA do navegador.
  O navegador já é o Chromium normal (não headless) com perfil persistente, `--lang=pt-BR`, 1280×800.

## Flag (VERTAL_GPU_CONFIG ou segredo avulso; o avulso vence)
- `VERTAL_NAV_HUMAN_CHECK_ENABLED` = `"true"` liga. Ausente/qualquer outro valor = desligado para todos.
- `VERTAL_NAV_HUMAN_CHECK_USER_IDS` = lista de uuids. Vazio/ausente = só a conta do Laércio. `"*"` = todos (decisão dele).
- Caminho: Worker `/api/navigator/task` → `creative-router` tool `nav_human_check_access` (200/404, cache 60 s) →
  `humanCheck: true` no `/task` do navd. Desligado = corpo do `/task` igual a sempre e regra antiga no prompt.
- Rollback: `VERTAL_NAV_HUMAN_CHECK_ENABLED` = `"false"` (efeito em ≤ 60 s, sem deploy).

## Arquivos
- `infra/vertal-browser/navd_humancheck.py` (detecção, ponto do clique, mouse, tentativas) + `test_navd_humancheck.py`.
- `infra/vertal-browser/navd.py` (ferramenta, regra no prompt, on_step, parada), template: `build-template.mjs`, `e2b.Dockerfile`.
- `supabase/functions/_shared/navHumanCheck.ts`, `worker/navHumanCheck.ts`, 2 linhas no `creative-router`.
- Depois de mudar o navd: reconstruir o template E2B `vertal-browser` na VM (ver docs/VERTAL_NAVIGATOR.md).
