"""Vertal AI · VÍDEO CINEMA próprio em GPU (Modal, scale-to-zero). App "vertal-cinema".

Pipeline (tudo com modelos abertos de licença comercial, rodando na NOSSA GPU — sem API paga por uso):
  1. roteiro → decupagem em planos (a edge function escreve o roteiro com a LLM da Vertal e manda `shots`; sem
     `shots`, o motor faz uma decupagem padrão a partir do `prompt`) — cada plano tem ângulo/movimento de câmera
     (plano geral, médio, americano, close, detalhe, contra-plongée, plongée, travelling, dolly, drone, ombro…);
  2. personagens consistentes: cada personagem tem uma "bíblia" (descrição fixa) + semente fixa, repetidas em
     todos os planos; o quadro-chave de cada plano sai do FLUX.1-schnell (Apache-2.0) com essa descrição;
  3. movimento: Wan2.2-TI2V-5B (Apache-2.0, 1280×704 / 704×1280, 24 fps) anima o quadro-chave (imagem → vídeo),
     plano de 3–5 s;
  4. nitidez: Real-ESRGAN compacto (BSD-3; realesr-general-x4v3 para realista, realesr-animevideov3 para
     animação) → 1920×1080 (ou 1080×1920 na micro-série vertical), H.264 CRF 17, 24 fps;
  5. som do próprio Vertal AI: trilha do `vertal-music` (ACE-Step 1.5, MIT), falas/narração do `vertal-voice`
     (Chatterbox, MIT), e no estilo "avatar" a boca sincronizada do `vertal-avatar` (MuseTalk 1.5, MIT);
  6. montagem (ffmpeg): cortes na ordem do roteiro, fade de abertura/fecho, correção de cor por estilo, falas
     posicionadas no plano certo, trilha abaixada sob as falas (sidechain) e masterização em -14 LUFS.

Estilos: realista · animacao_3d · animacao_2d · avatar (personagem falando com boca sincronizada) ·
         micro_serie (vertical 9:16, episódios, close-ups dramáticos).

API (Bearer = VERTAL_VIDEO_TOKEN do segredo Modal `vertal-gpu-auth`, o mesmo do vertal-video):
  POST /cinema {seconds, style?, aspect?, prompt?, shots?, characters?, music?, narration?, budget_usd?, seed?, title?}
               → {id, status:"pending"}
  GET  /status?id=...  → {status, stage?, shots?, gpu?, cost_usd?, cost?, seconds?, bytes?}
  GET  /result?id=...&part=video|poster → video/mp4 | image/jpeg

Trava de custo: `budget_usd` (custo real de GPU+CPU, a edge manda o teto do pedido). O motor estima antes de cada
plano e PARA antes de passar; a cobrança usa o custo medido (cost_usd) que este app devolve.
Custos Modal por segundo (dez/2026): H100 0,001097 · L40S 0,000542 · A10G 0,000306 · L4 0,000222 · CPU 0,0000131/núcleo.
Limite do workspace Modal: US$30/mês (não aumentar). max_containers=2 na GPU do estúdio, scale-to-zero (20 s).

Deploy:  modal run vertal_cinema.py::download && modal deploy vertal_cinema.py
"""
import os
import time as _time

import modal

WAN_REPO = "Wan-AI/Wan2.2-TI2V-5B-Diffusers"
WAN_ALLOW = ["model_index.json", "scheduler/*", "text_encoder/*", "tokenizer/*", "transformer/*", "vae/*"]
FLUX_REPO = "unsloth/FLUX.1-schnell"
FLUX_ALLOW = ["model_index.json", "NOTICE", "scheduler/*", "text_encoder/*", "text_encoder_2/*", "tokenizer/*", "tokenizer_2/*",
              "transformer/*", "vae/*"]
ESRGAN = {
    "general": ("https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth", 32),
    "anime": ("https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-animevideov3.pth", 16),
}
W = "/cache/hf/vertal-cinema"
FPS = 24
MAX_SECONDS = 300
MAX_SHOTS = 72
STUDIO_SCALEDOWN_S = 20
PRESET_BASE = "https://vertal.dev/voices/presets"

# US$ por segundo (Modal, dez/2026). A edge recalcula com o config dela; isto é o que o motor usa para a trava.
RATES = {"H100": 0.001097, "A100": 0.000694, "L40S": 0.000542, "A10G": 0.000306, "L4": 0.000222, "CPU": 0.0000131 + 0.0000022}

NEGATIVE = (
    "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，"
    "多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走, "
    "text, watermark, logo, subtitles, blurry, low resolution, flicker, morphing face, distorted face"
)

STYLES = {
    "realista": {
        "look": "photorealistic live-action feature film still, shot on ARRI Alexa 65 with anamorphic lenses, natural skin texture, "
                "realistic lighting, cinematic color grading, shallow depth of field, film grain",
        "upscaler": "general", "grade": "eq=contrast=1.06:saturation=1.05,vignette=PI/5", "aspect": "16:9",
    },
    "animacao_3d": {
        "look": "high-end 3D animated feature film, stylized expressive characters with big eyes, soft global illumination, "
                "subsurface scattering, rich saturated colors, polished studio-quality CGI render",
        "upscaler": "anime", "grade": "eq=saturation=1.08", "aspect": "16:9",
    },
    "animacao_2d": {
        "look": "hand-drawn 2D animated film, clean confident line art, cel shading, lush painted backgrounds, "
                "theatrical studio-quality traditional animation",
        "upscaler": "anime", "grade": "eq=saturation=1.06", "aspect": "16:9",
    },
    "avatar": {
        "look": "photorealistic portrait, the character looks at the camera, soft key light, clean background, sharp focus on the face",
        "upscaler": "general", "grade": "eq=contrast=1.04", "aspect": "16:9",
    },
    "micro_serie": {
        "look": "vertical short-drama (soap opera) cinematography, emotional close-ups, dramatic high-contrast lighting, "
                "glossy modern look, photorealistic actors, shallow depth of field",
        "upscaler": "general", "grade": "eq=contrast=1.08:saturation=1.07,vignette=PI/5", "aspect": "9:16",
    },
}

# Ângulos/movimentos de câmera: chave → (enquadramento do quadro-chave, movimento para o vídeo).
CAMERA = {
    "plano_geral": ("extreme wide establishing shot, the characters small in a vast environment", "slow cinematic camera drift"),
    "plano_conjunto": ("wide shot showing the full bodies of the characters and the setting", "subtle slow push-in"),
    "plano_americano": ("cowboy shot framed from mid-thigh up", "gentle handheld movement"),
    "plano_medio": ("medium shot framed from the waist up", "slow dolly-in"),
    "close": ("close-up shot of the face, eyes in sharp focus", "very slow push-in, intimate"),
    "primeirissimo": ("extreme close-up of the eyes and expression", "almost static, micro movement"),
    "detalhe": ("macro detail insert shot of an important object", "slow rack focus"),
    "contra_plongee": ("low-angle shot looking up at the subject, heroic and powerful", "slow tilt up"),
    "plongee": ("high-angle shot looking down at the subject, vulnerable", "slow crane down"),
    "travelling": ("medium-wide tracking shot following the subject", "smooth lateral tracking shot, the camera dollies alongside the subject"),
    "dolly_in": ("medium shot", "dramatic dolly-in toward the subject"),
    "dolly_out": ("medium close-up", "slow dolly-out revealing the surroundings"),
    "panoramica": ("wide shot", "slow horizontal pan across the scene"),
    "drone": ("aerial bird's-eye establishing shot", "sweeping aerial drone flyover"),
    "ombro": ("over-the-shoulder shot from behind one character looking at the other", "subtle handheld"),
    "subjetiva": ("point-of-view shot from the character's eyes", "handheld POV movement"),
    "holandes": ("dutch angle, tilted horizon, tense", "slow push-in"),
}
WIDE_CAMERAS = {"plano_geral", "drone", "panoramica", "plano_conjunto", "plongee"}
DEFAULT_COVERAGE = ["plano_geral", "plano_medio", "close", "travelling", "contra_plongee", "ombro", "detalhe", "plano_americano",
                    "dolly_in", "primeirissimo", "plongee", "panoramica"]

app = modal.App("vertal-cinema")
hf_vol = modal.Volume.from_name("vertal-hf-cache", create_if_missing=True)
stages = modal.Dict.from_name("vertal-cinema-stage", create_if_missing=True)

gpu_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg")
    .uv_pip_install(
        "torch==2.8.0", "torchvision==0.23.0", "diffusers==0.43.0", "transformers>=4.57,<6", "accelerate>=1.11",
        "huggingface_hub>=1.32", "sentencepiece", "protobuf", "safetensors", "ftfy", "pillow", "numpy<2.3",
    )
    .env({"HF_HOME": "/cache/hf", "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True"})
)
cpu_image = modal.Image.debian_slim(python_version="3.12").apt_install("ffmpeg", "fonts-dejavu-core").uv_pip_install("pillow")
web_image = modal.Image.debian_slim(python_version="3.12").uv_pip_install("fastapi[standard]")

_BOOT = _time.time()


# ─────────────────────────── regras puras (testadas em test_cinema_helpers.py) ───────────────────────────

def clean(s, n: int) -> str:
    return " ".join(str(s or "").split())[:n]


def frames_for(seconds: float) -> int:
    """Wan: 4n+1 quadros a 24 fps; plano de 2–5 s."""
    s = max(2.0, min(5.0, float(seconds or 5)))
    return 4 * round(s * FPS / 4) + 1


def wan_size(aspect: str) -> tuple:
    return (704, 1280) if aspect == "9:16" else (1280, 704)  # (largura, altura) nativos do Wan2.2-5B


def out_size(aspect: str) -> tuple:
    return (1080, 1920) if aspect == "9:16" else (1920, 1080)


def norm_style(v) -> str:
    v = str(v or "").strip().lower().replace("-", "_").replace(" ", "_")
    alias = {"realistic": "realista", "real": "realista", "3d": "animacao_3d", "animation_3d": "animacao_3d", "pixar": "animacao_3d",
             "desenho_3d": "animacao_3d", "2d": "animacao_2d", "anime": "animacao_2d", "desenho": "animacao_2d", "cartoon": "animacao_2d",
             "animation_2d": "animacao_2d", "desenho_2d": "animacao_2d", "talking_avatar": "avatar", "micro_series": "micro_serie",
             "microserie": "micro_serie", "novelinha": "micro_serie", "series": "micro_serie", "short_drama": "micro_serie"}
    v = alias.get(v, v)
    return v if v in STYLES else "realista"


def norm_camera(v) -> str:
    v = str(v or "").strip().lower().replace("-", "_").replace(" ", "_")
    alias = {"wide": "plano_geral", "establishing": "plano_geral", "medium": "plano_medio", "closeup": "close", "close_up": "close",
             "extreme_close_up": "primeirissimo", "low_angle": "contra_plongee", "high_angle": "plongee", "tracking": "travelling",
             "pan": "panoramica", "aerial": "drone", "over_the_shoulder": "ombro", "pov": "subjetiva", "dutch": "holandes",
             "insert": "detalhe", "cowboy": "plano_americano", "full_shot": "plano_conjunto"}
    v = alias.get(v, v)
    return v if v in CAMERA else "plano_medio"


def norm_characters(raw) -> list:
    out = []
    for i, c in enumerate(raw if isinstance(raw, list) else []):
        if not isinstance(c, dict):
            continue
        cid = clean(c.get("id") or c.get("name") or f"p{i + 1}", 40)
        desc = clean(c.get("description") or c.get("look") or "", 400)
        if not desc:
            continue
        seed = c.get("seed")
        seed = int(seed) if isinstance(seed, (int, float)) and 0 <= int(seed) < 2**31 else (abs(hash(cid + desc)) % 2**31)
        voice = clean(c.get("voice") or "", 40)
        out.append({"id": cid, "name": clean(c.get("name") or cid, 40), "description": desc, "seed": seed, "voice": voice})
    return out[:6]


def default_shots(prompt: str, seconds: int, style: str) -> list:
    """Decupagem padrão quando a edge não manda roteiro: cobertura clássica (geral → médio → close → movimento…)."""
    n = max(1, min(MAX_SHOTS, -(-int(seconds) // 5)))
    beats = [p.strip() for p in str(prompt).replace("\n", ". ").split(". ") if p.strip()] or [prompt]
    shots = []
    for i in range(n):
        cam = "close" if style == "avatar" else DEFAULT_COVERAGE[i % len(DEFAULT_COVERAGE)]
        shots.append({"action": clean(beats[min(len(beats) - 1, i * len(beats) // n)], 600), "camera": cam, "seconds": 5})
    left = int(seconds) - 5 * (n - 1)
    shots[-1]["seconds"] = max(2, min(5, left))
    return shots


def norm_shots(raw, prompt: str, seconds: int, style: str) -> list:
    shots = []
    for s in raw if isinstance(raw, list) else []:
        if not isinstance(s, dict):
            continue
        action = clean(s.get("action") or s.get("prompt") or s.get("description") or "", 700)
        if not action:
            continue
        dl = s.get("dialogue") if isinstance(s.get("dialogue"), dict) else None
        dialogue = None
        if dl and clean(dl.get("text"), 400):
            dialogue = {"speaker": clean(dl.get("speaker") or "", 40), "text": clean(dl.get("text"), 400),
                        "voice": clean(dl.get("voice") or "", 40), "language": clean(dl.get("language") or "", 8)}
        try:
            sec = float(s.get("seconds") or 5)
        except (TypeError, ValueError):
            sec = 5.0
        shots.append({
            "action": action, "camera": norm_camera(s.get("camera")), "seconds": max(2.0, min(5.0, sec)),
            "characters": [clean(c, 40) for c in (s.get("characters") or []) if clean(c, 40)][:3],
            "setting": clean(s.get("setting") or "", 300), "dialogue": dialogue,
        })
    if not shots:
        shots = default_shots(prompt, seconds, style)
    return shots[:MAX_SHOTS]


def shot_prompts(shot: dict, chars: list, style: str, setting: str = "") -> tuple:
    """(prompt do quadro-chave, prompt do movimento) com a bíblia dos personagens repetida igualzinha em todo plano."""
    frame, motion = CAMERA.get(shot.get("camera") or "plano_medio", CAMERA["plano_medio"])
    look = STYLES[style]["look"]
    by_id = {c["id"].lower(): c for c in chars}
    by_name = {c["name"].lower(): c for c in chars}
    present = [by_id.get(x.lower()) or by_name.get(x.lower()) for x in shot.get("characters") or []]
    present = [c for c in present if c] or ([chars[0]] if chars and style in ("avatar",) else [])
    wide = shot.get("camera") in WIDE_CAMERAS
    # Plano aberto: o personagem vira figura pequena (senão o FLUX fecha no rosto e o "drone" vira plano médio).
    who = "; ".join((f"{c['name']} seen as a small distant figure ({c['description'][:140]})" if wide else f"{c['name']}: {c['description']}")
                    for c in present)
    place = shot.get("setting") or setting
    base = f"{frame}. {shot['action']}." + (f" Characters — {who}." if who else "") + (f" Setting: {place}." if place else "")
    if wide:
        base = f"{frame}, the environment dominates the frame. " + base
    key = f"{base} {look}. Masterful composition, rule of thirds, cinematic lighting, highly detailed, 8k."
    vid = f"{motion}. {shot['action']}." + (f" {who}." if who else "") + f" {look}. Smooth natural motion, consistent identity, no cuts."
    return key[:1800], vid[:1500], (present[0]["seed"] if present else None)


def budget_shots(shots: list, budget_gpu_s: float, boot_s: float, per_shot_s: float) -> int:
    """Quantos planos cabem no orçamento de GPU (estimativa; o laço real confere de novo antes de cada plano)."""
    if per_shot_s <= 0:
        return len(shots)
    return max(0, min(len(shots), int((budget_gpu_s - boot_s) // per_shot_s)))


def preset_voice(name: str, language: str, gender_hint: str = "") -> str:
    name = (name or "").lower()
    known = {"pt-br-feminina", "pt-br-masculina", "en-female", "en-male", "es-femenina", "es-masculina", "game-pt-br-menina",
             "game-pt-br-menino", "game-pt-br-idosa", "game-pt-br-idoso", "game-en-narrator", "game-en-girl", "game-en-boy"}
    if name in known:
        return f"{PRESET_BASE}/{name}.mp3"
    lang = (language or "pt").lower()
    fem = any(w in (name + " " + gender_hint).lower() for w in ("fem", "mulher", "woman", "female", "girl", "menina", "she", "ela"))
    if lang.startswith("en"):
        return f"{PRESET_BASE}/{'en-female' if fem else 'en-male'}.mp3"
    if lang.startswith("es"):
        return f"{PRESET_BASE}/{'es-femenina' if fem else 'es-masculina'}.mp3"
    return f"{PRESET_BASE}/{'pt-br-feminina' if fem else 'pt-br-masculina'}.mp3"


def cost_usd(parts: dict) -> float:
    """parts = {"H100": s, "L4": s, "CPU": s, …} → US$."""
    return round(sum(RATES.get(k, RATES["H100"]) * float(v or 0) for k, v in parts.items()), 6)


def gpu_key(name: str) -> str:
    n = (name or "").upper()
    for k in ("H100", "A100", "L40S", "A10G", "L4"):
        if k in n:
            return k
    return "H100"


# ─────────────────────────── pesos ───────────────────────────

@app.function(image=gpu_image, volumes={"/cache/hf": hf_vol}, timeout=7200, cpu=4, memory=16384)
def download():
    import urllib.request

    from huggingface_hub import snapshot_download

    for repo, allow in ((WAN_REPO, WAN_ALLOW), (FLUX_REPO, FLUX_ALLOW)):
        print("ok", snapshot_download(repo, allow_patterns=allow))
    os.makedirs(W, exist_ok=True)
    for k, (url, _) in ESRGAN.items():
        p = f"{W}/{k}.pth"
        if not os.path.exists(p):
            urllib.request.urlretrieve(url, p)
        print("ok", p, os.path.getsize(p))
    hf_vol.commit()


# ─────────────────────────── GPU do estúdio ───────────────────────────

def _srvgg(num_conv: int):
    import torch.nn as nn
    import torch.nn.functional as F

    class SRVGGNetCompact(nn.Module):  # arquitetura do Real-ESRGAN (BSD-3), reescrita aqui sem o basicsr
        def __init__(self):
            super().__init__()
            self.body = nn.ModuleList([nn.Conv2d(3, 64, 3, 1, 1), nn.PReLU(num_parameters=64)])
            for _ in range(num_conv):
                self.body.append(nn.Conv2d(64, 64, 3, 1, 1))
                self.body.append(nn.PReLU(num_parameters=64))
            self.body.append(nn.Conv2d(64, 3 * 16, 3, 1, 1))
            self.up = nn.PixelShuffle(4)

        def forward(self, x):
            out = x
            for layer in self.body:
                out = layer(out)
            return self.up(out) + F.interpolate(x, scale_factor=4, mode="nearest")

    return SRVGGNetCompact()


@app.cls(image=gpu_image, gpu="H100", cpu=8, memory=65536, volumes={"/cache/hf": hf_vol}, scaledown_window=STUDIO_SCALEDOWN_S,
         max_containers=2, timeout=3600)
class Studio:
    @modal.enter()
    def load(self):
        import torch
        from diffusers import AutoencoderKLWan, FluxPipeline, UniPCMultistepScheduler, WanImageToVideoPipeline
        from huggingface_hub import snapshot_download

        t0 = _time.time()
        wp = snapshot_download(WAN_REPO, allow_patterns=WAN_ALLOW, local_files_only=True)
        vae = AutoencoderKLWan.from_pretrained(wp, subfolder="vae", torch_dtype=torch.float32)
        self.wan = WanImageToVideoPipeline.from_pretrained(wp, vae=vae, torch_dtype=torch.bfloat16)
        self.wan.scheduler = UniPCMultistepScheduler.from_config(self.wan.scheduler.config, flow_shift=5.0)
        self.wan.to("cuda")
        try:  # decodificação do VAE em blocos: 121 quadros 1280×704 em fp32 não cabem inteiros junto com o FLUX
            self.wan.vae.enable_tiling()
        except Exception:  # noqa: BLE001
            pass
        fp = snapshot_download(FLUX_REPO, allow_patterns=FLUX_ALLOW, local_files_only=True)
        self.flux = FluxPipeline.from_pretrained(fp, torch_dtype=torch.bfloat16).to("cuda")
        self.sr = {}
        for k, (_, nc) in ESRGAN.items():
            m = _srvgg(nc)
            sd = torch.load(f"{W}/{k}.pth", map_location="cpu")
            m.load_state_dict(sd.get("params", sd.get("params_ema", sd)), strict=True)
            self.sr[k] = m.eval().half().to("cuda")
        self.load_s = round(_time.time() - t0, 1)
        self.used = False
        print(f"studio loaded in {self.load_s}s")

    def _keyframe(self, prompt: str, w: int, h: int, seed: int):
        import torch

        # FLUX em 16:9/9:16 perto do tamanho do Wan e recorte exato para o Wan (múltiplos de 32).
        fw, fh = (1280, 720) if w > h else (720, 1280)
        img = self.flux(prompt, width=fw, height=fh, num_inference_steps=4, guidance_scale=0.0, max_sequence_length=512,
                        generator=torch.Generator("cuda").manual_seed(seed)).images[0]
        sc = max(w / img.width, h / img.height)
        nw, nh = max(w, round(img.width * sc)), max(h, round(img.height * sc))
        img = img.resize((nw, nh))
        l, t = (nw - w) // 2, (nh - h) // 2
        return img.crop((l, t, l + w, t + h))

    def _upscale_encode(self, frames, kind: str, aspect: str, path: str):
        """Quadros do Wan (np float 0–1) → Real-ESRGAN ×4 → reduz com antialias para 1080p → H.264."""
        import subprocess

        import numpy as np
        import torch
        import torch.nn.functional as F

        ow, oh = out_size(aspect)
        enc = subprocess.Popen(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{ow}x{oh}",
             "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p",
             "-movflags", "+faststart", path],
            stdin=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        model = self.sr[kind]
        arr = np.asarray(frames, dtype=np.float32)
        with torch.no_grad():
            for i in range(0, len(arr), 4):
                x = torch.from_numpy(arr[i:i + 4]).permute(0, 3, 1, 2).to("cuda", dtype=torch.float16)
                y = model(x.clamp(0, 1)).float().clamp(0, 1)
                _, _, H, Wd = y.shape
                s = max(ow / Wd, oh / H)
                nw, nh = max(ow, round(Wd * s)), max(oh, round(H * s))
                y = F.interpolate(y, size=(nh, nw), mode="bilinear", antialias=True, align_corners=False)
                t, l = (nh - oh) // 2, (nw - ow) // 2
                y = y[:, :, t:t + oh, l:l + ow]
                enc.stdin.write((y.permute(0, 2, 3, 1) * 255).round().byte().cpu().numpy().tobytes())
        enc.stdin.close()
        if enc.wait(timeout=600) != 0:
            raise RuntimeError("ffmpeg: " + enc.stderr.read().decode(errors="ignore")[-300:])

    @modal.method()
    def render(self, jobs: list, cfg: dict) -> dict:
        """Gera planos em ordem até o orçamento de GPU (segundos de contêiner, contando a subida e a descida)."""
        import io
        import tempfile

        import torch

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        cid = cfg.get("cid")
        budget = float(cfg.get("budget_gpu_s") or 600)
        steps = max(12, min(50, int(cfg.get("steps") or 30)))
        w, h = wan_size(cfg.get("aspect") or "16:9")
        kind = cfg.get("upscaler") or "general"
        out, times, posters = [], [], []
        with tempfile.TemporaryDirectory() as d:
            for j in jobs:
                spent = base + (_time.time() - t_call) + STUDIO_SCALEDOWN_S
                nxt = (sum(times) / len(times)) if times else float(cfg.get("est_shot_s") or 110)
                if spent + nxt > budget:
                    break
                t0 = _time.time()
                if cid:
                    try:
                        stages[cid] = f"shot {j['i'] + 1}/{cfg.get('total', len(jobs))}"
                    except Exception:  # noqa: BLE001
                        pass
                seed = int(j.get("seed") or 0)
                key = self._keyframe(j["key"], w, h, seed)
                buf = io.BytesIO()
                key.convert("RGB").save(buf, "JPEG", quality=92)
                if j.get("still_only"):
                    out.append({"i": j["i"], "key": buf.getvalue(), "mp4": None})
                    times.append(_time.time() - t0)
                    continue
                frames = self.wan(
                    image=key, prompt=j["motion"], negative_prompt=NEGATIVE, height=h, width=w, num_frames=frames_for(j["seconds"]),
                    guidance_scale=5.0, num_inference_steps=steps, generator=torch.Generator("cuda").manual_seed(seed + 17),
                ).frames[0]
                torch.cuda.empty_cache()
                p = f"{d}/s{j['i']}.mp4"
                self._upscale_encode(frames, kind, cfg.get("aspect") or "16:9", p)
                out.append({"i": j["i"], "key": buf.getvalue(), "mp4": open(p, "rb").read()})
                times.append(_time.time() - t0)
        gpu_s = base + (_time.time() - t_call) + STUDIO_SCALEDOWN_S
        return {"shots": out, "gpu_s": round(gpu_s, 1), "gpu": "H100", "shot_s": [round(t, 1) for t in times], "cold": base > 0,
                "load_s": self.load_s, "steps": steps}


# ─────────────────────────── orquestração (CPU) ───────────────────────────

def _ffmpeg(args: list, timeout: int = 1800):
    import subprocess

    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin", "-y", *args], capture_output=True, timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError("ffmpeg: " + r.stderr.decode(errors="ignore")[-400:])


def _duration(path: str) -> float:
    import subprocess

    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path],
                       capture_output=True, text=True, timeout=60)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


def _reframe(jpg: bytes, camera) -> bytes:
    """Mesmo quadro-chave, enquadramento mais fechado no close (recorte central-alto 72%)."""
    import io

    from PIL import Image

    if camera not in ("close", "primeirissimo"):
        return jpg
    im = Image.open(io.BytesIO(jpg)).convert("RGB")
    w, h = im.size
    k = 0.72 if camera == "close" else 0.55
    cw, ch = int(w * k), int(h * k)
    l, t = (w - cw) // 2, int((h - ch) * 0.25)
    buf = io.BytesIO()
    im.crop((l, t, l + cw, t + ch)).resize((w, h), Image.LANCZOS).save(buf, "JPEG", quality=93)
    return buf.getvalue()


def _stage(cid, v: str):
    try:
        stages[cid] = v
    except Exception:  # noqa: BLE001
        pass


@app.function(image=cpu_image, cpu=2.0, memory=4096, timeout=3 * 3600, max_containers=4)
def make_cinema(spec: dict) -> dict:
    import os
    import tempfile

    cid = modal.current_function_call_id()
    t0 = _time.time()
    style = norm_style(spec.get("style"))
    aspect = "9:16" if (spec.get("aspect") == "9:16" or (style == "micro_serie" and spec.get("aspect") != "16:9")) else "16:9"
    seconds = max(3, min(MAX_SECONDS, int(spec.get("seconds") or 15)))
    prompt = clean(spec.get("prompt") or "", 2000)
    chars = norm_characters(spec.get("characters"))
    shots = norm_shots(spec.get("shots"), prompt, seconds, style)
    # Ajusta a soma dos planos à duração pedida (corta o excesso; falta vira planos padrão).
    total, kept = 0.0, []
    for s in shots:
        if total >= seconds:
            break
        s["seconds"] = max(2.0, min(s["seconds"], seconds - total)) if seconds - total >= 2 else s["seconds"]
        kept.append(s)
        total += s["seconds"]
    shots = kept or default_shots(prompt, seconds, style)
    language = clean(spec.get("language") or "pt", 8).lower() or "pt"
    budget_usd = max(0.05, float(spec.get("budget_usd") or 0.5))
    seed = int(spec.get("seed") or int(t0)) % 2**31
    setting = clean(spec.get("setting") or "", 300)
    parts = {"H100": 0.0, "L4": 0.0, "L40S": 0.0, "A10G": 0.0, "CPU": 0.0}
    info = {"style": style, "aspect": aspect, "shots_planned": len(shots), "characters": chars}

    # 1) Áudio em paralelo com a GPU de vídeo: trilha (vertal-music) e falas (vertal-voice).
    _stage(cid, "audio")
    music_call = None
    music = spec.get("music") if isinstance(spec.get("music"), dict) else ({} if spec.get("music") is not False else None)
    if music is not None:
        mprompt = clean(music.get("prompt") or "", 400) or {
            "realista": "cinematic orchestral film score, emotional strings, piano, deep drums, epic build",
            "animacao_3d": "whimsical orchestral animated movie score, playful woodwinds, warm strings, magical bells",
            "animacao_2d": "classic animated film score, lush orchestra, adventurous melody",
            "avatar": "soft ambient underscore, warm pads, light piano",
            "micro_serie": "dramatic suspense underscore, tense strings, pulsing synth, emotional piano",
        }[style]
        try:
            cls = modal.Cls.from_name("vertal-music", "AceStudio" if music.get("quality") == "studio" else "AceStep")
            music_call = cls().generate.spawn({"prompt": mprompt + ", instrumental, no vocals", "instrumental": True,
                                               "seconds": min(180, max(10, int(seconds) + 2)), "seed": seed, "master": True})
        except Exception as e:  # noqa: BLE001
            print("music spawn failed", e)
    voice_calls = {}
    narr = clean(spec.get("narration") or "", 1500)
    try:
        vcls = modal.Cls.from_name("vertal-voice", "Voice")
        for i, s in enumerate(shots):
            dl = s.get("dialogue")
            if dl:
                ch = next((c for c in chars if c["id"].lower() == dl["speaker"].lower() or c["name"].lower() == dl["speaker"].lower()), None)
                ref = preset_voice(dl.get("voice") or (ch or {}).get("voice", ""), dl.get("language") or language, (ch or {}).get("description", ""))
                voice_calls[i] = vcls().speak.spawn({"text": dl["text"], "language": dl.get("language") or language, "reference_url": ref})
        if narr and not voice_calls:
            voice_calls["narr"] = vcls().speak.spawn({"text": narr, "language": language,
                                                      "reference_url": preset_voice(spec.get("narrator_voice") or "", language)})
    except Exception as e:  # noqa: BLE001
        print("voice spawn failed", e)

    # 2) Vídeo: quadros-chave + movimento + nitidez, dividido em até 2 GPUs (mesmo custo, metade do tempo).
    est_audio = 0.02 + 0.01 * len(voice_calls) + (0.04 if music_call else 0)
    gpu_budget_s = max(60.0, (budget_usd - est_audio - 0.01) / RATES["H100"])
    jobs = []
    for i, s in enumerate(shots):
        key, mot, cseed = shot_prompts(s, chars, style, setting)
        talking = style == "avatar" and s.get("dialogue")
        jobs.append({"i": i, "key": key, "motion": mot, "seconds": s["seconds"], "seed": cseed if cseed is not None else seed + i * 7919,
                     "still_only": bool(talking)})
    n_gpu = 2 if len(jobs) >= 6 else 1
    chunks = [jobs[k::n_gpu] for k in range(n_gpu)]
    cfg = {"aspect": aspect, "upscaler": STYLES[style]["upscaler"], "steps": int(spec.get("steps") or 30), "total": len(jobs),
           "est_shot_s": float(spec.get("est_shot_s") or 110), "cid": cid}
    _stage(cid, "shots")
    calls = [Studio().render.spawn(c, {**cfg, "budget_gpu_s": gpu_budget_s / n_gpu}) for c in chunks if c]
    results, gpu_shot_s = {}, []
    for c in calls:
        r = c.get(timeout=3 * 3600)
        parts["H100"] += float(r["gpu_s"])
        gpu_shot_s += r["shot_s"]
        info["steps"] = r.get("steps")
        for s in r["shots"]:
            results[s["i"]] = s
    if not results:
        raise RuntimeError("cost_guard_no_shot")

    if style == "avatar":
        # Avatar: o MESMO rosto em todas as falas do personagem (o 1º quadro-chave dele; close = recorte mais fechado).
        first = {}
        for i, s in enumerate(shots):
            if i not in results or results[i]["mp4"] is not None:
                continue
            who = (s.get("characters") or [chars[0]["id"] if chars else ""])[0].lower()
            if who in first:
                results[i]["key"] = _reframe(first[who], s.get("camera"))
            else:
                first[who] = results[i]["key"]
    with tempfile.TemporaryDirectory() as d:
        ow, oh = out_size(aspect)
        # 3) Falas prontas (e lip-sync no estilo avatar).
        speech = {}
        for k, c in voice_calls.items():
            try:
                r = c.get(timeout=900)
                parts[gpu_key(r.get("gpu"))] = parts.get(gpu_key(r.get("gpu")), 0) + float(r.get("gpu_seconds") or 0)
                p = f"{d}/v_{k}.mp3"
                open(p, "wb").write(r["mp3"])
                speech[k] = p
            except Exception as e:  # noqa: BLE001
                print("voice failed", k, e)
        clips = []
        for i, s in enumerate(shots):
            if i not in results:
                break  # orçamento acabou: o vídeo termina no último plano pronto (nunca passa da trava)
            r = results[i]
            p = f"{d}/c{i}.mp4"
            if r["mp4"] is None:  # avatar: rosto falando com a boca sincronizada (MuseTalk) a partir do quadro-chave
                if i in speech:
                    _stage(cid, f"lips {i + 1}")
                    av = modal.Cls.from_name("vertal-avatar", "Avatar")
                    try:
                        a = av().render.remote(r["key"], open(speech[i], "rb").read(), True)
                        parts[gpu_key(a.get("gpu"))] = parts.get(gpu_key(a.get("gpu")), 0) + float(a.get("gpu_s") or 0)
                        raw = f"{d}/a{i}.mp4"
                        open(raw, "wb").write(a["mp4"])
                        _ffmpeg(["-i", raw, "-vf", f"scale={ow}:{oh}:force_original_aspect_ratio=increase:flags=lanczos,crop={ow}:{oh},fps={FPS}",
                                 "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", p])
                        speech.pop(i, None)  # a fala já está dentro do plano
                        sp_in = raw
                        clips.append((p, _duration(p), sp_in))
                        continue
                    except Exception as e:  # noqa: BLE001
                        print("lipsync failed", i, e)
                kf = f"{d}/k{i}.jpg"
                open(kf, "wb").write(r["key"])
                _ffmpeg(["-loop", "1", "-i", kf, "-t", str(s["seconds"]), "-vf",
                         f"scale={ow * 2}:{oh * 2}:force_original_aspect_ratio=increase,crop={ow * 2}:{oh * 2},"
                         f"zoompan=z='1.0+0.0008*on':d={int(s['seconds'] * FPS)}:s={ow}x{oh}:fps={FPS}",
                         "-c:v", "libx264", "-preset", "veryfast", "-crf", "17", "-pix_fmt", "yuv420p", p])
                clips.append((p, float(s["seconds"]), None))
            else:
                open(p, "wb").write(r["mp4"])
                clips.append((p, _duration(p), None))
        # 4) Montagem: concat + cor + fades; falas no início de cada plano; trilha com sidechain; -14 LUFS.
        _stage(cid, "edit")
        lst = f"{d}/list.txt"
        with open(lst, "w") as f:
            for p, _, _ in clips:
                f.write(f"file '{p}'\n")
        dur = sum(c[1] for c in clips)
        vcat = f"{d}/vcat.mp4"
        grade = STYLES[style]["grade"]
        _ffmpeg(["-f", "concat", "-safe", "0", "-i", lst, "-vf",
                 f"{grade},fade=t=in:st=0:d=0.6,fade=t=out:st={max(0.0, dur - 0.8):.2f}:d=0.8,format=yuv420p",
                 "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-r", str(FPS), "-movflags", "+faststart", vcat])
        # trilha de voz: cada fala na posição do seu plano (avatar: o áudio do lip-sync).
        voice_inputs, delays, t = [], [], 0.0
        for i, (p, dd, sp) in enumerate(clips):
            src = sp or speech.get(i)
            if src:
                voice_inputs.append(src)
                delays.append(int(t * 1000) + (0 if sp else 250))
            t += dd
        if "narr" in speech:
            voice_inputs.append(speech["narr"])
            delays.append(600)
        music_path = None
        if music_call is not None:
            try:
                r = music_call.get(timeout=900)
                g = gpu_key(r.get("gpu") or "L4")
                parts[g] = parts.get(g, 0) + float(r.get("gpu_s") or (r.get("gen_ms", 0) / 1000 + r.get("load_s", 0)))
                music_path = f"{d}/m.mp3"
                open(music_path, "wb").write(r["mp3"])
            except Exception as e:  # noqa: BLE001
                print("music failed", e)
        out = f"{d}/out.mp4"
        args = ["-i", vcat]
        fc = []
        idx = 1
        vlabels = []
        for k, (src, dl) in enumerate(zip(voice_inputs, delays)):
            args += ["-i", src]
            fc.append(f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={dl}|{dl},volume=1.4[v{k}]")
            vlabels.append(f"[v{k}]")
            idx += 1
        if vlabels:
            fc.append(f"{''.join(vlabels)}amix=inputs={len(vlabels)}:normalize=0:duration=longest[vox]")
        if music_path:
            args += ["-i", music_path]
            fc.append(f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:{dur:.2f},"
                      f"afade=t=in:d=1.0,afade=t=out:st={max(0.0, dur - 2.0):.2f}:d=2.0,volume=0.55[mus]")
            idx += 1
        if vlabels and music_path:
            fc.append("[vox]asplit=2[vox1][vox2]")
            fc.append("[mus][vox1]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[duck]")
            fc.append("[duck][vox2]amix=inputs=2:normalize=0:duration=first[pre]")
        elif vlabels:
            fc.append("[vox]anull[pre]")
        elif music_path:
            fc.append("[mus]anull[pre]")
        if fc:
            fc.append(f"[pre]apad,atrim=0:{dur:.2f},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]")
            args += ["-filter_complex", ";".join(fc), "-map", "0:v:0", "-map", "[aout]", "-c:a", "aac", "-b:a", "256k", "-ar", "48000"]
        else:
            args += ["-map", "0:v:0"]
        args += ["-c:v", "copy", "-t", f"{dur:.2f}", "-movflags", "+faststart", out]
        _ffmpeg(args)
        poster = results[min(results)]["key"]
        data = open(out, "rb").read()
    parts["CPU"] = (_time.time() - t0) * 2  # 2 núcleos deste orquestrador
    info.update(
        mp4=data, poster=poster, seconds=round(dur, 2), shots=len(clips), gpu_shot_s=gpu_shot_s,
        gpu_parts={k: round(v, 1) for k, v in parts.items() if v}, cost_usd=cost_usd(parts), total_s=round(_time.time() - t0, 1),
        budget_usd=budget_usd, size=f"{ow}x{oh}", fps=FPS,
    )
    _stage(cid, "done")
    return info


# ─────────────────────────── API ───────────────────────────

@app.function(image=web_image, secrets=[modal.Secret.from_name("vertal-gpu-auth")], scaledown_window=60, max_containers=1)
@modal.concurrent(max_inputs=20)
@modal.asgi_app()
def web():
    import secrets as _s

    from fastapi import FastAPI, HTTPException, Request, Response

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    token = os.environ["VERTAL_VIDEO_TOKEN"]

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
            return "failed", str(e)[:200]

    @api.get("/health")
    def health(req: Request):
        auth(req)
        return {"ok": True, "styles": list(STYLES), "cameras": list(CAMERA)}

    @api.post("/cinema")
    def cinema(req: Request, body: dict):
        auth(req)
        seconds = int(body.get("seconds") or 0)
        if seconds < 3 or seconds > MAX_SECONDS:
            raise HTTPException(status_code=400, detail="invalid_seconds")
        if not clean(body.get("prompt"), 10) and not body.get("shots"):
            raise HTTPException(status_code=400, detail="empty_prompt")
        keys = ("seconds", "style", "aspect", "prompt", "shots", "characters", "music", "narration", "narrator_voice", "budget_usd",
                "seed", "title", "language", "setting", "steps", "est_shot_s")
        fc = make_cinema.spawn({k: body.get(k) for k in keys})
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
            out["error"] = "cost_guard" if "cost_guard" in res else "engine_error"
        elif isinstance(res, dict):
            out.update({k: res.get(k) for k in ("seconds", "shots", "shots_planned", "gpu_parts", "cost_usd", "total_s", "style",
                                                  "aspect", "size", "fps", "characters", "gpu_shot_s", "steps")})
            out["bytes"] = len(res["mp4"])
        return out

    @api.get("/result")
    def result(req: Request, id: str, part: str = "video"):
        auth(req)
        st, res = poll(lookup(id))
        if st != "completed" or not isinstance(res, dict):
            raise HTTPException(status_code=409, detail=st)
        if part == "poster":
            return Response(content=res["poster"], media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})
        return Response(content=res["mp4"], media_type="video/mp4", headers={"Cache-Control": "private, max-age=3600"})

    return api
