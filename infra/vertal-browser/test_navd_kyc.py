"""Testes do KYC no navd: detecção (mesmos casos do TS) e que nada roda sem /kyc/arm.

  python3 -m unittest infra/vertal-browser/test_navd_kyc.py   (precisa de aiohttp)
"""
import importlib.util
import json
import os
import pathlib
import sys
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


if __name__ == "__main__":
    unittest.main()
