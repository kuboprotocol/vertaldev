"""Caixinha "Não sou um robô" no navd (flag humanCheck do Worker; hoje só a conta do Laércio).

Caso real 08/12/2026: login do Substack parou em "Please complete the captcha to continue" (reCAPTCHA v2) e o agente
pediu 5× ao usuário e desistiu.

  python3 -m unittest infra/vertal-browser/test_navd_humancheck.py   (precisa de aiohttp)
"""
import asyncio
import importlib.util
import pathlib
import random
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import navd_humancheck as H  # noqa: E402

NAVD_SRC = (HERE / "navd.py").read_text(encoding="utf-8")

TURNSTILE = "https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/if/ov2/av0/rcv/abc/0x4AAA/auto/fbE/new/normal/auto/"
RECAPTCHA_ANCHOR = "https://www.google.com/recaptcha/api2/anchor?ar=1&k=6Lc_x&co=aHR0cHM6Ly9zdWJzdGFjay5jb206NDQz&hl=en&v=x&size=normal"
RECAPTCHA_BFRAME = "https://www.google.com/recaptcha/api2/bframe?hl=en&v=x&k=6Lc_x"
HCAPTCHA_BOX = "https://newassets.hcaptcha.com/captcha/v1/abc/static/hcaptcha.html#frame=checkbox&id=0x&host=example.com&sitekey=1"
HCAPTCHA_CHALLENGE = "https://newassets.hcaptcha.com/captcha/v1/abc/static/hcaptcha.html#frame=challenge&id=0x&host=example.com"
BOX = {"x": 100, "y": 200, "w": 300, "h": 65}
RBOX = {"x": 400, "y": 300, "w": 304, "h": 78}


class DetectTests(unittest.TestCase):
    def test_vendors(self):
        self.assertEqual(H.vendor_of(TURNSTILE, H.CHECKBOX_FRAMES), "turnstile")
        self.assertEqual(H.vendor_of(RECAPTCHA_ANCHOR, H.CHECKBOX_FRAMES), "recaptcha")
        self.assertEqual(H.vendor_of("https://www.recaptcha.net/recaptcha/enterprise/anchor?k=1", H.CHECKBOX_FRAMES), "recaptcha")
        self.assertEqual(H.vendor_of(HCAPTCHA_BOX, H.CHECKBOX_FRAMES), "hcaptcha")
        self.assertIsNone(H.vendor_of(HCAPTCHA_CHALLENGE, H.CHECKBOX_FRAMES))
        self.assertEqual(H.vendor_of(HCAPTCHA_CHALLENGE, H.PUZZLE_FRAMES), "hcaptcha")
        self.assertEqual(H.vendor_of(RECAPTCHA_BFRAME, H.PUZZLE_FRAMES), "recaptcha")
        self.assertIsNone(H.vendor_of(RECAPTCHA_BFRAME, H.CHECKBOX_FRAMES))
        # domínios parecidos não contam
        self.assertIsNone(H.vendor_of("https://challenges.cloudflare.com.evil.test/x", H.CHECKBOX_FRAMES))
        self.assertIsNone(H.vendor_of("https://evil.test/?u=https://www.google.com/recaptcha/api2/anchor", H.CHECKBOX_FRAMES))
        self.assertIsNone(H.vendor_of("https://www.youtube.com/embed/x", H.CHECKBOX_FRAMES))

    def test_text_hints_pt_en_es(self):
        for t in ["Verify you are human by completing the action below.", "Não sou um robô", "NÃO SOU UM ROBÔ",
                  "Please complete the captcha to continue", "I’m not a robot", "No soy un robot", "Verifique se você é humano"]:
            self.assertTrue(H.text_hit(t), t)
        for t in ["Entrar na sua conta", "Robótica para crianças", "human resources", ""]:
            self.assertIsNone(H.text_hit(t), t)

    def test_classify_checkbox_turnstile(self):
        d = H.classify([{"url": TURNSTILE, "box": BOX}], "Verify you are human")
        self.assertTrue(d["detected"])
        self.assertEqual(d["vendor"], "turnstile")
        self.assertEqual(d["checkbox"]["vendor"], "turnstile")
        self.assertIsNone(d["puzzle"])
        self.assertFalse(d["solved"])

    def test_substack_case_recaptcha(self):
        # reCAPTCHA renderiza o bframe escondido em top:-10000px já de início: não é quebra-cabeça.
        frames = [{"url": RECAPTCHA_ANCHOR, "box": RBOX}, {"url": RECAPTCHA_BFRAME, "box": {"x": 0, "y": -10000, "w": 400, "h": 580}}]
        d = H.classify(frames, "Please complete the captcha to continue")
        self.assertTrue(d["detected"])
        self.assertEqual(d["checkbox"]["vendor"], "recaptcha")
        self.assertIsNone(d["puzzle"])

    def test_puzzle_visible_is_escalation(self):
        frames = [{"url": RECAPTCHA_ANCHOR, "box": RBOX}, {"url": RECAPTCHA_BFRAME, "box": {"x": 300, "y": 100, "w": 400, "h": 580}}]
        self.assertEqual(H.classify(frames)["puzzle"], "recaptcha")
        frames = [{"url": HCAPTCHA_BOX, "box": RBOX}, {"url": HCAPTCHA_CHALLENGE, "box": {"x": 300, "y": 100, "w": 400, "h": 600}}]
        self.assertEqual(H.classify(frames)["puzzle"], "hcaptcha")
        # bframe minúsculo (0x0 enquanto carrega) não é quebra-cabeça
        frames = [{"url": RECAPTCHA_BFRAME, "box": {"x": 0, "y": 0, "w": 0, "h": 0}}]
        self.assertIsNone(H.classify(frames)["puzzle"])

    def test_hidden_or_tiny_checkbox_not_clicked(self):
        self.assertIsNone(H.classify([{"url": TURNSTILE, "box": {"x": 0, "y": 0, "w": 0, "h": 0}}])["checkbox"])
        self.assertIsNone(H.classify([{"url": TURNSTILE, "box": None}])["checkbox"])
        # Turnstile invisível/gerenciado sem widget: só texto → detectado, sem caixinha
        d = H.classify([], "Checking if the site connection is secure")
        self.assertTrue(d["detected"])
        self.assertIsNone(d["checkbox"])

    def test_solved_by_token_or_checked(self):
        self.assertTrue(H.classify([{"url": TURNSTILE, "box": BOX}], "", tokens=1)["solved"])
        self.assertTrue(H.classify([{"url": RECAPTCHA_ANCHOR, "box": RBOX, "checked": True}])["solved"])
        self.assertFalse(H.classify([{"url": RECAPTCHA_ANCHOR, "box": RBOX, "checked": False}])["solved"])

    def test_nothing(self):
        d = H.classify([{"url": "https://www.youtube.com/embed/x", "box": BOX}], "Bem-vindo")
        self.assertFalse(d["detected"])


class ClickPointTests(unittest.TestCase):
    def test_inner_checkbox_center_with_small_jitter(self):
        inner = {"x": 16, "y": 20, "w": 24, "h": 24}  # coords dentro do iframe
        for seed in range(50):
            x, y = H.checkbox_point("turnstile", BOX, inner, random.Random(seed))
            self.assertTrue(abs(x - (100 + 28)) <= 4.01, x)
            self.assertTrue(abs(y - (200 + 32)) <= 4.01, y)

    def test_fallback_offsets_inside_widget(self):
        for vendor, box in [("turnstile", BOX), ("recaptcha", RBOX), ("hcaptcha", RBOX)]:
            xs = [H.checkbox_point(vendor, box, None, random.Random(s)) for s in range(30)]
            for x, y in xs:
                self.assertTrue(box["x"] + 2 <= x <= box["x"] + 70, (vendor, x))
                self.assertTrue(box["y"] + 2 <= y <= box["y"] + box["h"] - 2, (vendor, y))
            self.assertGreater(len({round(x, 2) for x, _ in xs}), 5, "desvio aleatório")
        x, y = H.checkbox_point("recaptcha", RBOX, None, random.Random(1))
        self.assertTrue(abs(y - (300 + 39)) <= 3.01)

    def test_bogus_inner_box_ignored(self):
        x, y = H.checkbox_point("turnstile", BOX, {"x": 0, "y": 0, "w": 900, "h": 900}, random.Random(2))
        self.assertTrue(BOX["x"] <= x <= BOX["x"] + 40)

    def test_mouse_path_ends_on_target(self):
        pts = H.mouse_path((800, 500), (130.5, 232.2), random.Random(3))
        self.assertGreaterEqual(len(pts), 14)
        self.assertEqual(pts[-1], (130.5, 232.2))
        # não teleporta: passos com distância limitada
        prev = (800, 500)
        for p in pts:
            self.assertLess(((p[0] - prev[0]) ** 2 + (p[1] - prev[1]) ** 2) ** 0.5, 200)
            prev = p


class StateTests(unittest.TestCase):
    def test_at_most_three_clicks_per_page(self):
        s = H.HumanCheckState()
        k = H.page_key("https://substack.com/sign-in?x=1")
        self.assertEqual(k, "substack.com/sign-in")
        for _ in range(3):
            self.assertGreater(s.left(k), 0)
            s.count(k)
        self.assertEqual(s.left(k), 0)
        self.assertEqual(s.left(H.page_key("https://substack.com/other")), 3)
        s.reset_run()
        self.assertEqual(s.left(k), 3)

    def test_stop_texts(self):
        self.assertIn("Assumir controle", H.stop_text("puzzle", "pt"))
        self.assertIn("3 vezes", H.stop_text("not_cleared", "pt"))
        self.assertIn("Take control", H.stop_text("puzzle", "en"))
        self.assertIn("Tomar control", H.stop_text("not_cleared", "es"))
        self.assertIn("Parei", H.stop_text("x", "zz"))


class FakeAttemptTests(unittest.TestCase):
    """attempt() com CDP falso: clica 1×, libera; ou vira quebra-cabeça e para; ou esgota 3 cliques."""

    def run_attempt(self, probes, state=None, wait_s=2.5):
        seq = list(probes)
        clicks = []

        async def fake_probe(ws, lt):
            return seq.pop(0) if len(seq) > 1 else seq[0]

        async def fake_click(ws, x, y, rng=None, start=None):
            clicks.append((x, y))

        async def fake_sleep(_):
            return None

        orig = (H.probe, H.human_click, H.asyncio.sleep)
        H.probe, H.human_click = fake_probe, fake_click
        try:
            st = state or H.HumanCheckState()
            res = asyncio.run(H.attempt(st, lambda: _ws(), lambda: _empty(), wait_s=wait_s, rng=random.Random(0)))
        finally:
            H.probe, H.human_click = orig[0], orig[1]
        return res, clicks, st

    def test_click_then_solved(self):
        before = {"url": "https://x.test/login", "frames": [{"url": TURNSTILE, "box": BOX}], "text": "Verify you are human", "tokens": 0}
        after = {**before, "tokens": 1}
        res, clicks, _ = self.run_attempt([before, after])
        self.assertEqual(res["status"], "solved")
        self.assertEqual(len(clicks), 1)

    def test_click_then_puzzle_stops(self):
        before = {"url": "https://substack.com/sign-in", "frames": [{"url": RECAPTCHA_ANCHOR, "box": RBOX}], "text": "", "tokens": 0}
        after = {**before, "frames": before["frames"] + [{"url": RECAPTCHA_BFRAME, "box": {"x": 300, "y": 50, "w": 400, "h": 580}}]}
        res, clicks, st = self.run_attempt([before, after])
        self.assertEqual(res["status"], "puzzle")
        self.assertEqual(st.stop_reason, "puzzle")
        self.assertEqual(len(clicks), 1)

    def test_three_clicks_then_exhausted(self):
        page = {"url": "https://x.test/login", "frames": [{"url": TURNSTILE, "box": BOX}], "text": "", "tokens": 0}
        st = H.HumanCheckState()
        statuses = []
        total = 0
        for _ in range(4):
            res, clicks, st = self.run_attempt([page], state=st, wait_s=0.01)
            statuses.append(res["status"])
            total += len(clicks)
        self.assertEqual(total, 3)
        self.assertEqual(statuses[:2], ["not_cleared", "not_cleared"])
        self.assertEqual(statuses[2], "exhausted")
        self.assertEqual(statuses[3], "exhausted")
        self.assertEqual(st.stop_reason, "not_cleared")

    def test_no_challenge_no_click(self):
        res, clicks, _ = self.run_attempt([{"url": "https://x.test/", "frames": [], "text": "oi", "tokens": 0}])
        self.assertEqual(res["status"], "none")
        self.assertEqual(clicks, [])


async def _ws():
    return "ws://fake"


async def _empty():
    return []


class NavdWiringTests(unittest.TestCase):
    def test_flag_is_strict_and_default_off(self):
        self.assertIn('S.human_check = body.get("humanCheck") is True', NAVD_SRC)
        self.assertIn("self.human_check = False", NAVD_SRC)

    def test_old_rule_kept_when_off(self):
        self.assertIn('("" if human_check_on() else "Não resolva captcha: peça ao usuário para assumir o controle com ask_user. ")', NAVD_SRC)
        self.assertIn("extend += \" \" + HCM.HUMAN_CHECK_RULE", NAVD_SRC)

    def test_rule_forbids_puzzles(self):
        self.assertIn("click_human_check", H.HUMAN_CHECK_RULE)
        self.assertIn("Nunca tente resolver quebra-cabeça", H.HUMAN_CHECK_RULE)

    def test_no_paid_solver_or_spoofing(self):
        src = (HERE / "navd_humancheck.py").read_text(encoding="utf-8").lower()
        for bad in ["2captcha", "anti-captcha", "anticaptcha", "capsolver", "capmonster", "deathbycaptcha", "useragentoverride",
                    "setuseragentoverride", "navigator.webdriver", "audio challenge solve"]:
            self.assertNotIn(bad, src)


if __name__ == "__main__":
    unittest.main()
