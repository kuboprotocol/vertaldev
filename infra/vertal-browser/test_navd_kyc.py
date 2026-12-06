"""Testes do KYC no navd: detecção (mesmos casos do TS) e que nada roda sem /kyc/arm.

  python3 -m unittest infra/vertal-browser/test_navd_kyc.py   (precisa de aiohttp)
"""
import importlib.util
import json
import os
import pathlib
import sys
import time
import unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import navd_kyc  # noqa: E402

spec = importlib.util.spec_from_file_location("navd", HERE / "navd.py")
navd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(navd)  # type: ignore[union-attr]
CASES = json.loads((HERE / "kyc_cases.json").read_text(encoding="utf-8"))["cases"]


class KycDetectionTests(unittest.TestCase):
    def test_shared_cases(self):
        for c in CASES:
            got = navd_kyc.detect_kyc(c["probe"])
            self.assertEqual(got["detected"], c["detected"], c["name"])
            if not c["detected"]:
                continue
            if "kind" in c:
                self.assertEqual(got["kind"], c["kind"], c["name"])
            if "vendor" in c:
                self.assertEqual((got["vendor"] or {}).get("id"), c["vendor"], c["name"])
            if "liveCameraOnly" in c:
                self.assertEqual(got["liveCameraOnly"], c["liveCameraOnly"], c["name"])
            if "slots" in c:
                self.assertEqual(got["slots"], c["slots"], c["name"])

    def test_probe_script_never_touches_camera(self):
        js = navd_kyc.KYC_PROBE_JS
        for banned in ("getUserMedia", "mediaDevices", "new MediaStream", "captureStream", ".play(", "setAttribute(", "innerHTML ="):
            self.assertNotIn(banned, js)

    def test_disarmed_by_default(self):
        self.assertIsNotNone(navd.KYC)
        self.assertFalse(navd.KYC.armed)
        self.assertFalse(navd.KYC.skip_actions)

    def test_arm_expires_by_itself(self):
        st = navd_kyc.KycState()
        self.assertFalse(st.armed)
        st.armed = True
        self.assertTrue(st.armed)
        st.armed_until = 0
        self.assertFalse(st.armed)  # venceu: o navd para de pausar sem precisar do Worker
        st.armed = True
        st.armed = False
        self.assertFalse(st.armed)

    def test_safe_file_name_and_magic(self):
        self.assertEqual(navd_kyc.safe_file_name("Frente RG.JPG", "image/jpeg"), "frente-rg.jpg")
        self.assertEqual(navd_kyc.safe_file_name("../../etc/passwd", "application/pdf"), "etc-passwd.pdf")
        self.assertTrue(navd_kyc.magic_ok("image/png", b"\x89PNG\r\n\x1a\n" + b"0" * 8))
        self.assertFalse(navd_kyc.magic_ok("image/png", b"%PDF-1.7" + b"0" * 8))

    def test_sweep_removes_files(self):
        st = navd_kyc.KycState()
        d = st.file_dir()
        p = os.path.join(d, "x.jpg")
        with open(p, "wb") as fh:
            fh.write(b"x")
        st.files.append((p, 0))
        self.assertEqual(st.sweep(), 1)
        self.assertFalse(os.path.exists(p))
        st.sweep(force=True)
        self.assertFalse(os.path.isdir(d))

    def test_kyc_routes_registered_only_as_new_paths(self):
        src = (HERE / "navd.py").read_text(encoding="utf-8")
        self.assertIn('web.post("/kyc/arm", kyc_arm)', src)
        # nada de câmera virtual / mídia falsa no navd
        for banned in ("use-fake-device-for-media-stream", "use-fake-ui-for-media-stream", "use-file-for-fake-video-capture", "v4l2loopback"):
            self.assertNotIn(banned, src)


class _Node:
    def __init__(self, tag, attrs=None, text=""):
        self.tag_name = tag
        self.attributes = attrs or {}
        self._text = text

    def get_all_children_text(self):
        return self._text


class _Session:
    def __init__(self, url, nodes):
        self.url = url
        self.nodes = nodes

    async def get_current_page_url(self):
        return self.url

    async def get_element_by_index(self, i):
        return self.nodes.get(i)


class _Agent:
    def __init__(self):
        self.stopped = False
        self.state = type("St", (), {"last_result": ["erro da pausa"], "consecutive_failures": 4})()

    def stop(self):
        self.stopped = True


PAGE = "https://teste.vertalrun.com/kyc?x=1"


class KycFilledFieldTests(unittest.TestCase):
    """Bug do teste real (05/12): depois do upload pelo celular o agente digitava/limpava o campo e apagava o arquivo (~10×)."""

    def setUp(self):
        self.st = navd_kyc.KycState()
        navd.KYC = self.st
        navd.S.agent = _Agent()
        navd.S.events = [] if hasattr(navd.S, "events") else None
        self.st.mark_filled(navd_kyc.page_key(PAGE), 0, "Frente do documento Choose File", "teste-documento-vertal.png", "/tmp/x.png")
        self.sess = _Session(PAGE, {
            3: _Node("input", {"type": "file", "name": "frente"}),
            4: _Node("button", {"type": "submit"}, "Continuar"),
            5: _Node("input", {"type": "text", "name": "nome"}),
        })

    def run_async(self, coro):
        import asyncio
        return asyncio.new_event_loop().run_until_complete(coro)

    def test_note_names_fields_and_files(self):
        note = navd_kyc.filled_note(self.st.filled_for(PAGE))
        self.assertIn("Frente do documento", note)
        self.assertIn("teste-documento-vertal.png", note)
        self.assertNotIn("Choose File", note)
        self.assertIn("Não mexa", note)

    def test_blocks_input_and_click_on_filled_file_field(self):
        for action in ("input", "click"):
            err = self.run_async(navd.kyc_field_guard(action, {"index": 3, "text": "", "clear": True}, self.sess))
            self.assertTrue(err and "já tem o arquivo" in err, action)

    def test_other_fields_and_other_pages_are_free(self):
        self.assertIsNone(self.run_async(navd.kyc_field_guard("input", {"index": 5, "text": "Ana"}, self.sess)))
        other = _Session("https://outro.site/form", self.sess.nodes)
        self.assertIsNone(self.run_async(navd.kyc_field_guard("input", {"index": 3, "text": ""}, other)))

    def test_loop_stops_agent_after_max_hits(self):
        for _ in range(navd_kyc.FIELD_GUARD_MAX_HITS - 1):
            self.run_async(navd.kyc_field_guard("input", {"index": 3}, self.sess))
        self.assertFalse(navd.S.agent.stopped)
        err = self.run_async(navd.kyc_field_guard("input", {"index": 3}, self.sess))
        self.assertTrue(navd.S.agent.stopped)
        self.assertEqual(self.st.stop_reason, "field_loop")
        self.assertIn("Parei", err)

    def test_final_button_needs_confirmation_only_after_phone_fill(self):
        self.assertTrue(navd.kyc_submit_reason("click", "Continuar", PAGE).startswith("kyc_submit"))
        self.assertTrue(navd.kyc_submit_reason("send_keys", "", PAGE, "Enter"))
        self.assertIsNone(navd.kyc_submit_reason("click", "Frente do documento", PAGE))
        self.assertIsNone(navd.kyc_submit_reason("click", "Continuar", "https://outro.site/"))
        self.st.filled = {}
        self.assertIsNone(navd.kyc_submit_reason("click", "Continuar", PAGE))

    def test_resume_note_replaces_pause_errors(self):
        import types
        if "browser_use.agent.views" not in sys.modules:
            try:
                import browser_use.agent.views  # noqa: F401
            except Exception:
                class _AR:
                    def __init__(self, **kw):
                        self.__dict__.update(kw)
                mod = types.ModuleType("browser_use.agent.views")
                mod.ActionResult = _AR
                sys.modules.setdefault("browser_use", types.ModuleType("browser_use"))
                sys.modules.setdefault("browser_use.agent", types.ModuleType("browser_use.agent"))
                sys.modules["browser_use.agent.views"] = mod
        navd.kyc_resume_note(navd_kyc.page_key(PAGE))
        res = navd.S.agent.state.last_result
        self.assertEqual(len(res), 1)
        self.assertIn("teste-documento-vertal.png", res[0].extracted_content)
        self.assertEqual(navd.S.agent.state.consecutive_failures, 0)

    def test_reset_run_clears_fill_and_keeps_stop_only_as_cooldown(self):
        self.st.note_stop("k", "expired")
        self.assertEqual(self.st.recently_stopped("k"), "expired")  # mesma tarefa: para
        self.st.reset_run()
        self.assertEqual(self.st.filled, {})
        # Tarefa nova: o fim anterior não para nada; só segura o cartão de reabrir sozinho.
        self.assertIsNone(self.st.recently_stopped("k"))
        self.assertEqual(self.st.cooling("k"), "expired")
        self.assertIsNone(self.st.cooling("k", now=time.time() + navd_kyc.REOPEN_COOLDOWN_S + 1))
        self.assertIsNone(self.st.cooling("outra"))

    def tearDown(self):
        navd.S.agent = None


KYC_PROBE = {"url": PAGE, "title": "Verificação", "text": "Verifique sua identidade. Envie a foto do documento (frente do documento).",
             "frames": [], "fileInputs": [{"slot": 0, "accept": "image/*", "label": "Frente do documento"}], "liveVideo": False, "links": []}


class KycNewTaskAfterCancelTests(unittest.TestCase):
    """Bug do teste real (05/12 23:2x): tarefa nova até 45 s depois de cancelar o KYC, na mesma sessão,
    parava na hora com "Parei: você cancelou…" (kyc_on_step rodava na página antiga antes de navegar)."""

    def setUp(self):
        self.st = navd_kyc.KycState()
        self.st.armed = True
        navd.KYC = self.st
        navd.S.agent = _Agent()
        navd.S.pending = {}
        self.opened = []
        self._probe, self._open = navd.kyc_probe, navd.kyc_open_request

        async def fake_probe():
            return dict(self.probe)

        def fake_open(det, probe, source):
            self.opened.append(source)
            return "rid"

        navd.kyc_probe = fake_probe
        navd.kyc_open_request = fake_open
        self.probe = KYC_PROBE
        self.st.reset_run("Abra " + PAGE + " e envie a foto do meu documento")
        self.st.note_stop(navd_kyc.page_key(PAGE), "cancelled")  # o usuário cancelou no celular

    def tearDown(self):
        navd.kyc_probe, navd.kyc_open_request = self._probe, self._open
        navd.S.agent = None
        navd.KYC = navd_kyc.KycState()

    def step(self):
        import asyncio
        asyncio.new_event_loop().run_until_complete(navd.kyc_on_step())

    def test_same_task_after_cancel_does_not_reopen_card(self):
        self.step()
        self.assertEqual(self.opened, [])
        self.assertTrue(navd.S.agent.stopped)
        self.assertEqual(self.st.stop_reason, "cancelled")

    def test_new_task_on_old_page_runs_normally(self):
        self.st.reset_run("Abra https://example.com e me diga o título")
        self.assertIsNone(self.st.last_stop)  # nomeia outro site: esquece o fim anterior
        self.step()
        self.assertFalse(navd.S.agent.stopped)
        self.assertIsNone(self.st.stop_reason)

    def test_new_task_without_url_never_stops_and_card_stays_closed(self):
        self.st.reset_run("Leia o título da página atual")
        self.assertIsNotNone(self.st.last_stop)  # sem site na tarefa: guarda só para não reabrir o cartão
        self.step()
        self.step()
        self.assertFalse(navd.S.agent.stopped)
        self.assertIsNone(self.st.stop_reason)
        self.assertEqual(self.opened, [])
        self.assertIn(navd_kyc.page_key(PAGE), self.st.handled)

    def test_new_task_same_site_keeps_cooldown_but_does_not_stop(self):
        self.st.reset_run("Abra " + PAGE + " de novo")
        self.assertIsNotNone(self.st.last_stop)
        self.step()
        self.assertFalse(navd.S.agent.stopped)
        self.assertEqual(self.opened, [])

    def test_new_task_after_cooldown_opens_card_normally(self):
        self.st.reset_run("Leia o título da página atual")
        k, r, t, run = self.st.last_stop
        self.st.last_stop = (k, r, t - navd_kyc.REOPEN_COOLDOWN_S - 1, run)
        self.step()
        self.assertEqual(self.opened, ["auto"])
        self.assertFalse(navd.S.agent.stopped)

    def test_new_task_for_other_site_never_opens_card_on_leftover_page(self):
        # Teste real 06/12 (B4): "leia https://example.com" 70 s depois do cancelamento (intervalo já passado),
        # o 1º passo ainda estava na página de KYC da tarefa anterior → abria cartão novo → "Parei: você cancelou…".
        self.st.reset_run("Use o navegador na nuvem e leia https://example.com, qual é o título?")
        self.st.last_stop = None  # intervalo já passou
        self.step()
        self.step()
        self.assertEqual(self.opened, [])
        self.assertFalse(navd.S.agent.stopped)
        self.assertIsNone(self.st.stop_reason)
        # Depois de navegar: página nova com KYC de verdade abre o cartão normalmente.
        self.probe = {**KYC_PROBE, "url": "https://example.com/verify"}
        self.step()
        self.assertEqual(self.opened, ["auto"])

    def test_task_on_same_site_or_without_site_still_detects_start_page(self):
        self.st.last_stop = None
        self.st.reset_run("Abra " + PAGE + " e envie a foto do meu documento")
        self.step()
        self.assertEqual(self.opened, ["auto"])
        self.opened.clear()
        self.st.reset_run("Envie a foto do meu documento nesta página")
        self.step()
        self.assertEqual(self.opened, ["auto"])

    def test_task_hosts(self):
        self.assertEqual(navd_kyc.task_hosts("read example.com please"), ["example.com"])
        self.assertEqual(navd_kyc.task_hosts("Abra https://www.gov.br/x e veja"), ["www.gov.br"])
        self.assertEqual(navd_kyc.task_hosts("Leia o título da página atual"), [])
        self.assertEqual(navd_kyc.task_hosts("envie teste-documento-vertal.png"), [])
        self.assertTrue(navd_kyc.same_site("www.example.com", "example.com"))
        self.assertFalse(navd_kyc.same_site("example.com", "teste.vertalrun.com"))

    def test_disarmed_navd_does_nothing(self):
        self.st.armed = False  # flag desligada (todos os outros usuários): caminho padrão do navd intocado
        self.step()
        self.assertFalse(navd.S.agent.stopped)
        self.assertEqual(self.opened, [])
        self.assertNotIn(navd_kyc.page_key(PAGE), self.st.handled)


if __name__ == "__main__":
    unittest.main()
