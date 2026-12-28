"""VERTAL Code AI · LLM própria em GPU — versão "next" (Turbo), app PARALELO ao vertal-llm.

O que muda em relação ao vertal_llm.py (que continua em produção, intocado):
  • Partida a frio com snapshot de memória CPU+GPU do Modal (vLLM em "sleep mode" antes do snapshot; ao
    restaurar, "wake_up"). Sem keep-warm pago: continua scale-to-zero, max_containers=1.
  • scaledown_window 60 s (era 120 s): com a partida a frio curta, ficar ocioso esperando custa mais do que subir.
  • Especulação n-gram (prompt lookup) no vLLM: o agente copia muito do contexto (patch_file/write_file).
  • Modelo configurável (MODEL/REVISION abaixo); nome servido continua "vertal-coder-gpu" (o roteador não muda).
  • Um proxy mínimo na porta pública só deixa passar /v1/chat/completions, /v1/models e /health com Bearer;
    as rotas de desenvolvimento do vLLM (/sleep, /wake_up, …) ficam só em 127.0.0.1.

Mesmo segredo Modal (vertal-gpu-auth → VERTAL_LLM_TOKEN), mesmo Volume de pesos (vertal-hf-cache).
Deploy (só com OK do Laércio):  modal deploy vertal_llm_next.py
Trocar a produção para ele = VERTAL_GPU_CONFIG.VERTAL_OLLAMA_URL_2 → URL deste app. Voltar = URL antiga.
"""
import json
import os
import subprocess
import threading
import time

import modal

# Escolhido pelo bench de 11/12/2026 (ver docs/VERTAL-LLM-TURBO.md).
MODEL = os.environ.get("VERTAL_LLM_NEXT_MODEL", "QuantTrio/Qwen3-Coder-30B-A3B-Instruct-AWQ")
REVISION = os.environ.get("VERTAL_LLM_NEXT_REVISION", "c58857a7f41c0920f73d1b56678640f9c02017d7")
MAX_LEN = int(os.environ.get("VERTAL_LLM_NEXT_MAX_LEN", "16384"))
NGRAM = os.environ.get("VERTAL_LLM_NEXT_NGRAM", "0") == "1"  # bench 11/12: n-gram deixou 13% mais lento (112 → 98 tok/s)
SERVED = "vertal-coder-gpu"
PUBLIC_PORT = 8000
VLLM_PORT = 8001
APP_NAME = os.environ.get("VERTAL_LLM_NEXT_APP", "vertal-llm-next")

app = modal.App(APP_NAME)
hf_vol = modal.Volume.from_name("vertal-hf-cache", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.12")
    .uv_pip_install("vllm==0.11.2", "transformers==4.57.1", "huggingface_hub[hf_transfer]", "requests", "aiohttp")
    .env(
        {
            "HF_HUB_ENABLE_HF_TRANSFER": "1",
            "HF_HOME": "/cache/hf",
            "HF_HUB_OFFLINE": "1",
            "VLLM_USAGE_SOURCE": "vertal",
            "VLLM_SERVER_DEV_MODE": "1",  # /sleep e /wake_up (só em 127.0.0.1)
            "TORCHINDUCTOR_COMPILE_THREADS": "1",  # compatível com snapshot
            "VERTAL_LLM_NEXT_MODEL": MODEL,
            "VERTAL_LLM_NEXT_REVISION": REVISION,
            "VERTAL_LLM_NEXT_MAX_LEN": str(MAX_LEN),
            "VERTAL_LLM_NEXT_NGRAM": "1" if NGRAM else "0",
        }
    )
)

with image.imports():
    import requests


def _vllm_cmd() -> list:
    cmd = [
        "vllm", "serve", MODEL,
        "--revision", REVISION,
        "--served-model-name", SERVED,
        "--host", "127.0.0.1", "--port", str(VLLM_PORT),
        "--max-model-len", str(MAX_LEN),
        "--gpu-memory-utilization", "0.92",
        "--max-num-seqs", "8",
        "--enable-prefix-caching",
        "--compilation-config", '{"cudagraph_capture_sizes": [1, 2, 4, 8]}',
        "--enable-sleep-mode",
        "--disable-uvicorn-access-log",
    ]
    if NGRAM:
        cmd += ["--speculative-config", json.dumps({"method": "ngram", "num_speculative_tokens": 4, "prompt_lookup_max": 4, "prompt_lookup_min": 2})]
    return cmd


def _wait_ready(proc, timeout=900):
    t0 = time.time()
    while time.time() - t0 < timeout:
        if proc.poll() is not None:
            raise RuntimeError(f"vllm saiu com {proc.returncode}")
        try:
            if requests.get(f"http://127.0.0.1:{VLLM_PORT}/health", timeout=2).status_code == 200:
                return
        except Exception:  # noqa: BLE001
            pass
        time.sleep(1)
    raise TimeoutError("vllm não subiu")


ALLOWED = {("POST", "/v1/chat/completions"), ("GET", "/v1/models"), ("GET", "/health")}


def _run_proxy(token: str):
    """Proxy mínimo (aiohttp) com streaming: Bearer obrigatório em /v1/*; nada além das rotas permitidas."""
    import asyncio

    from aiohttp import ClientSession, ClientTimeout, web

    async def handle(req: web.Request):
        if (req.method, req.path) not in ALLOWED:
            return web.json_response({"error": "not_found"}, status=404)
        if req.path.startswith("/v1/") and req.headers.get("Authorization", "") != f"Bearer {token}":
            return web.json_response({"error": "unauthorized"}, status=401)
        body = await req.read()
        async with ClientSession(timeout=ClientTimeout(total=600)) as s:
            async with s.request(req.method, f"http://127.0.0.1:{VLLM_PORT}{req.path}", data=body or None,
                                 headers={"Content-Type": req.headers.get("Content-Type", "application/json"),
                                          "Authorization": f"Bearer {token}"}) as up:
                resp = web.StreamResponse(status=up.status, headers={"Content-Type": up.headers.get("Content-Type", "application/json")})
                await resp.prepare(req)
                async for chunk in up.content.iter_any():
                    await resp.write(chunk)
                await resp.write_eof()
                return resp

    async def main():
        a = web.Application(client_max_size=64 * 1024 * 1024)
        a.router.add_route("*", "/{tail:.*}", handle)
        runner = web.AppRunner(a)
        await runner.setup()
        await web.TCPSite(runner, "0.0.0.0", PUBLIC_PORT).start()
        while True:
            await asyncio.sleep(3600)

    asyncio.run(main())


@app.cls(
    image=image,
    gpu="A10G",
    volumes={"/cache/hf": hf_vol},
    secrets=[modal.Secret.from_name("vertal-gpu-auth")],
    scaledown_window=60,
    max_containers=1,
    timeout=600,
    enable_memory_snapshot=True,
    experimental_options={"enable_gpu_snapshot": True},
)
@modal.concurrent(max_inputs=8)
class Serve:
    @modal.enter(snap=True)
    def boot(self):
        env = dict(os.environ)
        env["VLLM_API_KEY"] = os.environ["VERTAL_LLM_TOKEN"]
        self.proc = subprocess.Popen(_vllm_cmd(), env=env)
        _wait_ready(self.proc)
        _warmup_auth = {"Authorization": f"Bearer {os.environ['VERTAL_LLM_TOKEN']}"}
        body = {"model": SERVED, "messages": [{"role": "user", "content": "ok"}], "max_tokens": 8}
        requests.post(f"http://127.0.0.1:{VLLM_PORT}/v1/chat/completions", json=body, headers=_warmup_auth, timeout=120).raise_for_status()
        requests.post(f"http://127.0.0.1:{VLLM_PORT}/v1/chat/completions", json={**body, "response_format": {"type": "json_object"}}, headers=_warmup_auth, timeout=120).raise_for_status()
        # Esvazia a GPU (pesos → RAM, KV descartado) para o snapshot.
        requests.post(f"http://127.0.0.1:{VLLM_PORT}/sleep?level=1", timeout=120).raise_for_status()

    @modal.enter(snap=False)
    def wake(self):
        requests.post(f"http://127.0.0.1:{VLLM_PORT}/wake_up", timeout=300).raise_for_status()
        threading.Thread(target=_run_proxy, args=(os.environ["VERTAL_LLM_TOKEN"],), daemon=True).start()

    @modal.web_server(port=PUBLIC_PORT, startup_timeout=600)
    def serve(self):
        pass

    @modal.exit()
    def stop(self):
        try:
            self.proc.terminate()
        except Exception:  # noqa: BLE001
            pass
