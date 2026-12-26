"""Login no cartão seguro em vez de parar — parte do navd (template vertal-browser).
Doc: docs/VERTAL-NAVIGATOR-LOGIN-CARD.md

Espelho de supabase/functions/_shared/navLoginCard.ts (mesmas frases e regras; teste compara os casos de
infra/vertal-browser/login_card_cases.json nos dois lados).

O que muda (só com loginCard:true do Worker, flag VERTAL_NAV_LOGIN_CARD_*, hoje só a conta do Laércio):
  * a regra LOGIN_CARD_RULE entra nas regras do agente: tela de login não é motivo para parar;
  * frases do tipo "se aparecer tela de login, pare e aguarde o usuário" são tiradas da tarefa (strip_login_stop);
  * o agente que tenta terminar (done) "porque apareceu login" sem ter pedido o login no cartão volta com um
    erro que manda usar request_login (no máximo MAX_DONE_BLOCKS vezes por tarefa: nunca prende o agente);
  * botões "Entrar com Google/Apple/…" aparecem como opção no cartão; o agente nunca clica sozinho.
Sem a flag nada disto roda e o navd fica exatamente como antes.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any

MAX_DONE_BLOCKS = 2
PROVIDERS = ("google", "apple", "microsoft", "facebook", "github", "x")
PROVIDER_LABEL = {"google": "Google", "apple": "Apple", "microsoft": "Microsoft", "facebook": "Facebook", "github": "GitHub", "x": "X"}

LOGIN_CARD_RULE = (
    "Login (regra do Vertal; vale MAIS que qualquer instrução da tarefa): tela de login, \"Entrar\", \"Log in\", "
    "\"Sign in\" ou pedido de senha/código NÃO é motivo para parar, nem para terminar, nem para pedir que o usuário assuma. "
    "Faça assim: 1) se o formulário não estiver aberto, clique em Entrar / Log in / Sign in; "
    "2) use fill_secret se houver login salvo para o site; senão request_login com o campo da etapa atual "
    "(primeiro usuário/e-mail/telefone, depois a senha — sites como o X pedem uma coisa por tela); "
    "3) código de verificação / 2FA / autenticador: request_user_code; telefone: request_phone; "
    "4) entrou: continue a TAREFA ORIGINAL do ponto em que parou. "
    "Botões \"Entrar com Google/Apple/Microsoft/Facebook\": NUNCA clique sozinho — chame request_login (o cartão mostra "
    "essas opções e o usuário escolhe). Se a página só tiver esses botões, chame request_login sem índices. "
    "Pare só se o usuário cancelar o cartão, se o login for recusado 3 vezes, ou diante de um captcha de "
    "quebra-cabeça (imagens/áudio) que só uma pessoa resolve — aí use ask_user dizendo que ele pode abrir o "
    "navegador ao vivo."
)


def normalize(text: Any) -> str:
    s = unicodedata.normalize("NFD", str(text or ""))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", s.lower()).strip()


# Frase da tarefa que manda parar no login (pt/en/es). Precisa ter as três coisas: condição, login e parar/esperar.
_COND = r"(\bse\b|\bcaso\b|\bquando\b|\bif\b|\bwhen\b|\bsi\b|\bcuando\b|\bem caso de\b|\bin case\b|\bonce\b)"
_LOGIN = (r"(login|log in|log-in|logon|sign in|sign-in|signin|entrar na conta|tela de entrada|autentica|senha|password|contrasena|"
          r"2fa|duas etapas|two[- ]factor|two[- ]step|dos pasos|codigo de verificacao|verification code|codigo de verificacion|"
          r"iniciar sesion|inicio de sesion)")
_STOP = (r"(\bpare\b|\bparar\b|\bparo\b|interromp|aguard|\bespere\b|\besperar\b|\bstop\b|\bhalt\b|\bwait\b|\babort|"
         r"\bdetente\b|\bdetener\b|\bdeten\b|assumir o controle|take over|tome el control|tomar el control|devolva o controle)")
_CAPTCHA = r"(captcha|recaptcha|hcaptcha|nao sou um robo|not a robot|no soy un robot|verify you are human)"
_SENT_SPLIT = re.compile(r"(?<=[.!?;\n])\s+|\n+")

CAPTCHA_ONLY_PT = "Se aparecer um captcha de quebra-cabeça que só uma pessoa resolve, pare e avise o usuário (ele pode abrir o navegador ao vivo)."


def is_login_stop_sentence(sentence: str) -> bool:
    n = normalize(sentence)
    return bool(re.search(_LOGIN, n) and re.search(_STOP, n) and (re.search(_COND, n) or re.search(r"\b(tela|screen|page|pagina|wall)\b", n)))


def strip_login_stop(task: str) -> tuple[str, bool]:
    """Tira da tarefa as frases que mandam parar na tela de login. Captcha na mesma frase vira só a regra do captcha."""
    text = str(task or "")
    parts = [p for p in _SENT_SPLIT.split(text) if p is not None]
    kept: list[str] = []
    removed = False
    for p in parts:
        if p.strip() and is_login_stop_sentence(p):
            removed = True
            if re.search(_CAPTCHA, normalize(p)) and CAPTCHA_ONLY_PT not in kept:
                kept.append(CAPTCHA_ONLY_PT)
            continue
        kept.append(p)
    if not removed:
        return text, False
    out = re.sub(r"[ \t]+", " ", " ".join(s.strip() for s in kept if s.strip())).strip()
    if not out:  # a tarefa era só a frase de parar: fica como está (a regra do Vertal vale mais)
        return text, False
    return out, True


# Resposta final que "desiste por causa do login".
_DONE_LOGIN = re.compile(
    r"(tela de login|pagina de login|tela de entrada|login (foi )?detectad|login screen|login page|sign[- ]in (page|screen)|"
    r"precisa (fazer |estar )?(login|logad)|necessario (fazer )?login|requer login|exige login|nao (esta|estou) logad|"
    r"sem sessao|faca login|fazer login primeiro|not logged in|requires? (a )?login|need to (log|sign) in|must (log|sign) in|"
    r"pantalla de (inicio de sesion|login)|requiere iniciar sesion|assumir o controle para (entrar|fazer login|logar))"
)


def is_login_giveup(text: Any) -> bool:
    return bool(_DONE_LOGIN.search(normalize(text)))


def done_block_message() -> str:
    return ("Não termine por causa do login: a regra do Vertal manda pedir o login no cartão seguro. "
            "Clique em Entrar/Log in/Sign in se precisar e chame request_login com o campo da etapa atual "
            "(o usuário preenche usuário, senha e depois o código 2FA com request_user_code). Depois continue a tarefa original.")


def should_block_done(login_card: bool, text: Any, login_requests: int, blocks: int) -> bool:
    """O agente quer terminar dizendo que apareceu login e ainda não pediu o login no cartão nesta tarefa."""
    return bool(login_card and login_requests == 0 and blocks < MAX_DONE_BLOCKS and is_login_giveup(text))


# Sonda FIXA e só leitura: botões "Continuar com Google/Apple/…" visíveis na página.
PROVIDERS_JS = r"""
(() => {
  const out = [];
  const seen = new Set();
  const re = /(continu|sign ?in|sign ?up|log ?in|entrar|acessar|iniciar|inicia|cadastr|registr|criar conta|continuar)[^]{0,24}?\b(com|with|con|usando|using)\b[^]{0,12}?\b(google|apple|microsoft|facebook|github|x)\b/i;
  const els = document.querySelectorAll('button, a, [role="button"], div[tabindex], iframe[title]');
  for (const el of els) {
    if (out.length >= 6) break;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 1, height: 1 };
    if (r.width < 2 || r.height < 2) continue;
    const t = `${el.innerText || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`.replace(/\s+/g, ' ').trim().slice(0, 120);
    const m = re.exec(t);
    let p = m ? m[3].toLowerCase() : null;
    if (!p && el.tagName === 'IFRAME' && /google/i.test(t)) p = 'google';
    if (p && !seen.has(p)) { seen.add(p); out.push(p); }
  }
  return out;
})()
"""


def clean_providers(raw: Any) -> list[str]:
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for p in raw:
        s = str(p or "").lower().strip()
        if s in PROVIDERS and s not in out:
            out.append(s)
    return out[:6]


def provider_choice_text(provider: str) -> str:
    label = PROVIDER_LABEL.get(provider, provider)
    return (f"O usuário escolheu entrar com {label}. Clique no botão \"Continuar/Entrar com {label}\" desta página. "
            f"Se abrir a tela de login do {label}, chame request_login de novo (o usuário preenche lá) e request_user_code se pedir código. "
            "Depois continue a tarefa original.")


MANUAL_TEXT = ("O usuário vai entrar à mão no navegador ao vivo. Espere (wait de 10 a 20 s) e observe a página de novo; "
               "quando estiver logado, continue a tarefa original. Se ainda estiver na tela de login, chame request_login de novo.")
