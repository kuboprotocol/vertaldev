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
PREV = 5  # quadros do segmento anterior que guiam o próximo (1 ou 5; 5 = menos "pulo"/deriva entre segmentos)
AREA = 544 * 960  # v2: era 480×832; com o retrato mais justo o rosto sai ~1,3× maior
KEYS = {"green": (0, 177, 64), "blue": (0, 71, 187)}  # fundo chroma do retrato (o recorte vira chave de cor + SAM)
MAX_PEOPLE = 5
MAX_SECONDS = 30
SCALEDOWN_S = 20
RATES = {"H100": 0.001097, "CPU": 0.0000131 + 0.0000022}
PRICE_MARGIN = 4.33
SMILE_PROMPT = ("The same photo of the same person, same pose, same framing, same clothes and same backdrop, but now smiling warmly with a "
                "natural, happy expression, gentle smile with lips slightly parted, eyes relaxed. Keep the identity, face shape, skin tone, hair and facial "
                "hair exactly the same. Photorealistic, sharp detailed face.")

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
    .run_commands(  # v4: YuNet (MIT) + SFace (Apache-2.0) do opencv_zoo, só para medir/escolher identidade
        "mkdir -p /opt/zoo && cd /opt/zoo"
        " && curl -fsSL -o yunet.onnx https://github.com/opencv/opencv_zoo/raw/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
        " && curl -fsSL -o sface.onnx https://github.com/opencv/opencv_zoo/raw/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_recognition_sface/face_recognition_sface_2021dec.onnx"
        " && echo '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4  yunet.onnx' | sha256sum -c"
        " && echo '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79  sface.onnx' | sha256sum -c"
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


SNAP_TAIL = 16  # v3.1: sobra de até 16 quadros (1 s) depois do último segmento cheio é cortada em vez de gerar um segmento a mais


def frame_count(seconds: float, fps: int = FPS) -> int:
    """Quadros do vídeo. v3.1: encaixa no último segmento cheio quando a sobra é pequena (5 s = 80 → 77 quadros,
    10 s = 160 → 149): um segmento do Wan custa o mesmo com 3 ou 77 quadros novos, então a sobra dobrava o custo."""
    n = max(SEG, int(round(seconds * fps)))
    if n > SEG:
        k = (n - SEG) // (SEG - PREV)
        base = SEG + k * (SEG - PREV)
        if 0 < n - base <= SNAP_TAIL:
            return base
    return n


def segments_for(n_frames: int, prev: int = PREV) -> int:
    """Wan-Animate: segmentos de 77 quadros; os `prev` primeiros quadros de cada segmento seguinte repetem o fim do anterior."""
    if n_frames <= SEG:
        return 1
    return 1 + -(-(n_frames - SEG) // (SEG - prev))


def est_gpu_s(n_people: int, seconds: float, warm: bool = False, per_seg_s: float = 140.0, load_s: float = 150.0) -> float:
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


_ROWS = {  # (x, escala, recuo do piso em fração da altura): 4–5 pessoas em duas fileiras (de trás meio passo atrás)
    1: [(0.5, 0.80, 0.0)],
    2: [(0.27, 0.64, 0.0), (0.73, 0.64, 0.0)],
    3: [(0.2, 0.56, 0.0), (0.5, 0.56, 0.0), (0.8, 0.56, 0.0)],
    4: [(0.17, 0.46, 0.045), (0.33, 0.54, 0.0), (0.67, 0.54, 0.0), (0.83, 0.46, 0.045)],
    5: [(0.2, 0.50, 0.0), (0.35, 0.43, 0.05), (0.5, 0.50, 0.0), (0.65, 0.43, 0.05), (0.8, 0.50, 0.0)],
}


def layout_slots(n: int, width: int) -> list:
    """(centro x, escala, recuo do piso) de cada pessoa, da esquerda p/ direita. v2: com 4–5 pessoas, duas fileiras
    (frente maior, trás menor e mais alta) — numa fila só os braços de um entravam no corpo do vizinho."""
    n = max(1, min(MAX_PEOPLE, n))
    return [(round(x * width), s, dy) for x, s, dy in _ROWS[n]]


def draw_order(slots: list, width: int) -> list:
    """Ordem de pintura: fileira de trás primeiro; na mesma fileira, de fora para o centro (centro por cima)."""
    return sorted(range(len(slots)), key=lambda i: (-slots[i][2], -abs(slots[i][0] - width / 2)))


def pick_key(rgb) -> str:
    """Cor do fundo chroma do retrato: verde, a não ser que a pessoa tenha muito verde (roupa) — aí azul."""
    import numpy as np

    a = np.asarray(rgb, dtype=np.float32).reshape(-1, 3)
    if not len(a):
        return "green"
    r, g, b = a[:, 0], a[:, 1], a[:, 2]
    greenish = (g > r + 25) & (g > b + 15)
    return "blue" if float(greenish.mean()) > 0.04 else "green"


def key_alpha(frame, key_rgb, lo: float = 0.3, hi: float = 0.65):
    """Alfa suave pela cor do fundo chroma: 'dominância' do canal da chave (G ou B) sobre os outros dois, normalizada
    pela dominância do próprio fundo. 1 = pessoa, 0 = fundo. Sombra no fundo mantém a dominância relativa → continua 0."""
    import numpy as np

    f = np.asarray(frame, dtype=np.float32)
    kc = int(np.argmax(key_rgb))
    others = [c for c in range(3) if c != kc]
    dom = f[..., kc] - np.maximum(f[..., others[0]], f[..., others[1]])
    kd = max(30.0, float(key_rgb[kc]) - max(float(key_rgb[others[0]]), float(key_rgb[others[1]])))
    lum = np.maximum(f.max(axis=2), 1.0)
    kl = max(float(max(key_rgb)), 1.0)
    rel = (dom / lum) / (kd / kl)  # razão de croma: o fundo na sombra continua ~1
    rel = np.where(dom > 8, rel, 0.0)
    return 1.0 - np.clip((rel - lo) / (hi - lo), 0.0, 1.0)


def measure_key(frame, nominal):
    """Cor real do fundo chroma: mediana das bordas (topo e laterais) que têm o canal da chave dominante."""
    import numpy as np

    f = np.asarray(frame, dtype=np.float32)
    H, W = f.shape[:2]
    kc = int(np.argmax(nominal))
    px = np.concatenate([f[: max(2, H // 16)].reshape(-1, 3), f[:, : max(2, W // 25)].reshape(-1, 3), f[:, -max(2, W // 25):].reshape(-1, 3)])
    others = [c for c in range(3) if c != kc]
    ok = px[:, kc] > np.maximum(px[:, others[0]], px[:, others[1]]) + 30
    if ok.sum() < 50:
        return tuple(float(v) for v in nominal)
    return tuple(float(v) for v in np.median(px[ok], axis=0))


def tight_rows(top: int, bot: int, H: int, head: float = 0.12, foot: float = 0.04) -> tuple:
    """Linhas do retrato a manter para a pessoa ocupar mais altura: ~12% de folga acima da cabeça (braço pra cima) e
    ~4% abaixo do pé. Nunca corta a pessoa nem aumenta a imagem. Pessoa maior no quadro = rosto com mais pixels no Wan."""
    h = max(1, bot - top)
    total = h / max(0.5, 1.0 - head - foot)
    y0 = int(max(0, top - head * total))
    y1 = int(min(H, bot + foot * total + 1))
    return y0, max(y1, min(H, bot + 1))


def key_matte(ka, gate=None, min_frac: float = 0.0008):
    """Alfa da chave → só os pedaços da pessoa: componentes ligados (alfa > 0,3) que tocam o 'gate' (SAM ∪ esqueleto,
    bem dilatado) ou o maior pedaço; buracos fechados dentro da pessoa que NÃO são fundo puro (roupa com um pouco da cor
    da chave) viram opacos;
    a borda inferior do quadro (linha de chão que o Wan às vezes desenha) é zerada."""
    import cv2
    import numpy as np

    a = np.asarray(ka, dtype=np.float32).copy()
    H, W = a.shape
    a[-max(3, H // 110):] = 0
    b = (a > 0.3).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(b, connectivity=8)
    if n <= 1:
        return a * 0
    areas = st[1:, cv2.CC_STAT_AREA]
    big = 1 + int(np.argmax(areas))
    keep = np.zeros(n, bool)
    keep[big] = True
    if gate is not None:
        g = cv2.dilate((np.asarray(gate) > 0).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(15, int(H * 0.05)) | 1,) * 2))
        hit = np.bincount(lab[g > 0].ravel(), minlength=n) > 0
        keep |= hit & (np.r_[0, areas] >= min_frac * H * W)
    keep[0] = False
    body = keep[lab].astype(np.uint8)
    # fecha buracos internos (o que não alcança a borda do quadro por fora)
    inv = (1 - body).astype(np.uint8)
    ff = inv.copy()
    msk = np.zeros((H + 2, W + 2), np.uint8)
    for (x, y) in ((0, 0), (W - 1, 0), (0, H - 4), (W - 1, H - 4)):
        if ff[y, x]:
            cv2.floodFill(ff, msk, (x, y), 0)
    holes = (ff > 0) & (a > 0.05)  # buraco com cor de fundo pura (vão entre braço e corpo) continua transparente
    hn, hl, hs, _ = cv2.connectedComponentsWithStats((ff > 0).astype(np.uint8), connectivity=4)
    tiny = np.r_[False, hs[1:, cv2.CC_STAT_AREA] < 0.0004 * H * W]  # furinho (reflexo no jeans) também fecha
    holes |= tiny[hl] & (hl > 0)
    near = cv2.dilate(body, np.ones((5, 5), np.uint8)) > 0
    out = np.where(near, a, 0.0)
    out[holes] = np.maximum(out[holes], 1.0)
    out[body > 0] = np.maximum(out[body > 0], a[body > 0])
    return np.clip(out, 0.0, 1.0)


def hybrid_alpha(frame, sam_mask, key_rgb):
    """Recorte quando o fundo NÃO saiu chroma liso: forma do SAM (borda suavizada, levemente erodida para não levar
    halo do fundo) × chave de cor onde ela tem certeza que é fundo; sem fechar buracos (vão entre as pernas fica aberto)."""
    import cv2
    import numpy as np

    H = sam_mask.shape[0]
    sm = (np.asarray(sam_mask) > 127).astype(np.uint8)
    sm = cv2.morphologyEx(sm, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    sm = cv2.erode(sm, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(3, H // 200) | 1,) * 2))
    soft = cv2.GaussianBlur(sm.astype(np.float32), (0, 0), max(1.0, H / 600))
    ka = key_alpha(frame, key_rgb)
    a = soft * ka
    a[-max(3, H // 110):] = 0
    return np.clip(a, 0.0, 1.0)


def alpha_contrast(a, lo: float = 0.12, hi: float = 0.85):
    """Meio-transparente vira transparente ou opaco: braço borrado pelo movimento não aparece como "fantasma" cinza."""
    import numpy as np

    return np.clip((np.asarray(a, dtype=np.float32) - lo) / (hi - lo), 0.0, 1.0)


def key_cover(ka, sam_mask) -> float:
    """Fração do que está FORA da pessoa (SAM bem dilatado) que a chave reconhece como fundo. ~1 = chroma liso ok."""
    import cv2
    import numpy as np

    H = sam_mask.shape[0]
    out = cv2.dilate((np.asarray(sam_mask) > 0).astype(np.uint8), np.ones((max(9, H // 30),) * 2, np.uint8)) == 0
    if out.sum() < 100:
        return 1.0
    return float((np.asarray(ka)[out] < 0.3).mean())


def despill(frame, alpha, key_rgb):
    """Tira o verde/azul que o fundo deixou nas bordas (cabelo, braço borrado): numa faixa de ~6 px em volta da borda e
    onde a pessoa é semitransparente, o canal da chave vai até a MÉDIA dos outros dois (a borda deixa de ficar verde/oliva);
    no resto da pessoa só se corta excesso (canal da chave acima do maior dos outros)."""
    import cv2
    import numpy as np

    f = np.asarray(frame, dtype=np.float32).copy()
    a = np.asarray(alpha, dtype=np.float32)
    # 1º tira a cor do fundo misturada (I = a·F + (1-a)·K → F): braço borrado pelo movimento fica com a cor da pele,
    # meio transparente como um borrão de verdade, em vez de verde/oliva
    semi = (a > 0.08) & (a < 0.98)
    if semi.any():
        K = np.asarray(key_rgb, dtype=np.float32)
        aa = np.maximum(a[semi], 0.25)[:, None]
        f[semi] = np.clip((f[semi] - (1.0 - aa) * K) / aa, 0.0, 255.0)
    kc = int(np.argmax(key_rgb))
    o0, o1 = [c for c in range(3) if c != kc]
    H = a.shape[0]
    band = cv2.dilate((a < 0.98).astype(np.uint8), np.ones((max(5, H // 140) | 1,) * 2, np.uint8)).astype(np.float32)
    band = np.maximum(band, np.clip(1.6 * (1.0 - a), 0.0, 1.0))
    lim_edge = (f[..., o0] + f[..., o1]) / 2
    lim_body = np.maximum(f[..., o0], f[..., o1])
    lim = band * np.minimum(lim_edge, lim_body) + (1 - band) * lim_body
    f[..., kc] = np.minimum(f[..., kc], lim)
    if kc == 1:
        # v3 — pele com reflexo verde (perna na sombra fica amarelo-esverdeada): em tons quentes de pele (R > B e B não
        # muito baixo — roupa amarela de verdade tem B baixo e fica como está) o verde fica abaixo de R − 0,4·(R − B).
        R, B = f[..., 0], f[..., 2]
        skin = (a > 0.02) & (R > B + 15) & (B > 0.35 * R)
        lim_skin = R - 0.4 * (R - B)
        f[..., 1] = np.where(skin, np.minimum(f[..., 1], lim_skin), f[..., 1])
    return f


def temporal_clean(al, stable: float = 0.35, speck: float = 0.004):
    """v3 — limpeza no tempo SEM comer braço/perna rápidos. A v2 fazia min(alfa, mediana de 3 quadros): tudo que se mexe
    rápido (antebraço, canela) não está no mesmo lugar em 2 de 3 quadros e era apagado → membros "quebrados".
    Agora: (1) mediana de 3 só onde o pixel está estável (variação ≤ `stable`) → borda parada não pisca, membro em
    movimento fica inteiro; (2) cisco: pedaço pequeno (< `speck` do quadro) fora do corpo principal que não encosta
    no recorte do quadro anterior nem do seguinte (dilatado) some."""
    import cv2
    import numpy as np

    a = np.asarray(al, dtype=np.float32)
    T = a.shape[0]
    if T < 3:
        return np.clip(a, 0, 1)
    out = a.copy()
    for t in range(1, T - 1):  # quadro a quadro (pouca memória)
        p, c, n_ = a[t - 1], a[t], a[t + 1]
        med = np.maximum(np.minimum(p, c), np.minimum(np.maximum(p, c), n_))
        rng = np.maximum(np.maximum(p, c), n_) - np.minimum(np.minimum(p, c), n_)
        out[t] = np.where(rng <= stable, med, c)
    H, W = a.shape[1:]
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(9, int(H * 0.04)) | 1,) * 2)
    bins = [(x > 0.3).astype(np.uint8) for x in out]
    dil = [cv2.dilate(b, ker) for b in bins]
    for t in range(T):
        n, lab, sts, _ = cv2.connectedComponentsWithStats(bins[t], connectivity=8)
        if n <= 2:
            continue
        big = 1 + int(np.argmax(sts[1:, cv2.CC_STAT_AREA]))
        nb = np.zeros((H, W), np.uint8)
        if t > 0:
            nb |= dil[t - 1]
        if t < T - 1:
            nb |= dil[t + 1]
        bigd = cv2.dilate((lab == big).astype(np.uint8), ker)
        for c in range(1, n):
            if c == big or sts[c, cv2.CC_STAT_AREA] >= speck * H * W:
                continue
            m = lab == c
            if not (bigd[m].any() or nb[m].any()):
                out[t][m] = 0.0
    return np.clip(out, 0.0, 1.0)


def edge_decontam(frame, alpha, mix: float = 0.7):
    """v3 — borda sem halo/amarelado: na faixa da borda (alfa < 0,98, ~4 px para dentro), a cor vem do INTERIOR da
    pessoa puxada para fora (média ponderada só dos pixels sólidos vizinhos), misturada à cor com despill. O verde/amarelo que o
    fundo deixou na perna/cabelo some porque a cor da borda passa a ser a da pele/roupa vizinha."""
    import cv2
    import numpy as np

    f = np.asarray(frame, dtype=np.float32)
    a = np.asarray(alpha, dtype=np.float32)
    H = a.shape[0]
    solid = cv2.erode((a >= 0.98).astype(np.uint8), np.ones((3, 3), np.uint8))
    band = (a > 0.02) & (solid == 0)
    if not band.any() or solid.sum() < 50:
        return f
    k = max(3, H // 220) * 2 + 1
    band = band | ((cv2.dilate((a > 0.02).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0) & (solid == 0))
    inner = cv2.erode(solid, np.ones((k, k), np.uint8))
    hole = ((solid > 0) & (inner == 0)) | band
    # cor só do interior sólido, espalhada por convolução normalizada (o fundo nunca entra na média; inpaint puxava verde)
    wi = inner.astype(np.float32)
    sg = float(max(2, k))
    num = cv2.GaussianBlur(f * wi[..., None], (0, 0), sg)
    den = cv2.GaussianBlur(wi, (0, 0), sg)[..., None]
    fill = np.where(den > 1e-3, num / np.maximum(den, 1e-3), f)
    w = np.where(band, mix, 0.0).astype(np.float32)
    w = np.maximum(w, np.where(hole & ~band, mix * 0.5, 0.0))[..., None]
    return f * (1 - w) + fill * w


def face_schedule(n: int, fps: int = FPS, period_s: float = 3.0, neutral_s: float = 0.6, fade: int = 5) -> list:
    """v3 — peso do rosto sorrindo por quadro (0 = retrato neutro, 1 = retrato sorrindo, ambos da PRÓPRIA pessoa):
    sorri a maior parte do tempo e volta ao neutro ~0,6 s a cada ~3 s, com transição suave de `fade` quadros.
    Dá vida à expressão sem usar o rosto do dançarino-guia (que derretia)."""
    out = []
    per = max(2, int(round(period_s * fps)))
    neu = max(1, int(round(neutral_s * fps)))
    for i in range(n):
        p = (i + per // 2) % per
        if p < neu:
            d = min(p, neu - 1 - p)
            w = 1.0 - min(1.0, (d + 1) / max(1, fade))
        else:
            w = 1.0
        out.append(round(max(0.0, min(1.0, w)), 3))
    if n:
        out[0] = min(out[0], 1.0)
    return out


def segment_qa(alphas, covers, seg: int = SEG, prev: int = PREV) -> list:
    """v3 — nota por segmento do Wan (~4,5 s cada): cobertura do fundo chroma (o Wan às vezes ignora o fundo liso),
    pulos de área do recorte (membro sumindo/aparecendo) e pedaços soltos. ok=False → o segmento merece novo render."""
    import cv2
    import numpy as np

    a = np.asarray(alphas)
    T = len(a)
    starts, s = [], 0
    while s < T:
        starts.append(s)
        s += seg - prev if s else seg
    res = []
    for k, s0 in enumerate(starts):
        s1 = min(T, starts[k + 1] if k + 1 < len(starts) else T)
        ar = np.array([float((x > (127 if x.dtype == np.uint8 else 0.5)).mean()) for x in a[s0:s1]]) + 1e-6
        jumps = float((np.abs(np.diff(ar)) / ar[:-1] > 0.25).mean()) if len(ar) > 1 else 0.0
        frag = []
        for x in a[s0:s1:max(1, (s1 - s0) // 8)]:
            b = (x > (127 if x.dtype == np.uint8 else 0.5)).astype(np.uint8)
            n, _, st, _ = cv2.connectedComponentsWithStats(b, connectivity=8)
            frag.append(int((st[1:, cv2.CC_STAT_AREA] > 0.0008 * b.size).sum()) if n > 1 else 0)
        cv = [c for (t, c) in covers if s0 <= t < s1]
        cover = float(np.median(cv)) if cv else 1.0
        ok = cover >= 0.85 and jumps <= 0.08 and float(np.median(frag)) <= 3
        res.append({"seg": k, "from": s0, "to": s1, "cover": round(cover, 3), "jumps": round(jumps, 3), "pieces": float(np.median(frag)), "ok": ok})
    return res


def smooth_track(kps, sigma: float = 1.2, min_conf: float = 0.3):
    """Pontos (T, K, 3: x, y, conf) → média gaussiana no tempo ponderada pela confiança (tira o tremor de mãos/pés do
    estimador de pose). Ponto sem confiança no quadro fica como está (e com confiança baixa)."""
    import numpy as np

    a = np.asarray(kps, dtype=np.float32)
    T = a.shape[0]
    if T < 3:
        return a
    r = max(1, int(round(sigma * 2.5)))
    t = np.arange(-r, r + 1, dtype=np.float32)
    ker = np.exp(-0.5 * (t / sigma) ** 2)
    w = (a[..., 2] >= min_conf).astype(np.float32)
    out = a.copy()
    pad = lambda x: np.pad(x, [(r, r)] + [(0, 0)] * (x.ndim - 1), mode="edge")
    wp, xp, yp = pad(w), pad(a[..., 0] * w), pad(a[..., 1] * w)
    for i in range(T):
        ww = (wp[i:i + 2 * r + 1] * ker[:, None]).sum(0)
        ok = (ww > 1e-3) & (w[i] > 0)
        out[i, ok, 0] = (xp[i:i + 2 * r + 1] * ker[:, None]).sum(0)[ok] / ww[ok]
        out[i, ok, 1] = (yp[i:i + 2 * r + 1] * ker[:, None]).sum(0)[ok] / ww[ok]
    return out


def smooth_boxes(boxes, win: int = 7):
    """Caixas do rosto (x1, x2, y1, y2) por quadro → centro e tamanho em média móvel (o recorte do rosto que guia a
    expressão não treme; tremor ali virava rosto "derretendo")."""
    import numpy as np

    b = np.asarray(boxes, dtype=np.float32)
    if len(b) < 3:
        return b.round().astype(int)
    cx, cy = (b[:, 0] + b[:, 1]) / 2, (b[:, 2] + b[:, 3]) / 2
    bw, bh = b[:, 1] - b[:, 0], b[:, 3] - b[:, 2]  # mesma proporção da caixa do Wan (o recorte é esticado p/ 512×512 no treino)
    k = np.ones(win, np.float32) / win
    sm = lambda v: np.convolve(np.pad(v, (win // 2, win // 2), mode="edge"), k, mode="valid")
    cx, cy, bw, bh = sm(cx), sm(cy), sm(bw), sm(bh)
    return np.stack([cx - bw / 2, cx + bw / 2, cy - bh / 2, cy + bh / 2], 1).round().astype(int)


# ─────────────────────────── v4 · realismo / identidade (regras puras) ───────────────────────────
# Medição de identidade: YuNet (detector de rosto, MIT) + SFace (reconhecimento, Apache-2.0), ambos do opencv_zoo,
# rodando em CPU pelo OpenCV. Sem InsightFace/ArcFace/antelopev2 (pesos não comerciais).
ZOO_COMMIT = "48b10fa505aeb51fbd127fc60a5c660040e823b7"
ZOO_DIR = "/opt/zoo"
ID_SAME = 0.363  # limiar de "mesma pessoa" do SFace (cosseno), do próprio opencv_zoo
FACE_HD = 512  # v4: o rosto é refeito num recorte 512×512 (o rosto ocupa ~200 px em vez de ~65 px)
FACE_UP = 1.5  # v4: a pessoa sai 1,5× maior (840×1344) para o rosto nítido não se perder na montagem
HEAD_SCALE = 2.6  # lado do recorte da cabeça = 2,6 × largura do rosto (cabelo, orelhas, pescoço)
PORTRAIT_PROMPT = (
    "Close-up head and shoulders photo of the same person from the image, facing the camera, relaxed natural expression with a "
    "slight closed-mouth smile, in front of a seamless, evenly lit, solid {kname} studio backdrop, soft even front light. Keep the "
    "exact same face: same face shape, same age, same eyes, eyebrows, nose and lips, same hairline and hair, same facial hair, same "
    "skin tone. Natural skin texture with visible pores and small imperfections, no retouching, no makeup, no beauty filter, no "
    "earphones. Photorealistic DSLR photo, 85mm lens, sharp focus on the eyes.")
REALISM_SUFFIX = (" Keep the same age, face shape and facial hair as in the image. Natural skin texture with visible pores, "
                  "no retouching, no beauty filter, no earphones.")
FACE_PROMPT = ("close-up of the same person's head, photorealistic, natural skin texture with pores, sharp detailed eyes and "
               "eyebrows, natural hair strands, soft studio light")


def pick_best(scores: list, min_ok: float = ID_SAME):
    """Melhor candidato pela similaridade de identidade (None = não deu para medir). Devolve (índice, nota)."""
    best, bs = 0, None
    for i, s in enumerate(scores):
        if s is not None and (bs is None or s > bs):
            best, bs = i, s
    return best, bs


def keep_smile(ref_sim, smile_sim, drop: float = 0.06) -> bool:
    """v4: o retrato sorrindo só entra se não perder identidade (antes o sorriso derrubava 0,65 → 0,55 e virava 'outra
    pessoa' nos quadros sorrindo). Sem medição → mantém o comportamento antigo."""
    if ref_sim is None or smile_sim is None:
        return True
    return smile_sim >= max(ID_SAME, ref_sim - drop)


def head_boxes(dets, W: int, H: int, scale: float = HEAD_SCALE, win: int = 3, min_ok: float = 0.5):
    """Caixas do rosto por quadro (x, y, w, h | None) → recorte QUADRADO da cabeça por quadro (x0, y0, lado), suave no
    tempo (média móvel) e dentro do quadro. Quadros sem rosto recebem a caixa interpolada. None se < min_ok dos quadros
    têm rosto (aí o passe de rosto é pulado e o vídeo sai como antes)."""
    import numpy as np

    T = len(dets)
    ok = [d is not None for d in dets]
    if not T or sum(ok) < max(1, min_ok * T):
        return None
    idx = np.array([i for i in range(T) if ok[i]])
    arr = np.array([dets[i] for i in idx], dtype=np.float32)
    cx = arr[:, 0] + arr[:, 2] / 2
    cy = arr[:, 1] + arr[:, 3] * 0.45  # um pouco acima do centro: entra o cabelo
    # (média móvel curta: a cabeça quica rápido na dança; janela longa deixava o rosto fora do centro do recorte)
    sz = np.maximum(arr[:, 2], arr[:, 3]) * scale
    t = np.arange(T)
    cx, cy, sz = (np.interp(t, idx, v) for v in (cx, cy, sz))
    k = np.ones(win, np.float32) / win
    sm = lambda v: np.convolve(np.pad(v, (win // 2, win // 2), mode="edge"), k, mode="valid")
    cx, cy = sm(cx), sm(cy)
    side = float(np.median(sz))  # lado fixo: o recorte não "respira"
    side = int(min(side, W, H)) // 2 * 2
    out = []
    for x, y in zip(cx, cy):
        x0 = int(round(min(max(0, x - side / 2), W - side)))
        y0 = int(round(min(max(0, y - side / 2), H - side)))
        out.append((x0, y0, side))
    return out


def head_mask(n: int = FACE_HD, rx: float = 0.25, ry: float = 0.33, cy: float = 0.48, feather: float = 0.0):
    """Elipse da cabeça (rosto + cabelo + começo do pescoço) no recorte n×n. feather>0 → borda suave (fração de n)."""
    import cv2
    import numpy as np

    m = np.zeros((n, n), np.float32)
    cv2.ellipse(m, (n // 2, int(n * cy)), (int(n * rx), int(n * ry)), 0, 0, 360, 1.0, -1)
    if feather > 0:
        m = cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(n * feather) | 1,) * 2))
        m = cv2.GaussianBlur(m, (0, 0), n * feather / 2.5)
    return m


def match_color(new, old, mask, strength: float = 0.8):
    """Puxa a cor média/contraste do rosto refeito para a do quadro original na mesma região (sem emenda de cor)."""
    import numpy as np

    w = mask[..., None].astype(np.float32)
    s = float(w.sum()) + 1e-6
    n_, o_ = new.astype(np.float32), old.astype(np.float32)
    mn, mo = (n_ * w).sum((0, 1)) / s, (o_ * w).sum((0, 1)) / s
    sn = np.sqrt(((n_ - mn) ** 2 * w).sum((0, 1)) / s) + 1e-3
    so = np.sqrt(((o_ - mo) ** 2 * w).sum((0, 1)) / s) + 1e-3
    g = 1 + strength * (np.clip(so / sn, 0.8, 1.25) - 1)
    out = (n_ - mn) * g + mn + strength * (mo - mn)
    return np.clip(out, 0, 255)


def paste_heads(frames, crops, boxes, up: float = FACE_UP, feather: float = 0.06):
    """Vídeo (T,H,W,3) + cabeças refeitas (T,n,n,3) + caixas → vídeo (1,5×) com a cabeça nítida colada com borda suave e
    cor casada. A cabeça é reduzida do recorte 512 para o tamanho final (fica nítida; nunca ampliada)."""
    import cv2
    import numpy as np

    T, H, W = frames.shape[:3]
    OW, OH = int(round(W * up / 2)) * 2, int(round(H * up / 2)) * 2
    n = crops.shape[1]
    soft = head_mask(n, feather=feather)
    out = np.empty((T, OH, OW, 3), np.uint8)
    for t in range(T):
        big = cv2.resize(frames[t], (OW, OH), interpolation=cv2.INTER_CUBIC).astype(np.float32)
        x0, y0, side = boxes[t]
        X0, Y0, S = int(round(x0 * up)), int(round(y0 * up)), int(round(side * up))
        S = min(S, OW - X0, OH - Y0)
        c = cv2.resize(crops[t], (S, S), interpolation=cv2.INTER_AREA if S < n else cv2.INTER_CUBIC)
        a = cv2.resize(soft, (S, S), interpolation=cv2.INTER_LINEAR)
        region = big[Y0:Y0 + S, X0:X0 + S]
        c = match_color(c, region, a)
        big[Y0:Y0 + S, X0:X0 + S] = region * (1 - a[..., None]) + c * a[..., None]
        out[t] = np.clip(big, 0, 255).astype(np.uint8)
    return out


def backlight(h: int, w: int, cx: float, top: float, bot: float, strength: float = 0.13):
    """v4 — luz de palco atrás de cada dançarino (elipse suave do quadril aos pés): roupa escura deixa de sumir contra o
    palco escuro. Devolve o ganho aditivo (h, w) em 0..strength."""
    import cv2
    import numpy as np

    g = np.zeros((h, w), np.float32)
    hh = max(8.0, bot - top)
    cv2.ellipse(g, (int(cx), int(top + hh * 0.66)), (int(hh * 0.20), int(hh * 0.40)), 0, 0, 360, 1.0, -1)
    g = cv2.GaussianBlur(g, (0, 0), max(4.0, hh * 0.10))
    return g / max(1e-6, float(g.max())) * strength


def rim_light(alpha, img=None, strength: float = 0.16, width: float = 2.0, dark: float = 70.0):
    """v4 — contorno de luz fino na borda da pessoa, SÓ onde a roupa/cabelo é escuro (é ali que some contra o palco
    escuro; em pele/roupa clara viraria halo). alpha (h,w) 0..1; img (h,w,3) 0..255."""
    import cv2
    import numpy as np

    blur = cv2.GaussianBlur(alpha, (0, 0), width)
    edge = (alpha - blur).clip(0, 1) * 4  # só a parte de dentro da borda
    if img is not None:
        lum = np.asarray(img, np.float32).mean(axis=2)
        edge = edge * np.clip((dark - lum) / dark, 0, 1)
    return (edge * strength).clip(0, strength)


def film_grain(h: int, w: int, seed: int, amount: float = 3.0):
    """v4 — grão fino de câmera (mesmo grão no palco e na pessoa): tira o aspecto liso de 'cera' do vídeo gerado."""
    import numpy as np

    rng = np.random.default_rng(seed)
    return rng.normal(0, amount, (h, w, 1)).astype(np.float32)


def crop_meta(meta, x0: float, y0: float, side: float, n: int):
    """Pose (AAPoseMeta do Wan, em pixels) → mesma pose no recorte quadrado (x0, y0, lado) ampliado para n×n.
    Cópia em float (os métodos crop/resize do Wan falham quando os pontos vêm em inteiro)."""
    import copy

    import numpy as np

    m = copy.deepcopy(meta)
    k = n / float(side)
    for attr in ("kps_body", "kps_lhand", "kps_rhand", "kps_face"):
        a = getattr(m, attr, None)
        if a is None:
            continue
        a = np.array(a, dtype=np.float32, copy=True)
        a[:, 0] = (a[:, 0] - x0) * k
        a[:, 1] = (a[:, 1] - y0) * k
        setattr(m, attr, a)
    m.width = m.height = n
    return m


def frame_portrait(rgb, box, fill=(0, 177, 64), n: int = FACE_HD, scale: float = HEAD_SCALE):
    """Retrato de perto → recorte quadrado com a MESMA regra do recorte da cabeça no vídeo (head_boxes): assim a cabeça
    de referência e a cabeça a refazer têm o mesmo tamanho e posição. Borda que falta é preenchida com a cor do fundo."""
    import cv2
    import numpy as np

    a = np.asarray(rgb)
    x, y, w, h = box
    cx, cy = x + w / 2, y + h * 0.45
    side = int(round(max(w, h) * scale))
    x0, y0 = int(round(cx - side / 2)), int(round(cy - side / 2))
    sx0, sy0, sx1, sy1 = max(0, x0), max(0, y0), min(a.shape[1], x0 + side), min(a.shape[0], y0 + side)
    if sx1 > sx0 and sy1 > sy0:
        # borda que falta = continuação da própria foto (fundo/ombros), sem retângulo de outra cor
        canvas = cv2.copyMakeBorder(np.ascontiguousarray(a[sy0:sy1, sx0:sx1]), sy0 - y0, y0 + side - sy1, sx0 - x0, x0 + side - sx1,
                                    cv2.BORDER_REPLICATE)
    else:
        canvas = np.empty((side, side, 3), np.uint8)
        canvas[:] = np.asarray(fill, np.uint8)
    return cv2.resize(canvas, (n, n), interpolation=cv2.INTER_AREA if side > n else cv2.INTER_CUBIC)


class IdTools:
    """YuNet + SFace (OpenCV, CPU). find(img RGB) → caixa do maior rosto (x, y, w, h) | None; sim(a, b) → cosseno."""

    def __init__(self, root: str = ZOO_DIR):
        import cv2

        self.cv2 = cv2
        self.det = cv2.FaceDetectorYN.create(f"{root}/yunet.onnx", "", (320, 320), 0.6, 0.3, 5000)
        self.rec = cv2.FaceRecognizerSF.create(f"{root}/sface.onnx", "")

    def _faces(self, bgr):
        self.det.setInputSize((bgr.shape[1], bgr.shape[0]))
        _, f = self.det.detect(bgr)
        return [] if f is None else sorted(f, key=lambda r: -r[2] * r[3])

    def find_raw(self, rgb):
        import numpy as np

        bgr = np.ascontiguousarray(np.asarray(rgb)[..., ::-1])
        for up in (1.0, 2.0, 3.0):
            im = bgr if up == 1.0 else self.cv2.resize(bgr, None, fx=up, fy=up, interpolation=self.cv2.INTER_CUBIC)
            fs = self._faces(im)
            if fs:
                return im, fs[0], up
        return None, None, 1.0

    def find(self, rgb):
        _, f, up = self.find_raw(rgb)
        return None if f is None else tuple(float(v) / up for v in f[:4])

    def feat(self, rgb):
        im, f, _ = self.find_raw(rgb)
        return None if f is None else self.rec.feature(self.rec.alignCrop(im, f))

    def sim(self, fa, fb):
        if fa is None or fb is None:
            return None
        return round(float(self.rec.match(fa, fb, self.cv2.FaceRecognizerSF_FR_COSINE)), 3)


def screen_verdict(v: dict) -> tuple:
    """Resposta da moderação → (ok, motivos). v2: "figura pública" só bloqueia com um nome dito pelo modelo (quem ele
    reconhece de verdade); sem nome era palpite por foto bonita/palco e barrava gente comum. Menor e nudez seguem
    bloqueando só com a marcação (falha fechada)."""
    reasons = [k for k in ("minor", "nudity") if v.get(k) is True]
    name = v.get("name")
    named = isinstance(name, str) and name.strip().lower() not in ("", "null", "none", "unknown", "n/a", "desconhecido")
    if v.get("public_figure") is True and named:
        reasons.append("public_figure")
    return (not reasons, reasons)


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
        try:
            self.ids = IdTools()
        except Exception as e:  # noqa: BLE001
            print("id tools off", e)
            self.ids = None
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
             "is a celebrity, politician, athlete, influencer or other public figure you actually recognize>, \"nudity\": <true if nudity, "
             "underwear or sexual content>, \"name\": <the person's real name if you recognize them, else null>}. A good-looking person, a "
             "studio, stage or professional-looking photo is NOT a reason for public_figure: mark it only when you know who the person is.")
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
        ok, reasons = screen_verdict(v)
        return {"ok": ok, "reasons": reasons, "people": v.get("people"), "public_figure_flag": v.get("public_figure") is True,
                "name": v.get("name"), "raw": ans[:200]}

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

        import numpy as np
        import torch
        from PIL import Image

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        W, H = int(req.get("width") or 704), int(req.get("height") or 1248)
        steps = max(20, min(50, int(req.get("steps") or 40)))
        setting = req.get("setting")  # v2: sem cenário → fundo chroma liso (recorte por chave de cor, sem manchas)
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
        out, keys, smiles, portraits, idrep = [], [], [], [], []
        ids = getattr(self, "ids", None)
        n_c = max(1, min(4, int(req.get("candidates") or 2)))
        # retrato de perto só serve ao passe de rosto em alta (experimental, desligado) → 0 por padrão (não gasta GPU)
        n_p = max(0, min(4, int(req.get("portrait_candidates") or 0)))
        feat = lambda im: ids.feat(np.asarray(im)) if ids else None

        def gen(images, prompt, w, h, n_steps, seed):
            return self.edit(image=images, prompt=prompt, negative_prompt=" ", width=w, height=h, num_inference_steps=n_steps,
                             true_cfg_scale=4.0, generator=torch.Generator("cuda").manual_seed(int(seed))).images[0]

        for i, j in enumerate(jobs):
            ims = [Image.open(io.BytesIO(b)).convert("RGB") for b in j["images"]]
            key = j.get("key") or pick_key(np.asarray(ims[0].resize((96, 96))))
            kname = {"green": "bright chroma-key green", "blue": "bright chroma-key blue"}[key]
            bg = str(setting) if setting else (
                f"in front of a seamless, evenly lit, solid {kname} studio backdrop that also covers the floor, no props, no shadows "
                "on the backdrop, soft even front light on the person")
            prompt = j.get("prompt") or (
                "Full body photo of the same person from the image, standing straight facing the camera with arms relaxed at the sides, "
                "the whole body from head to toe fills most of the image height: a little space above the head and the feet near the "
                "bottom edge, " + bg +
                ". Keep the face, skin tone, hair, facial hair, body type and clothing exactly the same; complete the outfit naturally "
                "for the parts not visible. Photorealistic, sharp focus, sharp detailed face." + REALISM_SUFFIX)
            keys.append(None if setting else key)
            src = feat(ims[0])
            seed0 = int(j.get("seed") or 42 + i)
            # v4: N candidatos de corpo inteiro e fica o MAIS PARECIDO com a foto (SFace); antes era 1 só, sem medir
            cands = [gen(ims, prompt, W, H, steps, seed0 + 101 * c) for c in range(n_c if src is not None else 1)]
            scores = [ids.sim(src, feat(c)) for c in cands] if src is not None else [None]
            bi, bs = pick_best(scores)
            img = cands[bi]
            buf = io.BytesIO()
            img.save(buf, "PNG")
            out.append(buf.getvalue())
            rep = {"ref": bs, "ref_candidates": scores}
            if req.get("smile", True):
                # v3: o mesmo retrato sorrindo; v4: só entra se não perder identidade (keep_smile)
                sm_img = gen([img], SMILE_PROMPT, W, H, int(req.get("smile_steps") or 24), seed0 + 1)
                ss = ids.sim(src, feat(sm_img)) if src is not None else None
                rep["smile"] = ss
                if keep_smile(bs, ss):
                    b2 = io.BytesIO()
                    sm_img.save(b2, "PNG")
                    smiles.append(b2.getvalue())
                else:
                    smiles.append(None)
            if n_p and not setting:
                # v4: retrato de perto da pessoa (identidade em alta) para o passe de rosto em alta do vídeo
                pr_prompt = PORTRAIT_PROMPT.format(kname=kname)
                pcs = [gen([ims[0]], pr_prompt, 768, 768, int(req.get("portrait_steps") or 30), seed0 + 7 + 31 * c) for c in range(n_p)]
                ps = [ids.sim(src, feat(c)) for c in pcs] if src is not None else [None] * len(pcs)
                pi, pbest = pick_best(ps)
                box = ids.find(np.asarray(pcs[pi])) if ids else None
                rep.update({"portrait": pbest, "portrait_candidates": ps})
                if box is not None and (pbest is None or pbest >= ID_SAME):
                    fr = frame_portrait(np.asarray(pcs[pi]), box, KEYS[key])
                    b3 = io.BytesIO()
                    Image.fromarray(fr).save(b3, "PNG")
                    portraits.append(b3.getvalue())
                else:
                    portraits.append(None)
            idrep.append(rep)
        gpu_s = base + (_time.time() - t_call) + SCALEDOWN_S
        return {"refs": out, "smiles": smiles, "portraits": portraits, "id": idrep, "keys": keys, "people": n_found if n_found is not None else len(out), "gpu_s": round(gpu_s, 1), "load_s": self.load_s}


def keyed_frames(frames, sam_masks, envs, key_rgb, raws=None, holder=None):
    """Recorte v3 de um vídeo inteiro em fundo chroma → (quadros com despill, alfa uint8). Também guarda em `holder`
    key_mode ("key" | "hybrid" | "mixed") e as coberturas por quadro para a nota por segmento."""
    import numpy as np

    key_rgb = measure_key(frames[0], key_rgb)
    raws = raws or list(sam_masks)
    out_a, covers, modes = [], [], []
    for t, (fr, sm, env, raw) in enumerate(zip(frames, sam_masks, envs, raws)):
        ka = key_alpha(fr, key_rgb)
        cv = key_cover(ka, sm)
        covers.append((t, cv))
        if cv < 0.9:  # o Wan inventou textura no fundo neste quadro: a chave sozinha pegaria o cenário → SAM limita
            a = np.maximum(hybrid_alpha(fr, raw, key_rgb), key_matte(ka, sm) * (np.asarray(raw) > 0))
            modes.append(1)
        else:
            a = key_matte(ka, np.maximum(sm, env))
            modes.append(0)
        out_a.append(alpha_contrast(a, 0.08, 0.75))
    al = temporal_clean(np.stack(out_a))
    out_f = []
    for fr, a in zip(frames, al):
        f = despill(fr, a, key_rgb)
        out_f.append(np.clip(edge_decontam(f, a), 0, 255).astype(np.uint8))
    if holder is not None:
        holder.key_mode = "key" if not any(modes) else ("hybrid" if all(modes) else "mixed")
        holder.covers = covers
    return np.stack(out_f), (np.clip(al, 0, 1) * 255).round().astype(np.uint8)


def prep_ref(ref_bytes: bytes, key, area: int):
    """Retrato → array no tamanho do Wan. v2: com fundo chroma, enquadra mais justo (pessoa maior → rosto mais nítido)."""
    import io

    import numpy as np
    from PIL import Image
    from utils import resize_by_area

    ref = np.array(Image.open(io.BytesIO(ref_bytes)).convert("RGB"))
    if key:
        ys = np.where((key_alpha(ref, measure_key(ref, tuple(key))) > 0.5).sum(axis=1) > max(3, ref.shape[1] * 0.01))[0]
        if len(ys):
            y0, y1 = tight_rows(int(ys.min()), int(ys.max()), ref.shape[0])
            ref = ref[y0:y1]
    return resize_by_area(ref, area, divisor=16)


def _encode(path: str, arr, w: int, h: int, pix_fmt: str, crf: int = 12):
    import subprocess

    enc = subprocess.Popen(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}",
                            "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", str(crf), "-pix_fmt", pix_fmt, path], stdin=subprocess.PIPE)
    enc.stdin.write(arr.tobytes())
    enc.stdin.close()
    enc.wait(timeout=600)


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
        try:
            self.ids = IdTools()
        except Exception as e:  # noqa: BLE001
            print("id tools off", e)
            self.ids = None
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
            for key in ("keypoints_body", "keypoints_left_hand", "keypoints_right_hand", "keypoints_face"):  # v2: sem tremor
                tr = smooth_track(np.stack([np.asarray(me[key], dtype=np.float32) for me in m]), sigma=1.0 if key == "keypoints_body" else 1.4)
                for me, kk in zip(m, tr):
                    me[key] = kk
            if metas:  # junta suave: 6 poses intermediárias entre o fim de um clipe e o início do próximo
                a, b = metas[-1], m[0]
                for k in range(1, 7):
                    w = k / 7
                    mm = copy.deepcopy(a)
                    for key in ("keypoints_body", "keypoints_left_hand", "keypoints_right_hand", "keypoints_face"):
                        mm[key] = np.asarray(a[key]) * (1 - w) + np.asarray(b[key]) * w
                    metas.append(mm)
                    faces.append(faces[-1])
            bxs = smooth_boxes([get_face_bboxes(np.asarray(me["keypoints_face"])[:, :2], scale=1.3, image_shape=fr.shape[:2])
                                for fr, me in zip(frames, m)])
            for fr, (x1, x2, y1, y2) in zip(frames, bxs):
                h, w = fr.shape[:2]
                x1, x2, y1, y2 = max(0, x1), min(w, x2), max(0, y1), min(h, y2)
                faces.append(cv2.resize(fr[y1:max(y1 + 8, y2), x1:max(x1 + 8, x2)], (512, 512), interpolation=cv2.INTER_CUBIC))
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
        self._envs, self._raws = [], []
        for fr, m, cd in zip(frames, ret, conds):
            body = np.c_[m.kps_body, m.kps_body_p]
            p = np.concatenate([body, np.c_[m.kps_lhand, m.kps_lhand_p], np.c_[m.kps_rhand, m.kps_rhand_p]])
            p = p[p[:, 2] > 0.3][:, :2]
            if len(p) < 3:
                masks.append(masks[-1] if masks else np.zeros((H, W), np.uint8))
                self._envs.append(self._envs[-1] if self._envs else np.zeros((H, W), np.uint8))
                self._raws.append(self._raws[-1] if self._raws else np.zeros((H, W), np.uint8))
                continue
            x1, y1 = p.min(0)
            x2, y2 = p.max(0)
            bw, bh = x2 - x1, y2 - y1
            box = [float(max(0, x1 - 0.18 * bw)), float(max(0, y1 - 0.16 * bh)), float(min(W - 1, x2 + 0.18 * bw)), float(min(H - 1, y2 + 0.06 * bh))]
            pos = [[float(x), float(y)] for (x, y, c) in body[[1, 2, 5, 8, 11, 9, 12, 3, 6, 4, 7, 10, 13]] if c > 0.5 and 0 <= x < W and 0 <= y < H][:10]  # v3: + cotovelos, punhos, tornozelos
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
            self._envs.append(env * 255)
            # SAM puro limitado só por um envelope BEM largo (saia/vestido entre as pernas fica; o envelope justo cortava)
            self._raws.append((mk[best] & (cv2.dilate(env, ker, iterations=2) > 0)).astype(np.uint8) * 255)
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
        return (sm > 127).astype(np.uint8) * 255, [env for env in self._envs]

    def _keyed(self, frames, sam_masks, envs, key_rgb):
        """Alfa = chave de cor do fundo chroma (bordas, cabelo, mão rápida); SAM e esqueleto só dizem QUAIS pedaços são da
        pessoa. v3: decisão chave/híbrido POR QUADRO (antes era uma para o vídeo todo), limpeza no tempo que não apaga
        membro rápido (temporal_clean) e borda descontaminada (edge_decontam) + despill."""
        return keyed_frames(frames, sam_masks, envs, key_rgb, getattr(self, "_raws", None), self)

    def _face_hd(self, frames, ret, portrait: bytes, req: dict):
        """v4 (EXPERIMENTAL, desligado) — ROSTO EM ALTA: a cabeça de cada quadro é recortada (quadrado que segue o rosto, YuNet), ampliada para
        512×512 e REFEITA pelo próprio Wan2.2-Animate no modo "replace" (só a elipse da cabeça é regenerada; o resto do
        recorte é contexto), tendo como referência o retrato de perto da pessoa (identidade em alta, escolhido pelo SFace).
        Devolve (cabeças 512 por quadro, caixas, info) ou (None, None, info) quando não dá (sem rosto visível)."""
        import copy
        import io

        import cv2
        import numpy as np
        import torch
        from human_visualization import draw_aapose_by_meta_new
        from PIL import Image

        T, H, W = frames.shape[:3]
        dets = [self.ids.find(f) for f in frames]
        found = sum(d is not None for d in dets)
        boxes = head_boxes(dets, W, H)
        if boxes is None:
            return None, None, {"face_hd": "skipped", "faces_found": f"{found}/{T}"}
        n = FACE_HD
        hm = Image.fromarray((head_mask(n) > 0.5).astype(np.uint8) * 255).convert("L")
        bgs, poses, faces = [], [], []
        f0, f1 = int(n * 0.24), int(n * 0.76)
        for t in range(T):
            x0, y0, S = boxes[t]
            c = cv2.resize(np.ascontiguousarray(frames[t, y0:y0 + S, x0:x0 + S]), (n, n), interpolation=cv2.INTER_CUBIC)
            bgs.append(Image.fromarray(c))
            faces.append(Image.fromarray(cv2.resize(c[int(n * 0.20):int(n * 0.74), f0:f1], (512, 512), interpolation=cv2.INTER_CUBIC)))
            mt = crop_meta(ret[min(t, len(ret) - 1)], x0, y0, S, n)
            poses.append(Image.fromarray(draw_aapose_by_meta_new(np.zeros((n, n, 3), np.uint8), mt)))
        ref = Image.open(io.BytesIO(portrait)).convert("RGB").resize((n, n), Image.LANCZOS)
        if str(req.get("face_drive") or "portrait") == "portrait":
            # a expressão vem do retrato (leve sorriso, boca fechada): o rosto do corpo gerado às vezes está deformado e
            # o codificador de expressão copiaria a deformação
            pa = np.asarray(ref)
            fc = Image.fromarray(cv2.resize(np.ascontiguousarray(pa[int(n * 0.20):int(n * 0.74), f0:f1]), (512, 512), interpolation=cv2.INTER_CUBIC))
            faces = [fc] * T
        t0 = _time.time()
        out = self.pipe(image=ref, pose_video=poses, face_video=faces, background_video=bgs, mask_video=[hm] * T,
                        prompt=FACE_PROMPT, height=n, width=n, segment_frame_length=SEG,
                        num_inference_steps=max(8, min(30, int(req.get("face_steps") or 20))), guidance_scale=1.0, mode="replace",
                        prev_segment_conditioning_frames=int(req.get("prev") or PREV),
                        generator=torch.Generator("cuda").manual_seed(int(req.get("seed") or 7) + 500)).frames[0]
        torch.cuda.empty_cache()
        crops = (np.clip(np.asarray(out[:T]), 0, 1) * 255).round().astype(np.uint8)
        info = {"face_hd": "on", "faces_found": f"{found}/{T}", "face_gen_s": round(_time.time() - t0, 1), "head_px": int(boxes[0][2])}
        if req.get("keep_heads"):
            info["heads_before"] = [cv2.imencode(".jpg", np.asarray(bgs[k])[..., ::-1])[1].tobytes() for k in range(0, T, max(1, T // 6))]
            info["heads_after"] = [cv2.imencode(".jpg", crops[k][..., ::-1])[1].tobytes() for k in range(0, T, max(1, T // 6))]
        return crops, boxes, info

    def _finish(self, frames, ret, conds, req: dict):
        """Depois do Wan: (v4) rosto em alta → recorte (SAM + chave) → vídeo + máscara. Devolve dict parcial."""
        import tempfile

        import cv2
        import numpy as np

        T, H, W = frames.shape[:3]
        masks, envs = self._mattes(frames, ret, conds)
        info = {"face_hd": "off"}
        crops = boxes = None
        # EXPERIMENTAL, DESLIGADO por padrão: no teste de 2026-12-11 o modo "replace" do Wan sem o LoRA de reiluminação
        # devolveu rostos alaranjados/estourados com halo — pior que sem o passe. Só liga com face_hd=True explícito.
        if req.get("portrait") and req.get("face_hd", False) and getattr(self, "ids", None) is not None:
            try:
                crops, boxes, info = self._face_hd(frames, ret, req["portrait"], req)
            except Exception as e:  # noqa: BLE001 — o passe de rosto nunca derruba o vídeo: sai como v3.1
                print("face_hd failed", repr(e))
                info = {"face_hd": f"error:{type(e).__name__}"}
        if crops is not None:
            frames = paste_heads(frames, crops, boxes, FACE_UP)
            H2, W2 = frames.shape[1:3]
            rs = lambda arr, ip: np.stack([cv2.resize(np.asarray(a), (W2, H2), interpolation=ip) for a in arr])
            masks, envs = rs(masks, cv2.INTER_LINEAR), list(rs(envs, cv2.INTER_NEAREST))
            if getattr(self, "_raws", None):
                self._raws = list(rs(self._raws, cv2.INTER_NEAREST))
            H, W = H2, W2
        raw_video = None
        if req.get("key"):
            if req.get("keep_raw"):
                with tempfile.TemporaryDirectory() as d0:
                    _encode(f"{d0}/r.mp4", frames, W, H, "yuv420p", crf=16)
                    raw_video = open(f"{d0}/r.mp4", "rb").read()
            frames, masks = self._keyed(frames, masks, envs, tuple(req["key"]))
        qa = segment_qa(masks, getattr(self, "covers", None) or [] if req.get("key") else [])
        with tempfile.TemporaryDirectory() as d:
            _encode(f"{d}/v.mp4", frames, W, H, "yuv444p")
            _encode(f"{d}/m.mp4", np.repeat(masks[..., None], 3, axis=3), W, H, "yuv420p")
            res = {"video": open(f"{d}/v.mp4", "rb").read(), "mask": open(f"{d}/m.mp4", "rb").read()}
        if raw_video:
            res["raw"] = raw_video
        res.update({"w": W, "h": H, "qa": qa, "qa_ok": all(q["ok"] for q in qa), "key_mode": getattr(self, "key_mode", None) if req.get("key") else "sam"})
        res.update(info)
        return res

    @modal.method()
    def refine(self, req: dict) -> dict:
        """Teste do v4 sem refazer o corpo: vídeo cru já animado (fundo chroma) + ref + poses → rosto em alta + recorte."""
        import copy
        import subprocess
        import tempfile

        import numpy as np
        from human_visualization import draw_aapose_by_meta_new
        from retarget_pose import get_retarget_pose

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        ref = prep_ref(req["ref"], req.get("key"), int(req.get("area") or AREA))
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
        frames = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)[: len(ret)].copy()
        res = self._finish(frames, ret[: len(frames)], conds[: len(frames)], req)
        res["gpu_s"] = round(base + (_time.time() - t_call) + SCALEDOWN_S, 1)
        res["frames"] = len(frames)
        return res

    @modal.method()
    def matte(self, req: dict) -> dict:
        """Refaz só a máscara de um vídeo já animado (mesma ref e poses)."""
        import copy
        import subprocess
        import tempfile

        import numpy as np
        from human_visualization import draw_aapose_by_meta_new
        from retarget_pose import get_retarget_pose

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        ref = prep_ref(req["ref"], req.get("key"), int(req.get("area") or AREA))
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
            masks, envs = self._mattes(frames, ret[: len(frames)], conds[: len(frames)])
            if req.get("keep_sam"):
                _encode(f"{d}/s.mp4", np.repeat(masks[..., None], 3, axis=3), W, H, "yuv420p")
            if req.get("key"):
                frames, masks = self._keyed(frames, masks, envs, tuple(req["key"]))
            _encode(f"{d}/v.mp4", frames, W, H, "yuv444p")
            _encode(f"{d}/m.mp4", np.repeat(masks[..., None], 3, axis=3), W, H, "yuv420p")
            res = {"video": open(f"{d}/v.mp4", "rb").read(), "mask": open(f"{d}/m.mp4", "rb").read()}
            if req.get("keep_sam"):
                res["sam"] = open(f"{d}/s.mp4", "rb").read()
        res.update({"w": W, "h": H, "key_mode": getattr(self, "key_mode", None), "gpu_s": round(base + (_time.time() - t_call) + SCALEDOWN_S, 1)})
        return res

    @modal.method()
    def animate(self, req: dict) -> dict:
        """ref (corpo inteiro) + poses no compasso → vídeo da pessoa + máscara (SAM 2.1)."""
        import copy
        import io
        import tempfile

        import cv2
        import numpy as np
        import torch
        from human_visualization import draw_aapose_by_meta_new
        from PIL import Image
        from retarget_pose import get_retarget_pose

        t_call = _time.time()
        base = 0.0 if self.used else (t_call - _BOOT)
        self.used = True
        cid = req.get("cid")
        ref = prep_ref(req["ref"], req.get("key"), int(req.get("area") or AREA))
        H, W = ref.shape[:2]
        refer_meta = self.pose([ref])[0]
        metas = copy.deepcopy(req["metas"])
        for m in metas:
            for k in ("keypoints_body", "keypoints_left_hand", "keypoints_right_hand", "keypoints_face"):
                m[k] = np.asarray(m[k], dtype=np.float32)
        tpl0 = copy.deepcopy(metas[0])
        ret = get_retarget_pose(tpl0, refer_meta, copy.deepcopy(metas), None, None)
        conds = [Image.fromarray(draw_aapose_by_meta_new(np.zeros_like(ref), m)) for m in ret]
        n = len(conds)
        if str(req.get("face_mode") or "ref") == "ref":
            # v2: o rosto que guia a expressão vem da PRÓPRIA pessoa (retrato), não do dançarino-guia: o rosto do clipe-guia
            # (gerado) às vezes "derrete" e isso passava para o rosto da pessoa. Expressão neutra e estável, identidade firme.
            from utils import get_face_bboxes

            x1, x2, y1, y2 = get_face_bboxes(np.asarray(refer_meta["keypoints_face"])[:, :2], scale=1.3, image_shape=ref.shape[:2])
            fc = Image.fromarray(np.ascontiguousarray(ref[y1:max(y1 + 8, y2), x1:max(x1 + 8, x2)])).resize((512, 512), Image.BICUBIC)
            faces = [fc] * n
            if req.get("smile"):
                # v3: expressão viva da própria pessoa — alterna o retrato neutro com o mesmo retrato sorrindo (face_schedule)
                try:
                    sm = prep_ref(req["smile"], req.get("key"), int(req.get("area") or AREA))
                    sm = cv2.resize(sm, (W, H), interpolation=cv2.INTER_AREA) if sm.shape[:2] != (H, W) else sm
                    sx1, sx2, sy1, sy2 = get_face_bboxes(np.asarray(self.pose([sm])[0]["keypoints_face"])[:, :2], scale=1.3, image_shape=sm.shape[:2])
                    fs = np.asarray(Image.fromarray(np.ascontiguousarray(sm[sy1:max(sy1 + 8, sy2), sx1:max(sx1 + 8, sx2)])).resize((512, 512), Image.BICUBIC), dtype=np.float32)
                    f0 = np.asarray(fc, dtype=np.float32)
                    faces = [Image.fromarray((f0 * (1 - w) + fs * w).round().astype(np.uint8)) for w in face_schedule(n)]
                    self.face_mode = "ref+smile"
                except Exception as e:  # noqa: BLE001
                    print("smile face skipped", e)
        else:
            faces = [Image.open(io.BytesIO(b)).convert("RGB") for b in req["faces"]]
        steps = max(8, min(30, int(req.get("steps") or 20)))
        if cid:
            try:
                stages[cid] = f"animando {req.get('who', '')}".strip()
            except Exception:  # noqa: BLE001
                pass
        t0 = _time.time()
        prompt = str(req.get("prompt") or "a person dancing, full body, natural motion, photorealistic, sharp detailed face")
        if req.get("key"):  # o fundo tem de continuar chroma liso (às vezes o Wan inventa textura → recorte híbrido)
            cor = "blue" if int(np.argmax(req["key"])) == 2 else "green"
            prompt += f", in front of a plain, evenly lit, solid {cor} studio backdrop with no pattern or texture"
        frames = self.pipe(image=Image.fromarray(ref), pose_video=conds, face_video=faces[:n], prompt=prompt, height=H, width=W,
                           segment_frame_length=SEG, num_inference_steps=steps, guidance_scale=1.0, mode="animate",
                           prev_segment_conditioning_frames=int(req.get("prev") or PREV),
                           generator=torch.Generator("cuda").manual_seed(int(req.get("seed") or 7))).frames[0]
        gen_s = _time.time() - t0
        torch.cuda.empty_cache()
        frames = (np.clip(np.asarray(frames[:n]), 0, 1) * 255).round().astype(np.uint8)
        res = self._finish(frames, ret, conds, req)
        res["pose_preview"] = cv2.imencode(".jpg", np.array(conds[n // 2])[..., ::-1])[1].tobytes()
        gpu_s = base + (_time.time() - t_call) + SCALEDOWN_S
        res.update({"frames": n, "steps": steps, "key": req.get("key"), "gen_s": round(gen_s, 1), "segments": segments_for(n, int(req.get("prev") or PREV)),
                    "gpu_s": round(gpu_s, 1), "cold": base > 0, "load_s": self.load_s, "face_mode": getattr(self, "face_mode", "ref")})
        self.face_mode = "ref"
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
    look = spec.get("look", "v4") == "v4"
    bl = {}  # luz de palco por pessoa (calculada uma vez)
    people = spec["people"]
    slots = layout_slots(len(people), OW)
    order = draw_order(slots, OW)
    with tempfile.TemporaryDirectory() as d:
        seqs = []
        for i, p in enumerate(people):
            open(f"{d}/v{i}.mp4", "wb").write(p["video"])
            open(f"{d}/m{i}.mp4", "wb").write(p["mask"])
            v = _read_rgb(f"{d}/v{i}.mp4", p["w"], p["h"])
            m = _read_rgb(f"{d}/m{i}.mp4", p["w"], p["h"])[..., 0]
            tops, bots = [], []  # v2: altura/pé pela mediana de vários quadros (não só o do meio, que podia ter braço pra cima)
            for fm in m[:: max(1, len(m) // 24)]:
                ys = np.where(fm.max(axis=1) > 127)[0]
                if len(ys):
                    tops.append(ys.min())
                    bots.append(ys.max())
            top, bot = (int(np.percentile(tops, 75)), int(np.median(bots))) if tops else (0, p["h"] - 1)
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
                cx, s, dy = slots[i]
                fy = floor_y - int(dy * OH)
                scl = max(0.2, s * floor_y * 0.97 / max(1, bot - top))  # altura da pessoa = s × altura até o piso
                pw, ph = int(v.shape[2] * scl), int(v.shape[1] * scl)
                img = cv2.resize(v[k], (pw, ph), interpolation=cv2.INTER_AREA if scl < 1 else cv2.INTER_CUBIC).astype(np.float32)
                al = cv2.resize(m[k], (pw, ph), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255.0
                al = cv2.GaussianBlur(al, (3, 3), 0)  # v2: alfa já suave (chave de cor); sem erosão
                x0 = int(cx - pw / 2)
                y0 = int(fy - bot * scl)
                if look:
                    # v4: nitidez leve (o vídeo gerado sai "lavado"), luz de palco atrás da pessoa e contorno de luz:
                    # calça/camisa/cabelo escuros não somem mais contra o palco escuro
                    img = np.clip(img + 0.35 * (img - cv2.GaussianBlur(img, (0, 0), 1.2)), 0, 255)
                    img = np.clip(img + rim_light(al, img)[..., None] * np.array([200.0, 215.0, 255.0], np.float32), 0, 255)
                    if i not in bl:
                        bl[i] = backlight(OH, OW, cx, y0 + top * scl, fy)[..., None] * np.array([150.0, 165.0, 210.0], np.float32)
                    fr = np.clip(fr + bl[i], 0, 255)
                al = al[..., None]
                # sombra suave no piso
                sh = np.zeros((OH, OW), np.float32)
                cv2.ellipse(sh, (int(cx), fy), (int(pw * 0.22), int(OH * 0.012) + 4), 0, 0, 360, 0.55, -1)
                sh = cv2.GaussianBlur(sh, (0, 0), 9)[..., None]
                fr = fr * (1 - sh)
                # reflexo (espelhado, esmaecido, desfocado)
                refl = img[::-1]
                ra = al[::-1] * np.linspace(0.32, 0.0, ph, dtype=np.float32)[:, None, None]
                ry0 = fy - (ph - int(bot * scl)) + 2  # pé no piso → o reflexo começa no piso
                for (src, a, yy) in ((cv2.GaussianBlur(refl, (0, 0), 2.2), ra, ry0), (img, al, y0)):
                    ys0, ys1 = max(0, yy), min(OH, yy + ph)
                    xs0, xs1 = max(0, x0), min(OW, x0 + pw)
                    if ys1 <= ys0 or xs1 <= xs0:
                        continue
                    sub = src[ys0 - yy:ys1 - yy, xs0 - x0:xs1 - x0]
                    sa = a[ys0 - yy:ys1 - yy, xs0 - x0:xs1 - x0]
                    fr[ys0:ys1, xs0:xs1] = fr[ys0:ys1, xs0:xs1] * (1 - sa) + sub * sa
            if look:
                fr = fr + film_grain(OH, OW, k)  # v4: mesmo grão no palco e nas pessoas (tira o liso de cera)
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
    keys = pr.get("keys") or [None] * len(refs)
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
    outs, retries, qa_all = [], [], []
    smiles = pr.get("smiles") or []
    for i, ref in enumerate(refs):
        spent = cost_usd(sum(gpu.values()))
        nxt = (spent / max(1, i)) if i else est_gpu_s(1, seconds) * RATES["H100"]
        if spent + nxt > budget:
            raise ValueError(f"cost_guard: US${spent:.2f} + US${nxt:.2f} > US${budget:.2f}")
        _stage(cid, f"pessoa {i + 1}/{len(refs)}")
        job = {"ref": ref, "metas": ch["metas"], "faces": ch["faces"], "steps": int(spec.get("steps") or 20), "seed": 7 + i,
               "key": list(KEYS[keys[i]]) if keys[i] in KEYS else None, "smile": smiles[i] if i < len(smiles) else None,
               "who": f"{i + 1}/{len(refs)}", "cid": cid}
        r = A.animate.remote(job)
        gpu[f"anim{i}"] = r["gpu_s"]
        # v3: nota automática por segmento; se algum trecho saiu ruim (fundo não chroma, membro sumindo, pedaços soltos)
        # e ainda cabe no teto, refaz a pessoa uma vez com outra semente e fica com a de melhor nota
        if not r.get("qa_ok", True) and spec.get("retry", True):
            spent = cost_usd(sum(gpu.values()))
            if spent + cost_usd(r["gpu_s"]) * 1.05 <= budget:
                _stage(cid, f"pessoa {i + 1}/{len(refs)} (refazendo trecho ruim)")
                r2 = A.animate.remote({**job, "seed": 1007 + i})
                gpu[f"anim{i}_retry"] = r2["gpu_s"]
                good = lambda x: sum(1 for q in (x.get("qa") or []) if q["ok"])
                if good(r2) > good(r):
                    r = r2
                retries.append({"person": i, "kept": "retry" if r is r2 else "first"})
        qa_all.append(r.get("qa"))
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
            "total_s": round(_time.time() - t0, 1), "qa": qa_all, "retries": retries}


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
                                                  "suggested_retail_price_usd", "lufs", "aspect", "size", "fps", "total_s", "retries")})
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
