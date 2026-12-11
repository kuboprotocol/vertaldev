"""Vertal Linux · Linux na nuvem (controle de sandboxes).

A função vertal-linux (Supabase) chama este endpoint (cabeçalho x-vertal-linux-token = segredo Modal "vertal-linux",
mesmo valor de VERTAL_LINUX_TOKEN no VERTAL_GPU_CONFIG). App próprio: não compartilha volumes com o LOUCA.
Cada projeto tem um Volume próprio (vertal-linux-p-<id>) montado em /work: os arquivos ficam salvos quando o Linux desliga.
Limites por sessão: CPU 0,25–1 núcleo, memória 512 MiB–2 GiB, desliga sozinho após 5 min parado (idle_timeout)
ou 60 min no total (timeout). Sem GPU. Rede de saída só para a internet pública (sem redes privadas).
"""
import base64
import hmac
import os
import re

import modal

APP = "vertal-linux"
app = modal.App(APP)

ctl_image = modal.Image.debian_slim(python_version="3.12").pip_install("fastapi[standard]==0.115.6")

# Linux do usuário: Debian com git, python, node, build tools básicos.
box_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("git", "curl", "wget", "ca-certificates", "nodejs", "build-essential", "unzip", "zip", "jq", "nano", "less", "procps", "file", "tree")
    .run_commands("ln -sf /usr/local/bin/python3 /usr/bin/python || true", "mkdir -p /work")
)

ID_RE = re.compile(r"^[a-f0-9-]{8,40}$")
MAX_OUT = 24_000
# só internet pública: sem 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10 (metadados, redes internas)
def _public_cidrs():
    import ipaddress
    nets = [ipaddress.ip_network("0.0.0.0/0")]
    for blocked in ["0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
                    "192.168.0.0/16", "198.18.0.0/15", "224.0.0.0/3"]:
        b = ipaddress.ip_network(blocked)
        nxt = []
        for n in nets:
            nxt.extend(n.address_exclude(b) if b.subnet_of(n) else ([] if n.subnet_of(b) else [n]))
        nets = nxt
    return sorted(str(n) for n in nets)


PUBLIC_CIDRS = _public_cidrs()


def _cut(s: str) -> str:
    return s if len(s) <= MAX_OUT else s[: MAX_OUT // 2] + "\n…[cortado]…\n" + s[-MAX_OUT // 2 :]


@app.function(image=ctl_image, secrets=[modal.Secret.from_name("vertal-linux")], cpu=0.125, memory=256, scaledown_window=60, timeout=300)
@modal.concurrent(max_inputs=20)
@modal.asgi_app(label="vertal-linux")
def web():
    from fastapi import Body, FastAPI, Header, HTTPException

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    token = os.environ["VERTAL_LINUX_TOKEN"]

    def auth(tok: str):
        if not hmac.compare_digest(tok or "", token):
            raise HTTPException(401, "unauthorized")

    def pid_of(b: dict) -> str:
        p = str(b.get("project", ""))
        if not ID_RE.match(p):
            raise HTTPException(400, "bad_project")
        return p

    def sandbox(sid: str):
        if not re.match(r"^sb-[A-Za-z0-9]+$", sid or ""):
            raise HTTPException(400, "bad_sandbox")
        try:
            sb = modal.Sandbox.from_id(sid)
        except Exception:
            raise HTTPException(404, "sandbox_gone")
        if sb.poll() is not None:
            raise HTTPException(410, "sandbox_stopped")
        return sb

    @api.get("/health")
    def health():
        return {"ok": True}

    @api.post("/start")
    def start(b: dict = Body(...), x_vertal_linux_token: str = Header("")):
        auth(x_vertal_linux_token)
        pid = pid_of(b)
        name = f"p-{pid}"
        try:
            sb = modal.Sandbox.from_name(APP, name)
            if sb.poll() is None:
                return {"ok": True, "sandbox": sb.object_id, "reused": True}
        except Exception:
            pass
        vol = modal.Volume.from_name(f"vertal-linux-p-{pid}", create_if_missing=True, version=2)
        sb = modal.Sandbox.create(
            "sleep", "infinity",
            app=modal.App.lookup(APP, create_if_missing=True), name=name, image=box_image,
            volumes={"/work": vol}, workdir="/work",
            cpu=(0.25, 1.0), memory=(512, 2048),
            timeout=max(300, min(int(b.get("timeout", 3600)), 3600)), idle_timeout=max(60, min(int(b.get("idle", 300)), 600)),
            outbound_cidr_allowlist=PUBLIC_CIDRS,
            tags={"vertal_user": str(b.get("user", ""))[:64], "vertal_project": pid},
        )
        return {"ok": True, "sandbox": sb.object_id, "reused": False}

    @api.post("/exec")
    def run(b: dict = Body(...), x_vertal_linux_token: str = Header("")):
        auth(x_vertal_linux_token)
        sb = sandbox(b.get("sandbox"))
        cmd = str(b.get("cmd", ""))[:8000]
        t = max(5, min(int(b.get("timeout", 120)), 300))
        stdin = b.get("stdin_b64")
        try:
            p = sb.exec("bash", "-lc", cmd, workdir=str(b.get("cwd") or "/work"), timeout=t)
            if stdin:
                p.stdin.write(base64.b64decode(stdin))
                p.stdin.write_eof()
                p.stdin.drain()
            out = p.stdout.read()
            err = p.stderr.read()
            code = p.wait()
        except Exception as e:
            if sb.poll() is not None:
                raise HTTPException(410, "sandbox_stopped")
            raise HTTPException(500, f"exec_error: {type(e).__name__}")
        try:
            sb.exec("sync", "/work", timeout=30).wait()
        except Exception:
            pass
        return {"ok": True, "code": code, "out": _cut(out), "err": _cut(err)}

    @api.post("/stop")
    def stop(b: dict = Body(...), x_vertal_linux_token: str = Header("")):
        auth(x_vertal_linux_token)
        try:
            sb = modal.Sandbox.from_id(str(b.get("sandbox")))
            if sb.poll() is None:
                try:
                    sb.exec("sync", "/work", timeout=30).wait()
                except Exception:
                    pass
                sb.terminate()
                try:
                    sb.wait(raise_on_termination=False)
                except Exception:
                    pass
        except Exception:
            pass
        return {"ok": True}

    @api.post("/alive")
    def alive(b: dict = Body(...), x_vertal_linux_token: str = Header("")):
        auth(x_vertal_linux_token)
        try:
            sb = modal.Sandbox.from_id(str(b.get("sandbox")))
            return {"ok": True, "alive": sb.poll() is None}
        except Exception:
            return {"ok": True, "alive": False}

    @api.post("/delete_project")
    def delete_project(b: dict = Body(...), x_vertal_linux_token: str = Header("")):
        auth(x_vertal_linux_token)
        pid = pid_of(b)
        try:
            modal.Volume.objects.delete(f"vertal-linux-p-{pid}")
        except Exception:
            try:
                modal.Volume.delete(f"vertal-linux-p-{pid}")
            except Exception:
                pass
        return {"ok": True}

    return api


@app.function(image=box_image, cpu=0.125, memory=128, timeout=60)
def box_ready() -> str:
    """Só para o deploy construir a imagem do Linux antes do primeiro uso."""
    return "ok"
