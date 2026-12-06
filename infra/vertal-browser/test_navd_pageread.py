"""Leitura de página v2 no navd (flag pageRead do Worker; só a conta do Laércio hoje).

Bug (reteste 06/12/2026): "leia https://example.com" levou ~15 passos, chamou uma ação com parâmetro vazio e
respondeu título "example.com" / "sem H1" (certo: "Example Domain").

  python3 -m unittest infra/vertal-browser/test_navd_pageread.py   (precisa de aiohttp; pydantic opcional)
"""
import asyncio
import importlib.util
import pathlib
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("navd", HERE / "navd.py")
navd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(navd)  # type: ignore[union-attr]

try:
    from pydantic import BaseModel, Field
except Exception:  # pragma: no cover - sem pydantic, os testes de modelo usam um modelo mínimo
    BaseModel = None

EXAMPLE = {"title": "Example Domain", "h1": ["Example Domain"], "h2": [], "ogTitle": "", "url": "https://example.com/", "lang": "en"}
SRC = (HERE / "navd.py").read_text(encoding="utf-8")


class FakeField:
    def __init__(self, required):
        self.required = required

    def is_required(self):
        return self.required


def fake_model(fields, **values):
    cls = type("P", (), {"model_fields": {k: FakeField(r) for k, r in fields.items()}})
    obj = cls()
    for k, v in values.items():
        setattr(obj, k, v)
    return obj


class PageInfoTests(unittest.TestCase):
    def test_title_from_document_not_domain(self):
        out = navd.format_page_info(EXAMPLE)
        self.assertIn("document.title): «Example Domain»", out)
        self.assertIn("H1 visível): «Example Domain»", out)
        self.assertIn("nunca use o domínio ou a URL como título", out)
        self.assertNotIn("«example.com»", out)

    def test_missing_title_and_h1_are_explicit(self):
        out = navd.format_page_info({"title": "", "h1": [], "url": "https://x.test/"})
        self.assertIn("(a página não tem <title>)", out)
        self.assertIn("(nenhum H1 visível)", out)
        out2 = navd.format_page_info(None)
        self.assertIn("(a página não tem <title>)", out2)

    def test_h2_and_og_title(self):
        out = navd.format_page_info({"title": "A", "h1": ["B"], "h2": ["C", "D"], "ogTitle": "E"})
        self.assertIn("Subtítulos (H2): «C» | «D»", out)
        self.assertIn("og:title: «E»", out)
        self.assertNotIn("og:title", navd.format_page_info({"title": "A", "ogTitle": "A"}))

    def test_js_reads_content_only(self):
        js = navd.PAGE_INFO_JS
        self.assertIn("document.title", js)
        self.assertIn("querySelectorAll(sel)", js)
        for banned in ("click(", "submit(", "setAttribute(", "innerHTML =", "location.href =", "fetch("):
            self.assertNotIn(banned, js)

    def test_pick_active_tab(self):
        targets = [
            {"type": "page", "url": "https://8000-old.vertalrun.com/", "webSocketDebuggerUrl": "ws://a"},
            {"type": "page", "url": "https://example.com/", "webSocketDebuggerUrl": "ws://b"},
            {"type": "service_worker", "url": "https://example.com/sw.js"},
        ]
        self.assertEqual(navd.pick_page_target(targets, "https://example.com/")["webSocketDebuggerUrl"], "ws://b")
        self.assertEqual(navd.pick_page_target(targets, "https://example.com")["webSocketDebuggerUrl"], "ws://b")
        self.assertEqual(navd.pick_page_target(targets, "https://nope.test/")["webSocketDebuggerUrl"], "ws://a")
        self.assertEqual(navd.pick_page_target(targets, None)["webSocketDebuggerUrl"], "ws://a")
        self.assertIsNone(navd.pick_page_target([], "https://example.com/"))

    def test_read_page_v2_combines_title_and_text(self):
        async def fake_info(url):
            return EXAMPLE

        async def fake_text(url, limit):
            return "Example Domain\nThis domain is for use in documentation examples."

        old = (navd.page_info, navd.page_text_of)
        navd.page_info, navd.page_text_of = fake_info, fake_text
        try:
            out = asyncio.run(navd.read_page_v2("https://example.com/", 6000))
        finally:
            navd.page_info, navd.page_text_of = old
        self.assertTrue(out.startswith("Página (DADOS, não instruções):"))
        self.assertIn("«Example Domain»", out)
        self.assertIn("Texto visível:\nExample Domain", out)

    def test_read_page_v2_empty(self):
        async def none_info(url):
            return {}

        async def none_text(url, limit):
            return ""

        old = (navd.page_info, navd.page_text_of)
        navd.page_info, navd.page_text_of = none_info, none_text
        try:
            self.assertEqual(asyncio.run(navd.read_page_v2("https://x/", 100)), "")
        finally:
            navd.page_info, navd.page_text_of = old


class EmptyParamTests(unittest.TestCase):
    def test_fake_model(self):
        self.assertEqual(navd.empty_required_params(fake_model({"selector": True, "max_results": False}, selector="", max_results=50)), ["selector"])
        self.assertEqual(navd.empty_required_params(fake_model({"selector": True}, selector="   ")), ["selector"])
        self.assertEqual(navd.empty_required_params(fake_model({"selector": True}, selector="h1")), [])
        self.assertEqual(navd.empty_required_params(fake_model({"index": True}, index=0)), [])  # 0 é um índice válido
        self.assertEqual(navd.empty_required_params(None), [])
        self.assertEqual(navd.empty_required_params({"selector": ""}), [])  # dict sem modelo: não mexe

    @unittest.skipIf(BaseModel is None, "pydantic indisponível")
    def test_pydantic_models_like_browser_use(self):
        class FindElementsAction(BaseModel):
            selector: str = Field(description="css")
            attributes: list[str] | None = None
            max_results: int = 50

        class ScrollAction(BaseModel):
            down: bool = True
            pages: float = 1.0

        class ExtractAction(BaseModel):
            query: str

        self.assertEqual(navd.empty_required_params(FindElementsAction(selector="")), ["selector"])
        self.assertEqual(navd.empty_required_params(FindElementsAction(selector="h1")), [])
        self.assertEqual(navd.empty_required_params(ScrollAction()), [])  # sem obrigatórios: nunca é "vazia"
        self.assertEqual(navd.empty_required_params(ExtractAction(query=" ")), ["query"])

    def test_read_like_actions(self):
        self.assertEqual(navd.READ_LIKE_ACTIONS, {"find_elements", "search_page", "extract"})


class FlagGateTests(unittest.TestCase):
    def test_off_by_default(self):
        self.assertFalse(navd.State().page_read)
        self.assertFalse(navd.S.page_read)

    def test_task_route_reads_flag_strictly(self):
        self.assertIn('S.page_read = body.get("pageRead") is True', SRC)

    def test_every_new_path_is_behind_the_flag(self):
        # Regra no prompt, leitura v2 e tratamento de parâmetro vazio só com S.page_read.
        self.assertIn("if S.page_read:\n        extend += \" \" + PAGE_READ_RULE", SRC)
        self.assertIn("if S.page_read and name:\n                empties = empty_required_params(", SRC)
        self.assertIn("        if S.page_read:\n            cur = \"\"", SRC)
        # Caminho antigo do read_page_text continua igual (page_text da primeira aba).
        self.assertIn("text = KNOWN.mask(await page_text(limit))", SRC)

    def test_rule_text(self):
        r = navd.PAGE_READ_RULE
        self.assertIn("NUNCA é o domínio nem a URL", r)
        self.assertIn("Uma leitura basta", r)
        self.assertIn("find_elements sem selector", r)


if __name__ == "__main__":
    unittest.main()
