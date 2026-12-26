"""Vertal AI · AUTOCUT (vídeo falado de celular → corte profissional). App Modal "vertal-autocut", SÓ CPU, scale-to-zero.

Núcleo em autocut_core.py (testado em test_autocut_helpers.py). Fluxo de um pedido:
  1. baixa o vídeo do link (https, até 400 MB);
  2. transcreve com tempo por palavra (faster-whisper "small" int8 na CPU; pesos no Volume vertal-hf-cache);
  3. revisão pela LLM da Vertal (API Vertal AI; modelo "vertal-code-ai-fast" por padrão, trocável pelo segredo
     VERTAL_AUTOCUT_LLM_MODEL — o "vertal-code-ai" (própria primeiro) devolveu cortes errados no teste; janelas de 120 palavras): corrige nomes/siglas e escolhe frases de enchimento para cortar. Falhou = segue sem ela;
  4. corta silêncios + vícios + trechos escolhidos, zoom alternado, cor, áudio -14 LUFS, legenda pop-in, cartão final;
  5. grava o MP4 no Volume vertal-autocut-out (7 dias) e, se veio `upload_url` (link de upload assinado do Supabase),
     envia o arquivo direto para o Storage do Vertal Dev.

API (Bearer = VERTAL_AUTOCUT_TOKEN do segredo Modal `vertal-autocut-auth`, que também tem VERTAL_AI_API_URL/_KEY):
  POST /autocut {video_url, upload_url?, context? (quem fala, nomes do produto), language?, title?, subtitle?, highlight?[], fillers?, review?, captions?,
                 zoom?, remove?[[s,e]], max_width?}  → {id, status:"pending"}
  GET  /status?id=…   → {status, stage?, …estatísticas, cost_usd, cost_per_min_usd, proposed_credits}
  GET  /result?id=…   → video/mp4

VERTAL AI EDITOR (dez/2026, núcleo editor_core.py; testes test_editor_helpers.py) — o "Opus" da Vertal:
  POST /edit {video_url, upload_urls?[≤3], recipe? (ver editor_core.normalize_recipe), context?, language?, title?, subtitle?,
              highlight?[], hook_text?, broll_urls?[{url, at_s?, keyword?}], remove?[[s,e]]}
       → {id, status:"pending"}  — transcreve 1×, revisão + ganchos + B-roll pela LLM da Vertal, monta 1 a 3 variantes
  GET  /status?id=…   → … + variants:[{label, duration, hook, captions, numbers, broll, …}], cost_usd, cost_per_min_usd
  GET  /result?id=…&v=0|1|2 → video/mp4 da variante
  POST /analyze {video_url} → {id}; /status devolve {metrics, recipe} ("copiar vídeo de referência")
  B-roll automático: imagem do motor PRÓPRIO de imagem (app Modal vertal-image, FLUX próprio, GPU); fora do ar
  → cartão de palavra-chave animado (CPU, sem custo). Nada de banco de imagens de terceiros.
"""
import os
import re
import time as _time

import modal

app = modal.App("vertal-autocut")
hf_vol = modal.Volume.from_name("vertal-hf-cache", create_if_missing=True)
out_vol = modal.Volume.from_name("vertal-autocut-out", create_if_missing=True)
stages = modal.Dict.from_name("vertal-autocut-stage", create_if_missing=True)

HERE = os.path.dirname(os.path.abspath(__file__))
CORES = 4.0
MEM_MB = 6144
WHISPER = "small"
MAX_BYTES = 400 * 1024 * 1024
MAX_SOURCE_S = 15 * 60

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .uv_pip_install("faster-whisper==1.2.1", "numpy<2.3", "requests", "fastapi[standard]")
    .env({"HF_HOME": "/cache/hf"})
    .add_local_file(os.path.join(HERE, "assets", "Montserrat.ttf"), "/opt/autocut/fonts/Montserrat.ttf")
    .add_local_python_source("autocut_core", "editor_core")
)


def _stage(cid, v):
    try:
        stages[cid] = v
    except Exception:  # noqa: BLE001
        pass


def _llm(messages, max_tokens=600, timeout=90):
    """Chama a API Vertal AI (OpenAI-compatível) em streaming; devolve o texto ou None."""
    import json

    import requests
    url, key = os.environ.get("VERTAL_AI_API_URL", ""), os.environ.get("VERTAL_AI_API_KEY", "")
    if not url or not key:
        return None, None
    try:
        r = requests.post(url.rstrip("/") + "/v1/chat/completions", timeout=timeout, stream=True,
                          headers={"Authorization": f"Bearer {key}", "Accept-Language": "pt-BR"},
                          json={"model": os.environ.get("VERTAL_AUTOCUT_LLM_MODEL") or "vertal-code-ai-fast", "messages": messages, "max_tokens": max_tokens, "temperature": 0.1, "stream": True})
        if r.status_code != 200:
            return None, f"http_{r.status_code}"
        r.encoding = "utf-8"  # text/event-stream sem charset: requests cairia em latin-1 ("LaÃ©rcio")
        out, model = [], None
        for line in r.iter_lines(decode_unicode=True):
            if not line or not line.startswith("data:"):
                continue
            d = line[5:].strip()
            if d == "[DONE]":
                break
            try:
                j = json.loads(d)
            except Exception:  # noqa: BLE001
                continue
            model = j.get("model") or model
            for c in j.get("choices") or []:
                out.append((c.get("delta") or {}).get("content") or "")
        return "".join(out), model
    except Exception as e:  # noqa: BLE001
        return None, type(e).__name__


def review(words, want_meta=True, context=""):
    """Revisão da transcrição em janelas (paralelas) + título/destaques. Sempre devolve algo (vazio se a LLM falhar)."""
    from concurrent.futures import ThreadPoolExecutor

    import autocut_core as ac
    fixes, drops, models, errors = {}, [], set(), []

    def one(win):
        start, ws = win
        txt, model = _llm(ac.build_messages(start, ws, context))
        return start, len(ws), txt, model

    with ThreadPoolExecutor(max_workers=4) as ex:
        for start, n, txt, model in ex.map(one, ac.word_windows(words)):
            if txt is None:
                errors.append(model or "no_llm")
                continue
            models.add(model or "?")
            f, d = ac.clean_review(ac.extract_json(txt), start, start + n, words)
            fixes.update(f)
            drops += d
    meta = {}
    if want_meta and words:
        text = " ".join(fixes.get(str(i), w[2]) for i, w in enumerate(words))[:6000]
        txt, model = _llm(ac.build_meta_messages(text, context), max_tokens=200)
        if txt is not None:
            models.add(model or "?")
            meta = ac.clean_meta(ac.extract_json(txt), text)
    return {"fixes": fixes, "drops": drops, "meta": meta, "models": sorted(models), "errors": errors[:5]}


@app.function(image=image, volumes={"/cache/hf": hf_vol}, timeout=1800, cpu=2.0, memory=4096)
def download():
    from faster_whisper import WhisperModel
    WhisperModel(WHISPER, device="cpu", compute_type="int8", download_root="/cache/hf/faster-whisper")
    hf_vol.commit()
    return "ok"


@app.function(image=image, secrets=[modal.Secret.from_name("vertal-autocut-auth")], volumes={"/cache/hf": hf_vol, "/out": out_vol},
              cpu=CORES, memory=MEM_MB, timeout=1800, max_containers=2, scaledown_window=20)
def autocut(spec: dict) -> dict:
    import tempfile

    import requests

    import autocut_core as ac

    t0 = _time.time()
    cid = modal.current_function_call_id()
    work = tempfile.mkdtemp()
    src = os.path.join(work, "in.mp4")
    _stage(cid, "baixando")
    with requests.get(spec["video_url"], stream=True, timeout=120) as r:
        if r.status_code != 200:
            raise ValueError(f"video_download_failed:{r.status_code}")
        n = 0
        with open(src, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                n += len(chunk)
                if n > MAX_BYTES:
                    raise ValueError("video_too_large")
                f.write(chunk)
    dur = ac.probe_duration(src)
    if dur > MAX_SOURCE_S:
        raise ValueError("video_too_long")
    _stage(cid, "transcrevendo")
    t1 = _time.time()
    words, lang = ac.transcribe(src, spec.get("language") or None, WHISPER, "/cache/hf/faster-whisper", int(CORES * 2))
    t_tr = _time.time() - t1
    if not words:
        raise ValueError("no_speech")
    rv = {"fixes": {}, "drops": [], "meta": {}, "models": [], "errors": []}
    if spec.get("review", True):
        _stage(cid, "revisando o texto")
        need_meta = not spec.get("title") or not spec.get("highlight")
        rv = review(words, need_meta, str(spec.get("context") or "")[:500])
    meta = rv["meta"]
    title = spec.get("title") if spec.get("title") is not None else meta.get("title", "")
    subtitle = spec.get("subtitle") if spec.get("subtitle") is not None else meta.get("subtitle", "")
    highlight = spec.get("highlight") or meta.get("highlight") or []
    extra = [(float(a), float(b)) for a, b in (spec.get("remove") or []) if float(b) > float(a)]
    extra += ac.drops_to_ranges(rv["drops"], words)
    _stage(cid, "montando o vídeo")
    t2 = _time.time()
    out = f"/out/{cid}.mp4"
    st = ac.render(src, out, words, {"title": title, "subtitle": subtitle, "highlight": highlight, "fillers": spec.get("fillers", True),
                                    "captions": spec.get("captions", True), "zoom": spec.get("zoom"), "max_width": spec.get("max_width")},
                   "/opt/autocut/fonts", rv["fixes"], extra, threads=int(CORES * 2))
    t_render = _time.time() - t2
    out_vol.commit()
    size = os.path.getsize(out)
    uploaded = False
    if spec.get("upload_url"):
        _stage(cid, "enviando")
        with open(out, "rb") as f:
            u = requests.put(spec["upload_url"], data=f, timeout=300, headers={"Content-Type": "video/mp4", "x-upsert": "true"})
        uploaded = u.status_code in (200, 201)
        if not uploaded:
            print("upload falhou", u.status_code, u.text[:200])
    wall = _time.time() - t0
    cost = ac.cost_usd(wall + 20, CORES, MEM_MB / 1024)  # +20 s do scaledown ocioso
    per_min = cost / max(dur, 1) * 60
    return {**st, "bytes": size, "uploaded": uploaded, "language": lang, "words": len(words), "fixes": len(rv["fixes"]),
            "llm_cuts": len(rv["drops"]), "llm_models": rv["models"], "llm_errors": rv["errors"], "title": title, "subtitle": subtitle,
            "highlight": highlight, "transcribe_s": round(t_tr, 1), "render_s": round(t_render, 1), "total_s": round(wall, 1),
            "cost_usd": round(cost, 4), "cost_per_min_usd": round(per_min, 4), "proposed_credits_per_min": ac.credits_for(per_min),
            "proposed_credits": ac.credits_for(cost)}


def _download(url, dst, max_bytes=MAX_BYTES):
    import requests
    with requests.get(url, stream=True, timeout=120) as r:
        if r.status_code != 200:
            raise ValueError(f"video_download_failed:{r.status_code}")
        n = 0
        with open(dst, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                n += len(chunk)
                if n > max_bytes:
                    raise ValueError("video_too_large")
                f.write(chunk)


def creative(words, fixes, context=""):
    """Ganchos (5 modelos) + momentos de B-roll pela LLM da Vertal. Falhou = {} e o motor usa os ganchos de reserva."""
    import autocut_core as ac
    import editor_core as ed
    txt, model = _llm(ed.build_hook_messages(words, fixes, context), max_tokens=700)
    if txt is None:
        return {}, [], f"creative:{model}"
    text = ac.norm_text(" ".join(fixes.get(str(i), w[2]) for i, w in enumerate(words)))
    hooks, broll = ed.clean_hooks(ac.extract_json(txt), words, text)
    if not hooks:
        print("ganchos da LLM recusados:", (txt or "")[:400])
        return {}, broll, f"creative:invalid({model})"
    return hooks, broll, model


def own_image(prompt, dst, fmt="9:16"):
    """Imagem do motor PRÓPRIO de imagem da Vertal (app Modal vertal-image, FLUX.1-schnell, POST /generate), com
    VERTAL_IMAGE_URL/VERTAL_IMAGE_TOKEN no segredo vertal-autocut-auth. Sem isso ou fora do ar → None (vira cartão)."""
    import base64

    import requests
    url, tok = os.environ.get("VERTAL_IMAGE_URL", "").rstrip("/"), os.environ.get("VERTAL_IMAGE_TOKEN", "")
    if not url.startswith("https://") or not tok or os.environ.get("VERTAL_EDITOR_BROLL_IMAGES", "true").lower() in ("0", "false", "off", "no"):
        return None
    w, h = {"9:16": (768, 1344), "4:5": (896, 1120), "1:1": (1024, 1024), "16:9": (1344, 768)}.get(fmt, (768, 1344))
    try:
        r = requests.post(url + "/generate", timeout=120, headers={"Authorization": f"Bearer {tok}"},
                          json={"prompt": prompt[:300] + ", photo, no text, no watermark", "width": w, "height": h, "steps": 4})
        if r.status_code != 200:
            return None
        img = str(r.json().get("image") or "")
        if not img.startswith("data:image/"):
            return None
        open(dst, "wb").write(base64.b64decode(img.split(",", 1)[1]))
        return dst
    except Exception:  # noqa: BLE001
        return None


@app.function(image=image, secrets=[modal.Secret.from_name("vertal-autocut-auth")], volumes={"/cache/hf": hf_vol, "/out": out_vol},
              cpu=CORES, memory=MEM_MB, timeout=2400, max_containers=2, scaledown_window=20)
def edit(spec: dict) -> dict:
    """Vertal AI Editor: 1 transcrição → até 3 variantes (gancho, legenda, ritmo, números, B-roll, formato)."""
    import tempfile
    from concurrent.futures import ThreadPoolExecutor

    import requests

    import autocut_core as ac
    import editor_core as ed

    t0 = _time.time()
    cid = modal.current_function_call_id()
    work = tempfile.mkdtemp()
    src = os.path.join(work, "in.mp4")
    _stage(cid, "baixando")
    _download(spec["video_url"], src)
    dur = ac.probe_duration(src)
    if dur > MAX_SOURCE_S:
        raise ValueError("video_too_long")
    recipe = ed.normalize_recipe(spec.get("recipe") or {})
    variants = ed.variant_recipes(recipe)
    _stage(cid, "transcrevendo")
    t1 = _time.time()
    words, lang = ac.transcribe(src, spec.get("language") or None, WHISPER, "/cache/hf/faster-whisper", int(CORES * 2))
    t_tr = _time.time() - t1
    if not words:
        raise ValueError("no_speech")
    context = str(spec.get("context") or "")[:500]
    rv = {"fixes": {}, "drops": [], "meta": {}, "models": [], "errors": []}
    hooks, broll_llm, cmodel = {}, [], None
    _stage(cid, "revisando o texto e escrevendo os ganchos")
    t2 = _time.time()
    with ThreadPoolExecutor(max_workers=2) as ex:
        f_rv = ex.submit(review, words, not spec.get("title") or not spec.get("highlight"), context) if spec.get("review", True) else None
        f_cr = ex.submit(creative, words, {}, context)
        if f_rv:
            rv = f_rv.result()
        hooks, broll_llm, cmodel = f_cr.result()
    t_llm = _time.time() - t2
    meta = rv["meta"]
    title = spec.get("title") if spec.get("title") is not None else meta.get("title", "")
    subtitle = spec.get("subtitle") if spec.get("subtitle") is not None else meta.get("subtitle", "")
    highlight = spec.get("highlight") or meta.get("highlight") or []
    if isinstance(highlight, str):
        highlight = [h.strip() for h in highlight.split(",") if h.strip()]
    fb = ed.fallback_hooks(" ".join(w[2] for w in words), title, ed.find_numbers(words, rv["fixes"]))
    hooks = {**fb, **hooks}
    if spec.get("hook_text"):
        recipe["hook"]["text"] = ed._clean_text(spec["hook_text"], 70)
        variants[0]["hook"]["text"] = recipe["hook"]["text"]
    extra = [(float(a), float(b)) for a, b in (spec.get("remove") or []) if float(b) > float(a)]
    if recipe["cleanup"]["fillers"]:
        extra += ac.drops_to_ranges(rv["drops"], words)
    # B-roll: links dados (imagens/vídeos próprios) > imagem do motor próprio > cartão de palavra-chave
    broll_items, n_img = [], 0
    if any(v["broll"]["enabled"] for v in variants):
        _stage(cid, "preparando o B-roll")
        given = [b for b in (spec.get("broll_urls") or []) if isinstance(b, dict) and str(b.get("url", "")).startswith("https://")][:ed.MAX_BROLL]
        for i, b in enumerate(given):
            ext = ".mp4" if re.search(r"\.(mp4|mov|webm)(\?|$)", b["url"], re.I) else ".img"
            p = os.path.join(work, f"broll{i}{ext}")
            try:
                _download(b["url"], p, 60 * 1024 * 1024)
            except Exception:  # noqa: BLE001
                continue
            at = float(b.get("at_s") or 0)
            wi = min(range(len(words)), key=lambda k: abs(words[k][0] - at)) if at else min(len(words) - 1, (i + 1) * len(words) // (len(given) + 1))
            broll_items.append({"word": wi, "keyword": ed._clean_text(b.get("keyword") or "", 24), "prompt": "", "path": p})
        if not broll_items:
            for i, b in enumerate(broll_llm[: recipe["broll"]["max"]]):
                p = own_image(b["prompt"], os.path.join(work, f"gen{i}.png"), recipe["format"])
                n_img += 1 if p else 0
                broll_items.append({**b, "path": p})
    _stage(cid, "montando as variantes")
    t3 = _time.time()
    sil_cache, outs = {}, []
    ups = [u for u in (spec.get("upload_urls") or []) if isinstance(u, str) and u.startswith("https://")]
    for i, v in enumerate(variants):
        ht = v["hook"]["text"] or hooks.get(v["hook"]["template"], "")
        out = f"/out/{cid}.{i}.mp4"
        st = ed.render_edit(src, out, words, v, "/opt/autocut/fonts", rv["fixes"], extra, ht, title, subtitle, highlight, broll_items,
                            threads=int(CORES * 2), sil_cache=sil_cache, max_short=int(spec.get("max_width") or 1080))
        st["label"] = v["label"]
        st["bytes"] = os.path.getsize(out)
        st["uploaded"] = False
        if i < len(ups):
            with open(out, "rb") as f:
                u = requests.put(ups[i], data=f, timeout=300, headers={"Content-Type": "video/mp4", "x-upsert": "true"})
            st["uploaded"] = u.status_code in (200, 201)
        outs.append(st)
        out_vol.commit()
    t_render = _time.time() - t3
    wall = _time.time() - t0
    cost = ac.cost_usd(wall + 20, CORES, MEM_MB / 1024)
    per_min = cost / max(dur, 1) * 60
    return {"kind": "edit", "variants": outs, "source": round(dur, 2), "language": lang, "words": len(words), "fixes": len(rv["fixes"]),
            "llm_cuts": len(rv["drops"]), "llm_models": sorted(set(rv["models"] + ([cmodel] if cmodel and not str(cmodel).startswith("creative:") else []))),
            "llm_errors": rv["errors"] + ([cmodel] if str(cmodel or "").startswith("creative:") else []), "hooks_from_llm": not str(cmodel or "").startswith("creative:"),
            "hooks": hooks, "title": title, "subtitle": subtitle, "highlight": highlight, "broll_images": n_img,
            "recipe": recipe, "transcribe_s": round(t_tr, 1), "llm_s": round(t_llm, 1), "render_s": round(t_render, 1),
            "total_s": round(wall, 1), "cost_usd": round(cost, 4), "cost_per_min_usd": round(per_min, 4),
            "proposed_credits": ed.edit_credits(cost)}


@app.function(image=image, secrets=[modal.Secret.from_name("vertal-autocut-auth")], volumes={"/cache/hf": hf_vol},
              cpu=2.0, memory=4096, timeout=900, max_containers=2, scaledown_window=20)
def analyze(spec: dict) -> dict:
    """Copiar vídeo de referência: mede ritmo, cortes, legenda, gancho, cor e formato → receita."""
    import tempfile

    import autocut_core as ac
    import editor_core as ed
    t0 = _time.time()
    src = os.path.join(tempfile.mkdtemp(), "ref.mp4")
    _download(spec["video_url"], src)
    if ac.probe_duration(src) > MAX_SOURCE_S:
        raise ValueError("video_too_long")
    words = []
    if ac.has_audio(src):
        try:
            words, _ = ac.transcribe(src, spec.get("language") or None, WHISPER, "/cache/hf/faster-whisper", 4)
        except Exception:  # noqa: BLE001
            words = []
    res = ed.analyze_reference(src, words or None)
    wall = _time.time() - t0
    return {"kind": "analyze", **res, "total_s": round(wall, 1), "cost_usd": round(ac.cost_usd(wall + 20, 2.0, 4.0), 4)}


@app.function(image=image, secrets=[modal.Secret.from_name("vertal-autocut-auth")], volumes={"/out": out_vol},
              scaledown_window=60, max_containers=1)
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def web():
    import secrets as _s

    from fastapi import FastAPI, HTTPException, Request
    from fastapi.responses import FileResponse

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    token = os.environ["VERTAL_AUTOCUT_TOKEN"]

    def auth(req: Request):
        if not _s.compare_digest(req.headers.get("authorization", ""), f"Bearer {token}"):
            raise HTTPException(status_code=401, detail="unauthorized")

    def lookup(cid: str):
        if not cid.startswith("fc-"):
            raise HTTPException(status_code=404, detail="job_not_found")
        try:
            return modal.FunctionCall.from_id(cid)
        except Exception:
            raise HTTPException(status_code=404, detail="job_not_found")

    def poll(fc):
        try:
            return "completed", fc.get(timeout=0)
        except TimeoutError:
            return "pending", None
        except modal.exception.OutputExpiredError:
            return "expired", None
        except Exception as e:  # noqa: BLE001
            return "failed", str(e)[:300]

    @api.get("/health")
    def health(req: Request):
        auth(req)
        return {"ok": True, "engine": "vertal-autocut", "whisper": WHISPER, "max_source_s": MAX_SOURCE_S}

    @api.post("/autocut")
    def create(req: Request, body: dict):
        auth(req)
        url = body.get("video_url")
        if not isinstance(url, str) or not url.startswith("https://") or len(url) > 4000:
            raise HTTPException(status_code=400, detail="invalid_video_url")
        up = body.get("upload_url")
        if up is not None and (not isinstance(up, str) or not up.startswith("https://")):
            raise HTTPException(status_code=400, detail="invalid_upload_url")
        keys = ("video_url", "upload_url", "context", "language", "title", "subtitle", "highlight", "fillers", "review", "captions", "zoom", "remove", "max_width")
        spec = {k: body.get(k) for k in keys if body.get(k) is not None}
        if isinstance(spec.get("highlight"), str):
            spec["highlight"] = [h.strip() for h in spec["highlight"].split(",") if h.strip()]
        if spec.get("zoom") is not None:
            spec["zoom"] = max(1.0, min(1.3, float(spec["zoom"])))
        if spec.get("max_width") is not None:
            spec["max_width"] = max(480, min(1080, int(spec["max_width"])))
        fc = autocut.spawn(spec)
        return {"id": fc.object_id, "status": "pending"}

    @api.post("/edit")
    def create_edit(req: Request, body: dict):
        auth(req)
        url = body.get("video_url")
        if not isinstance(url, str) or not url.startswith("https://") or len(url) > 4000:
            raise HTTPException(status_code=400, detail="invalid_video_url")
        ups = body.get("upload_urls") or []
        if not isinstance(ups, list) or len(ups) > 3 or any(not isinstance(u, str) or not u.startswith("https://") for u in ups):
            raise HTTPException(status_code=400, detail="invalid_upload_urls")
        keys = ("video_url", "upload_urls", "recipe", "context", "language", "title", "subtitle", "highlight", "hook_text", "broll_urls",
                "remove", "review", "max_width")
        spec = {k: body.get(k) for k in keys if body.get(k) is not None}
        if spec.get("max_width") is not None:
            spec["max_width"] = max(480, min(1080, int(spec["max_width"])))
        fc = edit.spawn(spec)
        return {"id": fc.object_id, "status": "pending"}

    @api.post("/analyze")
    def create_analyze(req: Request, body: dict):
        auth(req)
        url = body.get("video_url")
        if not isinstance(url, str) or not url.startswith("https://") or len(url) > 4000:
            raise HTTPException(status_code=400, detail="invalid_video_url")
        fc = analyze.spawn({"video_url": url, "language": body.get("language")})
        return {"id": fc.object_id, "status": "pending"}

    @api.get("/status")
    def status(req: Request, id: str):
        auth(req)
        st, res = poll(lookup(id))
        out = {"status": st}
        if st == "pending":
            try:
                out["stage"] = stages.get(id)
            except Exception:  # noqa: BLE001
                pass
        elif st == "failed" and isinstance(res, str):
            out["error"] = next((k for k in ("video_download_failed", "video_too_large", "video_too_long", "no_speech", "nothing_to_keep") if k in res),
                                "engine_error")
        elif isinstance(res, dict):
            out.update(res)
        return out

    @api.get("/result")
    def result(req: Request, id: str, v: int | None = None):
        auth(req)
        lookup(id)
        out_vol.reload()
        p = f"/out/{id}.mp4" if v is None else f"/out/{id}.{max(0, min(2, int(v)))}.mp4"
        if not os.path.exists(p):
            raise HTTPException(status_code=409, detail="not_ready")
        return FileResponse(p, media_type="video/mp4")

    return api


@app.function(image=image, volumes={"/out": out_vol}, schedule=modal.Period(days=1), timeout=300)
def sweep():
    """Apaga resultados com mais de 7 dias do Volume."""
    now = _time.time()
    n = 0
    for f in os.listdir("/out"):
        p = os.path.join("/out", f)
        if now - os.path.getmtime(p) > 7 * 86400:
            os.remove(p)
            n += 1
    out_vol.commit()
    return n
