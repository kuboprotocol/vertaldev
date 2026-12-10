"""Vertal Music AI · música própria em GPU (Modal, scale-to-zero).

ACE-Step v1.5 XL Turbo (MIT, uso comercial liberado pelos autores; text encoder Qwen3-Embedding-0.6B Apache-2.0),
formato Diffusers (`ACE-Step/acestep-v15-xl-turbo-diffusers`, AceStepPipeline do diffusers >= 0.43).
Gera música com vocal (letra com tags [verse]/[chorus]) ou instrumental, 48 kHz estéreo → MP3 192 kbps.

API assíncrona (Bearer = VERTAL_MUSIC_TOKEN, segredo Modal `vertal-music-auth`), servida por uma função leve sem GPU:
  POST /submit {prompt, lyrics?, instrumental?, seconds?, language?, bpm?, key?, seed?} → {id, status:"pending"}
  GET  /status?id=...  → {status: "pending"|"completed"|"failed"|"expired", gen_ms?, seconds?, bytes?}
  GET  /result?id=...  → bytes audio/mpeg

MODO ESTÚDIO (dez/2026, "Vertal Music Studio"): ACE-Step v1.5 XL **SFT** (MIT; `ACE-Music/acestep-v15-xl-sft-diffusers`,
o checkpoint de maior qualidade, 50 passos + guidance APG 7.0, sem a destilação do Turbo) + estrutura de música
(intro/verso/pré-refrão/refrão/ponte/final) + masterização (EQ, compressão, estéreo, limitador, -14 LUFS / -1 dBTP,
MP3 320 kbps) + stems opcionais (Demucs htdemucs, MIT: voz, bateria, baixo, outros). Rotas novas (o /submit de antes
não muda):
  POST /studio {prompt, lyrics?, instrumental?, seconds?, language?, bpm?, key?, seed?, stems?} → {id, status:"pending"}
  GET  /result?id=...&part=mix|stems  → audio/mpeg | application/zip
  /status de um job do estúdio devolve também gpu_s, gpu, lufs, stems.

É o motor "próprio" do painel Música do Vertal Dev (edge function creative-music). Quando houver chave do
provedor da MusKAI (sunoapi.org) configurada, o painel usa ela primeiro e este app fica como reserva.

Deploy:  modal run vertal_music.py::download && modal deploy vertal_music.py
         modal secret create vertal-music-auth VERTAL_MUSIC_TOKEN=...
"""
import os

import modal

REPO = "ACE-Step/acestep-v15-xl-turbo-diffusers"
ALLOW = [
    "model_index.json", "condition_encoder/*", "scheduler/*", "text_encoder/*", "tokenizer/*",
    "transformer/*", "vae/*",
]

SFT_REPO = "ACE-Music/acestep-v15-xl-sft-diffusers"
SFT_ALLOW = [
    "model_index.json", "condition_encoder/*", "scheduler/*", "text_encoder/*", "tokenizer/*", "transformer/*", "vae/*",
    "audio_tokenizer/*", "audio_token_detokenizer/*",
]
STUDIO_SCALEDOWN_S = 30
SECTION_TAGS = ("intro", "verse", "pre-chorus", "chorus", "bridge", "outro", "instrumental", "hook", "drop", "breakdown", "interlude")

app = modal.App("vertal-music")
hf_vol = modal.Volume.from_name("vertal-hf-cache", create_if_missing=True)

gpu_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .uv_pip_install(
        "torch==2.8.0", "diffusers==0.43.0", "transformers>=4.57,<6", "accelerate>=1.11", "huggingface_hub>=1.32",
        "sentencepiece", "protobuf", "safetensors", "soundfile", "numpy<2.3",
    )
    .env({"HF_HOME": "/cache/hf"})
)
web_image = modal.Image.debian_slim(python_version="3.12").uv_pip_install("fastapi[standard]")
studio_image = gpu_image.uv_pip_install("torchaudio==2.8.0", "demucs==4.0.1")

import time as _time

_BOOT = _time.time()


def instrumental_sections(sections: str) -> str:
    """Seções de um instrumental ("[Intro - violin solo]\n\n[Verse]…"): só linhas de tag; sem nada → [Instrumental]."""
    import re

    tags = [t.strip() for t in re.findall(r"\[[^\[\]\n]{1,80}\]", sections or "")][:24]
    return "\n\n".join(tags) if tags else "[Instrumental]"


def structure_lyrics(lyrics: str, instrumental: bool) -> str:
    """Letra com seções (o ACE-Step canta melhor com [verse]/[chorus]…). Sem tags: 1º bloco verso, 2º refrão, e assim
    por diante (refrão repete), com [intro] e [outro] instrumentais."""
    import re

    if instrumental or not lyrics.strip():
        return "[Instrumental]"
    if re.search(r"\[(%s)[^\]]*\]" % "|".join(SECTION_TAGS), lyrics, re.I):
        return lyrics.strip()
    blocks = [b.strip() for b in re.split(r"\n\s*\n", lyrics.strip()) if b.strip()]
    if len(blocks) == 1:
        lines = [x for x in blocks[0].splitlines() if x.strip()]
        h = max(1, len(lines) // 2)
        blocks = ["\n".join(lines[:h]), "\n".join(lines[h:])] if len(lines) >= 4 else blocks
    order = ["verse", "chorus", "verse", "chorus", "bridge", "chorus"]
    out = ["[intro]"]
    for i, b in enumerate(blocks):
        out.append(f"[{order[i] if i < len(order) else 'verse'}]\n{b}")
    if len(blocks) == 2:
        out.append(f"[chorus]\n{blocks[1]}")
    out.append("[outro]")
    return "\n\n".join(out)


def studio_caption(prompt: str, mode: str = "") -> str:
    if mode == "score":  # trilha de filme: o instrumento pedido na frente, sem "banda pop" por cima
        extra = "cinematic film score recording, natural dynamics, intimate and detailed, high fidelity, mixed and mastered, wide stereo image"
        return f"{prompt.strip().rstrip('.')}, {extra}"[:1500]
    extra = "professional studio recording, rich full arrangement, high fidelity, mixed and mastered, wide stereo image, punchy low end, crisp highs"
    return f"{prompt.strip().rstrip('.')}, {extra}"[:1500]


def master_chain(measured: dict | None) -> str:
    """Cadeia de masterização (ffmpeg): limpa graves, EQ suave, compressão, estéreo leve, limitador e -14 LUFS."""
    pre = ("highpass=f=28,equalizer=f=60:t=q:w=1.0:g=1.5,equalizer=f=320:t=q:w=1.2:g=-1.5,equalizer=f=3500:t=q:w=1.4:g=1.2,"
           "equalizer=f=11000:t=h:w=0.7:g=1.8,acompressor=threshold=-16dB:ratio=1.5:attack=30:release=250:makeup=1.2,"
           "extrastereo=m=1.18,alimiter=limit=0.93:attack=5:release=80")
    if not measured:
        return pre + ",loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json"
    return (pre + ",loudnorm=I=-14:TP=-1.0:LRA=11:linear=true:measured_I={input_i}:measured_TP={input_tp}:measured_LRA={input_lra}:"
            "measured_thresh={input_thresh}:offset={target_offset}").format(**measured)

# Idiomas de letra do ACE-Step 1.5 (acestep/constants.py VALID_LANGUAGES): 50 + "unknown" (fora da lista).
LANGS = {
    "ar", "az", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "es", "fa", "fi", "fr", "he", "hi", "hr", "ht", "hu", "id",
    "is", "it", "ja", "ko", "la", "lt", "ms", "ne", "nl", "no", "pa", "pl", "pt", "ro", "ru", "sa", "sk", "sr", "sv", "sw",
    "ta", "te", "th", "tl", "tr", "uk", "ur", "vi", "yue", "zh", "unknown",
}


@app.function(image=gpu_image, volumes={"/cache/hf": hf_vol}, timeout=3600)
def download():
    from huggingface_hub import snapshot_download

    p = snapshot_download(REPO, allow_patterns=ALLOW)
    hf_vol.commit()
    print("ok", p)


@app.cls(
    image=gpu_image,
    gpu=["L4", "A10G", "L40S"],
    volumes={"/cache/hf": hf_vol},
    scaledown_window=60,
    max_containers=1,
    timeout=600,
)
class AceStep:
    @modal.enter()
    def load(self):
        import time

        import torch
        from diffusers import AceStepPipeline
        from huggingface_hub import snapshot_download

        t0 = time.time()
        path = snapshot_download(REPO, allow_patterns=ALLOW, local_files_only=True)
        pipe = AceStepPipeline.from_pretrained(path, torch_dtype=torch.bfloat16)
        self.pipe = pipe.to("cuda")
        try:
            self.pipe.vae.enable_tiling()
        except Exception:  # noqa: BLE001
            pass
        self.load_s = round(time.time() - t0, 1)
        print(f"loaded in {self.load_s}s")

    @modal.method()
    def generate(self, req: dict) -> dict:
        import subprocess
        import tempfile
        import time

        import soundfile as sf
        import torch

        prompt = str(req.get("prompt") or "").strip()[:1500] or "pop song"
        instrumental = bool(req.get("instrumental"))
        lyrics = instrumental_sections(str(req.get("sections") or "")) if instrumental else (str(req.get("lyrics") or "").strip()[:4000] or "[Instrumental]")
        seconds = float(max(10, min(180, int(req.get("seconds") or 60))))
        lang = str(req.get("language") or "pt").lower().split("-")[0]
        lang = lang if lang in LANGS else "unknown"
        bpm = req.get("bpm")
        bpm = int(bpm) if isinstance(bpm, (int, float)) and 40 <= int(bpm) <= 220 else None
        key = str(req.get("key") or "").strip()[:20] or None
        seed = int(req.get("seed") or int(time.time()))

        t0 = time.time()
        kwargs = dict(
            prompt=prompt, lyrics=lyrics, audio_duration=seconds, vocal_language=lang,
            generator=torch.Generator(device="cuda").manual_seed(seed),
        )
        if bpm:
            kwargs["bpm"] = bpm
        if key:
            kwargs["keyscale"] = key
        try:
            out = self.pipe(**kwargs)
        except TypeError:
            kwargs.pop("bpm", None)
            kwargs.pop("keyscale", None)
            out = self.pipe(**kwargs)
        audio = out.audios[0]
        gen_ms = int((time.time() - t0) * 1000)
        with tempfile.TemporaryDirectory() as d:
            wav, mp3 = f"{d}/a.wav", f"{d}/a.mp3"
            sf.write(wav, audio.T.cpu().float().numpy(), self.pipe.sample_rate)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", wav, "-codec:a", "libmp3lame", "-b:a", "192k", mp3], check=True)
            data = open(mp3, "rb").read()
        try:
            gpu = torch.cuda.get_device_name(0)[:40]
        except Exception:  # noqa: BLE001
            gpu = ""
        # gpu: o Vertal Cantar (vertal-avatar) cobra a GPU real da música.
        return {"mp3": data, "gen_ms": gen_ms, "seconds": seconds, "load_s": self.load_s, "seed": seed, "gpu": gpu}


@app.function(image=studio_image, volumes={"/cache/hf": hf_vol}, timeout=3600)
def download_studio():
    import subprocess

    from huggingface_hub import snapshot_download

    p = snapshot_download(SFT_REPO, allow_patterns=SFT_ALLOW)
    os.makedirs("/cache/hf/torch", exist_ok=True)
    # Pesos do Demucs (htdemucs) no cache do Volume, para os stems não baixarem a cada contêiner.
    subprocess.run(["python", "-c", "from demucs.pretrained import get_model; get_model('htdemucs')"], check=True,
                   env={**os.environ, "TORCH_HOME": "/cache/hf/torch"})
    hf_vol.commit()
    print("ok", p)


@app.cls(
    image=studio_image,
    gpu=["L40S", "A100-80GB"],
    volumes={"/cache/hf": hf_vol},
    scaledown_window=STUDIO_SCALEDOWN_S,
    max_containers=1,
    timeout=1200,
)
class AceStudio:
    """Vertal Music Studio: ACE-Step 1.5 XL SFT (50 passos, guidance 7) + masterização + stems opcionais."""

    @modal.enter()
    def load(self):
        import torch
        from diffusers import AceStepPipeline
        from huggingface_hub import snapshot_download

        t0 = _time.time()
        path = snapshot_download(SFT_REPO, allow_patterns=SFT_ALLOW, local_files_only=True)
        self.pipe = AceStepPipeline.from_pretrained(path, torch_dtype=torch.bfloat16).to("cuda")
        try:
            self.pipe.vae.enable_tiling()
        except Exception:  # noqa: BLE001
            pass
        self.load_s = round(_time.time() - t0, 1)
        self.used = False

    def _gpu(self) -> str:
        try:
            import torch

            return torch.cuda.get_device_name(0)[:40]
        except Exception:  # noqa: BLE001
            return ""

    @modal.method()
    def generate(self, req: dict) -> dict:
        import json as _json
        import re
        import subprocess
        import tempfile
        import zipfile

        import soundfile as sf
        import torch

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)  # contêiner novo: subida + carga entram no custo
        self.used = True
        prompt = str(req.get("prompt") or "").strip()[:1200] or "cinematic pop song"
        instrumental = bool(req.get("instrumental"))
        lyrics = structure_lyrics(str(req.get("lyrics") or "")[:4000], instrumental)
        if instrumental and req.get("sections"):
            lyrics = instrumental_sections(str(req.get("sections")))
        seconds = float(max(10, min(240, int(req.get("seconds") or 60))))
        lang = str(req.get("language") or "pt").lower().split("-")[0]
        lang = lang if lang in LANGS else "unknown"
        bpm = req.get("bpm")
        bpm = int(bpm) if isinstance(bpm, (int, float)) and 40 <= int(bpm) <= 220 else None
        key = str(req.get("key") or "").strip()[:20] or None
        seed = int(req.get("seed") or int(t_call)) % 2**31
        steps = max(20, min(80, int(req.get("steps") or 50)))
        kwargs = dict(prompt=studio_caption(prompt, str(req.get("caption_mode") or "")), lyrics=lyrics, audio_duration=seconds, vocal_language=lang,
                      num_inference_steps=steps, guidance_scale=float(req.get("guidance") or 7.0), shift=3.0,
                      generator=torch.Generator(device="cuda").manual_seed(seed))
        if bpm:
            kwargs["bpm"] = bpm
        if key:
            kwargs["keyscale"] = key
        t0 = _time.time()
        try:
            out = self.pipe(**kwargs)
        except TypeError:
            for k in ("bpm", "keyscale", "shift"):
                kwargs.pop(k, None)
            out = self.pipe(**kwargs)
        gen_ms = int((_time.time() - t0) * 1000)
        audio = out.audios[0]
        res = {"gen_ms": gen_ms, "seconds": seconds, "seed": seed, "steps": steps, "load_s": self.load_s, "gpu": self._gpu(),
               "lyrics_structured": lyrics[:4000]}
        with tempfile.TemporaryDirectory() as d:
            raw, mst = f"{d}/raw.wav", f"{d}/master.wav"
            sf.write(raw, audio.T.cpu().float().numpy(), self.pipe.sample_rate)
            # Masterização em 2 passadas (mede, depois aplica linear até -14 LUFS / -1 dBTP).
            r = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", raw, "-af", master_chain(None), "-f", "null", "-"],
                               capture_output=True, text=True)
            m = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", r.stderr, re.S)
            measured = _json.loads(m[-1]) if m else None
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-af", master_chain(measured), "-ar", "48000", mst], check=True)
            res["lufs"] = -14.0 if measured else None
            res["raw_lufs"] = float(measured["input_i"]) if measured else None
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", mst, "-codec:a", "libmp3lame", "-b:a", "320k", f"{d}/m.mp3"], check=True)
            res["mp3"] = open(f"{d}/m.mp3", "rb").read()
            if req.get("raw"):
                subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", raw, "-codec:a", "libmp3lame", "-b:a", "320k", f"{d}/r.mp3"], check=True)
                res["raw_mp3"] = open(f"{d}/r.mp3", "rb").read()
            if req.get("stems"):
                subprocess.run(["python", "-m", "demucs", "-n", "htdemucs", "-o", f"{d}/sep", mst], check=True,
                               env={**os.environ, "TORCH_HOME": "/cache/hf/torch"})
                zp = f"{d}/stems.zip"
                with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as z:
                    for stem in ("vocals", "drums", "bass", "other"):
                        src = f"{d}/sep/htdemucs/master/{stem}.wav"
                        if os.path.exists(src):
                            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", src, "-codec:a", "libmp3lame", "-b:a", "256k",
                                            f"{d}/{stem}.mp3"], check=True)
                            z.write(f"{d}/{stem}.mp3", f"{stem}.mp3")
                res["stems_zip"] = open(zp, "rb").read()
        res["gpu_s"] = round(base + (_time.time() - t_call) + STUDIO_SCALEDOWN_S, 1)
        res["stems"] = bool(res.get("stems_zip"))
        return res


@app.function(image=web_image, secrets=[modal.Secret.from_name("vertal-music-auth")], scaledown_window=60, max_containers=1)
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def web():
    import secrets as _s

    from fastapi import FastAPI, HTTPException, Request, Response

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    token = os.environ["VERTAL_MUSIC_TOKEN"]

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
        except Exception:
            return "failed", None

    @api.get("/health")
    def health(req: Request):
        auth(req)
        return {"ok": True}

    @api.post("/submit")
    def submit(req: Request, body: dict):
        auth(req)
        prompt = str(body.get("prompt") or "").strip()
        if not prompt:
            raise HTTPException(status_code=400, detail="empty_prompt")
        fc = AceStep().generate.spawn(body)
        return {"id": fc.object_id, "status": "pending"}

    @api.post("/studio")
    def studio(req: Request, body: dict):
        auth(req)
        if not str(body.get("prompt") or "").strip():
            raise HTTPException(status_code=400, detail="empty_prompt")
        keys = ("prompt", "lyrics", "instrumental", "seconds", "language", "bpm", "key", "seed", "stems", "steps", "sections", "caption_mode")
        fc = AceStudio().generate.spawn({k: body.get(k) for k in keys})
        return {"id": fc.object_id, "status": "pending"}

    @api.get("/status")
    def status(req: Request, id: str):
        auth(req)
        st, res = poll(lookup(id))
        out = {"status": st}
        if res:
            out.update({"gen_ms": res["gen_ms"], "seconds": res["seconds"], "bytes": len(res["mp3"])})
            for k in ("gpu_s", "gpu", "lufs", "stems", "steps", "seed", "load_s"):
                if k in res:
                    out[k] = res[k]
        return out

    @api.get("/result")
    def result(req: Request, id: str, part: str = "mix"):
        auth(req)
        st, res = poll(lookup(id))
        if st != "completed":
            raise HTTPException(status_code=409, detail=st)
        if part == "stems":
            if not res.get("stems_zip"):
                raise HTTPException(status_code=404, detail="no_stems")
            return Response(content=res["stems_zip"], media_type="application/zip", headers={"Cache-Control": "private, max-age=3600"})
        return Response(content=res["mp3"], media_type="audio/mpeg", headers={"Cache-Control": "private, max-age=3600"})

    return api
