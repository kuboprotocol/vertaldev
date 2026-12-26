"""Verificação humana de 1 clique no Vertal Navigator (flag humanCheck do Worker; hoje só a conta do Laércio).

Caso real (08/12/2026): login no Substack parou em "Please complete the captcha to continue" (reCAPTCHA v2,
caixinha "Não sou um robô"); a regra antiga mandava o agente nunca mexer em captcha, então ele desistiu.

O que este módulo faz (e só isto):
  - detecta a CAIXINHA de verificação (iframe de challenges.cloudflare.com / google.com/recaptcha / hcaptcha.com,
    ou texto "Verify you are human" / "Não sou um robô" / "Please complete the captcha");
  - acha o quadradinho dentro do iframe (CDP com pierce; senão a posição padrão do widget), move o mouse como uma
    pessoa e clica UMA vez com um pequeno desvio aleatório; espera até ~15 s a verificação liberar;
  - no máximo 3 cliques por página (1 + 2 novas tentativas); se virar quebra-cabeça (imagens/áudio) ou não liberar,
    devolve o motivo para o navd PARAR e dizer no chat que o site pede um passo humano.
O que NUNCA faz: serviço pago/fazenda de captcha, resolver imagem ou áudio, falsificar impressão digital do navegador.

  python3 -m unittest infra/vertal-browser/test_navd_humancheck.py
"""
from __future__ import annotations

import asyncio
import json
import random
import re
import time
import unicodedata
from typing import Any, Callable
from urllib.parse import urlsplit

MAX_CLICKS_PER_PAGE = 3  # 1 clique + no máximo 2 novas tentativas
CLEAR_WAIT_S = 15.0

# ── Padrões ──────────────────────────────────────────────────────────────────
CHECKBOX_FRAMES: list[tuple[str, re.Pattern[str]]] = [
    ("turnstile", re.compile(r"^https://challenges\.cloudflare\.com/", re.I)),
    ("recaptcha", re.compile(r"^https://(?:www\.)?(?:google\.com|recaptcha\.net)/recaptcha/(?:api2|enterprise)/anchor", re.I)),
    ("hcaptcha", re.compile(r"^https://(?:[a-z0-9-]+\.)?hcaptcha\.com/.*#.*frame=checkbox", re.I)),
]
PUZZLE_FRAMES: list[tuple[str, re.Pattern[str]]] = [
    ("recaptcha", re.compile(r"^https://(?:www\.)?(?:google\.com|recaptcha\.net)/recaptcha/(?:api2|enterprise)/bframe", re.I)),
    ("hcaptcha", re.compile(r"^https://(?:[a-z0-9-]+\.)?hcaptcha\.com/.*#.*frame=challenge", re.I)),
]
# Frases (sem acento, minúsculas). pt / en / es.
TEXT_HINTS = [
    "verify you are human", "verifying you are human", "confirm you are human", "i'm not a robot", "i am not a robot",
    "please complete the captcha", "complete the security check", "checking if the site connection is secure",
    "verifique se voce e humano", "confirme que voce e humano", "verificando se voce e humano", "nao sou um robo",
    "complete o captcha", "verifica que eres humano", "no soy un robot", "completa el captcha",
]
# Posição do quadradinho dentro do widget quando não dá para ler o elemento no iframe (px a partir do canto).
FALLBACK_OFFSET = {"turnstile": (30, None), "recaptcha": (28, 39), "hcaptcha": (32, None)}
# Elemento do quadradinho dentro do iframe do fornecedor.
INNER_CHECKBOX = {"recaptcha": ("id", "recaptcha-anchor"), "hcaptcha": ("id", "checkbox"), "turnstile": ("type", "checkbox")}

HUMAN_CHECK_RULE = (
    "Verificação humana: se a página mostrar a caixinha \"Não sou um robô\" / \"I'm not a robot\" / \"Verify you are human\" "
    "(reCAPTCHA, hCaptcha ou Cloudflare Turnstile) ou disser \"Please complete the captcha\", use click_human_check "
    "(um clique na caixinha, como uma pessoa) em vez de desistir ou pedir ao usuário; depois observe a página e continue a tarefa "
    "(ex.: clique de novo em Entrar/Continuar). Nunca tente resolver quebra-cabeça de imagens ou áudio: se click_human_check disser "
    "que o site pede um passo humano, termine e diga isso ao usuário."
)


def norm(text: Any) -> str:
    raw = str(text or "").replace("\u2019", "'").replace("\u2018", "'")
    s = unicodedata.normalize("NFKD", raw).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", s)


def vendor_of(url: str, table: list[tuple[str, re.Pattern[str]]]) -> str | None:
    for vendor, pat in table:
        if pat.search(str(url or "")):
            return vendor
    return None


def text_hit(text: Any) -> str | None:
    t = norm(text)
    for h in TEXT_HINTS:
        if h in t:
            return h
    return None


def page_key(url: Any) -> str:
    try:
        p = urlsplit(str(url or ""))
        return f"{p.netloc.lower()}{p.path or '/'}"
    except Exception:
        return ""


def box_visible(box: dict | None, viewport: tuple[float, float] = (1280, 800), min_w: float = 20, min_h: float = 20) -> bool:
    if not isinstance(box, dict):
        return False
    try:
        x, y, w, h = float(box["x"]), float(box["y"]), float(box["w"]), float(box["h"])
    except Exception:
        return False
    if w < min_w or h < min_h:
        return False
    # reCAPTCHA esconde o bframe em top:-10000px; fora da tela = invisível.
    return x + w > 0 and y + h > 0 and x < viewport[0] + 2000 and y < viewport[1] + 4000 and x > -5000 and y > -5000


def classify(frames: list[dict], text: Any = "", tokens: int = 0, viewport: tuple[float, float] = (1280, 800)) -> dict:
    """frames: [{url, box:{x,y,w,h}|None, checked?:bool}]. Devolve {detected, vendor, checkbox, puzzle, solved, hint}."""
    checkbox = None
    puzzle = None
    vendor = None
    checked = False
    for f in frames or []:
        url = str(f.get("url") or "")
        v = vendor_of(url, CHECKBOX_FRAMES)
        if v and box_visible(f.get("box"), viewport, 40, 30):
            vendor = vendor or v
            if checkbox is None:
                checkbox = {**f, "vendor": v}
            if f.get("checked"):
                checked = True
        pv = vendor_of(url, PUZZLE_FRAMES)
        if pv and box_visible(f.get("box"), viewport, 200, 150):
            puzzle = pv
            vendor = vendor or pv
    hint = text_hit(text)
    solved = bool(tokens) or checked
    detected = bool(checkbox or puzzle or hint)
    return {"detected": detected, "vendor": vendor, "checkbox": checkbox, "puzzle": puzzle, "solved": solved, "hint": hint}


def checkbox_point(vendor: str, box: dict, inner: dict | None = None, rng: random.Random | None = None) -> tuple[float, float]:
    """Ponto do clique (coordenadas da página): centro do quadradinho + desvio pequeno, sempre dentro do widget."""
    r = rng or random.Random()
    x0, y0, w, h = float(box["x"]), float(box["y"]), float(box["w"]), float(box["h"])
    if inner and inner.get("w", 0) >= 8 and inner.get("h", 0) >= 8 and inner.get("w", 0) <= w and inner.get("h", 0) <= h:
        iw, ih = float(inner["w"]), float(inner["h"])
        # O elemento pode ser a linha toda (quadradinho + "Verify you are human", ex.: Turnstile 182×24): mira o quadrado da esquerda.
        side = min(iw, ih)
        cx = x0 + float(inner["x"]) + side / 2
        cy = y0 + float(inner["y"]) + ih / 2
        jx, jy = min(4.0, side / 4), min(4.0, ih / 4)
    else:
        ox, oy = FALLBACK_OFFSET.get(vendor, (30, None))
        cx = x0 + min(ox, w / 2)
        cy = y0 + (min(oy, h - 8) if oy is not None else h / 2)
        jx = jy = 3.0
    px = cx + r.uniform(-jx, jx)
    py = cy + r.uniform(-jy, jy)
    return (max(x0 + 2, min(px, x0 + w - 2)), max(y0 + 2, min(py, y0 + h - 2)))


def mouse_path(start: tuple[float, float], end: tuple[float, float], rng: random.Random | None = None, steps: int | None = None) -> list[tuple[float, float]]:
    """Trajeto com aceleração/desaceleração e uma curva leve (como mão humana); último ponto = destino exato."""
    r = rng or random.Random()
    n = steps or r.randint(14, 24)
    (sx, sy), (ex, ey) = start, end
    # ponto de controle desviado para curvar
    mx, my = (sx + ex) / 2 + r.uniform(-60, 60), (sy + ey) / 2 + r.uniform(-40, 40)
    pts = []
    for i in range(1, n + 1):
        t = i / n
        t = t * t * (3 - 2 * t)  # ease in-out
        x = (1 - t) ** 2 * sx + 2 * (1 - t) * t * mx + t ** 2 * ex
        y = (1 - t) ** 2 * sy + 2 * (1 - t) * t * my + t ** 2 * ey
        if i < n:
            x += r.uniform(-1.2, 1.2)
            y += r.uniform(-1.2, 1.2)
        pts.append((round(x, 1), round(y, 1)))
    pts[-1] = (round(ex, 1), round(ey, 1))
    return pts


def stop_text(reason: str, lang: str = "pt") -> str:
    texts = {
        "pt": {
            "puzzle": "Parei: o site pediu uma verificação humana que eu não faço (quebra-cabeça de imagens ou áudio). "
                      "Toque em \"Assumir controle\" no navegador ao lado, resolva a verificação e me peça para continuar.",
            "not_cleared": "Parei: cliquei na caixinha \"Não sou um robô\" 3 vezes e o site não liberou. Ele pede um passo humano: "
                           "toque em \"Assumir controle\" no navegador ao lado, conclua a verificação e me peça para continuar.",
        },
        "en": {
            "puzzle": "Stopped: the site asked for a human check I don't do (image or audio puzzle). "
                      "Tap \"Take control\" in the browser panel, complete it, and ask me to continue.",
            "not_cleared": "Stopped: I clicked the \"I'm not a robot\" box 3 times and the site didn't let me through. It needs a human step: "
                           "tap \"Take control\" in the browser panel, finish the check, and ask me to continue.",
        },
        "es": {
            "puzzle": "Me detuve: el sitio pidió una verificación humana que no hago (rompecabezas de imágenes o audio). "
                      "Toca \"Tomar control\" en el navegador, resuélvela y pídeme que continúe.",
            "not_cleared": "Me detuve: hice clic 3 veces en la casilla \"No soy un robot\" y el sitio no me dejó pasar. Necesita un paso humano: "
                           "toca \"Tomar control\" en el navegador, termina la verificación y pídeme que continúe.",
        },
    }
    return texts.get(lang, texts["pt"]).get(reason, texts.get(lang, texts["pt"])["not_cleared"])


class HumanCheckState:
    """Cliques por página nesta tarefa (zera a cada /task)."""

    def __init__(self) -> None:
        self.clicks: dict[str, int] = {}
        self.stop_reason: str | None = None
        self.busy = False

    def reset_run(self) -> None:
        self.clicks = {}
        self.stop_reason = None
        self.busy = False

    def left(self, key: str) -> int:
        return MAX_CLICKS_PER_PAGE - self.clicks.get(key, 0)

    def count(self, key: str) -> int:
        self.clicks[key] = self.clicks.get(key, 0) + 1
        return self.clicks[key]


# ── CDP (uma conexão, vários comandos; nodeId/objectId valem só na mesma conexão) ─────────────
class Cdp:
    def __init__(self, ws_url: str) -> None:
        self.ws_url = ws_url
        self._id = 0
        self._http = None
        self._ws = None

    async def __aenter__(self) -> "Cdp":
        from aiohttp import ClientSession

        self._http = ClientSession()
        self._ws = await self._http.ws_connect(self.ws_url, max_msg_size=64 * 1024 * 1024)
        return self

    async def __aexit__(self, *exc: Any) -> None:
        try:
            if self._ws is not None:
                await self._ws.close()
        finally:
            if self._http is not None:
                await self._http.close()

    async def send(self, method: str, params: dict | None = None, timeout: float = 10) -> dict:
        from aiohttp import WSMsgType

        self._id += 1
        mid = self._id
        await self._ws.send_json({"id": mid, "method": method, "params": params or {}})
        deadline = time.time() + timeout
        while time.time() < deadline:
            msg = await self._ws.receive(timeout=max(0.1, deadline - time.time()))
            if msg.type != WSMsgType.TEXT:
                break
            data = json.loads(msg.data)
            if data.get("id") == mid:
                if "error" in data:
                    raise RuntimeError(str(data["error"])[:200])
                return data.get("result", {})
        raise TimeoutError(method)


def walk(node: dict, out: list[dict]) -> None:
    if not isinstance(node, dict):
        return
    out.append(node)
    for key in ("children", "shadowRoots"):
        for c in node.get(key) or []:
            walk(c, out)
    if isinstance(node.get("contentDocument"), dict):
        walk(node["contentDocument"], out)


def attrs_of(node: dict) -> dict:
    a = node.get("attributes") or []
    return {str(a[i]).lower(): str(a[i + 1]) for i in range(0, len(a) - 1, 2)}


def quad_box(model: dict) -> dict | None:
    q = (model or {}).get("model", {}).get("content") or (model or {}).get("model", {}).get("border")
    if not q or len(q) < 8:
        return None
    xs, ys = q[0::2], q[1::2]
    return {"x": min(xs), "y": min(ys), "w": max(xs) - min(xs), "h": max(ys) - min(ys)}


TOKENS_JS = r"""
(() => {
  const n = Array.from(document.querySelectorAll('[name="cf-turnstile-response"],[name="g-recaptcha-response"],[name="h-captcha-response"]'))
    .filter((e) => String(e.value || '').length > 20).length;
  return { tokens: n, text: ((document.title || '') + ' \n' + (document.body ? document.body.innerText : '')).slice(0, 6000), url: location.href };
})()
"""


async def _frames_of(cdp: Cdp) -> list[dict]:
    doc = await cdp.send("DOM.getDocument", {"depth": -1, "pierce": True}, timeout=10)
    nodes: list[dict] = []
    walk(doc.get("root") or {}, nodes)
    frames = []
    for n in nodes:
        if str(n.get("nodeName", "")).upper() != "IFRAME":
            continue
        a = attrs_of(n)
        src = a.get("src", "")
        if not (vendor_of(src, CHECKBOX_FRAMES) or vendor_of(src, PUZZLE_FRAMES)):
            continue
        box = None
        try:
            box = quad_box(await cdp.send("DOM.getBoxModel", {"backendNodeId": n["backendNodeId"]}, timeout=5))
        except Exception:
            box = None
        frames.append({"url": src, "box": box, "backendNodeId": n.get("backendNodeId"), "frameId": n.get("frameId")})
    return frames


async def _inner_checkbox(targets: list[dict], frame: dict) -> tuple[dict | None, bool]:
    """Box do quadradinho dentro do iframe (coords do iframe) e se já está marcado. (None, False) se não deu."""
    vendor = frame.get("vendor") or vendor_of(frame.get("url", ""), CHECKBOX_FRAMES)
    src = str(frame.get("url") or "")
    cands = [t for t in targets or [] if t.get("type") == "iframe" and t.get("webSocketDebuggerUrl")
             and (str(t.get("url", "")) == src or str(t.get("url", "")).split("#")[0] == src.split("#")[0]
                  or (frame.get("frameId") and t.get("id") == frame.get("frameId")))]
    if not cands or vendor not in INNER_CHECKBOX:
        return None, False
    how, val = INNER_CHECKBOX[vendor]
    try:
        async with Cdp(cands[0]["webSocketDebuggerUrl"]) as c:
            doc = await c.send("DOM.getDocument", {"depth": -1, "pierce": True}, timeout=8)
            nodes: list[dict] = []
            walk(doc.get("root") or {}, nodes)
            for n in nodes:
                a = attrs_of(n)
                hit = (how == "id" and a.get("id") == val) or (how == "type" and str(n.get("nodeName", "")).upper() == "INPUT" and a.get("type", "").lower() == val)
                if not hit:
                    continue
                box = quad_box(await c.send("DOM.getBoxModel", {"backendNodeId": n["backendNodeId"]}, timeout=5))
                checked = a.get("aria-checked") == "true" or "checked" in a
                return box, checked
    except Exception:
        return None, False
    return None, False


async def probe(page_ws: str, list_targets: Callable[[], Any]) -> dict:
    """Lê a aba: iframes de verificação (com box), texto, tokens. Nunca lança."""
    out: dict[str, Any] = {"frames": [], "text": "", "tokens": 0, "url": "", "viewport": (1280, 800)}
    try:
        async with Cdp(page_ws) as cdp:
            try:
                m = await cdp.send("Page.getLayoutMetrics", timeout=5)
                vv = m.get("cssVisualViewport") or m.get("layoutViewport") or {}
                out["viewport"] = (float(vv.get("clientWidth") or 1280), float(vv.get("clientHeight") or 800))
            except Exception:
                pass
            try:
                r = await cdp.send("Runtime.evaluate", {"expression": TOKENS_JS, "returnByValue": True}, timeout=6)
                v = ((r or {}).get("result") or {}).get("value") or {}
                out.update(text=str(v.get("text") or ""), tokens=int(v.get("tokens") or 0), url=str(v.get("url") or ""))
            except Exception:
                pass
            out["frames"] = await _frames_of(cdp)
    except Exception:
        return out
    targets = []
    try:
        targets = await list_targets()
    except Exception:
        targets = []
    for f in out["frames"]:
        if vendor_of(f.get("url", ""), CHECKBOX_FRAMES):
            inner, checked = await _inner_checkbox(targets, {**f, "vendor": vendor_of(f.get("url", ""), CHECKBOX_FRAMES)})
            f["inner"] = inner
            f["checked"] = checked
    out["targets"] = targets
    return out


def summarize(p: dict) -> dict:
    return classify(p.get("frames") or [], p.get("text") or "", int(p.get("tokens") or 0), p.get("viewport") or (1280, 800))


async def human_click(page_ws: str, x: float, y: float, rng: random.Random | None = None, start: tuple[float, float] | None = None) -> None:
    """Movimento de mouse + um clique (eventos reais do CDP, como o mouse do Xvfb)."""
    r = rng or random.Random()
    s = start or (r.uniform(300, 900), r.uniform(250, 650))
    async with Cdp(page_ws) as cdp:
        for px, py in mouse_path(s, (x, y), r):
            await cdp.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": px, "y": py, "button": "none"}, timeout=5)
            await asyncio.sleep(r.uniform(0.008, 0.028))
        await asyncio.sleep(r.uniform(0.08, 0.25))
        await cdp.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": x, "y": y, "button": "left", "buttons": 1, "clickCount": 1}, timeout=5)
        await asyncio.sleep(r.uniform(0.06, 0.14))
        await cdp.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": x, "y": y, "button": "left", "buttons": 0, "clickCount": 1}, timeout=5)


async def scroll_into_view(page_ws: str, backend_node_id: Any) -> None:
    if not backend_node_id:
        return
    try:
        async with Cdp(page_ws) as cdp:
            await cdp.send("DOM.scrollIntoViewIfNeeded", {"backendNodeId": backend_node_id}, timeout=5)
    except Exception:
        pass


async def attempt(state: HumanCheckState, page_ws_of: Callable[[], Any], list_targets: Callable[[], Any],
                  emit: Callable[..., Any] = lambda *a, **k: None, wait_s: float = CLEAR_WAIT_S, rng: random.Random | None = None) -> dict:
    """Tenta liberar a caixinha da aba atual. Devolve {status, vendor, clicks, reason?}.

    status: none (não há verificação) | solved (já liberada / liberou) | puzzle | exhausted | not_cleared (pode tentar de novo)
            | no_checkbox (há texto de verificação mas nenhuma caixinha visível ainda) | error
    """
    ws = await page_ws_of()
    if not ws:
        return {"status": "error"}
    p = await probe(ws, list_targets)
    d = summarize(p)
    key = page_key(p.get("url"))
    if not d["detected"]:
        return {"status": "none"}
    if d["solved"] and not d["puzzle"]:
        return {"status": "solved", "vendor": d["vendor"], "clicks": state.clicks.get(key, 0)}
    if d["puzzle"]:
        state.stop_reason = "puzzle"
        emit("human_check", result="puzzle", vendor=d["vendor"])
        return {"status": "puzzle", "vendor": d["vendor"], "reason": "puzzle"}
    cb = d["checkbox"]
    if not cb:
        return {"status": "no_checkbox", "hint": d["hint"]}
    if state.left(key) <= 0:
        state.stop_reason = "not_cleared"
        emit("human_check", result="exhausted", vendor=d["vendor"])
        return {"status": "exhausted", "vendor": d["vendor"], "reason": "not_cleared"}
    r = rng or random.Random()
    box = cb["box"]
    vw, vh = p.get("viewport") or (1280, 800)
    if box["y"] < 0 or box["y"] + box["h"] > vh or box["x"] < 0 or box["x"] + box["w"] > vw:
        await scroll_into_view(ws, cb.get("backendNodeId"))
        p = await probe(ws, list_targets)
        d = summarize(p)
        cb = d["checkbox"] or cb
        box = cb["box"]
    x, y = checkbox_point(cb["vendor"], box, cb.get("inner"), r)
    n = state.count(key)
    emit("human_check", result="click", vendor=cb["vendor"], n=n)
    await human_click(ws, x, y, r)
    deadline = time.time() + wait_s
    last = d
    while time.time() < deadline:
        await asyncio.sleep(1.0)
        ws2 = await page_ws_of() or ws
        p2 = await probe(ws2, list_targets)
        last = summarize(p2)
        if last["puzzle"]:
            state.stop_reason = "puzzle"
            emit("human_check", result="puzzle", vendor=last["vendor"] or cb["vendor"])
            return {"status": "puzzle", "vendor": last["vendor"] or cb["vendor"], "clicks": n, "reason": "puzzle"}
        if last["solved"] or not last["detected"] or (page_key(p2.get("url")) != key and p2.get("url")):
            emit("human_check", result="solved", vendor=cb["vendor"], n=n)
            return {"status": "solved", "vendor": cb["vendor"], "clicks": n}
    if state.left(key) <= 0:
        state.stop_reason = "not_cleared"
        emit("human_check", result="exhausted", vendor=cb["vendor"])
        return {"status": "exhausted", "vendor": cb["vendor"], "clicks": n, "reason": "not_cleared"}
    emit("human_check", result="not_cleared", vendor=cb["vendor"], n=n)
    return {"status": "not_cleared", "vendor": cb["vendor"], "clicks": n}
