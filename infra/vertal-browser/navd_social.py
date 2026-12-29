"""navd_social — posts nas redes sociais do PRÓPRIO usuário pelo navegador dele (Vertal Navigator).

Modo "via navegador" dos posts automáticos (supabase/functions/_shared/socialPosts). Em vez da API da rede, o
Worker pede ao navd: abra a rede no perfil persistente do usuário (cookies dele), escreva o texto EXATO,
anexe a foto (se houver), clique em publicar e devolva o link do post.

Sem modelo de IA: cada rede tem um fluxo fixo (seletores + rótulos pt/en), executado por CDP. Assim o texto
publicado é exatamente o texto aprovado no cartão do chat (o agente browser-use nunca escreve post).

Regras:
  * Nunca digita senha nem código. Deslogado, captcha, 2FA ou "confirme que é você" → para e devolve
    errorClass "login_required"/"challenge" (o servidor pausa a série e avisa o usuário para entrar de novo).
  * Aviso de spam / ação bloqueada / conta restrita → "spam_or_restricted" (o servidor PARA a série).
  * Texto conferido no editor antes de publicar; diferente → não publica ("compose_mismatch").
  * dryRun → faz tudo menos o clique final, confere o texto e descarta o rascunho (teste sem publicar).
  * Só abre URLs públicas (a guarda do navd entra como url_ok).

Estado dos fluxos: ver FLOW_STATUS. NENHUM foi testado publicando numa conta real ainda; os seletores das
redes mudam sem aviso (docs/POSTS-AUTOMATICOS-REDES.md, "Modo via navegador").
"""
from __future__ import annotations

import asyncio
import json
import re
import time
import unicodedata
from typing import Any, Awaitable, Callable

NETWORKS = ("x", "instagram", "facebook", "linkedin", "threads")

# "simulated" = fluxo inteiro testado em página simulada (test_navd_social.py, Chromium headless);
# "live_logout" = detecção de "deslogado" conferida também no site real; "live_dryrun" = login, editor e botão
# conferidos no site real logado sem publicar.
FLOW_STATUS = {
    "x": "live_dryrun",  # site novo do X: prévia (dryRun) conferida no X real logado em 28/12/2026
    "instagram": "simulated",
    "facebook": "simulated",
    "linkedin": "simulated",
    "threads": "simulated",
}

LOGIN_URLS = {
    "x": "https://x.com/i/flow/login",
    "instagram": "https://www.instagram.com/accounts/login/",
    "facebook": "https://www.facebook.com/login/",
    "linkedin": "https://www.linkedin.com/login",
    "threads": "https://www.threads.com/login",
}

NETWORK_NAMES = {"x": "X", "instagram": "Instagram", "facebook": "Facebook", "linkedin": "LinkedIn", "threads": "Threads"}

MAX_TEXT = {"x": 560, "instagram": 2200, "facebook": 5000, "linkedin": 3000, "threads": 500}

DIALOG = 'div[role="dialog"]'
DISCARD = ["Discard", "Descartar", "Discard post", "Descartar publicação", "Don't save", "Não salvar", "Leave", "Sair"]

# X: seletores do site novo primeiro, os do antigo (data-testid) como reserva.
X_EDITOR = [
    'form [data-composer] textarea', 'form textarea[aria-label="What\'s happening?"]', 'form textarea[aria-label="O que está acontecendo?"]',
    'textarea[aria-label="Post text"]', 'textarea[aria-label="Texto do post"]', 'textarea[aria-label="What\'s happening?"]',
    'textarea[aria-label="O que está acontecendo?"]',
    '[data-testid="tweetTextarea_0"][contenteditable="true"]', '[data-testid="tweetTextarea_0"] [contenteditable="true"]', '[data-testid="tweetTextarea_0"]',
]
X_FORM = "form:has(textarea)"
X_PROFILE = ['nav a[aria-label="Profile"]', 'nav a[aria-label="Perfil"]', 'a[aria-label="Profile"]', 'a[aria-label="Perfil"]', '[data-testid="AppTabBar_Profile_Link"]']
X_LOGGED_IN = [
    'button[aria-label="Account menu"]', 'button[aria-label="Menu da conta"]', 'nav a[aria-label="Profile"]', 'nav a[aria-label="Perfil"]',
    'nav a[href="/compose/post"]', 'form [data-composer] textarea',
    '[data-testid="SideNav_AccountSwitcher_Button"]', '[data-testid="AppTabBar_Profile_Link"]', '[data-testid="tweetTextarea_0"]',
]

# Cada passo: op = goto | click | file | type | submit | done. "optional" não falha se não achar.
# text: rótulos visíveis/aria-label (pt e en), comparados sem acento e sem caixa; "*" no fim = "começa com".
FLOWS: dict[str, dict[str, Any]] = {
    "x": {
        # Site novo do X (dez/2026, arquivos abs.twimg.com/x-web/…): sem os data-testid antigos. A caixa é um
        # <textarea aria-label="What's happening?"> dentro de um <form> (div[data-composer]) na própria home, o botão
        # "Post" é type=button (desabilitado até ter texto) e Ctrl+Enter também publica. Os seletores do site antigo
        # ficam como reserva (o X troca de versão por conta/teste A/B).
        "home": "https://x.com/home",
        "logged_in": X_LOGGED_IN,
        "steps": [
            {"op": "goto", "url": "https://x.com/home"},
            {"op": "type", "sel": X_EDITOR},
            {"op": "file", "sel": ['form:has(textarea) input[type="file"]', 'input[data-testid="fileInput"]', 'input[type="file"][accept*="image"]'],
             "wait": ['[data-testid="attachments"]', 'form:has(textarea) img[src^="blob:"]', 'form:has(textarea) video[src^="blob:"]',
                      'form:has(textarea) [aria-label="Remove media"]', 'form:has(textarea) [aria-label="Remover mídia"]']},
            {"op": "submit", "scope": X_FORM, "sel": ['[data-testid="tweetButton"]', '[data-testid="tweetButtonInline"]', 'button[type="submit"]'],
             "text": ["Post", "Postar", "Publicar", "Post all", "Postar tudo"], "hotkey": "ctrl+enter", "hotkey_sel": X_EDITOR},
            {"op": "done", "timeout": 30,
             "sel": ['[data-testid="toast"]', '[aria-live] a[href*="/status/"]', '[role="alert"] a[href*="/status/"]', '[role="status"] a[href*="/status/"]'],
             "text": ["Your post was sent*", "Sua postagem foi enviada*", "Seu post foi enviado*", "Post enviado*", "Your post is live*"],
             "gone": ['[data-testid="tweetTextarea_0"]'], "cleared": X_EDITOR,
             "url": ['[data-testid="toast"] a[href*="/status/"]', '[aria-live] a[href*="/status/"]', '[role="alert"] a[href*="/status/"]', '[role="status"] a[href*="/status/"]'],
             "url_re": r"/status/\d+", "url_trim": r"^(.*?/status/\d+)",
             "profile": X_PROFILE, "profile_post": ['article a[href*="/status/"]'], "profile_match": True},
        ],
    },
    "instagram": {
        "home": "https://www.instagram.com/",
        "needs_image": True,
        "logged_in": ['svg[aria-label="New post"]', 'svg[aria-label="Nova publicação"]', 'svg[aria-label="Create"]', 'svg[aria-label="Criar"]', 'svg[aria-label="Home"]', 'svg[aria-label="Página inicial"]'],
        "steps": [
            {"op": "goto", "url": "https://www.instagram.com/"},
            {"op": "click", "sel": ['svg[aria-label="New post"]', 'svg[aria-label="Nova publicação"]', 'svg[aria-label="Create"]', 'svg[aria-label="Criar"]']},
            {"op": "click", "optional": True, "timeout": 3, "text": ["Post", "Publicação", "Postar"], "sel": ['a[href="/create/select/"]', 'svg[aria-label="Post"]', 'svg[aria-label="Publicação"]']},
            {"op": "file", "sel": [f'{DIALOG} input[type="file"]', 'form[enctype="multipart/form-data"] input[type="file"]', 'input[type="file"][accept*="image"]']},
            {"op": "click", "optional": True, "timeout": 3, "scope": DIALOG, "text": ["OK"]},
            {"op": "click", "scope": DIALOG, "text": ["Next", "Avançar"]},
            {"op": "click", "scope": DIALOG, "text": ["Next", "Avançar"], "delay": 1.5},
            {"op": "type", "sel": [f'{DIALOG} div[contenteditable="true"][role="textbox"]', 'div[aria-label="Write a caption..."]', 'div[aria-label="Escreva uma legenda..."]', f'{DIALOG} textarea']},
            {"op": "submit", "scope": DIALOG, "text": ["Share", "Compartilhar"]},
            {"op": "done", "timeout": 90, "text": ["Your post has been shared*", "Seu post foi compartilhado*", "Post shared", "Publicação compartilhada*"],
             "profile": ['a[href^="/"][role="link"] img[alt*="profile picture"]', 'a[href^="/"][role="link"] img[alt*="foto do perfil"]'],
             "profile_post": ['main a[href*="/p/"]'], "url_re": r"/p/[\w-]+"},
        ],
    },
    "facebook": {
        "home": "https://www.facebook.com/",
        "needs_target": "pageUrl",
        "logged_in": ['[aria-label="Your profile"]', '[aria-label="Seu perfil"]', '[aria-label="Account controls and settings"]', '[aria-label="Controles e configurações da conta"]'],
        "steps": [
            {"op": "goto", "url": "{pageUrl}"},
            # Nova experiência de Páginas: é preciso "alternar" para o perfil da Página antes de postar como ela.
            {"op": "click", "optional": True, "timeout": 4, "text": ["Switch now", "Alternar agora", "Mudar agora"]},
            {"op": "click", "text": ["What's on your mind*", "No que você está pensando*", "Create post", "Criar publicação"]},
            {"op": "file", "sel": [f'{DIALOG} input[type="file"][accept*="image"]', f'{DIALOG} input[type="file"]']},
            {"op": "type", "sel": [f'{DIALOG} div[contenteditable="true"][role="textbox"]']},
            {"op": "click", "optional": True, "timeout": 3, "scope": DIALOG, "text": ["Next", "Avançar"]},
            {"op": "submit", "scope": DIALOG, "text": ["Post", "Publicar"]},
            {"op": "done", "timeout": 60, "gone": [f'{DIALOG} div[contenteditable="true"][role="textbox"]'],
             "url": ['div[role="feed"] a[href*="/posts/"]', 'a[href*="/posts/"]', 'a[href*="story_fbid"]'], "url_re": r"(/posts/|story_fbid)"},
        ],
    },
    "linkedin": {
        "home": "https://www.linkedin.com/feed/",
        "logged_in": ['img.global-nav__me-photo', '.global-nav__me', 'button.share-box-feed-entry__trigger'],
        "steps": [
            {"op": "goto", "url": "https://www.linkedin.com/feed/"},
            {"op": "click", "sel": ['button.share-box-feed-entry__trigger'], "text": ["Start a post", "Começar publicação", "Comece uma publicação", "Começar uma publicação"]},
            {"op": "click", "optional": True, "timeout": 3, "when_image": True, "sel": ['button[aria-label="Add media"]', 'button[aria-label="Adicionar mídia"]', 'button[aria-label="Add a photo"]', 'button[aria-label="Adicionar foto"]']},
            {"op": "file", "sel": ['input[type="file"][accept*="image"]', 'input[type="file"]']},
            {"op": "click", "optional": True, "timeout": 4, "when_image": True, "scope": DIALOG, "text": ["Next", "Avançar", "Done", "Concluído"]},
            {"op": "type", "sel": ['div.ql-editor[contenteditable="true"]', f'{DIALOG} div[role="textbox"][contenteditable="true"]']},
            {"op": "submit", "sel": ['button.share-actions__primary-action'], "scope": DIALOG, "text": ["Post", "Publicar"]},
            {"op": "done", "timeout": 60, "text": ["Post successful*", "Publicação feita*", "Publicação realizada*", "View post", "Ver publicação"],
             "url": ['a[href*="/feed/update/"]'], "url_re": r"/feed/update/"},
        ],
    },
    "threads": {
        "home": "https://www.threads.com/",
        "logged_in": ['svg[aria-label="Create"]', 'svg[aria-label="Criar"]'],
        "steps": [
            {"op": "goto", "url": "https://www.threads.com/"},
            {"op": "click", "text": ["What's new?*", "Novidades?*", "Start a thread*", "Comece um thread*", "Comece uma thread*"], "sel": ['svg[aria-label="Create"]', 'svg[aria-label="Criar"]']},
            {"op": "type", "sel": [f'{DIALOG} div[contenteditable="true"][role="textbox"]', 'div[contenteditable="true"][role="textbox"]']},
            {"op": "file", "sel": [f'{DIALOG} input[type="file"]', 'input[type="file"][accept*="image"]']},
            {"op": "submit", "scope": DIALOG, "text": ["Post", "Publicar"]},
            {"op": "done", "timeout": 60, "text": ["Posted", "Publicado", "View", "Ver"], "url": ['a[href*="/post/"]'], "url_re": r"/post/[\w-]+"},
        ],
    },
}

# ── Núcleo puro ──────────────────────────────────────────────────────────────

def norm(s: Any) -> str:
    s = unicodedata.normalize("NFD", str(s or ""))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", s).strip().lower()


def _clean(t: Any) -> str:
    t = unicodedata.normalize("NFC", str(t or "")).replace("\u00a0", " ").replace("\u200b", "").replace("\ufeff", "")
    return re.sub(r"\s+", " ", t).strip()


def same_text(expected: str, got: str) -> bool:
    """O editor tem o texto aprovado? Ignora só diferença de espaço/quebra (editores trocam \\u00a0 e juntam linhas)."""
    return _clean(expected) != "" and _clean(expected) == _clean(got)


_LOGIN_URL = re.compile(r"/(i/flow/login|login|accounts/login|uas/login|authwall|signup|checkpoint/lg)", re.I)
_CHALLENGE_URL = re.compile(r"(/account/access|/challenge|/checkpoint|captcha|arkose|/two_step_verification|/auth_platform|/suspended)", re.I)
_PATTERNS: list[tuple[str, list[str]]] = [
    ("spam_or_restricted", [
        "spam", "looks like it might be automated", "might be automated", "parece automatizad", "temporarily restricted", "temporariamente restrit",
        "your account is suspended", "account suspended", "conta suspensa", "sua conta foi suspensa", "account is locked", "conta bloqueada",
        "conta foi bloqueada", "action blocked", "acao bloqueada", "we restrict certain activity", "restringimos determinadas atividades",
        "try again later", "tente novamente mais tarde", "against our community standards", "padroes da comunidade",
    ]),
    ("challenge", [
        "verify you are human", "confirme que voce e humano", "prove you're not a robot", "nao sou um robo", "captcha",
        "unusual activity", "atividade incomum", "atividade suspeita", "suspicious activity", "confirm it's you", "confirme que e voce",
        "enter the code", "digite o codigo", "insira o codigo", "two-factor", "dois fatores", "security check", "verificacao de seguranca",
        "help us confirm", "ajude-nos a confirmar",
    ]),
    ("duplicate", ["you already said that", "voce ja disse isso", "already posted this", "ja publicou isso"]),
    ("rate_limited", ["over the daily limit", "limite diario", "you are over the limit", "too many requests", "muitas tentativas"]),
]


def classify_page(url: str, text: str, has_password: bool = False) -> str | None:
    """O que a página está dizendo? login_required | challenge | spam_or_restricted | duplicate | rate_limited | None."""
    u = str(url or "")
    if _CHALLENGE_URL.search(u):
        return "challenge"
    if _LOGIN_URL.search(u) or has_password:
        return "login_required"
    t = norm(text)[:20000]
    for cls, words in _PATTERNS:
        if any(w in t for w in words):
            return cls
    return None


def validate_request(body: Any) -> tuple[dict | None, str | None]:
    """Corpo do POST /social/post → pedido limpo, ou (None, erro)."""
    if not isinstance(body, dict):
        return None, "bad_request"
    net = str(body.get("network") or "").strip().lower()
    if net not in NETWORKS:
        return None, "bad_network"
    op = str(body.get("op") or "post")
    if op == "check":
        return {"network": net, "op": "check"}, None
    if op != "post":
        return None, "bad_op"
    text = str(body.get("text") or "").strip()
    if not text or len(text) > MAX_TEXT[net]:
        return None, "bad_text"
    image = body.get("imageUrl")
    image = image.strip() if isinstance(image, str) and image.strip() else None
    if image and not image.startswith("https://"):
        return None, "bad_image"
    if FLOWS[net].get("needs_image") and not image:
        return None, "needs_image"
    target = body.get("target") if isinstance(body.get("target"), dict) else {}
    page_url = str(target.get("pageUrl") or "").strip()
    if FLOWS[net].get("needs_target") == "pageUrl" and not re.match(r"^https://(www\.|m\.|web\.)?facebook\.com/[^\s]{2,200}$", page_url):
        return None, "target_required"
    return {"network": net, "op": "post", "text": text, "imageUrl": image, "pageUrl": page_url or None, "dryRun": body.get("dryRun") is True}, None


def steps_for(network: str, page_url: str | None, has_image: bool) -> list[dict]:
    out = []
    for st in FLOWS[network]["steps"]:
        if (st["op"] == "file" or st.get("when_image")) and not has_image:
            continue
        s = dict(st)
        if s["op"] == "goto":
            s["url"] = s["url"].replace("{pageUrl}", page_url or "")
        out.append(s)
    return out


def pick_post_url(network: str, hrefs: list[str], base: str) -> str | None:
    last = FLOWS[network]["steps"][-1]
    rx = re.compile(last.get("url_re") or r"$^")
    trim = re.compile(last["url_trim"]) if last.get("url_trim") else None
    for h in hrefs:
        if not isinstance(h, str) or not rx.search(h):
            continue
        if trim and trim.match(h):
            h = trim.match(h).group(1)  # /status/123/photo/1 ou /analytics → /status/123
        if h.startswith("/"):
            h = base.rstrip("/") + h
        if h.startswith(("https://", "http://")):
            return h.split("?")[0][:500]
    return None


def match_prefix(text: str) -> str:
    """Começo do texto do post para achá-lo no perfil (antes do 1º link: a rede encurta/reescreve links)."""
    t = norm(re.split(r"https?://", str(text or ""), maxsplit=1)[0])
    if len(t) < 12:
        t = norm(text)
    return t[:60].strip()


def image_ext(data: bytes) -> str | None:
    if data[:3] == b"\xff\xd8\xff":
        return "jpg"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


MAX_IMAGE_BYTES = 8 * 1024 * 1024


# ── Página (CDP) ─────────────────────────────────────────────────────────────
FIND_JS = r"""
(() => {
  if (window.__vtlFind) return true;
  const V = (e) => { if (!e || !e.getBoundingClientRect) return false; const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const N = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const up = (e) => (e.tagName === 'INPUT' || e.isContentEditable) ? e : ((e.closest && e.closest('button,[role="button"],a,[role="link"],[role="menuitem"]')) || e);
  window.__vtlFind = (sels, texts, scope) => {
    let roots = scope ? [...document.querySelectorAll(scope)].filter(V) : [document];
    if (!roots.length) roots = [document];
    for (const root of roots) for (const s of (sels || [])) {
      try { for (const e of root.querySelectorAll(s)) if (V(e) || (e.tagName === 'INPUT' && e.type === 'file')) return up(e); } catch (_) {}
    }
    const want = (texts || []).map((t) => [N(t.replace(/\*$/, '')), /\*$/.test(t)]);
    if (!want.length) return null;
    for (const root of roots) {
      const c = root.querySelectorAll('button,[role="button"],a,[role="link"],[role="menuitem"],[aria-label],span,div[tabindex]');
      for (const [w, pre] of want) for (const e of c) {
        if (!V(e)) continue;
        const t = N(e.getAttribute('aria-label') || e.innerText || e.textContent);
        if (t && (pre ? t.startsWith(w) : t === w)) return up(e);
      }
    }
    return null;
  };
  window.__vtlCenter = (e) => { e.scrollIntoView({block: 'center', inline: 'center'}); const r = e.getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; };
  window.__vtlText = (e) => (e.tagName === 'TEXTAREA' || e.tagName === 'INPUT') ? e.value : (e.innerText || e.textContent || '');
  return true;
})()
"""


class Page:
    """Uma aba via CDP. `transport(method, params)` é a chamada CDP crua (o navd e os testes passam a sua)."""

    def __init__(self, transport: Callable[[str, dict], Awaitable[dict]], url_ok: Callable[[str], bool]):
        self.cdp = transport
        self.url_ok = url_ok

    async def ev(self, expr: str, by_value: bool = True) -> Any:
        await self.cdp("Runtime.evaluate", {"expression": FIND_JS, "returnByValue": True})
        r = await self.cdp("Runtime.evaluate", {"expression": expr, "returnByValue": by_value, "awaitPromise": True})
        if r.get("exceptionDetails"):
            return None
        res = r.get("result") or {}
        return res.get("value") if by_value else res.get("objectId")

    async def goto(self, url: str) -> None:
        if not self.url_ok(url):
            raise ValueError("blocked_url")
        await self.cdp("Page.navigate", {"url": url})
        await asyncio.sleep(0.8)
        deadline = time.time() + 25
        while time.time() < deadline:
            if await self.ev("document.readyState") in ("interactive", "complete"):
                break
            await asyncio.sleep(0.4)
        await asyncio.sleep(1.0)

    @staticmethod
    def q(sels: list[str] | None, texts: list[str] | None, scope: str | None) -> str:
        return f"window.__vtlFind({json.dumps(sels or [])}, {json.dumps(texts or [])}, {json.dumps(scope)})"

    async def exists(self, sels=None, texts=None, scope=None) -> bool:
        return bool(await self.ev(f"!!{self.q(sels, texts, scope)}"))

    async def wait_for(self, sels=None, texts=None, scope=None, timeout: float = 15) -> bool:
        deadline = time.time() + timeout
        while True:
            if await self.exists(sels, texts, scope):
                return True
            if time.time() >= deadline:
                return False
            await asyncio.sleep(0.5)

    async def click(self, sels=None, texts=None, scope=None, enabled_wait: float = 10) -> bool:
        q = self.q(sels, texts, scope)
        deadline = time.time() + enabled_wait
        while True:  # botão desabilitado (ex.: X antes de o texto/anexo carregar) → espera habilitar
            dis = await self.ev(f"(() => {{ const e = {q}; return !e ? null : (e.getAttribute('aria-disabled') === 'true' || e.disabled === true); }})()")
            if dis is None:
                return False
            if not dis or time.time() >= deadline:
                break
            await asyncio.sleep(0.5)
        if dis:
            return False
        pt = await self.ev(f"(() => {{ const e = {q}; return e ? window.__vtlCenter(e) : null; }})()")
        if not isinstance(pt, dict):
            return False
        for typ in ("mouseMoved", "mousePressed", "mouseReleased"):
            await self.cdp("Input.dispatchMouseEvent", {"type": typ, "x": pt["x"], "y": pt["y"], "button": "left", "clickCount": 1})
            await asyncio.sleep(0.05)
        return True

    async def key(self, key: str, code: str, vk: int, text: str | None = None, modifiers: int = 0) -> None:
        await self.cdp("Input.dispatchKeyEvent", {"type": "keyDown", "key": key, "code": code, "windowsVirtualKeyCode": vk, "modifiers": modifiers, **({"text": text} if text else {})})
        await self.cdp("Input.dispatchKeyEvent", {"type": "keyUp", "key": key, "code": code, "windowsVirtualKeyCode": vk, "modifiers": modifiers})

    async def editor_text(self, sels: list[str]) -> str:
        return str(await self.ev(f"(() => {{ const e = {self.q(sels, [], None)}; return e ? window.__vtlText(e) : ''; }})()") or "")

    async def type_text(self, sels: list[str], text: str) -> str:
        """Foca o editor e digita como teclado (insertText + Enter entre linhas). Devolve o texto que ficou no editor."""
        if not await self.click(sels, [], None, enabled_wait=1):
            await self.ev(f"(() => {{ const e = {self.q(sels, [], None)}; if (e) e.focus(); return !!e; }})()")
        await asyncio.sleep(0.3)
        lines = text.split("\n")
        for i, line in enumerate(lines):
            if line:
                await self.cdp("Input.insertText", {"text": line})
            if i < len(lines) - 1:
                await self.key("Enter", "Enter", 13, "\r")
            await asyncio.sleep(0.05)
        await asyncio.sleep(0.6)
        return await self.editor_text(sels)

    async def clear_editor(self, sels: list[str]) -> None:
        await self.ev(f"(() => {{ const e = {self.q(sels, [], None)}; if (e) e.focus(); return !!e; }})()")
        await self.key("a", "KeyA", 65, None, modifiers=2)
        await self.key("Backspace", "Backspace", 8)
        await asyncio.sleep(0.3)

    async def set_file(self, sels: list[str], path: str) -> bool:
        obj = await self.ev(self.q(sels, [], None), by_value=False)
        if not obj:
            return False
        await self.cdp("DOM.setFileInputFiles", {"files": [path], "objectId": obj})
        return True

    async def snapshot(self) -> dict:
        r = await self.ev("({url: location.href, text: (document.body ? document.body.innerText : '').slice(0, 20000), pw: !!document.querySelector('input[type=password]')})")
        return r if isinstance(r, dict) else {"url": "", "text": "", "pw": False}

    async def hrefs_of(self, sels: list[str]) -> list[str]:
        r = await self.ev(f"(() => {{ const out = []; for (const s of {json.dumps(sels)}) {{ try {{ for (const a of document.querySelectorAll(s)) {{ const l = a.closest('a') || a; const h = l.getAttribute && l.getAttribute('href'); if (h) out.push(h); }} }} catch (_) {{}} }} return out.slice(0, 50); }})()")
        return [h for h in (r or []) if isinstance(h, str)]


def _origin(url: str) -> str:
    m = re.match(r"^(https?://[^/]+)", str(url or ""))
    return m.group(1) if m else ""


async def check_login(page: Page, network: str) -> dict:
    """Abre a rede e diz se o usuário está logado (sem publicar nada)."""
    flow = FLOWS[network]
    await page.goto(flow["home"])
    if await page.wait_for(flow["logged_in"], None, None, timeout=12):
        return {"ok": True, "signedIn": True}
    snap = await page.snapshot()
    cls = classify_page(snap.get("url", ""), snap.get("text", ""), bool(snap.get("pw")))
    if cls not in ("challenge", "spam_or_restricted"):
        cls = "login_required"
    return {"ok": True, "signedIn": False, "errorClass": cls, "loginUrl": LOGIN_URLS[network]}


async def discard(page: Page, editor: list[str] | None = None) -> None:
    """Fecha o compositor sem publicar (Esc + "Descartar"). Compositor fixo na página (home do X novo): apaga o texto."""
    await page.key("Escape", "Escape", 27)
    await asyncio.sleep(0.6)
    if await page.wait_for(None, DISCARD, None, timeout=2):
        await page.click(None, DISCARD, None, enabled_wait=1)
    if editor and (await page.editor_text(editor)).strip():
        await page.clear_editor(editor)


PROFILE_POSTS_JS = r"""
((sel, n) => [...document.querySelectorAll('article')].slice(0, n).map((a) => ({
  text: (a.innerText || '').slice(0, 3000),
  hrefs: [...a.querySelectorAll(sel)].map((x) => (x.closest('a') || x).getAttribute('href')).filter(Boolean).slice(0, 12),
})))
"""


async def _match_on_page(page: Page, net: str, sel: str, want: str) -> str | None:
    """Link do post (na página aberta) cujo texto começa como o publicado."""
    base = _origin(FLOWS[net]["home"])
    arts = await page.ev(f"({PROFILE_POSTS_JS})({json.dumps(sel)}, 8)") or []
    for a in arts if isinstance(arts, list) else []:
        if want and want in norm(a.get("text")):
            url = pick_post_url(net, a.get("hrefs") or [], base)
            if url:
                return url
    return None


async def from_profile(page: Page, net: str, st: dict, text: str | None = None) -> str | None:
    """Plano B do link: abre o perfil e pega o post mais recente. Com profile_match, só o post cujo texto bate
    com o publicado (um post fixado ou antigo no topo não vira link errado): confere antes a página aberta (a home
    do X põe o post novo no topo) e, no perfil, recarrega algumas vezes (logo depois de publicar o perfil ainda
    pode vir sem o post novo — 1º post real da série 0763d51a, 28/12/2026, saiu sem link por isso)."""
    try:
        base = _origin(FLOWS[net]["home"])
        match = bool(st.get("profile_match") and text)
        want = match_prefix(text or "")
        sel = st["profile_post"][0].split(" ", 1)[-1] if st["profile_post"][0].startswith("article ") else 'a[href]'
        if match:
            url = await _match_on_page(page, net, sel, want)
            if url:
                return url
        prof = next((h for h in await page.hrefs_of(st["profile"]) if h.startswith("/") or h.startswith(base)), None)
        if not prof:
            return None
        prof = prof if prof.startswith("http") else base + prof
        for attempt in range(3 if match else 1):
            await page.goto(prof)  # recarrega a cada tentativa
            await asyncio.sleep(1.5 + 1.5 * attempt)
            if not match:
                return pick_post_url(net, await page.hrefs_of(st["profile_post"]), base)
            deadline = time.time() + 5
            while True:
                url = await _match_on_page(page, net, sel, want)
                if url:
                    return url
                if time.time() >= deadline:
                    break
                await asyncio.sleep(1.0)
        return None
    except Exception:
        return None


async def post(page: Page, req: dict, image_path: str | None, emit: Callable[[str], None] = lambda _m: None) -> dict:
    """Executa o fluxo da rede. Devolve {ok:true, url?, dryRun?} ou {ok:false, errorClass, message, step}."""
    net = req["network"]
    flow = FLOWS[net]

    async def fail(step: str, default: str, message: str) -> dict:
        snap = await page.snapshot()
        cls = classify_page(snap.get("url", ""), snap.get("text", ""), bool(snap.get("pw"))) or default
        return {"ok": False, "errorClass": cls, "message": message, "step": step}

    steps = steps_for(net, req.get("pageUrl"), bool(image_path))
    editor = next((s["sel"] for s in steps if s["op"] == "type"), None)
    done_st = next((s for s in steps if s["op"] == "done"), {})
    before: dict = {}

    async def press_submit(st: dict) -> bool:
        """Clica em publicar; sem botão clicável e com "hotkey" no passo, Ctrl+Enter no editor (reserva)."""
        found = await page.wait_for(st.get("sel"), st.get("text"), st.get("scope"), timeout=float(st.get("timeout") or 15))
        if found and await page.click(st.get("sel"), st.get("text"), st.get("scope")):
            return True
        if st.get("hotkey") == "ctrl+enter" and await page.exists(st.get("hotkey_sel"), None, None):
            await page.ev(f"(() => {{ const e = {page.q(st.get('hotkey_sel'), [], None)}; if (e) e.focus(); return !!e; }})()")
            await asyncio.sleep(0.2)
            await page.key("Enter", "Enter", 13, None, modifiers=2)
            emit("Publiquei com Ctrl+Enter (botão não estava clicável).")
            return True
        return False

    for i, st in enumerate(steps):
        name = f"{i + 1}:{st['op']}"
        op = st["op"]
        if op == "goto":
            await page.goto(st["url"])
            snap = await page.snapshot()
            cls = classify_page(snap.get("url", ""), snap.get("text", ""), bool(snap.get("pw")))
            if cls in ("login_required", "challenge", "spam_or_restricted"):
                msg = "A rede mostrou aviso de restrição." if cls == "spam_or_restricted" else "Entre na sua conta pelo navegador de novo."
                return {"ok": False, "errorClass": cls, "message": msg, "step": name}
            emit(f"Abri {_origin(st['url'])}.")
            continue
        if st.get("delay"):
            await asyncio.sleep(float(st["delay"]))
        timeout = float(st.get("timeout") or 15)
        if op == "submit":
            found = await page.wait_for(st.get("sel"), st.get("text"), st.get("scope"), timeout=timeout)
            if not found and not (st.get("hotkey") and await page.exists(st.get("hotkey_sel"), None, None)):
                return await fail(name, "ui_not_found", "Não achei o botão de publicar na página da rede.")
            if req.get("dryRun"):
                emit("Prévia pronta: texto conferido, não publiquei (teste).")
                await discard(page, editor)
                return {"ok": True, "dryRun": True, "submit": "button" if found else "hotkey"}
            # Estado antes do clique: "gone"/"cleared" só confirmam se existiam/tinham texto antes (no X novo o
            # tweetTextarea_0 nunca existe; sem isto "sumiu" seria verdade antes mesmo de publicar).
            before["gone"] = bool(done_st.get("gone")) and await page.exists(done_st["gone"], None, None)
            before["text"] = (await page.editor_text(done_st["cleared"])).strip() if done_st.get("cleared") else ""
            if not await press_submit(st):
                return await fail(name, "ui_not_found", "Não consegui clicar no botão de publicar.")
            emit("Cliquei em publicar.")
            await asyncio.sleep(1.0)
            continue
        if op == "click":
            if not await page.wait_for(st.get("sel"), st.get("text"), st.get("scope"), timeout=timeout):
                if st.get("optional"):
                    continue
                return await fail(name, "ui_not_found", "Não achei o botão na página da rede.")
            if not await page.click(st.get("sel"), st.get("text"), st.get("scope")):
                if st.get("optional"):
                    continue
                return await fail(name, "ui_not_found", "Não consegui clicar no botão.")
            await asyncio.sleep(1.0)
            continue
        if op == "file":
            if not await page.wait_for(st["sel"], None, None, timeout=timeout) or not await page.set_file(st["sel"], image_path or ""):
                return await fail(name, "ui_not_found", "Não achei onde anexar a foto.")
            if st.get("wait") and not await page.wait_for(st["wait"], None, None, timeout=30):
                return await fail(name, "ui_not_found", "A foto não carregou.")
            emit("Foto anexada.")
            await asyncio.sleep(1.0)
            continue
        if op == "type":
            if not await page.wait_for(st["sel"], None, None, timeout=timeout):
                out = await fail(name, "ui_not_found", "Não achei a caixa de texto.")
                if out["errorClass"] == "ui_not_found" and await page.exists(flow.get("logged_in"), None, None):
                    # Logado, mas sem a caixa: a rede mudou o site (seletores velhos). Não é problema de login.
                    out["message"] = f"Você está logado no {NETWORK_NAMES.get(net, net)}, mas não achei a caixa de texto: o {NETWORK_NAMES.get(net, net)} mudou o site. A Vertal precisa atualizar o navegador (nada foi publicado)."
                    out["siteChanged"] = True
                return out
            got = await page.type_text(st["sel"], req["text"])
            if not same_text(req["text"], got):
                await page.clear_editor(st["sel"])
                got = await page.type_text(st["sel"], req["text"])
            if not same_text(req["text"], got):
                await discard(page, st["sel"])
                return {"ok": False, "errorClass": "compose_mismatch", "message": "O texto no editor ficou diferente do aprovado; não publiquei.", "step": name}
            emit("Texto conferido no editor.")
            continue
        if op == "done":
            deadline = time.time() + timeout
            confirmed = False
            while not confirmed:
                snap = await page.snapshot()
                cls = classify_page(snap.get("url", ""), snap.get("text", ""), False)
                if cls in ("spam_or_restricted", "duplicate", "rate_limited", "challenge"):
                    return {"ok": False, "errorClass": cls, "message": "A rede recusou o post.", "step": name}
                if (st.get("sel") or st.get("text")) and await page.exists(st.get("sel"), st.get("text"), None):
                    confirmed = True
                elif st.get("gone") and before.get("gone", True) and not await page.exists(st["gone"], None, None):
                    confirmed = True
                elif st.get("cleared") and before.get("text") and not (await page.editor_text(st["cleared"])).strip():
                    confirmed = True  # a caixa esvaziou (ou o compositor fechou) depois de publicar
                if confirmed or time.time() >= deadline:
                    break
                await asyncio.sleep(1.0)
            if not confirmed:
                if st.get("cleared") and before.get("text") and same_text(before["text"], await page.editor_text(st["cleared"])):
                    # O texto continua inteiro na caixa: a rede não enviou (no X o envio esvazia a caixa).
                    out = await fail(name, "ui_not_found", "Cliquei em publicar, mas a rede não enviou (o texto continua na caixa).")
                    if out["errorClass"] == "ui_not_found":
                        await discard(page, editor)
                    return out
                return await fail(name, "unconfirmed", "Cliquei em publicar, mas a rede não confirmou.")
            await asyncio.sleep(1.0)
            url = pick_post_url(net, await page.hrefs_of(st["url"]), _origin(flow["home"])) if st.get("url") else None
            if not url and st.get("profile") and st.get("profile_post"):
                url = await from_profile(page, net, st, req.get("text"))
            emit("Publicado." + (f" {url}" if url else ""))
            return {"ok": True, "url": url}
    return {"ok": False, "errorClass": "ui_not_found", "message": "Fluxo incompleto.", "step": "end"}
