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
        # site novo do X: links do post com /photo/1 e /analytics viram o link do post
        self.assertEqual(SOC.pick_post_url("x", ["/Vertaldev/status/2136761403641860414/photo/1"], "https://x.com"), "https://x.com/Vertaldev/status/2136761403641860414")
        self.assertEqual(SOC.pick_post_url("x", ["/Vertaldev/status/99/analytics"], "https://x.com"), "https://x.com/Vertaldev/status/99")

    def test_match_prefix(self):
        # o X mostra "vertal.dev" no lugar de https://vertal.dev: compara só o começo, antes do link
        self.assertEqual(SOC.match_prefix("Automação para empresas\nsem código https://vertal.dev #IA"), "automacao para empresas sem codigo")
        self.assertEqual(SOC.match_prefix("https://vertal.dev é o app"), "https://vertal.dev e o app")

    def test_x_flow_uses_new_site_first(self):
        # site novo (dez/2026): home + textarea, seletores antigos ficam como reserva
        steps = SOC.FLOWS["x"]["steps"]
        self.assertEqual(steps[0]["url"], "https://x.com/home")
        typ = next(s for s in steps if s["op"] == "type")
        self.assertTrue(typ["sel"][0].startswith("form "))
        self.assertIn('[data-testid="tweetTextarea_0"]', typ["sel"])
        sub = next(s for s in steps if s["op"] == "submit")
        self.assertEqual(sub["hotkey"], "ctrl+enter")
        self.assertIn('button[aria-label="Account menu"]', SOC.FLOWS["x"]["logged_in"])
        self.assertIn('[data-testid="SideNav_AccountSwitcher_Button"]', SOC.FLOWS["x"]["logged_in"])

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

X_NEW = """<html><body>""" + COMMON_JS + """
<nav aria-label="Primary" style="width:200px;height:120px">
  <a href="/home" aria-label="Home" style="display:block;width:50px;height:20px">Home</a>
  <a id=prof aria-label="Profile" style="display:block;width:50px;height:20px">Profile</a>
  <a id=navpost href="#" aria-label="Post" style="display:block;width:50px;height:20px">Post</a>
  <button aria-label="Account menu" style="width:100px;height:20px">VERTAL DEV @Vertaldev</button>
</nav>
<form id=f style="width:600px;height:200px"><div data-composer="v1">
  <textarea aria-label="What's happening?" placeholder="What's happening?" rows=1 style="width:400px;height:60px"></textarea>
  <input type=file class=sr-only multiple accept=".jpg,.jpeg,.png,image/jpeg,image/png" style="display:none">
  <button type=button aria-label="Add media" style="width:20px;height:20px"></button>
  <button type=button id=post disabled style="width:60px;height:30px"><span>Post</span></button>
</div></form>
<div id=feed></div>
<section aria-live="polite" aria-label="Notifications" id=toasts style="width:300px;min-height:5px"></section>
<script>
const seg = location.pathname.split('/')[1];
$('#prof').setAttribute('href', '/' + seg + '/vertal');
if (seg === 'xchanged') $('#f').remove();
const ta = $('textarea'), bt = $('#post'), fi = $('input[type=file]');
window.__nav = 0; $('#navpost').addEventListener('click', (e) => { e.preventDefault(); window.__nav++; });
ta && ta.addEventListener('input', () => { bt.disabled = seg === 'xkey' || !ta.value.trim(); });
fi && fi.addEventListener('change', () => $('#f').insertAdjacentHTML('beforeend', '<img src="blob:https://x.com/1" width=40 height=40 alt="">'));
function send() {
  if (seg === 'xstuck') return;
  window.__posted = ta.value; sessionStorage.setItem('posted', ta.value); ta.dataset.last = ta.value.replace('https://', '');
  if (location.search.includes('spam')) { show('<div>This request looks like it might be automated.</div>'); return; }
  ta.value = ''; bt.disabled = true;
  if (seg === 'xfeed') $('#feed').insertAdjacentHTML('afterbegin', '<article style="display:block;width:400px;height:40px">VERTAL DEV @Vertaldev agora ' + ta.dataset.last + ' <a href="/xfeed/vertal/status/3003">agora</a></article>');
  if (!['xnotoast', 'xlag', 'xfeed'].includes(seg)) $('#toasts').innerHTML = '<div role=status><span>Your post was sent.</span> <a href="/x/vertal/status/2001">View</a></div>';
}
bt && bt.addEventListener('click', () => { if (!bt.disabled) send(); });
ta && ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && ta.value.trim()) { e.preventDefault(); send(); } });
</script></body></html>"""

PAGES = {
    # X ANTIGO (até dez/2026): editor contenteditable tweetTextarea_0, botão tweetButton desabilitado até ter texto,
    # toast data-testid=toast com link do post.
    "/xold/home": """<html><body>""" + COMMON_JS + """
<div data-testid="SideNav_AccountSwitcher_Button" style="width:10px;height:10px">eu</div>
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
    # X NOVO (dez/2026, abs.twimg.com/x-web): sem data-testid; textarea "What's happening?" num <form> na home,
    # botão "Post" type=button desabilitado até ter texto, Ctrl+Enter publica, toast numa região aria-live.
    # Variações pelo caminho: /x (toast com link), /xnotoast (só esvazia a caixa; link vem do perfil, com post fixado
    # antigo no topo), /xkey (botão nunca habilita: só Ctrl+Enter), /xstuck (clique não envia), /xchanged (logado, sem caixa).
    "/x/home": X_NEW, "/xnotoast/home": X_NEW, "/xlag/home": X_NEW, "/xfeed/home": X_NEW,
    # perfil que só mostra o post novo depois de recarregar (atraso do X logo depois de publicar)
    "/xlag/vertal": """<html><body><main id=m></main><script>
const n = Number(sessionStorage.getItem('loads') || 0) + 1; sessionStorage.setItem('loads', String(n));
const p = sessionStorage.getItem('posted') || '';
document.getElementById('m').innerHTML = (n >= 2 ? '<article id=a2 style="display:block;width:400px;height:40px"><a href="/xlag/vertal/status/4004">agora</a></article>' : '')
  + '<article style="display:block;width:400px;height:40px">Post antigo <a href="/xlag/vertal/status/101">1d</a></article>';
if (n >= 2) document.getElementById('a2').prepend(document.createTextNode(p.replace('https://', '')));
</script></body></html>""", "/xkey/home": X_NEW, "/xstuck/home": X_NEW, "/xchanged/home": X_NEW,
    "/xnotoast/vertal": """<html><body><main id=m></main><script>
const p = sessionStorage.getItem('posted') || '';
document.getElementById('m').innerHTML = '<article style="display:block;width:400px;height:40px">Fixado · Post fixado antigo <a href="/xnotoast/vertal/status/100">1d</a></article>'
  + '<article id=a2 style="display:block;width:400px;height:40px"><a href="/xnotoast/vertal/status/2002/analytics">agora</a></article>';
document.getElementById('a2').prepend(document.createTextNode(p.replace('https://', '')));
</script></body></html>""",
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

    def x_url(self, path):
        SOC.FLOWS["x"]["steps"][0]["url"] = f"{self.base}{path}"

    # ── X novo (site de dez/2026) ──
    def test_x_post_exact_text_and_url(self):
        text = "Lancei o Vertal Dev 🚀\nTeste com @vertal e #ia https://vertal.dev"
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": text}, None))
        self.assertTrue(out["ok"], out)
        self.assertTrue(SOC.same_text(text, posted))
        self.assertTrue(out["url"].endswith("/x/vertal/status/2001"), out)

    def test_x_new_site_never_clicks_nav_post_link(self):
        async def flow(p):
            out = await SOC.post(p, {"network": "x", "text": "só o botão do formulário"}, None)
            return out, await p.ev("window.__nav")
        (out, nav), posted = self.run_flow(flow)
        self.assertTrue(out["ok"], out)
        self.assertEqual(nav, 0)  # o link "Post" do menu (abre outro compositor) não é o botão de publicar

    def test_x_with_image(self):
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "com foto"}, self.img))
        self.assertTrue(out["ok"], out)
        self.assertEqual(posted, "com foto")

    def test_x_dry_run_does_not_post(self):
        async def flow(p):
            out = await SOC.post(p, {"network": "x", "text": "só teste", "dryRun": True}, None)
            return out, await p.editor_text(SOC.X_EDITOR)
        (out, left), posted = self.run_flow(flow)
        self.assertEqual(out, {"ok": True, "dryRun": True, "submit": "button"})
        self.assertIsNone(posted)
        self.assertEqual(left, "")  # compositor fixo da home: o rascunho de teste é apagado

    def test_x_no_toast_link_from_profile_matching_text(self):
        self.x_url("/xnotoast/home")
        text = "Automação para empresas 40+ com IA\nhttps://vertal.dev #VibeCode"
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": text}, None))
        self.assertTrue(out["ok"], out)
        self.assertTrue(SOC.same_text(text, posted))
        # pula o post fixado antigo do topo e tira o /analytics
        self.assertTrue(out["url"].endswith("/xnotoast/vertal/status/2002"), out)

    def test_x_no_toast_profile_needs_reload(self):
        self.x_url("/xlag/home")
        text = "Toda segunda alguém abre a planilha à mão. https://vertal.dev #IA"
        async def flow(p):
            await p.goto(f"{self.base}/xlag/home")
            await p.ev("sessionStorage.clear()")
            return await SOC.post(p, {"network": "x", "text": text}, None)
        out, posted = self.run_flow(flow)
        self.assertTrue(out["ok"], out)
        self.assertTrue(out["url"].endswith("/xlag/vertal/status/4004"), out)

    def test_x_no_toast_link_from_home_timeline(self):
        self.x_url("/xfeed/home")
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "Post novo no topo da home https://vertal.dev"}, None))
        self.assertTrue(out["ok"], out)
        self.assertTrue(out["url"].endswith("/xfeed/vertal/status/3003"), out)

    def test_x_ctrl_enter_when_button_never_enables(self):
        self.x_url("/xkey/home")
        SOC.FLOWS["x"]["steps"][3]["timeout"] = 2
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "pelo atalho"}, None))
        self.assertTrue(out["ok"], out)
        self.assertEqual(posted, "pelo atalho")
        self.assertTrue(out["url"].endswith("/status/2001"), out)

    def test_x_click_that_does_not_send_is_not_success(self):
        self.x_url("/xstuck/home")
        SOC.FLOWS["x"]["steps"][-1]["timeout"] = 3
        SOC.FLOWS["x"]["steps"][3]["timeout"] = 2
        async def flow(p):
            out = await SOC.post(p, {"network": "x", "text": "não vai"}, None)
            return out, await p.editor_text(SOC.X_EDITOR)
        (out, left), posted = self.run_flow(flow)
        self.assertFalse(out["ok"])
        self.assertEqual(out["errorClass"], "ui_not_found")  # texto continua na caixa: não saiu (pode tentar de novo)
        self.assertEqual(left, "")

    def test_x_logged_in_but_site_changed(self):
        self.x_url("/xchanged/home")
        SOC.FLOWS["x"]["steps"][1]["timeout"] = 2
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "oi"}, None))
        self.assertFalse(out["ok"])
        self.assertEqual(out["errorClass"], "ui_not_found")
        self.assertTrue(out.get("siteChanged"), out)
        self.assertIn("mudou o site", out["message"])
        self.assertIsNone(posted)

    def test_x_check_login_new_site(self):
        chk, _ = self.run_flow(lambda p: SOC.check_login(p, "x"))
        self.assertTrue(chk["signedIn"], chk)

    # ── X antigo (reserva) ──
    def test_x_old_site_still_works(self):
        self.x_url("/xold/home")
        text = "Site antigo do X\n#ia"
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": text}, None))
        self.assertTrue(out["ok"], out)
        self.assertTrue(SOC.same_text(text, posted))
        self.assertTrue(out["url"].endswith("/x/vertal/status/1999"), out)

    def test_x_old_site_with_image_and_dry_run(self):
        self.x_url("/xold/home")
        out, _ = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "com foto"}, self.img))
        self.assertTrue(out["ok"], out)
        out, posted = self.run_flow(lambda p: SOC.post(p, {"network": "x", "text": "só teste", "dryRun": True}, None))
        self.assertEqual(out, {"ok": True, "dryRun": True, "submit": "button"})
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
        SOC.FLOWS["x"]["home"] = f"{self.base}/xold/home"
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
    test_x_new_site_never_clicks_nav_post_link = test_x_no_toast_link_from_profile_matching_text = test_x_ctrl_enter_when_button_never_enables = None
    test_x_click_that_does_not_send_is_not_success = test_x_logged_in_but_site_changed = test_x_check_login_new_site = None
    test_x_old_site_still_works = test_x_old_site_with_image_and_dry_run = None
    test_x_no_toast_profile_needs_reload = test_x_no_toast_link_from_home_timeline = None
    test_x_mismatch_never_posts = test_x_logged_out = test_instagram_photo_caption = test_facebook_page = test_linkedin = test_threads = None


if __name__ == "__main__":
    unittest.main()
