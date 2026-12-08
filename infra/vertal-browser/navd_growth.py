"""navd_growth — leitura do Crescer na internet (VERTAL_WEB_GROWTH) pelo navegador do PRÓPRIO usuário.

Só lê: abre a busca do X (Top/Latest) ou um perfil público, espera os posts aparecerem, rola a página até 3 vezes e
devolve os posts visíveis com as métricas públicas (respostas, reposts, curtidas, salvos, views quando o X mostra).
Sem modelo de IA e sem cliques que escrevem: a extração é o script fixo navd_growth_extract.js (Runtime.evaluate).

Regras:
  * Nunca digita senha nem código. Deslogado → errorClass "login_required"; captcha/2FA/"confirme que é você" →
    "challenge". O servidor para o canal X naquela rodada e avisa o usuário (entrar pelo Navigator).
  * Só abre x.com (URL montada aqui, nunca vinda do cliente) e passa pela guarda de URL pública do navd.
  * Ritmo humano: espera a página, no máximo 3 rolagens, uma leitura por vez (o navd recusa se estiver ocupado).

Estado: testado só com DOM simulado (src/test/web-growth-extract.test.ts). Seletores do X mudam sem aviso.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
from typing import Any, Awaitable, Callable
from urllib.parse import quote

EXTRACT_PATH = os.environ.get("NAVD_GROWTH_EXTRACT", os.path.join(os.path.dirname(os.path.abspath(__file__)), "navd_growth_extract.js"))
MAX_SCROLLS = 3
WAIT_S = 20.0

_HANDLE = re.compile(r"^[A-Za-z0-9_]{1,15}$")


def validate_request(body: Any) -> tuple[dict, str | None]:
    if not isinstance(body, dict):
        return {}, "body"
    op = body.get("op")
    if op == "x_search":
        q = str(body.get("query") or "").strip()
        q = re.sub(r"\s+", " ", q)
        if not q or len(q) > 200:
            return {}, "query"
        tab = "live" if body.get("tab") == "live" else "top"
        return {"op": op, "query": q, "tab": tab}, None
    if op == "x_profile":
        h = str(body.get("handle") or "").strip().lstrip("@")
        if not _HANDLE.match(h):
            return {}, "handle"
        return {"op": op, "handle": h}, None
    return {}, "op"


def target_url(req: dict) -> str:
    if req["op"] == "x_search":
        f = "&f=live" if req.get("tab") == "live" else ""
        return f"https://x.com/search?q={quote(req['query'] + ' -filter:replies')}&src=typed_query{f}"
    return f"https://x.com/{req['handle']}"


def merge_items(acc: list[dict], new: list[dict]) -> list[dict]:
    seen = {i.get("postId") for i in acc}
    for it in new:
        if isinstance(it, dict) and it.get("postId") and it["postId"] not in seen:
            acc.append(it)
            seen.add(it["postId"])
    return acc[:60]


def load_extract() -> str:
    with open(EXTRACT_PATH, "r", encoding="utf-8") as fh:
        return fh.read()


Call = Callable[[str, dict | None], Awaitable[dict]]


async def evaluate(call: Call, expr: str) -> Any:
    r = await call("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": False})
    return ((r or {}).get("result") or {}).get("value")


async def read(call: Call, req: dict, is_public_url: Callable[[str], bool], sleep: Callable[[float], Awaitable[None]] = asyncio.sleep) -> dict:
    """Navega e lê. `call(method, params)` = uma chamada CDP na aba (o navd injeta)."""
    url = target_url(req)
    if not is_public_url(url):
        return {"ok": False, "errorClass": "invalid", "message": "url_blocked"}
    script = load_extract()
    await call("Page.navigate", {"url": url})
    items: list[dict] = []
    profile = None
    state = "empty"
    waited = 0.0
    while waited < WAIT_S:
        await sleep(1.5)
        waited += 1.5
        raw = await evaluate(call, script)
        try:
            data = json.loads(raw) if isinstance(raw, str) else {}
        except ValueError:
            data = {}
        state = data.get("state", "empty")
        if state in ("login", "challenge"):
            return {"ok": False, "errorClass": "login_required" if state == "login" else "challenge", "message": "Entre na rede pelo Navigator (o Vertal não digita senha nem código)."}
        if data.get("items"):
            items = merge_items(items, data["items"])
            profile = data.get("profile") or profile
            break
    for _ in range(MAX_SCROLLS if items else 0):
        await evaluate(call, "window.scrollBy(0, Math.round(window.innerHeight * 0.9)); true")
        await sleep(1.8)
        raw = await evaluate(call, script)
        try:
            data = json.loads(raw) if isinstance(raw, str) else {}
        except ValueError:
            data = {}
        items = merge_items(items, data.get("items") or [])
        profile = data.get("profile") or profile
    return {"ok": True, "items": items, "profile": profile, "state": "ok" if items else state}
