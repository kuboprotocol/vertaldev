"""Vertal Avatar AI · avatar falante em GPU própria (Modal, scale-to-zero). App "vertal-avatar".

Foto (ou imagem gerada) + fala → vídeo MP4 com o rosto falando (lip-sync).
  Motor: MuseTalk 1.5 (Tencent Music Lyra Lab; código MIT, pesos "para qualquer fim, inclusive comercial",
         github.com/TMElyralab/MuseTalk, HF TMElyralab/MuseTalk). Componentes: sd-vae-ft-mse (MIT), whisper-tiny
         (MIT), face-parsing BiSeNet 79999_iter (MIT, zllrunning/face-parsing.PyTorch), resnet18 (torchvision, BSD),
         face-alignment 2D-FAN + S3FD (BSD-3-Clause). Sem DWPose/mmpose (os 68 pontos do rosto vêm do face-alignment)
         e sem InsightFace (que é não comercial).
  Voz: quando não vem áudio pronto, o texto é falado pelo app "vertal-voice" (Chatterbox Multilingual, MIT) com a
       referência escolhida (voz pronta ou voz clonada do usuário) — chamada direta entre apps Modal (sem token).

API assíncrona (Bearer = VERTAL_AVATAR_TOKEN do segredo Modal `vertal-avatar-auth` OU o token do Clonador,
VERTAL_VOICE_TOKEN de `vertal-voice-auth` — a edge function usa o do Clonador quando VERTAL_OWN_AVATAR_TOKEN não existe):
  POST /submit {image_url, text?, language?, reference_url?, audio_url?, max_seconds?, motion?, song?} → {id, status}
         song = {lyrics, style?, language?, seconds?, seed?} → CANTAR (desenho/foto cantando): a música com voz cantada
         vem do app "vertal-music" (ACE-Step 1.5, MIT; chamada direta entre apps Modal), a boca segue a faixa
         (banda da voz) e o MP4 sai com a música completa. Sem song = fala, como antes.
  GET  /status?id=...  → {status: pending|completed|failed|expired, stage?, seconds?, gpu_s?, voice_gpu_s?, music_gpu_s?, error?}
  GET  /result?id=...&part=video|audio → bytes video/mp4 | audio/mpeg
  GET  /health         → {ok:true}
As URLs são links https (assinados, do Supabase Storage); IPs privados são recusados.

Custos (L4 ≈ US$0,80/h): ~10–25 s de GPU por avatar de 5–10 s com o motor quente; a frio soma a subida
(~30–60 s) + a voz (vertal-voice, ~60–75 s a frio). Limite do workspace Modal: US$30/mês (não aumentar).
max_containers=1, scaledown 60 s.

Deploy:  modal secret create vertal-avatar-auth VERTAL_AVATAR_TOKEN=...
         modal run vertal_avatar.py::download && modal deploy vertal_avatar.py
"""
import os
import time as _time

import modal

MUSETALK_REPO = "https://github.com/TMElyralab/MuseTalk.git"
MUSETALK_COMMIT = "c7513c27150a86d8c11222a5058940269fd06196"
MAX_IMAGE_BYTES = 15 * 1024 * 1024
MAX_AUDIO_BYTES = 40 * 1024 * 1024
MAX_SECONDS = 60
FPS = 25
W = "/cache/hf/vertal-avatar"  # pesos no Volume compartilhado

app = modal.App("vertal-avatar")
hf_vol = modal.Volume.from_name("vertal-hf-cache", create_if_missing=True)
stages = modal.Dict.from_name("vertal-avatar-stage", create_if_missing=True)

gpu_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "git", "libgl1", "libglib2.0-0")
    .uv_pip_install(
        "torch==2.4.1", "torchvision==0.19.1", "diffusers==0.30.2", "transformers==4.39.2", "accelerate==0.28.0",
        "huggingface_hub[hf_transfer]==0.30.2", "librosa==0.11.0", "soundfile==0.12.1", "numpy==1.26.4",
        "opencv-python-headless==4.9.0.80", "einops==0.8.1", "omegaconf", "face-alignment==1.4.1", "requests",
        "scipy", "Pillow",
    )
    .run_commands(f"git clone {MUSETALK_REPO} /opt/musetalk && cd /opt/musetalk && git checkout {MUSETALK_COMMIT}")
    .env({"HF_HOME": "/cache/hf", "TORCH_HOME": "/cache/hf/torch", "HF_HUB_ENABLE_HF_TRANSFER": "1",
          "PYTHONUNBUFFERED": "1", "PYTHONPATH": "/opt/musetalk"})
)
cpu_image = modal.Image.debian_slim(python_version="3.11").apt_install("ffmpeg").uv_pip_install("requests")
web_image = modal.Image.debian_slim(python_version="3.12").uv_pip_install("fastapi[standard]")


def _safe_get(url, path: str, limit: int) -> None:
    import ipaddress
    import socket
    from urllib.parse import urlparse

    import requests

    if not isinstance(url, str) or not url.startswith("https://"):
        raise ValueError("url_not_allowed")
    host = urlparse(url).hostname or ""
    for info in socket.getaddrinfo(host, 443):
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise ValueError("url_not_allowed")
    headers = {"User-Agent": "Mozilla/5.0 (compatible; vertal-avatar/1)"}
    with requests.get(url, stream=True, timeout=60, headers=headers, allow_redirects=False) as r:
        r.raise_for_status()
        total = 0
        with open(path, "wb") as f:
            for chunk in r.iter_content(1 << 16):
                total += len(chunk)
                if total > limit:
                    raise ValueError("file_too_large")
                f.write(chunk)


def _ffmpeg(args: list) -> None:
    import subprocess

    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y", *args], capture_output=True, timeout=900)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg: " + r.stderr.decode(errors="ignore")[-300:])


def _duration(path: str) -> float:
    import subprocess

    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path],
                       capture_output=True, text=True, timeout=60)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


def face_box(lm, height: int, extra_margin: int = 10):
    """Caixa do rosto igual à do MuseTalk 1.5 (preprocessing.get_landmark_and_bbox, bbox_shift=0 + extra_margin),
    a partir dos 68 pontos iBUG (o MuseTalk usa os 68 pontos de rosto do DWPose, mesma ordem)."""
    xs = [float(p[0]) for p in lm]
    ys = [float(p[1]) for p in lm]
    nose_y = float(lm[29][1])
    half = max(ys) - nose_y
    x1, y1, x2, y2 = int(min(xs)), int(max(0.0, nose_y - half)), int(max(xs)), int(max(ys))
    y2 = min(y2 + extra_margin, height)
    if x2 - x1 < 16 or y2 - y1 < 16 or x1 < 0:
        raise ValueError("no_face")
    return x1, y1, x2, y2


@app.function(image=gpu_image, volumes={"/cache/hf": hf_vol}, timeout=3600)
def download():
    import shutil
    import urllib.request

    from huggingface_hub import hf_hub_download, snapshot_download

    os.makedirs(W, exist_ok=True)
    snapshot_download("TMElyralab/MuseTalk", allow_patterns=["musetalkV15/*"], local_dir=f"{W}/models")
    snapshot_download("stabilityai/sd-vae-ft-mse", allow_patterns=["config.json", "diffusion_pytorch_model.bin"], local_dir=f"{W}/models/sd-vae")
    snapshot_download("openai/whisper-tiny", allow_patterns=["config.json", "pytorch_model.bin", "preprocessor_config.json"], local_dir=f"{W}/models/whisper")
    fp = f"{W}/models/face-parse-bisent"
    os.makedirs(fp, exist_ok=True)
    p = hf_hub_download("ManyOtherFunctions/face-parse-bisent", "79999_iter.pth")
    shutil.copy(p, f"{fp}/79999_iter.pth")
    urllib.request.urlretrieve("https://download.pytorch.org/models/resnet18-5c106cde.pth", f"{fp}/resnet18-5c106cde.pth")
    # face-alignment baixa o S3FD e o 2D-FAN para TORCH_HOME (no Volume) na 1ª carga.
    import face_alignment

    face_alignment.FaceAlignment(face_alignment.LandmarksType.TWO_D, device="cpu", flip_input=False)
    hf_vol.commit()
    print("ok", os.listdir(f"{W}/models"))


@app.cls(
    image=gpu_image,
    gpu=["L4", "A10G"],
    volumes={"/cache/hf": hf_vol},
    scaledown_window=60,
    max_containers=1,
    timeout=900,
)
class Avatar:
    @modal.enter()
    def load(self):
        import face_alignment
        import torch
        from transformers import WhisperModel

        t0 = _time.time()
        os.chdir("/opt/musetalk")
        if not os.path.islink("/opt/musetalk/models") and not os.path.exists("/opt/musetalk/models"):
            os.symlink(f"{W}/models", "/opt/musetalk/models")
        from musetalk.utils.audio_processor import AudioProcessor
        from musetalk.utils.face_parsing import FaceParsing
        from musetalk.utils.utils import load_all_model

        self.device = torch.device("cuda")
        vae, unet, pe = load_all_model(
            unet_model_path="./models/musetalkV15/unet.pth", vae_type="sd-vae",
            unet_config="./models/musetalkV15/musetalk.json", device=self.device,
        )
        self.pe = pe.half().to(self.device)
        vae.vae = vae.vae.half().to(self.device)
        unet.model = unet.model.half().to(self.device)
        self.vae, self.unet = vae, unet
        self.timesteps = torch.tensor([0], device=self.device)
        self.ap = AudioProcessor(feature_extractor_path="./models/whisper")
        self.whisper = WhisperModel.from_pretrained("./models/whisper").to(device=self.device, dtype=unet.model.dtype).eval()
        self.whisper.requires_grad_(False)
        self.fp = FaceParsing(left_cheek_width=90, right_cheek_width=90)
        self.fa = face_alignment.FaceAlignment(face_alignment.LandmarksType.TWO_D, device="cuda", flip_input=False)
        self.load_s = round(_time.time() - t0, 1)
        self.pending_boot_s = self.load_s
        print(f"avatar loaded in {self.load_s}s")

    def _gpu_name(self) -> str:
        try:
            import torch

            return torch.cuda.get_device_name(0)[:40]
        except Exception:  # noqa: BLE001
            return ""

    @modal.method()
    def has_face(self, image: bytes) -> bool:
        """Checagem rápida (cantar): acha um rosto que o lip-sync consegue animar? Roda junto com a música."""
        import cv2
        import numpy as np

        frame = cv2.imdecode(np.frombuffer(image, np.uint8), cv2.IMREAD_COLOR)
        if frame is None:
            return False
        h, w = frame.shape[:2]
        scale = min(1.0, 1280.0 / max(h, w))
        frame = cv2.resize(frame, (int(w * scale) // 2 * 2, int(h * scale) // 2 * 2), interpolation=cv2.INTER_AREA)
        faces = self.fa.get_landmarks_from_image(frame[:, :, ::-1].copy())
        if not faces:
            return False
        lm = max(faces, key=lambda f: (f[:, 0].max() - f[:, 0].min()) * (f[:, 1].max() - f[:, 1].min()))
        try:
            face_box(lm, frame.shape[0])
            return True
        except ValueError:
            return False

    @modal.method()
    def render(self, image: bytes, audio: bytes, motion: bool = True) -> dict:
        import copy
        import subprocess
        import tempfile

        import cv2
        import numpy as np
        import torch

        from musetalk.utils.blending import get_image

        t0 = _time.time()
        boot, self.pending_boot_s = getattr(self, "pending_boot_s", 0.0), 0.0
        with tempfile.TemporaryDirectory() as d, torch.no_grad():
            frame = cv2.imdecode(np.frombuffer(image, np.uint8), cv2.IMREAD_COLOR)
            if frame is None:
                raise ValueError("invalid_image")
            h, w = frame.shape[:2]
            scale = min(1.0, 1280.0 / max(h, w))
            nw, nh = int(w * scale) // 2 * 2, int(h * scale) // 2 * 2
            frame = cv2.resize(frame, (nw, nh), interpolation=cv2.INTER_AREA)
            faces = self.fa.get_landmarks_from_image(frame[:, :, ::-1].copy())
            if not faces:
                raise ValueError("no_face")
            lm = max(faces, key=lambda f: (f[:, 0].max() - f[:, 0].min()) * (f[:, 1].max() - f[:, 1].min()))
            x1, y1, x2, y2 = face_box(lm, nh)

            src = f"{d}/in.audio"
            wav = f"{d}/a.wav"
            open(src, "wb").write(audio)
            _ffmpeg(["-i", src, "-ac", "1", "-ar", "16000", wav])
            seconds = _duration(wav)
            if seconds <= 0.2:
                raise ValueError("empty_audio")

            crop = cv2.resize(frame[y1:y2, x1:x2], (256, 256), interpolation=cv2.INTER_LANCZOS4)
            latents = self.vae.get_latents_for_unet(crop)
            dtype = self.unet.model.dtype
            feats, librosa_len = self.ap.get_audio_feature(wav)
            chunks = self.ap.get_whisper_chunk(feats, self.device, dtype, self.whisper, librosa_len, fps=FPS,
                                               audio_padding_length_left=2, audio_padding_length_right=2)
            n = len(chunks)
            out = f"{d}/v.mp4"
            vf = "format=yuv420p"
            if motion:
                # Movimento leve de câmera (respiração), para a foto não parecer congelada.
                vf = (f"scale={nw * 2}:{nh * 2},zoompan=z='1.03+0.015*sin(2*PI*on/{FPS * 6})':"
                      f"x='iw/2-(iw/zoom/2)+6*sin(2*PI*on/{FPS * 9})':y='ih/2-(ih/zoom/2)+4*sin(2*PI*on/{FPS * 7})':"
                      f"d=1:s={nw}x{nh}:fps={FPS},format=yuv420p")
            enc = subprocess.Popen(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24",
                 "-s", f"{nw}x{nh}", "-r", str(FPS), "-i", "-", "-i", wav, "-map", "0:v:0", "-map", "1:a:0",
                 "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", "-b:a", "160k",
                 "-shortest", "-movflags", "+faststart", out],
                stdin=subprocess.PIPE, stderr=subprocess.PIPE,
            )
            bs = 16
            for i in range(0, n, bs):
                wb = chunks[i:i + bs].to(self.device)
                lb = torch.cat([latents] * wb.shape[0], dim=0).to(device=self.device, dtype=dtype)
                feat = self.pe(wb)
                pred = self.unet.model(lb, self.timesteps, encoder_hidden_states=feat).sample
                for res in self.vae.decode_latents(pred):
                    res = cv2.resize(res.astype(np.uint8), (x2 - x1, y2 - y1))
                    comb = get_image(copy.deepcopy(frame), res, [x1, y1, x2, y2], mode="jaw", fp=self.fp)
                    enc.stdin.write(np.ascontiguousarray(comb[:, :, :3]).astype(np.uint8).tobytes())
            enc.stdin.close()
            if enc.wait(timeout=600) != 0:
                raise RuntimeError("ffmpeg: " + enc.stderr.read().decode(errors="ignore")[-300:])
            mp4 = open(out, "rb").read()
        gpu_s = round(_time.time() - t0 + boot, 1)
        return {"mp4": mp4, "seconds": round(seconds, 2), "frames": n, "gpu_s": gpu_s, "cold": boot > 0,
                "gpu": self._gpu_name()}


def _stage(cid, value: str) -> None:
    try:
        if cid:
            stages[cid] = {"stage": value, "at": _time.time()}
    except Exception:  # noqa: BLE001
        pass


SONG_MIN_S, SONG_MAX_S = 10, 30


def song_spec(raw) -> dict | None:
    """Pedido de canto já limpo (ou None): letra obrigatória, 10–30 s, estilo e idioma curtos."""
    if not isinstance(raw, dict):
        return None
    lyrics = str(raw.get("lyrics") or "").strip()[:2000]
    if len(lyrics) < 4:
        return None
    try:
        seconds = int(float(raw.get("seconds") or 15))
    except (TypeError, ValueError):
        seconds = 15
    seconds = max(SONG_MIN_S, min(SONG_MAX_S, seconds))
    style = " ".join(str(raw.get("style") or "").split())[:300] or "catchy pop song, clear lead vocal"
    lang = str(raw.get("language") or "unknown").lower().split("-")[0][:8] or "unknown"
    out = {"lyrics": lyrics, "seconds": seconds, "style": style, "language": lang}
    seed = raw.get("seed")
    if isinstance(seed, int) and 0 <= seed < 2**31:
        out["seed"] = seed
    return out


def _sing(spec: dict, d: str, image: bytes) -> tuple:
    """Gera a música cantada no vertal-music e, AO MESMO TEMPO, confere se a imagem tem um rosto animável (sem rosto:
    cancela a música e falha com no_face antes de gastar a GPU do rosto). Devolve (mp3, segundos de GPU da música, GPU)."""
    t0 = _time.time()
    music = modal.Cls.from_name("vertal-music", "AceStep")
    req = {"prompt": spec["style"], "lyrics": spec["lyrics"], "seconds": spec["seconds"], "language": spec["language"]}
    if "seed" in spec:
        req["seed"] = spec["seed"]
    call = music().generate.spawn(req)
    if not Avatar().has_face.remote(image):
        try:
            call.cancel()
        except Exception:  # noqa: BLE001
            pass
        raise ValueError("no_face")
    r = call.get(timeout=600)
    path = f"{d}/song.mp3"
    open(path, "wb").write(r["mp3"])
    # Conta o tempo inteiro da chamada (inclui subir a GPU a frio): custo real, nunca menor.
    return path, round(_time.time() - t0, 1), str(r.get("gpu") or "")[:40]


@app.function(image=cpu_image, cpu=1.0, memory=1024, timeout=1800, max_containers=4)
def make_avatar(spec: dict) -> dict:
    """Orquestra: baixa a foto, consegue a fala (áudio enviado ou vertal-voice) e chama a GPU do avatar."""
    import tempfile

    cid = modal.current_function_call_id()
    t0 = _time.time()
    max_s = float(spec.get("max_seconds") or MAX_SECONDS)
    max_s = max(1.0, min(float(MAX_SECONDS), max_s))
    voice_gpu_s = 0.0
    with tempfile.TemporaryDirectory() as d:
        img = f"{d}/img"
        _safe_get(spec.get("image_url"), img, MAX_IMAGE_BYTES)
        song = song_spec(spec.get("song"))
        music_gpu_s, music_gpu = 0.0, ""
        if song:
            _stage(cid, "song")
            try:
                raw, music_gpu_s, music_gpu = _sing(song, d, open(img, "rb").read())
            except ValueError:
                raise
            except Exception as e:  # noqa: BLE001
                raise RuntimeError(f"song_failed: {str(e)[:120]}")
            max_s = float(song["seconds"])
        elif spec.get("audio_url"):
            _stage(cid, "audio")
            raw = f"{d}/audio"
            _safe_get(spec["audio_url"], raw, MAX_AUDIO_BYTES)
        else:
            _stage(cid, "voice")
            voice_cls = modal.Cls.from_name("vertal-voice", "Voice")
            r = voice_cls().speak.remote({"text": str(spec.get("text") or "")[:1500], "language": spec.get("language") or "pt",
                                          "reference_url": spec.get("reference_url")})
            voice_gpu_s = float(r.get("gpu_seconds") or 0)
            raw = f"{d}/voice.mp3"
            open(raw, "wb").write(r["mp3"])
        mp3 = f"{d}/speech.mp3"
        # Música (cantar) fica estéreo; fala, mono como antes.
        _ffmpeg(["-i", raw, "-vn", "-ac", "2" if song else "1", "-ar", "44100", "-t", str(max_s), "-codec:a", "libmp3lame",
                 "-b:a", "192k" if song else "160k", mp3])
        audio = open(mp3, "rb").read()
        drive = audio
        if song:
            # A boca segue a banda da voz (menos bateria e baixo); o MP4 final leva a música inteira.
            band = f"{d}/vocal.mp3"
            _ffmpeg(["-i", mp3, "-af", "highpass=f=180,lowpass=f=3800", "-ac", "1", "-ar", "44100", "-codec:a", "libmp3lame", "-b:a", "128k", band])
            drive = open(band, "rb").read()
        _stage(cid, "face")
        out = Avatar().render.remote(open(img, "rb").read(), drive, bool(spec.get("motion", True)))
        if song:
            v_in, v_out = f"{d}/lips.mp4", f"{d}/final.mp4"
            open(v_in, "wb").write(out["mp4"])
            _ffmpeg(["-i", v_in, "-i", mp3, "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                     "-shortest", "-movflags", "+faststart", v_out])
            out["mp4"] = open(v_out, "rb").read()
    _stage(cid, "done")
    out.update(mp3=audio, voice_gpu_s=round(voice_gpu_s, 1), music_gpu_s=music_gpu_s, music_gpu=music_gpu, sung=bool(song),
               total_s=round(_time.time() - t0, 1))
    return out


@app.function(image=web_image, secrets=[modal.Secret.from_name("vertal-avatar-auth"), modal.Secret.from_name("vertal-voice-auth")],
              scaledown_window=60, max_containers=1)
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def web():
    import secrets as _s

    from fastapi import FastAPI, HTTPException, Request, Response

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    tokens = [t for t in (os.environ.get("VERTAL_AVATAR_TOKEN"), os.environ.get("VERTAL_VOICE_TOKEN")) if t]

    def auth(req: Request):
        got = req.headers.get("authorization", "")
        if not any(_s.compare_digest(got, f"Bearer {t}") for t in tokens):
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
            return "completed", fc.get(timeout=0), None
        except TimeoutError:
            return "pending", None, None
        except modal.exception.OutputExpiredError:
            return "expired", None, None
        except Exception as e:  # noqa: BLE001
            msg = str(e)
            code = next((c for c in ("no_face", "invalid_image", "empty_audio", "url_not_allowed", "file_too_large", "song_failed") if c in msg), "failed")
            return "failed", None, code

    @api.get("/health")
    def health(req: Request):
        auth(req)
        return {"ok": True}

    @api.post("/submit")
    def submit(req: Request, body: dict):
        auth(req)
        if not str(body.get("image_url") or "").startswith("https://"):
            raise HTTPException(status_code=400, detail="image_required")
        has_audio = str(body.get("audio_url") or "").startswith("https://")
        if body.get("song") is not None and not song_spec(body.get("song")):
            raise HTTPException(status_code=400, detail="lyrics_required")
        if not has_audio and body.get("song") is None:
            if not str(body.get("text") or "").strip():
                raise HTTPException(status_code=400, detail="empty_text")
            if not str(body.get("reference_url") or "").startswith("https://"):
                raise HTTPException(status_code=400, detail="reference_required")
        keys = ("image_url", "text", "language", "reference_url", "audio_url", "max_seconds", "motion", "song")
        fc = make_avatar.spawn({k: body.get(k) for k in keys})
        return {"id": fc.object_id, "status": "pending"}

    @api.get("/status")
    def status(req: Request, id: str):
        auth(req)
        st, res, code = poll(lookup(id))
        out = {"status": st}
        if code:
            out["error"] = code
        if res:
            out.update({k: res.get(k) for k in ("seconds", "gpu_s", "voice_gpu_s", "music_gpu_s", "music_gpu", "sung", "gpu", "cold", "frames", "total_s")})
            out["bytes"] = len(res["mp4"])
        elif st == "pending":
            try:
                s = stages.get(id)
                if s:
                    out["stage"] = s.get("stage")
            except Exception:  # noqa: BLE001
                pass
        return out

    @api.get("/result")
    def result(req: Request, id: str, part: str = "video"):
        auth(req)
        st, res, _ = poll(lookup(id))
        if st != "completed":
            raise HTTPException(status_code=409, detail=st)
        if part == "audio":
            return Response(content=res["mp3"], media_type="audio/mpeg", headers={"Cache-Control": "private, max-age=3600"})
        return Response(content=res["mp4"], media_type="video/mp4", headers={"Cache-Control": "private, max-age=3600"})

    return api
