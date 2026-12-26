"""KYC no celular — parte do navd (template vertal-browser). Doc: docs/VERTAL-KYC-CELULAR.md

Espelho de supabase/functions/_shared/kycHandoff.ts (detecção) + o que só o sandbox faz:
  * sonda FIXA e só leitura da página (KYC_PROBE_JS, mesmo modelo do MEDIA_JS: nada vindo de fora roda);
  * pausa do agente numa etapa de verificação de identidade (pedido "kyc" pendente);
  * colocar no <input type=file> da página o arquivo que o usuário mandou pelo celular (DOM.setFileInputFiles).

Regra dura: NUNCA injetar/emular câmera. Este módulo não mexe em getUserMedia, não cria MediaStream,
não liga câmera virtual. Etapa só com câmera ao vivo → o usuário conclui no próprio celular.

Tudo aqui só roda depois de POST /kyc/arm {enabled:true}, que o Worker só manda para quem tem a flag
VERTAL_KYC_HANDOFF (VERTAL_GPU_CONFIG). Sem arm: nenhuma sonda, nenhuma pausa, nenhuma ferramenta nova.
"""
from __future__ import annotations

import base64
import os
import re
import shutil
import tempfile
import time
import unicodedata
import uuid
from typing import Any
from urllib.parse import urlparse

# ── Fornecedores (mesmos domínios do TS) ─────────────────────────────────────
KYC_VENDOR_DOMAINS: dict[str, tuple[str, list[str]]] = {
    "unico": ("Unico", ["unico.io", "unico.app", "acessodigital.com.br", "unicocheck.com"]),
    "idwall": ("idwall", ["idwall.co", "idwall.com.br"]),
    "onfido": ("Onfido", ["onfido.com", "onfido.app"]),
    "veriff": ("Veriff", ["veriff.com", "veriff.me"]),
    "sumsub": ("Sumsub", ["sumsub.com", "sumsub.io"]),
    "persona": ("Persona", ["withpersona.com"]),
    "jumio": ("Jumio", ["jumio.com", "jumio.ai", "netverify.com"]),
    "caf": ("CAF", ["caf.io", "combateafraude.com"]),
}

LIVENESS_RE = re.compile(r"\b(prova de vida|liveness|reconhecimento facial|biometria facial|verificacao facial|face ?match|face verification|facial verification|prueba de vida|verificacion facial|reconocimiento facial|mova (a|sua) cabeca|move your head|gire (a|sua) cabeca|piscar|blink)\b")
SELFIE_RE = re.compile(r"\b(selfie|foto do (seu )?rosto|foto de (seu )?rosto|take a selfie|tire uma selfie|tome una selfie|hazte una selfie|photo of your face)\b")
DOC_RE = re.compile(r"\b(envie (o |seu |a |sua )?(documento|rg|cnh|passaporte)|foto do (seu )?documento|frente do (seu )?documento|verso do (seu )?documento|documento de identidade|documento com foto|carteira de motorista|upload (your|an?) (id|identity document|document|passport|driver'?s licen[cs]e)|photo of your (id|document|passport)|front of your (id|document)|back of your (id|document)|identity document|sube (tu|su) documento|foto de (tu|su) documento|documento de identidad|parte frontal|reverso del documento)\b")
IDENTITY_RE = re.compile(r"\b(verifique sua identidade|verificacao de identidade|confirme sua identidade|validacao de identidade|verify your identity|identity verification|confirm your identity|kyc|verifica tu identidad|verificacion de identidad|confirma tu identidad)\b")
CAMERA_RE = re.compile(r"\b(permit(a|ir) (o )?acesso a camera|permita a camera|allow (access to )?(your )?camera|camera access|camera permission|habilite (a )?camera|ative (a )?camera|permite (el )?acceso a la camara|activa (tu|la) camara|use (a|sua) camera|use your camera|usar la camara)\b")
DOC_ACCEPT_RE = re.compile(r"image/|\.jpe?g|\.png|\.heic|\.webp|application/pdf|\.pdf")

KYC_WAIT_S = 600  # mesmo teto do link curto (10 min)
# O "arm" vence sozinho: o Worker renova a cada ~2 min enquanto o cartão está aberto e a flag está ligada.
# Flag desligada (rollback) ou cartão fechado → em até 6 min o navd para de pausar e solta uma pausa aberta.
ARM_TTL_S = 6 * 60
SANDBOX_FILE_TTL_S = 15 * 60
MAX_FILE_BYTES = 4 * 1024 * 1024
ALLOWED_MIME = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif", "application/pdf": "pdf"}

KYC_RULE = (
    "Verificação de identidade (KYC): se o site pedir selfie, prova de vida, foto de documento ou abrir a câmera, "
    "chame request_kyc_handoff e espere — o usuário conclui no PRÓPRIO celular. Nunca tente usar câmera, nunca envie "
    "arquivo por conta própria e nunca tente contornar a verificação. Depois que o usuário concluir, observe a página de novo. "
    "Campo de arquivo que o celular já preencheu: NÃO mexa nele (não digite, não limpe, não clique nele, não envie outro arquivo); "
    "siga direto para o próximo passo. O botão final (Continuar/Enviar) pede a confirmação do usuário."
)

# Depois que o celular colocou o arquivo: o agente não pode mexer no campo (o input/clear apagava o arquivo).
# Mais que isto de tentativas bloqueadas seguidas → o agente para com uma frase clara (nada de laço).
FIELD_GUARD_MAX_HITS = 3
# Uma passagem encerrada (cancelada/vencida/falha) não reabre sozinha na mesma página neste intervalo:
# evita o 2º cartão aberto pelo próprio agente/chat logo depois do fim (o usuário pede de novo quando quiser).
# Só vale para o cartão: na MESMA tarefa o agente para; numa tarefa NOVA o cartão só não reabre sozinho,
# a tarefa nova nunca para por causa da passagem anterior (e se ela nomeia outro site, o intervalo é esquecido).
REOPEN_COOLDOWN_S = 45
TASK_URL_RE = re.compile(r"(?:https?://)?((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24})(?=[/:?#\s\)\]\"'.,;!]|$)", re.I)
# Quantas vezes o navd recoloca o arquivo se a página (ou o agente) esvaziar o campo.
MAX_REAPPLY = 2
SUBMIT_RE = re.compile(r"\b(continuar|continue|prosseguir|proximo|proxima|avancar|next|enviar|envie|send|submit|submeter|confirmar|confirm|concluir|finalizar|finish|verificar|verify|validar|validate|salvar|save|seguir|siguiente|continuar con)\b")
FILE_PICK_RE = re.compile(r"\b(escolher arquivo|selecionar arquivo|choose file|choose files|browse|procurar|seleccionar archivo|elegir archivo|nenhum arquivo escolhido|no file chosen)\b")


def normalize(s: Any) -> str:
    s = unicodedata.normalize("NFD", str(s or ""))
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", s.lower()).strip()


def host_of(url: Any) -> str:
    try:
        return (urlparse(str(url or "")).hostname or "").lower()
    except Exception:
        return ""


def vendor_for_host(host: str) -> dict | None:
    h = (host or "").lower().rstrip(".")
    if not h:
        return None
    for vid, (name, domains) in KYC_VENDOR_DOMAINS.items():
        if any(h == d or h.endswith("." + d) for d in domains):
            return {"id": vid, "name": name}
    return None


def detect_kyc(probe: dict | None) -> dict:
    """Mesmo critério do detectKycStep (TS): só sinal forte pausa o agente."""
    none = {"detected": False, "kind": None, "vendor": None, "liveCameraOnly": False, "slots": 0}
    if not isinstance(probe, dict):
        return none
    url = str(probe.get("url") or "")
    text = normalize(f"{probe.get('title') or ''} {str(probe.get('text') or '')[:6000]}")
    frames = [f for f in (probe.get("frames") or []) if isinstance(f, str)][:30]
    files = [f for f in (probe.get("fileInputs") or []) if isinstance(f, dict) and isinstance(f.get("slot"), int) and 0 <= f["slot"] < 50][:10]
    page_vendor = vendor_for_host(host_of(url))
    frame_vendor = next((v for v in (vendor_for_host(host_of(f)) for f in frames) if v), None)
    vendor = page_vendor or frame_vendor
    liveness = bool(LIVENESS_RE.search(text))
    selfie = bool(SELFIE_RE.search(text))
    doc = bool(DOC_RE.search(text))
    identity = bool(IDENTITY_RE.search(text))
    camera = bool(CAMERA_RE.search(text))
    doc_files = [f for f in files if not str(f.get("accept") or "").strip() or DOC_ACCEPT_RE.search(str(f.get("accept") or "").lower())]
    live_video = probe.get("liveVideo") is True
    kyc_words = liveness or selfie or doc or identity
    strong = bool(vendor) or camera or (kyc_words and (bool(doc_files) or live_video))
    if not strong:
        return none
    if liveness:
        kind = "liveness"
    elif selfie and not doc:
        kind = "selfie"
    elif doc or doc_files:
        kind = "document"
    elif camera:
        kind = "selfie"
    else:
        kind = "identity"
    live_only = not doc_files and (live_video or liveness or camera or (bool(frame_vendor) and not page_vendor))
    return {"detected": True, "kind": kind, "vendor": vendor, "liveCameraOnly": live_only, "slots": len(doc_files)}


def same_site(a: str, b: str) -> bool:
    a, b = (a or "").lower().strip(".").removeprefix("www."), (b or "").lower().strip(".").removeprefix("www.")
    return bool(a and b) and (a == b or a.endswith("." + b) or b.endswith("." + a))


def task_hosts(task: Any) -> list[str]:
    """Sites que o texto da tarefa nomeia (example.com, https://x.dev/...). Vazio = não nomeia nenhum."""
    out: list[str] = []
    for m in TASK_URL_RE.finditer(str(task or "")[:4000]):
        h = m.group(1).lower().rstrip(".")
        # "navd.py", "arquivo.png": extensão de arquivo não é site.
        if re.search(r"\.(py|js|ts|tsx|json|png|jpe?g|gif|webp|heic|pdf|txt|md|csv|html?)$", h):
            continue
        if h not in out:
            out.append(h)
    return out[:20]


def page_key(url: Any) -> str:
    try:
        u = urlparse(str(url or ""))
        return f"{u.scheme}://{u.netloc}{u.path}"[:300]
    except Exception:
        return ""


# Sonda FIXA, só leitura: o que a página mostra (texto curto, iframes, inputs de arquivo, vídeo ao vivo, links).
# Não chama a câmera, não altera a página, não lê valores de campos.
KYC_PROBE_JS = r"""
(() => {
  const vis = (el) => { try { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; } catch (e) { return false; } };
  const labelOf = (el) => {
    let t = '';
    try {
      if (el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) t = l.innerText; }
      if (!t) { const l = el.closest('label'); if (l) t = l.innerText; }
      if (!t) t = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('name') || '';
      if (!t && el.parentElement) t = el.parentElement.innerText || '';
    } catch (e) {}
    return String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  };
  const files = Array.from(document.querySelectorAll('input[type=file]')).slice(0, 10).map((el, i) => ({
    slot: i, accept: String(el.getAttribute('accept') || '').slice(0, 200), capture: String(el.getAttribute('capture') || '').slice(0, 20),
    label: labelOf(el), multiple: !!el.multiple, disabled: !!el.disabled,
  }));
  const frames = Array.from(document.querySelectorAll('iframe')).slice(0, 30).map((f) => String(f.src || '')).filter(Boolean).map((s) => s.slice(0, 2000));
  let liveVideo = false;
  try { liveVideo = Array.from(document.querySelectorAll('video')).some((v) => typeof MediaStream !== 'undefined' && v.srcObject instanceof MediaStream); } catch (e) {}
  const links = Array.from(document.querySelectorAll('a[href]')).slice(0, 300).filter(vis).map((a) => ({
    href: String(a.href || '').slice(0, 2000), text: String(a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 120),
  })).slice(0, 80);
  return { url: String(location.href).slice(0, 2000), title: String(document.title || '').slice(0, 200),
           text: String((document.body && document.body.innerText) || '').slice(0, 6000), frames, fileInputs: files, liveVideo, links };
})()
"""

# Localiza o input de arquivo pelo índice (mesma ordem da sonda). Só leitura até o DOM.setFileInputFiles.
FILE_INPUT_JS = "(() => { const el = document.querySelectorAll('input[type=file]')[%d]; return el && !el.disabled ? el : null; })()"
FILE_COUNT_JS = "(() => { const el = document.querySelectorAll('input[type=file]')[%d]; return el && el.files ? el.files.length : -1; })()"


class KycState:
    """Estado do KYC dentro do navd (por sandbox)."""

    def __init__(self) -> None:
        self.armed_until = 0.0
        self.skip_actions = False
        self.handled: set[str] = set()
        self.stop_reason: str | None = None
        self.dir: str | None = None
        self.files: list[tuple[str, float]] = []
        self.uploads: dict[str, dict[str, Any]] = {}
        # Campos que o celular já preencheu, por página (page_key): [{slot, label, name, path, reapplied}].
        self.filled: dict[str, list[dict[str, Any]]] = {}
        self.guard_hits = 0
        # (page_key, motivo, quando, tarefa) da última passagem encerrada sem sucesso.
        self.last_stop: tuple[str, str, float, int] | None = None
        # Número da tarefa (/task) atual: o fim de uma passagem pertence à tarefa em que aconteceu.
        self.run_seq = 0
        # Sites que a tarefa atual nomeia e a página em que ela começou (a que sobrou da tarefa anterior).
        self.task_sites: list[str] = []
        self.start_key: str | None = None

    @property
    def armed(self) -> bool:
        return time.time() < self.armed_until

    @armed.setter
    def armed(self, value: bool) -> None:
        self.armed_until = time.time() + ARM_TTL_S if value else 0.0

    def reset_run(self, task: Any = None) -> None:
        self.skip_actions = False
        self.handled = set()
        self.stop_reason = None
        self.filled = {}
        self.guard_hits = 0
        self.run_seq += 1
        self.task_sites = task_hosts(task) if task is not None else []
        self.start_key = None
        # last_stop NÃO zera: uma tarefa nova logo depois do fim (repetição automática) não reabre o cartão
        # sozinha naquela página — mas também nunca para por causa dela (ver recently_stopped/cooling).
        # Tarefa nova que nomeia outro site: a passagem anterior não tem nada a ver com ela → esquece.
        if self.last_stop and task is not None:
            hosts = task_hosts(task)
            stopped = host_of(self.last_stop[0])
            if hosts and stopped and not any(same_site(h, stopped) for h in hosts):
                self.last_stop = None

    def mark_filled(self, key: str, slot: int, label: str, name: str, path: str) -> None:
        entries = [e for e in self.filled.get(key, []) if e.get("slot") != slot]
        entries.append({"slot": int(slot), "label": str(label or "")[:120], "name": str(name or "")[:80], "path": path, "reapplied": 0})
        self.filled[key] = entries[-6:]

    def filled_for(self, url: Any) -> list[dict[str, Any]]:
        return self.filled.get(page_key(url), []) if self.filled else []

    def note_stop(self, key: str, reason: str) -> None:
        self.last_stop = (key, reason, time.time(), self.run_seq)

    def _recent(self, key: str, now: float | None) -> tuple[str, int] | None:
        if not self.last_stop or not key:
            return None
        k, reason, t, run = self.last_stop
        if k != key or (now if now is not None else time.time()) - t >= REOPEN_COOLDOWN_S:
            return None
        return reason, run

    def recently_stopped(self, key: str, now: float | None = None) -> str | None:
        """Motivo do fim recente NESTA tarefa e nesta página (o agente para). Tarefa nova → None."""
        r = self._recent(key, now)
        return r[0] if r and r[1] == self.run_seq else None

    def on_start_page_of_other_site(self, key: str, url: Any) -> bool:
        """A 1ª sonda da tarefa marca a página em que ela começou. Enquanto o agente ainda está nela e a tarefa
        nomeia OUTRO site (ex.: "leia example.com" com a página de KYC da tarefa anterior aberta), essa página
        não abre cartão: é resto da tarefa anterior, não o que esta tarefa pediu."""
        if self.start_key is None:
            self.start_key = key or ""
        if not self.task_sites or not key or key != self.start_key:
            return False
        host = host_of(url)
        return not any(same_site(h, host) for h in self.task_sites)

    def cooling(self, key: str, now: float | None = None) -> str | None:
        """Fim recente nesta página, mas numa tarefa ANTERIOR: só não reabre o cartão sozinho (não para)."""
        r = self._recent(key, now)
        return r[0] if r and r[1] != self.run_seq else None

    def file_dir(self) -> str:
        if not self.dir or not os.path.isdir(self.dir):
            self.dir = tempfile.mkdtemp(prefix="vtl-kyc-")
            os.chmod(self.dir, 0o700)
        return self.dir

    def sweep(self, force: bool = False) -> int:
        """Apaga arquivos temporários vencidos (ou todos, com force). Devolve quantos apagou."""
        now = time.time()
        keep, gone = [], 0
        for path, exp in self.files:
            if force or now >= exp:
                try:
                    os.remove(path)
                except OSError:
                    pass
                gone += 1
            else:
                keep.append((path, exp))
        self.files = keep
        for uid, up in list(self.uploads.items()):
            if force or now - up.get("t", now) > 120:
                self.uploads.pop(uid, None)
        if force and self.dir:
            shutil.rmtree(self.dir, ignore_errors=True)
            self.dir = None
        if force:
            self.filled = {}
        return gone


def field_label(entry: dict) -> str:
    label = re.sub(r"\s+", " ", str(entry.get("label") or "")).strip()
    label = re.sub(r"\b(choose files?|escolher arquivo|nenhum arquivo escolhido|no file chosen)\b", "", label, flags=re.I).strip(" :-")
    return label[:80] or f"campo de arquivo {int(entry.get('slot', 0)) + 1}"


def filled_note(entries: list[dict]) -> str:
    """O que o agente lê ao retomar: quais campos o celular preencheu e o que fazer agora."""
    parts = [f"«{field_label(e)}» = {e.get('name') or 'arquivo'}" for e in entries]
    return ("O usuário concluiu no celular e o arquivo JÁ ESTÁ no campo da página: " + "; ".join(parts) + ". "
            "Não mexa nesses campos (não digite, não limpe, não clique neles, não envie outro arquivo) e não tente fazer o upload de novo. "
            "Siga direto para o próximo passo da tarefa. Para o botão final (Continuar/Enviar), clique nele: o sistema pede a confirmação do usuário antes.")


def field_guard_text(entries: list[dict]) -> str:
    parts = ", ".join(f"«{field_label(e)}» ({e.get('name') or 'arquivo'})" for e in entries)
    return (f"Este campo já tem o arquivo que o usuário enviou pelo celular: {parts}. Não digite, não limpe e não clique nele. "
            "Siga para o próximo passo (o botão final pede a confirmação do usuário).")


def is_file_input(tag: Any, attrs: dict | None) -> bool:
    a = attrs or {}
    return str(tag or "").lower() == "input" and str(a.get("type", "")).lower() == "file"


def looks_like_file_picker(text: Any) -> bool:
    return bool(FILE_PICK_RE.search(normalize(text)))


def submit_word(text: Any) -> str | None:
    m = SUBMIT_RE.search(normalize(text))
    return m.group(1) if m else None


def safe_file_name(name: Any, mime: str) -> str:
    ext = ALLOWED_MIME.get(mime, "bin")
    base = normalize(name)
    base = re.sub(r"\.[a-z0-9]{1,5}$", "", base)
    base = re.sub(r"[^a-z0-9_-]+", "-", base).strip("-")[:60] or "documento"
    return f"{base}.{ext}"


def magic_ok(mime: str, b: bytes) -> bool:
    if len(b) < 12:
        return False
    if mime == "image/jpeg":
        return b[:3] == b"\xff\xd8\xff"
    if mime == "image/png":
        return b[:4] == b"\x89PNG"
    if mime == "image/webp":
        return b[:4] == b"RIFF" and b[8:12] == b"WEBP"
    if mime in ("image/heic", "image/heif"):
        return b[4:8] == b"ftyp"
    if mime == "application/pdf":
        return b[:4] == b"%PDF"
    return False


def decode_chunk(data: Any) -> bytes | None:
    if not isinstance(data, str) or len(data) > 2_100_000:
        return None
    try:
        return base64.b64decode(data, validate=True)
    except Exception:
        return None


def new_upload_id() -> str:
    return uuid.uuid4().hex[:16]


# ── Página mudou depois do link (caso X 09/12) ──────────────────────────────
# O link do celular não morre: no envio, se o campo do pedido sumiu, o navd procura o campo de arquivo da
# página ATUAL que aceita o arquivo e coloca lá (re-arma). PDF num campo que só aceita imagem → "needs_photo"
# (a página do celular converte a 1ª página do PDF em JPEG antes de mandar, ou pede uma foto).
def accepts_mime(accept: Any, mime: str) -> bool:
    a = normalize(accept)
    if not a:
        return True
    m = str(mime or "").lower()
    ext = ALLOWED_MIME.get(m, "")
    for part in [x.strip() for x in a.split(",") if x.strip()]:
        if part == m or part == "*/*":
            return True
        if part.endswith("/*") and m.startswith(part[:-1]):
            return True
        if part.startswith(".") and ext and (part[1:] == ext or (ext == "jpg" and part in (".jpeg", ".jpg"))):
            return True
    return False


def wants_photo_only(accept: Any) -> bool:
    """Campo que aceita imagem e NÃO aceita PDF (o X, por exemplo)."""
    return bool(normalize(accept)) and accepts_mime(accept, "image/jpeg") and not accepts_mime(accept, "application/pdf")


def rearm_slot(probe: dict | None, mime: str, side_label: str = "") -> int | None:
    """Campo de arquivo da página atual para o arquivo que chegou. Um só candidato (ou o de mesmo rótulo) → índice."""
    files = [f for f in ((probe or {}).get("fileInputs") or []) if isinstance(f, dict) and isinstance(f.get("slot"), int) and 0 <= f["slot"] < 50]
    fit = [f for f in files if accepts_mime(f.get("accept"), mime)]
    if not fit:
        return None
    if len(fit) == 1:
        return int(fit[0]["slot"])
    lab = normalize(side_label)
    same = [f for f in fit if lab and normalize(f.get("label")) == lab]
    return int(same[0]["slot"]) if len(same) == 1 else None
