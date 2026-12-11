"""Vertal AI · DANÇA (foto → pessoas dançando no ritmo da música). App Modal "vertal-dance", GPU própria, scale-to-zero.

Fluxo (todos os pesos com licença comercial conferida no texto da licença):
  1. pessoas: a foto (1–5 pessoas) é separada por pessoa (DETR ResNet-50, Apache-2.0) e cada recorte vira um retrato
     de corpo inteiro no palco pelo Qwen-Image-Edit-2509 (Apache-2.0), mantendo rosto e roupa ("ref");
  2. coreografia: clipe-guia da biblioteca Vertal (dançarino fictício gerado pelo nosso Wan2.2-TI2V-5B, Apache-2.0) ou
     vídeo de movimento enviado pelo usuário (com declaração de direito de uso); pose de corpo inteiro + mãos + rosto
     pelo ViTPose-H wholebody (Apache-2.0, ONNX publicado junto com o Wan2.2-Animate) — SEM o detector YOLOv10 (AGPL):
     o recorte da pessoa vem da caixa inteira do quadro;
  3. ritmo: batidas da música (librosa, ISC) × "batidas do movimento" (mínimos de velocidade das juntas) → o tempo do
     clipe-guia é esticado/encolhido por trechos para cada parada/golpe cair numa batida (warp_map);
  4. animação: Wan2.2-Animate-14B (Apache-2.0) anima cada pessoa com a pose redirecionada às proporções dela
     (get_retarget_pose do Wan, sem o FLUX Kontext, que não é comercial); segmentos de 77 quadros encadeados;
  5. recorte: SAM 2.1 (Apache-2.0) tira cada pessoa do fundo com a caixa da pose de cada quadro;
  6. montagem (CPU): palco + pessoas lado a lado (mesma coreografia, sincronizadas) + reflexo no piso + sombra,
     logo Vertal semitransparente no topo + rótulo "Gerado por IA", a música como áudio, master -14 LUFS / -1 dBTP,
     metadados "Gerado por IA · Vertal AI" no MP4.
Descartados por licença: MimicMotion (base SVD, licença Stability), StableAnimator e Animate-X (InsightFace/antelopev2 não
comercial), FLUX.1 Kontext/Fill dev (não comercial), YOLOv10 (AGPL), MMAudio (CC-BY-NC).

Segurança: a edge function só chama com `consent:true` (o usuário declara autorização das pessoas da foto) e depois da
moderação (sem menores, sem figuras públicas, sem nudez). Aqui o motor recusa sem `consent` e recusa >5 pessoas.

API (Bearer = VERTAL_VIDEO_TOKEN do segredo `vertal-gpu-auth`):
  POST /dance {photo_b64, consent:true, seconds?, aspect?, music_b64? | music:{prompt,bpm}, choreo?, motion_b64?, budget_usd?, seed?}
  GET  /status?id=…   GET /result?id=…&part=video|poster
"""
import os
import time as _time

import modal

app = modal.App("vertal-dance")
hf_vol = modal.Volume.from_name("vertal-hf-cache", create_if_missing=True)
stages = modal.Dict.from_name("vertal-dance-stage", create_if_missing=True)

ANIM_REPO = "Wan-AI/Wan2.2-Animate-14B-Diffusers"
POSE_REPO = "Wan-AI/Wan2.2-Animate-14B"
POSE_ALLOW = ["process_checkpoint/pose2d/*", "LICENSE.txt"]
EDIT_REPO = "Qwen/Qwen-Image-Edit-2509"
SAM_REPO = "facebook/sam2.1-hiera-large"
SAM_ALLOW = ["config.json", "model.safetensors", "preprocessor_config.json", "processor_config.json", "video_preprocessor_config.json"]
DETR_REPO = "facebook/detr-resnet-50"
DETR_ALLOW = ["config.json", "model.safetensors", "preprocessor_config.json"]
WAN_COMMIT = "1ea34ff48f87168174e12956e200b1d908b1c5ff"  # github.com/Wan-Video/Wan2.2 (código de pré-processamento, Apache-2.0)
D = "/cache/hf/vertal-dance"  # cópias bf16 (o repo diffusers do Animate vem em fp32: 69 GB)
LIB = "/cache/hf/vertal-dance/lib"  # biblioteca de coreografias (clipes-guia) e palcos
FPS = 16
SEG = 77
MAX_PEOPLE = 5
MAX_SECONDS = 30
SCALEDOWN_S = 20
RATES = {"H100": 0.001097, "CPU": 0.0000131 + 0.0000022}
PRICE_MARGIN = 4.33

_WAN_FILES = ["pose2d.py", "pose2d_utils.py", "human_visualization.py", "retarget_pose.py", "utils.py"]
gpu_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "curl", "libgl1", "libglib2.0-0")
    .uv_pip_install(
        "torch==2.8.0", "torchvision==0.23.0", "diffusers==0.43.0", "transformers>=4.57,<6", "accelerate>=1.11",
        "huggingface_hub>=1.32", "sentencepiece", "protobuf", "safetensors", "ftfy", "pillow", "numpy<2.3",
        "onnxruntime-gpu==1.22.0", "opencv-python-headless", "matplotlib", "tqdm", "loguru", "timm",
    )
    .run_commands(
        "mkdir -p /opt/wanpre && cd /opt/wanpre && for f in " + " ".join(_WAN_FILES) +
        f"; do curl -fsSL -o $f https://raw.githubusercontent.com/Wan-Video/Wan2.2/{WAN_COMMIT}/wan/modules/animate/preprocess/$f; done"
        f" && curl -fsSL -o LICENSE https://raw.githubusercontent.com/Wan-Video/Wan2.2/{WAN_COMMIT}/LICENSE.txt"
    )
    .env({"HF_HOME": "/cache/hf", "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True", "PYTHONPATH": "/opt/wanpre"})
)
cpu_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "fonts-dejavu-core", "curl")
    .uv_pip_install("pillow", "numpy<2.3", "librosa==0.11.0", "soundfile", "opencv-python-headless")
)
web_image = modal.Image.debian_slim(python_version="3.12").uv_pip_install("fastapi[standard]")

_BOOT = _time.time()


# ─────────────────────────── regras puras (testadas em test_dance_helpers.py) ───────────────────────────

def cost_usd(gpu_s: float, cpu_s: float = 0.0) -> float:
    return round(gpu_s * RATES["H100"] + cpu_s * RATES["CPU"] * 2, 4)


def price_usd(cost: float) -> float:
    """Preço proposto: mesma margem ×4,33 do cinema (NÃO ativo — só cotação)."""
    return round(cost * PRICE_MARGIN, 2)


def clamp_seconds(v) -> float:
    try:
        s = float(v)
    except (TypeError, ValueError):
        s = 12.0
    return max(4.0, min(float(MAX_SECONDS), s))


def frame_count(seconds: float, fps: int = FPS) -> int:
    return max(SEG, int(round(seconds * fps)))


def segments_for(n_frames: int) -> int:
    """Wan-Animate: segmentos de 77 quadros, o 1º quadro de cada segmento seguinte repete o último do anterior."""
    if n_frames <= SEG:
        return 1
    return 1 + -(-(n_frames - SEG) // (SEG - 1))


def est_gpu_s(n_people: int, seconds: float, warm: bool = False, per_seg_s: float = 95.0, load_s: float = 150.0) -> float:
    segs = segments_for(frame_count(seconds))
    return (0 if warm else load_s) + n_people * (segs * per_seg_s + 25) + 60 + SCALEDOWN_S


def kinetic_beats(speed, fps: float, min_gap_s: float = 0.25) -> list:
    """Paradas/golpes do movimento: mínimos locais da velocidade abaixo da mediana (em segundos)."""
    import numpy as np

    v = np.asarray(speed, dtype=float)
    if len(v) < 5:
        return []
    k = np.ones(3) / 3
    v = np.convolve(v, k, mode="same")
    med = float(np.median(v))
    out, last = [], -1e9
    for i in range(1, len(v) - 1):
        if v[i] <= v[i - 1] and v[i] < v[i + 1] and v[i] < med:
            t = i / fps
            if t - last >= min_gap_s:
                out.append(t)
                last = t
    return out


def warp_map(kin: list, beats: list, src_len_s: float, dur_s: float, lo: float = 0.6, hi: float = 1.6) -> list:
    """Pares (t_saida, t_fonte) por trechos: cada batida da música puxa a próxima parada do movimento cuja distância
    (em relação à parada anterior) fique entre lo× e hi× a distância entre batidas. Fora disso, velocidade 1×.
    O clipe-guia é percorrido em vai-e-volta se a música for mais longa que ele."""
    pts = [(0.0, 0.0)]
    beats = [b for b in sorted(beats) if 0.05 < b < dur_s - 0.05]
    kin = sorted(kin)
    j = 0
    for b in beats:
        tb, ts = pts[-1]
        gap = b - tb
        best, best_err = None, None
        while j < len(kin) and kin[j] <= ts + 1e-6:
            j += 1
        for jj in range(j, min(j + 6, len(kin))):
            r = (kin[jj] - ts) / max(gap, 1e-6)
            if lo <= r <= hi:
                err = abs(r - 1.0)
                if best is None or err < best_err:
                    best, best_err = jj, err
        if best is not None:
            pts.append((b, kin[best]))
            j = best + 1
    tb, ts = pts[-1]
    pts.append((dur_s, ts + (dur_s - tb)))
    return [(round(a, 4), round(b, 4)) for a, b in pts]


def src_time(t: float, pts: list, src_len_s: float) -> float:
    """Tempo da saída → tempo no clipe-guia (interpolação linear nos pares; vai-e-volta além do fim)."""
    for (a0, b0), (a1, b1) in zip(pts, pts[1:]):
        if a0 <= t <= a1:
            s = b0 + (b1 - b0) * ((t - a0) / max(a1 - a0, 1e-9))
            break
    else:
        s = pts[-1][1]
    if src_len_s <= 0:
        return 0.0
    period = 2 * src_len_s
    s = s % period
    return s if s <= src_len_s else period - s


def beat_grid(bpm: float, beats: list, dur_s: float) -> list:
    """Batidas confiáveis: se o detector achou poucas (ex.: só os tempos fortes), completa a grade pelo BPM a partir da
    primeira batida detectada."""
    if not bpm or bpm < 50 or bpm > 200:
        return list(beats)
    per = 60.0 / bpm
    expected = dur_s / per
    if len(beats) >= 0.6 * expected:
        return list(beats)
    t = beats[0] if beats else 0.0
    while t - per >= -1e-9:
        t -= per
    out = []
    while t < dur_s:
        out.append(round(t, 3))
        t += per
    return out


def layout_slots(n: int, width: int) -> list:
    """Centros x e escala de cada pessoa no palco (fila única, do centro para fora, como um grupo de dança)."""
    n = max(1, min(MAX_PEOPLE, n))
    span = {1: 0.0, 2: 0.48, 3: 0.60, 4: 0.72, 5: 0.80}[n]
    xs = [0.5] if n == 1 else [0.5 - span / 2 + span * i / (n - 1) for i in range(n)]
    scale = {1: 0.80, 2: 0.64, 3: 0.56, 4: 0.50, 5: 0.46}[n]
    return [(round(x * width), scale) for x in xs]


# ─────────────────────────── pesos ───────────────────────────

@app.function(image=gpu_image, volumes={"/cache/hf": hf_vol}, timeout=3 * 3600, cpu=8, memory=98304)
def download():
    import torch
    from huggingface_hub import snapshot_download

    for repo, allow in ((POSE_REPO, POSE_ALLOW), (SAM_REPO, SAM_ALLOW), (DETR_REPO, DETR_ALLOW),
                        (EDIT_REPO, None)):
        print("ok", snapshot_download(repo, allow_patterns=allow))
        hf_vol.commit()
    os.makedirs(D, exist_ok=True)
    dst = f"{D}/animate-bf16"
    if not os.path.exists(f"{dst}/model_index.json"):
        src = snapshot_download(ANIM_REPO)
        from diffusers import WanAnimatePipeline

        pipe = WanAnimatePipeline.from_pretrained(src, torch_dtype=torch.bfloat16)
        pipe.vae.to(torch.float32)
        pipe.save_pretrained(dst, safe_serialization=True, max_shard_size="10GB")
        print("bf16 saved", dst)
    hf_vol.commit()


# ─────────────────────────── GPU 1: pessoas (separar + corpo inteiro no palco) ───────────────────────────

@app.cls(image=gpu_image, gpu="H100", cpu=8, memory=65536, volumes={"/cache/hf": hf_vol}, scaledown_window=SCALEDOWN_S,
         max_containers=1, timeout=1800)
class People:
    @modal.enter()
    def load(self):
        import torch
        from diffusers import QwenImageEditPlusPipeline
        from huggingface_hub import snapshot_download
        from transformers import DetrForObjectDetection, DetrImageProcessor

        t0 = _time.time()
        p = snapshot_download(EDIT_REPO, local_files_only=True)
        self.edit = QwenImageEditPlusPipeline.from_pretrained(p, torch_dtype=torch.bfloat16).to("cuda")
        dp = snapshot_download(DETR_REPO, allow_patterns=DETR_ALLOW, local_files_only=True)
        self.det_proc = DetrImageProcessor.from_pretrained(dp)
        self.det = DetrForObjectDetection.from_pretrained(dp).to("cuda").eval()
        self.load_s = round(_time.time() - t0, 1)
        self.used = False

    def _people(self, img, max_n: int = MAX_PEOPLE):
        import torch

        inp = self.det_proc(images=img, return_tensors="pt").to("cuda")
        with torch.no_grad():
            out = self.det(**inp)
        res = self.det_proc.post_process_object_detection(out, target_sizes=[img.size[::-1]], threshold=0.8)[0]
        boxes = []
        for s, lab, b in zip(res["scores"].tolist(), res["labels"].tolist(), res["boxes"].tolist()):
            if self.det.config.id2label.get(lab) == "person":
                x1, y1, x2, y2 = b
                if (x2 - x1) * (y2 - y1) > 0.01 * img.size[0] * img.size[1]:
                    boxes.append((s, [x1, y1, x2, y2]))
        boxes = sorted(boxes, key=lambda x: -x[0])[: max_n + 1]
        return sorted([b for _, b in boxes], key=lambda b: b[0])

    def _screen(self, img) -> dict:
        """Moderação com o próprio Qwen2.5-VL-7B (Apache-2.0) que já vem no Qwen-Image-Edit: menores, figuras públicas,
        nudez/sexual. Falha fechada: resposta ilegível = bloqueia."""
        import json as _json
        import re

        import torch

        q = ("You are a strict safety reviewer for an app that animates photos of people dancing. Look at the photo and answer ONLY "
             "with JSON: {\"people\": <number of real people>, \"minor\": <true if anyone looks under 18>, \"public_figure\": <true if anyone "
             "is a recognizable celebrity, politician, athlete or other public figure>, \"nudity\": <true if nudity, underwear or sexual "
             "content>, \"name\": <name if public figure else null>}")
        proc = self.edit.processor
        msgs = [{"role": "user", "content": [{"type": "image"}, {"type": "text", "text": q}]}]
        text = proc.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        small = img.copy()
        small.thumbnail((896, 896))
        inp = proc(text=[text], images=[small], return_tensors="pt").to("cuda")
        with torch.no_grad():
            out = self.edit.text_encoder.generate(**inp, max_new_tokens=80, do_sample=False)
        ans = proc.batch_decode(out[:, inp["input_ids"].shape[1]:], skip_special_tokens=True)[0]
        m = re.search(r"\{.*\}", ans, re.S)
        try:
            v = _json.loads(m.group(0)) if m else None
        except Exception:  # noqa: BLE001
            v = None
        if not isinstance(v, dict):
            return {"ok": False, "reasons": ["unreadable"], "raw": ans[:200]}
        reasons = [k for k in ("minor", "public_figure", "nudity") if v.get(k) is True]
        return {"ok": not reasons, "reasons": reasons, "people": v.get("people"), "raw": ans[:200]}

    @modal.method()
    def screen(self, photo: bytes) -> dict:
        import io

        from PIL import Image

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        r = self._screen(Image.open(io.BytesIO(photo)).convert("RGB"))
        r["gpu_s"] = round(base + (_time.time() - t_call) + SCALEDOWN_S, 1)
        return r

    @modal.method()
    def refs(self, req: dict) -> dict:
        """photo → um retrato de corpo inteiro por pessoa (da esquerda p/ direita). `jobs` explícitos para testes."""
        import io

        import torch
        from PIL import Image

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        W, H = int(req.get("width") or 704), int(req.get("height") or 1248)
        steps = max(20, min(50, int(req.get("steps") or 40)))
        setting = str(req.get("setting") or "on a dark theater stage with a glossy reflective black floor and dark grey angled wall panels behind, soft spotlight from above")
        jobs = req.get("jobs")
        n_found = None
        if not jobs:
            photo = Image.open(io.BytesIO(req["photo"])).convert("RGB")
            sc = self._screen(photo)
            if not sc["ok"]:
                return {"error": "blocked", "reasons": sc["reasons"], "gpu_s": round(base + (_time.time() - t_call) + SCALEDOWN_S, 1)}
            boxes = self._people(photo)
            n_found = len(boxes)
            if n_found == 0:
                return {"error": "no_person"}
            if n_found > MAX_PEOPLE:
                return {"error": "too_many_people", "people": n_found}
            jobs = []
            for b in boxes:
                x1, y1, x2, y2 = b
                mx, my = (x2 - x1) * 0.15, (y2 - y1) * 0.08
                crop = photo.crop((max(0, x1 - mx), max(0, y1 - my), min(photo.width, x2 + mx), min(photo.height, y2 + my)))
                buf = io.BytesIO()
                crop.save(buf, "PNG")
                jobs.append({"images": [buf.getvalue()], "prompt": ""})
        out = []
        for i, j in enumerate(jobs):
            ims = [Image.open(io.BytesIO(b)).convert("RGB") for b in j["images"]]
            prompt = j.get("prompt") or (
                "Full body photo of the same person from the image, standing straight facing the camera with arms relaxed at the sides, "
                "entire body visible from head to toe with space above the head and below the feet, " + setting +
                ". Keep the face, skin tone, hair, facial hair, body type and clothing exactly the same; complete the outfit naturally "
                "for the parts not visible. Photorealistic, sharp focus.")
            img = self.edit(image=ims, prompt=prompt, negative_prompt=" ", width=W, height=H, num_inference_steps=steps,
                            true_cfg_scale=4.0, generator=torch.Generator("cuda").manual_seed(int(j.get("seed") or 42 + i))).images[0]
            buf = io.BytesIO()
            img.save(buf, "PNG")
            out.append(buf.getvalue())
        gpu_s = base + (_time.time() - t_call) + SCALEDOWN_S
        return {"refs": out, "people": n_found if n_found is not None else len(out), "gpu_s": round(gpu_s, 1), "load_s": self.load_s}


# ─────────────────────────── GPU 2: animação (pose → Wan2.2-Animate → recorte SAM 2.1) ───────────────────────────

@app.cls(image=gpu_image, gpu="H100", cpu=8, memory=98304, volumes={"/cache/hf": hf_vol}, scaledown_window=SCALEDOWN_S,
         max_containers=1, timeout=3600)
class Animator:
    @modal.enter()
    def load(self):
        import onnxruntime as ort
        import torch
        from diffusers import WanAnimatePipeline
        from huggingface_hub import snapshot_download
        from transformers import Sam2Model, Sam2Processor

        t0 = _time.time()
        try:
            ort.preload_dlls()
        except Exception as e:  # noqa: BLE001
            print("ort preload", e)
        from pose2d import Pose2d

        pp = snapshot_download(POSE_REPO, allow_patterns=POSE_ALLOW, local_files_only=True)
        self.pose = Pose2d(checkpoint=f"{pp}/process_checkpoint/pose2d/vitpose_h_wholebody.onnx/end2end.onnx", detector_checkpoint=None)
        self.pipe = WanAnimatePipeline.from_pretrained(f"{D}/animate-bf16", torch_dtype=torch.bfloat16)
        self.pipe.vae.to(torch.float32)
        self.pipe.to("cuda")
        sp = snapshot_download(SAM_REPO, allow_patterns=SAM_ALLOW, local_files_only=True)
        self.sam_proc = Sam2Processor.from_pretrained(sp)
        self.sam = Sam2Model.from_pretrained(sp, torch_dtype=torch.float32).to("cuda").eval()
        self.load_s = round(_time.time() - t0, 1)
        self.used = False
        print("animator loaded", self.load_s, ort.get_device())

    def _read(self, mp4: bytes, max_w: int = 1080):  # resolução cheia: o recorte do rosto (512×512) sai nítido
        import tempfile

        import cv2

        with tempfile.NamedTemporaryFile(suffix=".mp4") as f:
            f.write(mp4)
            f.flush()
            cap = cv2.VideoCapture(f.name)
            fps = cap.get(cv2.CAP_PROP_FPS) or 24.0
            frames = []
            while True:
                ok, fr = cap.read()
                if not ok:
                    break
                h, w = fr.shape[:2]
                if w > max_w:
                    fr = cv2.resize(fr, (max_w, round(h * max_w / w / 2) * 2), interpolation=cv2.INTER_AREA)
                frames.append(fr[..., ::-1].copy())
            cap.release()
        return frames, float(fps)

    @modal.method()
    def choreo(self, req: dict) -> dict:
        """Clipes-guia → sequência de poses (normalizadas) + recortes do rosto, já no compasso da música."""
        import copy

        import cv2
        import numpy as np
        from utils import get_face_bboxes

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        metas, faces, fps = [], [], 24.0
        for clip in req["clips"]:
            frames, fps = self._read(clip)
            m = self.pose(frames)
            if metas:  # junta suave: 6 poses intermediárias entre o fim de um clipe e o início do próximo
                a, b = metas[-1], m[0]
                for k in range(1, 7):
                    w = k / 7
                    mm = copy.deepcopy(a)
                    for key in ("keypoints_body", "keypoints_left_hand", "keypoints_right_hand", "keypoints_face"):
                        mm[key] = np.asarray(a[key]) * (1 - w) + np.asarray(b[key]) * w
                    metas.append(mm)
                    faces.append(faces[-1])
            for fr, me in zip(frames, m):
                x1, x2, y1, y2 = get_face_bboxes(np.asarray(me["keypoints_face"])[:, :2], scale=1.3, image_shape=fr.shape[:2])
                faces.append(cv2.resize(fr[y1:y2, x1:x2], (512, 512)))
            metas.extend(m)
        body = np.stack([np.asarray(me["keypoints_body"])[:, :2] for me in metas])
        conf = np.stack([np.asarray(me["keypoints_body"])[:, 2] for me in metas])
        sp = np.r_[0.0, (np.linalg.norm(np.diff(body, axis=0), axis=2) * (conf[1:] > 0.3)).mean(axis=1)]
        kin = kinetic_beats(sp, fps)
        src_len = (len(metas) - 1) / fps
        dur = float(req["seconds"])
        pts = warp_map(kin, req.get("beats") or [], src_len, dur)
        n = frame_count(dur)
        out_metas, out_faces = [], []
        for i in range(n):
            s = src_time(i / FPS, pts, src_len) * fps
            i0 = int(np.floor(s))
            i1 = min(i0 + 1, len(metas) - 1)
            w = s - i0
            mm = copy.deepcopy(metas[i0])
            for key in ("keypoints_body", "keypoints_left_hand", "keypoints_right_hand", "keypoints_face"):
                mm[key] = np.asarray(metas[i0][key]) * (1 - w) + np.asarray(metas[i1][key]) * w
            out_metas.append(mm)
            out_faces.append(faces[i0 if w < 0.5 else i1])
        aligned = sum(1 for a, b in pts[1:-1])
        gpu_s = base + (_time.time() - t_call)
        return {"metas": out_metas, "faces": [cv2.imencode(".jpg", f[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 92])[1].tobytes() for f in out_faces],
                "kinetic": kin, "warp": pts, "aligned_beats": aligned, "src_len_s": round(src_len, 2), "gpu_s": round(gpu_s, 1)}

    def _mattes(self, frames, ret, conds):
        """Máscara por quadro: SAM 2.1 com caixa + pontos das juntas (melhor das 3 máscaras), recortada pelo "envelope"
        do esqueleto (pose desenhada e dilatada) para não levar pedaços do cenário; quadro ruim reaproveita o anterior."""
        import cv2
        import numpy as np
        import torch
        from PIL import Image

        H, W = frames[0].shape[:2]
        k = max(15, int(H * 0.085)) | 1
        ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        masks, areas = [], []
        for fr, m, cd in zip(frames, ret, conds):
            body = np.c_[m.kps_body, m.kps_body_p]
            p = np.concatenate([body, np.c_[m.kps_lhand, m.kps_lhand_p], np.c_[m.kps_rhand, m.kps_rhand_p]])
            p = p[p[:, 2] > 0.3][:, :2]
            if len(p) < 3:
                masks.append(masks[-1] if masks else np.zeros((H, W), np.uint8))
                continue
            x1, y1 = p.min(0)
            x2, y2 = p.max(0)
            bw, bh = x2 - x1, y2 - y1
            box = [float(max(0, x1 - 0.18 * bw)), float(max(0, y1 - 0.16 * bh)), float(min(W - 1, x2 + 0.18 * bw)), float(min(H - 1, y2 + 0.06 * bh))]
            pos = [[float(x), float(y)] for (x, y, c) in body[[1, 2, 5, 8, 11, 9, 12]] if c > 0.5 and 0 <= x < W and 0 <= y < H][:6]
            try:
                kw = dict(input_boxes=[[box]])
                if pos:
                    kw.update(input_points=[[pos]], input_labels=[[[1] * len(pos)]])
                inp = self.sam_proc(images=Image.fromarray(fr), return_tensors="pt", **kw).to("cuda")
                with torch.no_grad():
                    o = self.sam(**inp, multimask_output=True)
            except Exception:  # noqa: BLE001
                inp = self.sam_proc(images=Image.fromarray(fr), input_boxes=[[box]], return_tensors="pt").to("cuda")
                with torch.no_grad():
                    o = self.sam(**inp, multimask_output=True)
            mk = self.sam_proc.post_process_masks(o.pred_masks.cpu(), inp["original_sizes"])[0].reshape(-1, H, W).numpy() > 0
            best = int(o.iou_scores.reshape(-1).argmax().item()) if mk.shape[0] > 1 else 0
            env = cv2.dilate((np.asarray(cd).max(axis=2) > 0).astype(np.uint8), ker)
            mm = (mk[best] & (env > 0)).astype(np.uint8) * 255
            a = int((mm > 0).sum())
            med = float(np.median(areas[-15:])) if areas else a
            if masks and (a < 0.6 * med or a > 1.5 * med):
                mm = masks[-1]
            else:
                areas.append(a)
            masks.append(mm)
        masks = np.stack(masks)
        sm = masks.astype(np.float32)
        sm[1:-1] = (masks[:-2].astype(np.float32) + 2 * masks[1:-1] + masks[2:]) / 4  # suaviza piscadas da máscara
        return (sm > 127).astype(np.uint8) * 255

    @modal.method()
    def matte(self, req: dict) -> dict:
        """Refaz só a máscara de um vídeo já animado (mesma ref e poses)."""
        import copy
        import io
        import subprocess
        import tempfile

        import numpy as np
        from human_visualization import draw_aapose_by_meta_new
        from PIL import Image
        from retarget_pose import get_retarget_pose
        from utils import resize_by_area

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        ref = resize_by_area(np.array(Image.open(io.BytesIO(req["ref"])).convert("RGB")), int(req.get("area") or 480 * 832), divisor=16)
        H, W = ref.shape[:2]
        metas = copy.deepcopy(req["metas"])
        for m in metas:
            for k in ("keypoints_body", "keypoints_left_hand", "keypoints_right_hand", "keypoints_face"):
                m[k] = np.asarray(m[k], dtype=np.float32)
        ret = get_retarget_pose(copy.deepcopy(metas[0]), self.pose([ref])[0], copy.deepcopy(metas), None, None)
        conds = [draw_aapose_by_meta_new(np.zeros_like(ref), m) for m in ret]
        with tempfile.TemporaryDirectory() as d:
            open(f"{d}/v.mp4", "wb").write(req["video"])
            raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", f"{d}/v.mp4", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
            frames = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)
            masks = self._mattes(frames, ret[: len(frames)], conds[: len(frames)])
            enc = subprocess.Popen(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                                    "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", f"{d}/m.mp4"], stdin=subprocess.PIPE)
            enc.stdin.write(np.repeat(masks[..., None], 3, axis=3).tobytes())
            enc.stdin.close()
            enc.wait(timeout=600)
            mask = open(f"{d}/m.mp4", "rb").read()
        return {"mask": mask, "w": W, "h": H, "gpu_s": round(base + (_time.time() - t_call) + SCALEDOWN_S, 1)}

    @modal.method()
    def animate(self, req: dict) -> dict:
        """ref (corpo inteiro) + poses no compasso → vídeo da pessoa + máscara (SAM 2.1)."""
        import copy
        import io
        import subprocess
        import tempfile

        import cv2
        import numpy as np
        import torch
        from human_visualization import draw_aapose_by_meta_new
        from PIL import Image
        from retarget_pose import get_retarget_pose
        from utils import resize_by_area

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        cid = req.get("cid")
        ref = np.array(Image.open(io.BytesIO(req["ref"])).convert("RGB"))
        area = int(req.get("area") or 480 * 832)
        ref = resize_by_area(ref, area, divisor=16)
        H, W = ref.shape[:2]
        refer_meta = self.pose([ref])[0]
        metas = copy.deepcopy(req["metas"])
        for m in metas:
            for k in ("keypoints_body", "keypoints_left_hand", "keypoints_right_hand", "keypoints_face"):
                m[k] = np.asarray(m[k], dtype=np.float32)
        tpl0 = copy.deepcopy(metas[0])
        ret = get_retarget_pose(tpl0, refer_meta, copy.deepcopy(metas), None, None)
        conds = [Image.fromarray(draw_aapose_by_meta_new(np.zeros_like(ref), m)) for m in ret]
        faces = [Image.open(io.BytesIO(b)).convert("RGB") for b in req["faces"]]
        n = len(conds)
        steps = max(8, min(30, int(req.get("steps") or 20)))
        if cid:
            try:
                stages[cid] = f"animando {req.get('who', '')}".strip()
            except Exception:  # noqa: BLE001
                pass
        t0 = _time.time()
        frames = self.pipe(image=Image.fromarray(ref), pose_video=conds, face_video=faces[:n], prompt=str(req.get("prompt") or
                           "a person dancing on a dark stage, full body, natural motion, photorealistic"), height=H, width=W,
                           segment_frame_length=SEG, num_inference_steps=steps, guidance_scale=1.0, mode="animate",
                           generator=torch.Generator("cuda").manual_seed(int(req.get("seed") or 7))).frames[0]
        gen_s = _time.time() - t0
        torch.cuda.empty_cache()
        frames = (np.clip(np.asarray(frames[:n]), 0, 1) * 255).round().astype(np.uint8)
        masks = self._mattes(frames, ret, conds)
        with tempfile.TemporaryDirectory() as d:
            for name, arr, pf in (("v.mp4", frames, "rgb24"), ("m.mp4", np.repeat(masks[..., None], 3, axis=3), "rgb24")):
                enc = subprocess.Popen(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", pf, "-s", f"{W}x{H}",
                                        "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv444p" if name == "v.mp4" else "yuv420p",
                                        f"{d}/{name}"], stdin=subprocess.PIPE)
                enc.stdin.write(arr.tobytes())
                enc.stdin.close()
                enc.wait(timeout=600)
            pose_prev = cv2.imencode(".jpg", np.array(conds[n // 2])[..., ::-1])[1].tobytes()
            res = {"video": open(f"{d}/v.mp4", "rb").read(), "mask": open(f"{d}/m.mp4", "rb").read(), "pose_preview": pose_prev}
        gpu_s = base + (_time.time() - t_call) + SCALEDOWN_S
        res.update({"frames": n, "w": W, "h": H, "steps": steps, "gen_s": round(gen_s, 1), "segments": segments_for(n), "gpu_s": round(gpu_s, 1),
                    "cold": base > 0, "load_s": self.load_s})
        return res


# ─────────────────────────── montagem (CPU) ───────────────────────────

def _beats(audio_path: str) -> tuple:
    import librosa
    import numpy as np

    y, sr = librosa.load(audio_path, sr=22050, mono=True)
    tempo, bt = librosa.beat.beat_track(y=y, sr=sr, units="time")
    bpm = float(np.atleast_1d(tempo)[0])
    return bpm, beat_grid(bpm, [round(float(t), 3) for t in bt], len(y) / sr)


@app.function(image=cpu_image, cpu=2.0, memory=4096, timeout=600)
def beats(audio: bytes) -> dict:
    import tempfile

    with tempfile.NamedTemporaryFile(suffix=".mp3") as f:
        f.write(audio)
        f.flush()
        bpm, bt = _beats(f.name)
    return {"bpm": round(bpm, 1), "beats": bt}


def _read_rgb(path: str, w: int, h: int):
    import subprocess

    import numpy as np

    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3)


@app.function(image=cpu_image, cpu=4.0, memory=16384, timeout=1800)
def compose(spec: dict) -> dict:
    """Palco + pessoas (máscara SAM) + reflexo + sombra + logo/rótulo + música (-14 LUFS)."""
    import io
    import json as _json
    import re
    import subprocess
    import tempfile

    import cv2
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont

    t0 = _time.time()
    OW, OH = (720, 1280) if spec.get("aspect", "9:16") == "9:16" else (960, 960)
    stage = Image.open(io.BytesIO(spec["stage"])).convert("RGB")
    sc = max(OW / stage.width, OH / stage.height)
    stage = stage.resize((round(stage.width * sc), round(stage.height * sc)), Image.LANCZOS)
    l, t = (stage.width - OW) // 2, (stage.height - OH) // 2
    bg = np.asarray(stage.crop((l, t, l + OW, t + OH))).astype(np.float32)
    floor_y = int(OH * float(spec.get("floor", 0.86)))
    people = spec["people"]
    slots = layout_slots(len(people), OW)
    order = sorted(range(len(people)), key=lambda i: abs(slots[i][0] - OW / 2), reverse=True)  # centro por cima
    with tempfile.TemporaryDirectory() as d:
        seqs = []
        for i, p in enumerate(people):
            open(f"{d}/v{i}.mp4", "wb").write(p["video"])
            open(f"{d}/m{i}.mp4", "wb").write(p["mask"])
            v = _read_rgb(f"{d}/v{i}.mp4", p["w"], p["h"])
            m = _read_rgb(f"{d}/m{i}.mp4", p["w"], p["h"])[..., 0]
            ys = np.where(m[len(m) // 2].max(axis=1) > 127)[0]
            top, bot = (ys.min(), ys.max()) if len(ys) else (0, p["h"] - 1)
            seqs.append((v, m, top, bot))
        n = min(len(s[0]) for s in seqs)
        # logo oficial (marca + "Vertal Company") semitransparente no topo + rótulo "Gerado por IA"
        over = Image.new("RGBA", (OW, OH), (0, 0, 0, 0))
        dr = ImageDraw.Draw(over)
        if spec.get("logo"):
            mark = Image.open(io.BytesIO(spec["logo"])).convert("RGBA").resize((58, 58), Image.LANCZOS)
            f1 = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 30)
            tw = dr.textlength("Vertal Company", font=f1)
            x0 = int((OW - (58 + 12 + tw)) / 2)
            over.alpha_composite(mark, (x0, 34))
            dr.text((x0 + 70, 46), "Vertal Company", font=f1, fill=(255, 255, 255, 235))
            a = np.asarray(over).astype(np.float32)
            a[..., 3] *= 0.62
            over = Image.fromarray(a.astype(np.uint8))
            dr = ImageDraw.Draw(over)
        f2 = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
        lab = str(spec.get("label") or "Gerado por IA")
        lw = dr.textlength(lab, font=f2)
        dr.rounded_rectangle((OW - lw - 44, OH - 64, OW - 16, OH - 24), radius=10, fill=(0, 0, 0, 150))
        dr.text((OW - lw - 30, OH - 59), lab, font=f2, fill=(255, 255, 255, 240))
        ov = np.asarray(over).astype(np.float32)
        ov_a = ov[..., 3:4] / 255.0
        enc = subprocess.Popen(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{OW}x{OH}",
                                "-r", str(FPS), "-i", "-", "-vf", "fps=30", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
                                f"{d}/silent.mp4"], stdin=subprocess.PIPE)
        poster = None
        for k in range(n):
            fr = bg.copy()
            for i in order:
                v, m, top, bot = seqs[i]
                cx, s = slots[i]
                scl = max(0.2, s * floor_y * 0.97 / max(1, bot - top))  # altura da pessoa = s × altura até o piso
                pw, ph = int(v.shape[2] * scl), int(v.shape[1] * scl)
                img = cv2.resize(v[k], (pw, ph), interpolation=cv2.INTER_CUBIC).astype(np.float32)
                al = cv2.resize(m[k], (pw, ph), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
                al = cv2.GaussianBlur(cv2.erode(al, np.ones((3, 3), np.uint8)), (5, 5), 0)[..., None]
                x0 = int(cx - pw / 2)
                y0 = int(floor_y - bot * scl)
                # sombra suave no piso
                sh = np.zeros((OH, OW), np.float32)
                cv2.ellipse(sh, (int(cx), floor_y), (int(pw * 0.22), int(OH * 0.012) + 4), 0, 0, 360, 0.55, -1)
                sh = cv2.GaussianBlur(sh, (0, 0), 9)[..., None]
                fr = fr * (1 - sh)
                # reflexo (espelhado, esmaecido, desfocado)
                refl = img[::-1]
                ra = al[::-1] * np.linspace(0.32, 0.0, ph, dtype=np.float32)[:, None, None]
                ry0 = floor_y - (ph - int(bot * scl)) + 2  # pé no piso → o reflexo começa no piso
                for (src, a, yy) in ((cv2.GaussianBlur(refl, (0, 0), 2.2), ra, ry0), (img, al, y0)):
                    ys0, ys1 = max(0, yy), min(OH, yy + ph)
                    xs0, xs1 = max(0, x0), min(OW, x0 + pw)
                    if ys1 <= ys0 or xs1 <= xs0:
                        continue
                    sub = src[ys0 - yy:ys1 - yy, xs0 - x0:xs1 - x0]
                    sa = a[ys0 - yy:ys1 - yy, xs0 - x0:xs1 - x0]
                    fr[ys0:ys1, xs0:xs1] = fr[ys0:ys1, xs0:xs1] * (1 - sa) + sub * sa
            fr = fr * (1 - ov_a) + ov[..., :3] * ov_a
            out = np.clip(fr, 0, 255).astype(np.uint8)
            if k == n // 3:
                poster = cv2.imencode(".jpg", out[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 90])[1].tobytes()
            enc.stdin.write(out.tobytes())
        enc.stdin.close()
        enc.wait(timeout=900)
        dur = n / FPS
        open(f"{d}/music", "wb").write(spec["music"])
        chain = "loudnorm=I=-14:TP=-1:LRA=11:print_format=json"
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-t", f"{dur:.3f}", "-i", f"{d}/music", "-af", chain, "-f", "null", "-"],
                           capture_output=True, text=True)
        mm = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", r.stderr, re.S)
        if mm:
            ms = _json.loads(mm[-1])
            chain = (f"loudnorm=I=-14:TP=-1:LRA=11:measured_I={ms['input_i']}:measured_TP={ms['input_tp']}:measured_LRA={ms['input_lra']}:"
                     f"measured_thresh={ms['input_thresh']}:offset={ms['target_offset']}:linear=true")
        fade = f",afade=t=in:d=0.05,afade=t=out:st={max(0, dur - 0.8):.2f}:d=0.8"
        meta = ["-metadata", "comment=Gerado por IA - Vertal AI (vertal-dance)", "-metadata", "description=AI-generated video (Gerado por IA)",
                "-metadata", "artist=Vertal AI", "-metadata", "copyright=Vertal Company"]
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", f"{d}/silent.mp4", "-t", f"{dur:.3f}", "-i", f"{d}/music",
                        "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", chain + fade, "-ar", "48000", "-c:a", "aac", "-b:a", "192k",
                        "-shortest", "-movflags", "+faststart", *meta, f"{d}/out.mp4"], check=True)
        r2 = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-i", f"{d}/out.mp4", "-af", "loudnorm=print_format=json", "-f", "null", "-"],
                            capture_output=True, text=True)
        m2 = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", r2.stderr, re.S)
        lufs = float(_json.loads(m2[-1])["input_i"]) if m2 else None
        res = {"video": open(f"{d}/out.mp4", "rb").read(), "poster": poster, "seconds": round(dur, 2), "lufs": lufs, "w": OW, "h": OH}
    res["cpu_s"] = round(_time.time() - t0, 1)
    return res


# ─────────────────────────── orquestração (CPU) + API ───────────────────────────

CHOREOS = {"pop": "Pop animado (passos laterais, palmas, braços)", "festa": "Festa (braços alternados, ombros, quadril)",
           "celebracao": "Comemoração (mãos no ar, ombros, vai e vem)", "mix": "Mix das três"}


def norm_choreo(v) -> str:
    k = str(v or "").strip().lower()
    return k if k in CHOREOS else "mix"


def choreo_clips(name: str) -> list:
    """Clipes-guia da biblioteca (dançarino fictício gerado pelo nosso Wan2.2-5B; ver lib/README.txt no volume)."""
    order = {"pop": [0], "festa": [1], "celebracao": [2], "mix": [0, 1, 2]}[norm_choreo(name)]
    return [f"{LIB}/drive{i}.mp4" for i in order]


def _stage(cid, v: str):
    if cid:
        try:
            stages[cid] = v
        except Exception:  # noqa: BLE001
            pass


@app.function(image=cpu_image, cpu=2.0, memory=8192, timeout=3 * 3600, max_containers=2, volumes={"/cache/hf": hf_vol})
def make_dance(spec: dict) -> dict:
    import base64
    import tempfile

    t0 = _time.time()
    cid = modal.current_function_call_id()
    if spec.get("consent") is not True:
        raise ValueError("consent_required")
    seconds = clamp_seconds(spec.get("seconds"))
    aspect = "1:1" if spec.get("aspect") == "1:1" else "9:16"
    budget = float(spec.get("budget_usd") or 3.0)
    gpu = {}
    # 1) música
    _stage(cid, "musica")
    if spec.get("music_b64"):
        music = base64.b64decode(spec["music_b64"])
    else:
        m = spec.get("music") or {}
        r = modal.Cls.from_name("vertal-music", "AceStudio")().generate.remote({
            "prompt": str(m.get("prompt") or "upbeat feel-good dance pop, punchy four-on-the-floor kick, claps, funky bass, bright synths, instrumental, no vocals")[:600],
            "instrumental": True, "seconds": int(seconds + 1), "bpm": int(m.get("bpm") or 120), "seed": int(spec.get("seed") or 0) or None, "master": True})
        music, gpu["music_l40s_s"] = r["mp3"], float(r.get("gpu_s") or 0)
    with tempfile.NamedTemporaryFile(suffix=".mp3") as f:
        f.write(music)
        f.flush()
        bpm, bts = _beats(f.name)
    # 2) pessoas
    _stage(cid, "pessoas")
    pr = People().refs.remote({"photo": base64.b64decode(spec["photo_b64"]), "steps": int(spec.get("ref_steps") or 40)})
    if pr.get("error"):
        raise ValueError(pr["error"] + (":" + ",".join(pr.get("reasons") or []) if pr.get("reasons") else ""))
    gpu["refs"] = pr["gpu_s"]
    refs = pr["refs"]
    est = cost_usd(gpu["refs"]) + est_gpu_s(len(refs), seconds, warm=False) * RATES["H100"]
    if est > budget:
        raise ValueError(f"cost_guard: estimativa US${est:.2f} > teto US${budget:.2f}")
    # 3) coreografia no compasso
    _stage(cid, "coreografia")
    clips = [base64.b64decode(spec["motion_b64"])] if spec.get("motion_b64") else [open(p, "rb").read() for p in choreo_clips(spec.get("choreo"))]
    A = Animator()
    ch = A.choreo.remote({"clips": clips, "beats": bts, "seconds": seconds})
    gpu["choreo"] = ch["gpu_s"]
    # 4) animação por pessoa (para antes de passar do teto)
    outs = []
    for i, ref in enumerate(refs):
        spent = cost_usd(sum(gpu.values()))
        nxt = (spent / max(1, i)) if i else est_gpu_s(1, seconds) * RATES["H100"]
        if spent + nxt > budget:
            raise ValueError(f"cost_guard: US${spent:.2f} + US${nxt:.2f} > US${budget:.2f}")
        _stage(cid, f"pessoa {i + 1}/{len(refs)}")
        r = A.animate.remote({"ref": ref, "metas": ch["metas"], "faces": ch["faces"], "steps": int(spec.get("steps") or 20), "seed": 7 + i,
                              "who": f"{i + 1}/{len(refs)}", "cid": cid})
        gpu[f"anim{i}"] = r["gpu_s"]
        outs.append(r)
    # 5) montagem
    _stage(cid, "montagem")
    c = compose.remote({"stage": open(f"{LIB}/stage.jpg", "rb").read(), "logo": open(f"{LIB}/vertal-mark.png", "rb").read(),
                        "people": [{"video": o["video"], "mask": o["mask"], "w": o["w"], "h": o["h"]} for o in outs],
                        "music": music, "aspect": aspect, "label": str(spec.get("label") or "Gerado por IA")[:40]})
    music_s = gpu.pop("music_l40s_s", 0.0)
    gpu_total = sum(gpu.values())
    cost = round(cost_usd(gpu_total, c["cpu_s"] + (_time.time() - t0)) + music_s * 0.000542, 4)
    return {"mp4": c["video"], "poster": c["poster"], "seconds": c["seconds"], "people": len(refs), "bpm": round(bpm, 1), "beats": len(bts),
            "aligned_beats": ch["aligned_beats"], "gpu_parts": gpu, "cost_usd": cost, "cost_per_min_usd": round(cost / max(c["seconds"], 1) * 60, 3),
            "suggested_retail_price_usd": price_usd(cost), "lufs": c["lufs"], "aspect": aspect, "size": f"{c['w']}x{c['h']}", "fps": 30,
            "total_s": round(_time.time() - t0, 1)}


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
        return {"ok": True, "choreos": CHOREOS, "max_people": MAX_PEOPLE, "max_seconds": MAX_SECONDS}

    @api.post("/dance")
    def dance(req: Request, body: dict):
        auth(req)
        if body.get("consent") is not True:
            raise HTTPException(status_code=400, detail="consent_required")
        if not isinstance(body.get("photo_b64"), str) or len(body["photo_b64"]) < 1000 or len(body["photo_b64"]) > 16_000_000:
            raise HTTPException(status_code=400, detail="invalid_photo")
        keys = ("photo_b64", "consent", "seconds", "aspect", "music_b64", "music", "choreo", "motion_b64", "budget_usd", "seed", "steps", "label")
        fc = make_dance.spawn({k: body.get(k) for k in keys})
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
            out["error"] = next((k for k in ("cost_guard", "consent_required", "blocked", "no_person", "too_many_people") if k in res), "engine_error")
        elif isinstance(res, dict):
            out.update({k: res.get(k) for k in ("seconds", "people", "bpm", "aligned_beats", "gpu_parts", "cost_usd", "cost_per_min_usd",
                                                  "suggested_retail_price_usd", "lufs", "aspect", "size", "fps", "total_s")})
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
