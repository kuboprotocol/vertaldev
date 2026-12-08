"""Posts "via navegador" (navd_social.py): regras puras + fluxo inteiro de cada rede em página SIMULADA.

  python3 -m unittest infra/vertal-browser/test_navd_social.py

O fluxo usa Chromium headless de verdade (CDP), com páginas locais que imitam o X, Instagram, Página do Facebook,
LinkedIn e Threads (mesmos seletores/rótulos do navd_social.FLOWS). Sem Chromium (VTL_CHROME ou cache do
Playwright), esses testes são pulados. VTL_SOCIAL_LIVE=1 também confere "deslogado" nos sites reais (só leitura).
Nada aqui publica em rede de verdade.
"""
import asyncio
import copy
import glob
import importlib.util
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("navd_social", HERE / "navd_social.py")
SOC = importlib.util.module_from_spec(spec)
spec.loader.exec_module(SOC)  # type: ignore[union-attr]


class Pure(unittest.TestCase):
    def test_same_text(self):
        self.assertTrue(SOC.same_text("Olá\nmundo  #vertal", "Olá mundo\u00a0#vertal"))
        self.assertFalse(SOC.same_text("Olá mundo", "Olá mund"))
        self.assertFalse(SOC.same_text("", ""))

    def test_classify(self):
        self.assertEqual(SOC.classify_page("https://x.com/i/flow/login", ""), "login_required")
        self.assertEqual(SOC.classify_page("https://www.instagram.com/accounts/login/?next=/", ""), "login_required")
        self.assertEqual(SOC.classify_page("https://x.com/home", "", has_password=True), "login_required")
        self.assertEqual(SOC.classify_page("https://x.com/account/access", ""), "challenge")
        self.assertEqual(SOC.classify_page("https://www.facebook.com/checkpoint/123", ""), "challenge")
        self.assertEqual(SOC.classify_page("https://x.com/home", "This request looks like it might be automated."), "spam_or_restricted")
        self.assertEqual(SOC.classify_page("https://www.instagram.com/", "Tente novamente mais tarde. Restringimos determinadas atividades"), "spam_or_restricted")
        self.assertEqual(SOC.classify_page("https://x.com/home", "Whoops! You already said that."), "duplicate")
        self.assertEqual(SOC.classify_page("https://x.com/home", "Digite o código que enviamos"), "challenge")
        self.assertIsNone(SOC.classify_page("https://x.com/home", "Para você Seguindo"))

    def test_validate(self):
        ok, err = SOC.validate_request({"network": "x", "text": "oi"})
        self.assertIsNone(err)
        self.assertEqual(ok["op"], "post")
        self.assertEqual(SOC.validate_request({"network": "tiktok", "text": "oi"})[1], "bad_network")
        self.assertEqual(SOC.validate_request({"network": "x", "text": ""})[1], "bad_text")
        self.assertEqual(SOC.validate_request({"network": "instagram", "text": "oi"})[1], "needs_image")
        self.assertEqual(SOC.validate_request({"network": "instagram", "text": "oi", "imageUrl": "http://a.com/x.jpg"})[1], "bad_image")
        self.assertEqual(SOC.validate_request({"network": "facebook", "text": "oi"})[1], "target_required")
        self.assertEqual(SOC.validate_request({"network": "facebook", "text": "oi", "target": {"pageUrl": "https://evil.com/x"}})[1], "target_required")
        self.assertIsNone(SOC.validate_request({"network": "facebook", "text": "oi", "target": {"pageUrl": "https://www.facebook.com/vertal"}})[1])
        self.assertEqual(SOC.validate_request({"network": "x", "op": "check"})[0], {"network": "x", "op": "check"})

    def test_steps_skip_image(self):
        ops = [s["op"] for s in SOC.steps_for("x", None, False)]
        self.assertNotIn("file", ops)
        self.assertIn("file", [s["op"] for s in SOC.steps_for("x", None, True)])
        self.assertEqual(SOC.steps_for("facebook", "https://www.facebook.com/p", False)[0]["url"], "https://www.facebook.com/p")

    def test_pick_url(self):
        self.assertEqual(SOC.pick_post_url("x", ["/home", "/vertal/status/123?s=20"], "https://x.com"), "https://x.com/vertal/status/123")
        self.assertIsNone(SOC.pick_post_url("x", ["/home"], "https://x.com"))

    def test_image_ext(self):
        self.assertEqual(SOC.image_ext(b"\xff\xd8\xff\xe0...."), "jpg")
        self.assertIsNone(SOC.image_ext(b"<html>"))

    def test_navd_has_route(self):
        src = (HERE / "navd.py").read_text(encoding="utf-8")
        self.assertIn('web.post("/social", social)', src)
        self.assertIn("SOCIALM.validate_request", src)
        # Nunca digita senha nem código: o módulo não tem fill de credencial.
        mod = (HERE / "navd_social.py").read_text(encoding="utf-8")
        self.assertNotIn("password\"", mod.replace("input[type=password]", ""))


# ── Páginas simuladas ────────────────────────────────────────────────────────
COMMON_JS = """
<script>
function $(s){return document.querySelector(s)}
function show(html){const d=document.createElement('div');d.innerHTML=html;document.body.appendChild(d.firstElementChild);}
</script>
"""

PAGES = {
    # X: compositor com botão desabilitado até ter texto; toast com link do post.
    "/x/compose/post": """<html><body>""" + COMMON_JS + """
<a data-testid="AppTabBar_Profile_Link" href="/x/vertal">Perfil</a>
<div data-testid="tweetTextarea_0" contenteditable="true" role="textbox" style="width:400px;height:80px;border:1px solid"></div>
<input data-testid="fileInput" type="file" accept="image/*" style="display:none" onchange="show('<div data-testid=attachments>foto</div>')">
<button data-testid="tweetButton" aria-disabled="true" style="width:80px;height:30px">Postar</button>
<script>
const ed=$('[data-testid=tweetTextarea_0]'), bt=$('[data-testid=tweetButton]');
ed.addEventListener('input',()=>bt.setAttribute('aria-disabled', ed.innerText.trim()?'false':'true'));
bt.addEventListener('click',()=>{ if(bt.getAttribute('aria-disabled')==='true')return; window.__posted=ed.innerText;
  if (location.search.includes('spam')) { show('<div>This request looks like it might be automated.</div>'); return; }
  ed.remove(); show('<div data-testid="toast">Seu post foi enviado. <a href="/x/vertal/status/1999">Ver</a></div>'); });
</script></body></html>""",
    # X com editor que estraga o texto (tira #): não pode publicar.
    "/xbad/compose/post": """<html><body>""" + COMMON_JS + """
<div data-testid="tweetTextarea_0" contenteditable="true" role="textbox" style="width:400px;height:80px"></div>
<button data-testid="tweetButton" style="width:80px;height:30px">Postar</button>
<script>const ed=$('[data-testid=tweetTextarea_0]');ed.addEventListener('input',()=>{ if(ed.innerText.includes('#')) ed.innerText=ed.innerText.replace(/#/g,''); });
$('[data-testid=tweetButton]').addEventListener('click',()=>{window.__posted='BAD'});</script></body></html>""",
    "/xlogin/compose/post": """<html><body><form><input name=u><input type=password name=p></form></body></html>""",
    "/xlogin/home": """<html><body><h1>Entrar no X</h1><input type=password></body></html>""",
    "/x/home": """<html><body><div data-testid="SideNav_AccountSwitcher_Button" style="width:10px;height:10px">eu</div></body></html>""",
    "/ig/": """<html><body>""" + COMMON_JS + """
<a href="/ig/vertal" role="link"><img alt="vertal's profile picture" width=10 height=10></a>
<a href="#" id=np><svg aria-label="New post" width="20" height="20"><rect width=20 height=20></rect></svg></a>
<script>$('#np').addEventListener('click',(e)=>{e.preventDefault(); show('<div role=dialog style="width:500px;height:300px"><input type=file accept="image/*" id=f><span id=st></span></div>');
 $('#f').addEventListener('change',()=>{ const d=$('[role=dialog]'); d.innerHTML='<div role=button id=n1 style="width:60px;height:20px">Avançar</div>';
  $('#n1').addEventListener('click',()=>{ d.innerHTML='<div role=button id=n2 style="width:60px;height:20px">Avançar</div>';
   $('#n2').addEventListener('click',()=>{ d.innerHTML='<div contenteditable=true role=textbox aria-label="Escreva uma legenda..." style="width:300px;height:60px"></div><div role=button id=sh style="width:60px;height:20px">Compartilhar</div>';
    $('#sh').addEventListener('click',()=>{ window.__posted=$('[role=textbox]').innerText; sessionStorage.setItem('posted', window.__posted); d.innerHTML='<span>Seu post foi compartilhado.</span>'; }); }); }); }); });</script>
</body></html>""",
    "/ig/vertal": """<html><body><main><a href="/ig/p/C0de1/">post</a></main></body></html>""",
    "/fb/vertal": """<html><body>""" + COMMON_JS + """
<div role=feed></div>
<div role=button id=c style="width:300px;height:30px">No que você está pensando, Vertal?</div>
<script>$('#c').addEventListener('click',()=>{ show('<div role=dialog style="width:500px;height:300px"><div contenteditable=true role=textbox style="width:300px;height:60px"></div><div role=button aria-label=Publicar id=p style="width:60px;height:20px">Publicar</div></div>');
 $('#p').addEventListener('click',()=>{ window.__posted=$('[role=textbox]').innerText; $('[role=dialog]').remove(); $('[role=feed]').innerHTML='<a href="/fb/vertal/posts/pfbid0123">agora</a>'; }); });</script></body></html>""",
    "/li/feed/": """<html><body>""" + COMMON_JS + """
<button class="share-box-feed-entry__trigger" style="width:200px;height:30px">Começar publicação</button>
<script>$('.share-box-feed-entry__trigger').addEventListener('click',()=>{ show('<div role=dialog style="width:500px;height:300px"><div class="ql-editor" contenteditable=true style="width:300px;height:60px"></div><button class="share-actions__primary-action" style="width:60px;height:20px">Publicar</button></div>');
 $('.share-actions__primary-action').addEventListener('click',()=>{ window.__posted=$('.ql-editor').innerText; $('[role=dialog]').remove(); show('<div>Publicação feita. <a href="/li/feed/update/urn:li:activity:7001/">Ver publicação</a></div>'); }); });</script></body></html>""",
    "/th/": """<html><body>""" + COMMON_JS + """
<div role=button id=c style="width:300px;height:30px">Novidades?</div>
<script>$('#c').addEventListener('click',()=>{ show('<div role=dialog style="width:500px;height:300px"><div contenteditable=true role=textbox style="width:300px;height:60px"></div><div role=button id=p style="width:60px;height:20px">Publicar</div></div>');
 $('#p').addEventListener('click',()=>{ window.__posted=$('[role=textbox]').innerText; $('[role=dialog]').remove(); show('<div>Publicado <a href="/th/@vertal/post/DAbc12">Ver</a></div>'); }); });</script></body></html>""",
}
JPEG = bytes.fromhex("ffd8ffe000104a46494600010100000100010000ffdb004300") + b"\x08" * 64 + bytes.fromhex("ffd9")


class H(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        path = self.path.split("?")[0]
        body = PAGES.get(path)
        if body is None:
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(body.encode())

    def log_message(self, *_a):
        pass


def chrome_path():
    p = os.environ.get("VTL_CHROME")
    if p and os.path.exists(p):
        return p
    for pat in ("~/.cache/ms-playwright/chromium_headless_shell-*/chrome-*/headless_shell", "~/.cache/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell",
                "~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome"):
        hits = sorted(glob.glob(os.path.expanduser(pat)))
        if hits:
            return hits[-1]
    return shutil.which("chromium") or shutil.which("google-chrome")


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


CHROME = chrome_path()


@unittest.skipUnless(CHROME, "sem Chromium (defina VTL_CHROME)")
class Simulated(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.http.server_address[1]}"
        cls.port = free_port()
        cls.tmp = tempfile.mkdtemp()
        cls.proc = subprocess.Popen([CHROME, "--headless", f"--remote-debugging-port={cls.port}", f"--user-data-dir={cls.tmp}", "--no-sandbox",
                                     "--disable-gpu", "--window-size=1280,800", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.img = os.path.join(cls.tmp, "p.jpg")
        with open(cls.img, "wb") as fh:
            fh.write(JPEG)
        time.sleep(2.5)

    @classmethod
    def tearDownClass(cls):
        cls.proc.kill()
        cls.proc.wait()
        cls.http.shutdown()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.saved = copy.deepcopy(SOC.FLOWS)
        b = self.base
        rew = {"https://x.com": f"{b}/x", "https://www.instagram.com": f"{b}/ig", "https://www.linkedin.com": f"{b}/li", "https://www.threads.com": f"{b}/th"}
        for net, flow in SOC.FLOWS.items():
            for k in ("home",):
                for a, z in rew.items():
                    flow[k] = flow[k].replace(a, z)
            for st in flow["steps"]:
                if "url" in st and isinstance(st["url"], str):
                    for a, z in rew.items():
                        st["url"] = st["url"].replace(a, z)

    def tearDown(self):
        SOC.FLOWS.clear()
        SOC.FLOWS.update(self.saved)

    def run_flow(self, fn):
        async def go():
            from aiohttp import ClientSession, WSMsgType
            async with ClientSession() as http:
                async with http.get(f"http://127.0.0.1:{self.port}/json/list") as r:
                    t = [x for x in await r.json(content_type=None) if x.get("type") == "page"][0]
                async with http.ws_connect(t["webSocketDebuggerUrl"], max_msg_size=32 * 1024 * 1024) as ws:
                    seq = [0]

                    async def call(method, params=None):
                        seq[0] += 1
                        my = seq[0]
                        await ws.send_json({"id": my, "method": method, "params": params or {}})
                        while True:
                            msg = await ws.receive(timeout=30)
                            if msg.type != WSMsgType.TEXT:
                                raise RuntimeError("ws")
                            import json as _j
                            d = _j.loads(msg.data)
                            if d.get("id") == my:
                                if "error" in d:
                                    raise RuntimeError(str(d["error"]))
                                return d.get("result", {})
                    page = SOC.Page(call, lambda u: True)
                    out = await fn(page)
                    posted = await page.ev("window.__posted || sessionStorage.getItem('posted') || null")
                    return out, posted
        return asyncio.run(go())

    def test_x_post_exact_text_and_url(self):
        text = "Lancei o Vertal Dev 🚀\nTeste com @vertal e #ia https://vertal.dev"
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": text}, None))
        self.assertTrue(out["ok"], out)
        self.assertTrue(SOC.same_text(text, posted))
        self.assertTrue(out["url"].endswith("/x/vertal/status/1999"), out)

    def test_x_with_image(self):
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "com foto"}, self.img))
        self.assertTrue(out["ok"], out)

    def test_x_dry_run_does_not_post(self):
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "só teste", "dryRun": True}, None))
        self.assertEqual(out, {"ok": True, "dryRun": True})
        self.assertIsNone(posted)

    def test_x_spam_warning(self):
        SOC.FLOWS["x"]["steps"][0]["url"] += "?spam=1"
        out, _ = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "promo"}, None))
        self.assertFalse(out["ok"])
        self.assertEqual(out["errorClass"], "spam_or_restricted")

    def test_x_mismatch_never_posts(self):
        SOC.FLOWS["x"]["steps"][0]["url"] = f"{self.base}/xbad/compose/post"
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "oi #tag"}, None))
        self.assertEqual(out["errorClass"], "compose_mismatch")
        self.assertIsNone(posted)

    def test_x_logged_out(self):
        SOC.FLOWS["x"]["steps"][0]["url"] = f"{self.base}/xlogin/compose/post"
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "oi"}, None))
        self.assertEqual(out["errorClass"], "login_required")
        SOC.FLOWS["x"]["home"] = f"{self.base}/xlogin/home"
        chk, _ = self.run_flow(lambda p: SOC.check_login(p, "x"))
        self.assertFalse(chk["signedIn"])
        self.assertEqual(chk["errorClass"], "login_required")
        SOC.FLOWS["x"]["home"] = f"{self.base}/x/home"
        chk, _ = self.run_flow(lambda p: SOC.check_login(p, "x"))
        self.assertTrue(chk["signedIn"])

    def test_instagram_photo_caption(self):
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "instagram", "text": "Bolo de cenoura hoje #doces"}, self.img))
        self.assertTrue(out["ok"], out)
        self.assertEqual(posted.strip(), "Bolo de cenoura hoje #doces")
        self.assertTrue(out["url"].endswith("/ig/p/C0de1/"), out)

    def test_facebook_page(self):
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "facebook", "text": "Abrimos às 9h", "pageUrl": f"{self.base}/fb/vertal"}, None))
        self.assertTrue(out["ok"], out)
        self.assertEqual(posted.strip(), "Abrimos às 9h")
        self.assertIn("/posts/pfbid0123", out["url"])

    def test_linkedin(self):
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "linkedin", "text": "Novo post no LinkedIn"}, None))
        self.assertTrue(out["ok"], out)
        self.assertIn("/feed/update/", out["url"])

    def test_threads(self):
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "threads", "text": "Oi Threads"}, None))
        self.assertTrue(out["ok"], out)
        self.assertIn("/post/DAbc12", out["url"])


@unittest.skipUnless(CHROME and os.environ.get("VTL_SOCIAL_LIVE") == "1", "VTL_SOCIAL_LIVE=1 para conferir os sites reais (deslogado)")
class LiveLoggedOut(Simulated):
    def setUp(self):  # sem reescrever as URLs: sites reais, perfil vazio
        self.saved = copy.deepcopy(SOC.FLOWS)

    def _check(self, net):
        chk, _ = self.run_flow(lambda p: SOC.check_login(p, net))
        self.assertFalse(chk["signedIn"], chk)
        self.assertIn(chk["errorClass"], ("login_required", "challenge"))

    def test_x_live(self):
        self._check("x")

    def test_instagram_live(self):
        self._check("instagram")

    def test_linkedin_live(self):
        self._check("linkedin")

    def test_threads_live(self):
        self._check("threads")

    def test_facebook_live(self):
        self._check("facebook")

    # os testes de fluxo simulados não rodam aqui
    test_x_post_exact_text_and_url = test_x_with_image = test_x_dry_run_does_not_post = test_x_spam_warning = None
    test_x_mismatch_never_posts = test_x_logged_out = test_instagram_photo_caption = test_facebook_page = test_linkedin = test_threads = None


if __name__ == "__main__":
    unittest.main()
