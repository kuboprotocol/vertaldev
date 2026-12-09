"""Testes do login no cartão seguro em vez de parar (navd_login.py + fiação no navd.py). Roda sem browser:
python3 -m unittest infra/vertal-browser/test_navd_login.py"""
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import navd_login as L  # noqa: E402
import navd_kyc as K  # noqa: E402

CASES = json.load(open(os.path.join(HERE, "login_card_cases.json"), encoding="utf-8"))
NAVD_SRC = open(os.path.join(HERE, "navd.py"), encoding="utf-8").read()


class StripTests(unittest.TestCase):
    def test_cases_same_as_ts(self):
        for c in CASES["strip"]:
            out, removed = L.strip_login_stop(c["in"])
            self.assertEqual(out, c["out"], c["in"])
            self.assertEqual(removed, c["removed"], c["in"])

    def test_giveup_cases(self):
        for c in CASES["giveup"]:
            self.assertEqual(L.is_login_giveup(c["text"]), c["login"], c["text"])


class DoneBlockTests(unittest.TestCase):
    def test_blocks_only_with_flag_without_login_request_and_limited(self):
        t = "A tarefa foi interrompida porque uma tela de login foi detectada."
        self.assertTrue(L.should_block_done(True, t, 0, 0))
        self.assertTrue(L.should_block_done(True, t, 0, 1))
        self.assertFalse(L.should_block_done(True, t, 0, L.MAX_DONE_BLOCKS))  # nunca prende o agente
        self.assertFalse(L.should_block_done(True, t, 1, 0))  # já pediu o login no cartão (ex.: usuário cancelou)
        self.assertFalse(L.should_block_done(False, t, 0, 0))  # sem a flag: como sempre
        self.assertFalse(L.should_block_done(True, "Post publicado.", 0, 0))

    def test_rule_says_card_and_continue_and_never_click_provider(self):
        r = L.LOGIN_CARD_RULE
        for s in ("request_login", "request_user_code", "TAREFA ORIGINAL", "NUNCA clique sozinho", "navegador ao vivo"):
            self.assertIn(s, r)

    def test_providers(self):
        self.assertEqual(L.clean_providers(["google", "Apple", "evil", "google", 3]), ["google", "apple"])
        self.assertIn("Continuar/Entrar com Google", L.provider_choice_text("google"))
        self.assertIn("request_login", L.MANUAL_TEXT)


class WiringTests(unittest.TestCase):
    def test_navd_only_with_worker_flag(self):
        self.assertIn('S.login_card = body.get("loginCard") is True', NAVD_SRC)
        self.assertIn("extend += \" \" + LOGINM.LOGIN_CARD_RULE", NAVD_SRC)
        self.assertIn("LOGINM.should_block_done(", NAVD_SRC)
        self.assertIn('"loginCard": True', NAVD_SRC)
        # provedor só se o cartão ofereceu; o agente nunca clica sem a escolha
        self.assertIn('raw.get("provider") in (p.get("providers") or [])', NAVD_SRC)

    def test_template_ships_module(self):
        docker = open(os.path.join(HERE, "e2b.Dockerfile"), encoding="utf-8").read()
        build = open(os.path.join(HERE, "build-template.mjs"), encoding="utf-8").read()
        self.assertIn("/opt/navigator/navd_login.py", docker)
        self.assertIn("navd_login.py", build)


class KycRearmTests(unittest.TestCase):
    def test_accepts(self):
        self.assertTrue(K.accepts_mime("", "application/pdf"))
        self.assertTrue(K.accepts_mime("image/*", "image/jpeg"))
        self.assertFalse(K.accepts_mime("image/*", "application/pdf"))
        self.assertTrue(K.accepts_mime(".jpg,.png", "image/jpeg"))
        self.assertTrue(K.accepts_mime("image/jpeg,image/png,application/pdf", "application/pdf"))
        self.assertTrue(K.wants_photo_only("image/jpeg,image/png"))
        self.assertFalse(K.wants_photo_only(""))
        self.assertFalse(K.wants_photo_only("image/*,application/pdf"))

    def test_rearm_slot(self):
        probe = {"fileInputs": [{"slot": 3, "accept": "image/*", "label": "Frente"}]}
        self.assertEqual(K.rearm_slot(probe, "image/jpeg"), 3)
        self.assertIsNone(K.rearm_slot(probe, "application/pdf"))
        two = {"fileInputs": [{"slot": 1, "accept": "", "label": "Frente"}, {"slot": 2, "accept": "", "label": "Verso"}]}
        self.assertIsNone(K.rearm_slot(two, "image/jpeg"))
        self.assertEqual(K.rearm_slot(two, "image/jpeg", "Verso"), 2)
        self.assertIsNone(K.rearm_slot({}, "image/jpeg"))

    def test_navd_commit_rearms_and_refuses_pdf_for_photo(self):
        self.assertIn('"needs_photo"', NAVD_SRC)
        self.assertIn("KYCM.rearm_slot(probe_now", NAVD_SRC)
        self.assertIn('S.emit("kyc_rearmed"', NAVD_SRC)


if __name__ == "__main__":
    unittest.main()
