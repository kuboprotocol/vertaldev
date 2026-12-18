"""Testes das regras puras do Vertal AI Editor (python -m pytest infra/vertal-gpu-modal -q)."""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import editor_core as ed  # noqa: E402

W = [[0.5, 0.8, "Oi,"], [0.8, 1.0, "temos"], [1.0, 1.4, "30%"], [1.4, 1.6, "de"], [1.6, 2.0, "desconto"], [2.9, 3.2, "e"],
     [3.2, 3.6, "Milhões"], [3.6, 3.7, "de"], [3.7, 4.2, "clientes."], [9.0, 9.3, "R$"], [9.3, 9.8, "2.500"], [9.8, 10.2, "reais"],
     [15.0, 15.3, "vinte"], [15.3, 15.6, "mil"], [15.6, 16.0, "pessoas"], [17.0, 17.3, "e"], [17.3, 17.6, "dez"], [17.6, 17.9, "mil"],
     [17.9, 18.3, "pessoas"]]


def test_normalize_recipe_defaults_and_limits():
    r = ed.normalize_recipe({"format": "x", "zoom": 9, "variants": 7, "captions": {"style": "neon"}, "broll": {"enabled": "sim", "max": 99}})
    assert r["format"] == "9:16" and r["zoom"] == 1.3 and r["variants"] == 3
    assert r["captions"]["style"] == "pop" and r["broll"] == {"enabled": True, "max": ed.MAX_BROLL}
    assert ed.normalize_recipe({"captions": False})["captions"]["style"] == "none"
    assert ed.normalize_recipe({"hook": {"text": "a{\\b1}b\nc"}})["hook"]["text"] == "a b1 b c"


def test_variants_differ_and_never_repeat_hook():
    vs = ed.variant_recipes({"variants": 3, "hook": {"template": "alerta"}})
    assert [v["label"] for v in vs] == ["A", "B", "C"]
    assert len({v["hook"]["template"] for v in vs}) == 3
    assert len({v["captions"]["style"] for v in vs}) == 3
    assert len({v["pace"] for v in vs}) == 3
    assert len(ed.variant_recipes({})) == 1


def test_target_size_crop_and_blur():
    assert ed.target_size(720, 1280, "9:16") == (720, 1280, "crop")
    assert ed.target_size(720, 1280, "1:1") == (720, 720, "crop")
    assert ed.target_size(720, 1280, "16:9") == (1280, 720, "blur")      # vertical → horizontal: fundo desfocado, sem ampliar
    assert ed.target_size(3840, 2160, "16:9") == (1920, 1080, "crop")
    w, h, m = ed.target_size(1920, 1080, "9:16")
    assert m == "blur" and w * 16 == h * 9


def test_breath_gaps_cut_long_gaps_only():
    g = ed.breath_gaps(W[:6], 0.3)
    assert len(g) == 1 and 2.0 < g[0][0] < g[0][1] < 2.9


def test_find_numbers_units_scale_and_spacing():
    nums = ed.find_numbers(W, min_spacing=0)
    texts = [n["text"] for n in nums]
    assert texts[:2] == ["30%", "MILHÕES"]
    assert "R$ 2.500" in texts and "20.000" in texts
    assert ed.find_numbers(W, min_spacing=4.0)[0]["text"] == "30%"
    assert len(ed.find_numbers(W, min_spacing=0, max_items=2)) == 2
    assert ed.fmt_number(2.5e6, "R$") == "R$ 2,5 MI"


def test_group_charts_pairs_same_unit_close_numbers():
    nums = ed.find_numbers(W, min_spacing=0, max_items=10)
    groups = ed.group_charts(nums)
    assert any(len(g) == 2 and g[0]["text"] == "20.000" and g[1]["text"] == "10.000" for g in groups)


def test_clean_hooks_rejects_invented_numbers_and_bad_broll():
    text = ed.ac.norm_text("temos 30% de desconto")
    hooks, broll = ed.clean_hooks({"hooks": {"numero": "50% de desconto hoje", "pergunta": "Quer 30% de desconto?",
                                             "alerta": "um dois três quatro cinco seis sete oito nove dez"},
                                   "broll": [{"word": 2, "keyword": "loja", "prompt": "a shop"}, {"word": 999, "keyword": "x", "prompt": "y"}]},
                                  W, text)
    assert "numero" not in hooks and hooks["pergunta"].startswith("Quer") and "alerta" not in hooks
    assert broll == [{"word": 2, "keyword": "loja", "prompt": "a shop"}]


def test_fallback_hooks_never_cut_speech():
    h = ed.fallback_hooks("Oi, meu nome é", "", [])
    assert h["pergunta"] == "Você já viu isso?"
    assert ed.fallback_hooks("x", "Dona Maria Pix")["segredo"] == "O segredo de Dona Maria Pix"


def test_plan_broll_skips_hook_and_end_and_overlaps():
    mp, total = ed.ac.mapper([(0, 30)])
    items = [{"word": 0, "keyword": "a", "prompt": "a"}, {"word": 6, "keyword": "b", "prompt": "b"},
             {"word": 7, "keyword": "c", "prompt": "c"}, {"word": 12, "keyword": "d", "prompt": "d"}]
    out = ed.plan_broll(items, W, mp, total)
    assert [b["keyword"] for b in out] == ["b", "d"]


def test_recipe_from_metrics_rules():
    raw = {"width": 720, "height": 1280, "words_per_s": 1.8, "cuts_per_min": 0, "text_bands": {"low": 0, "mid": 0}, "saturation": 13}
    r = ed.recipe_from_metrics(raw)
    assert r["format"] == "9:16" and r["pace"] == "calmo" and r["captions"]["style"] == "none" and not r["hook"]["enabled"]
    edited = {"width": 1080, "height": 1080, "words_per_s": 2.4, "cuts_per_min": 32, "hard_cuts_per_min": 6,
              "text_bands": {"low": 0.013, "mid": 0.001}, "first3_top": 0.03, "saturation": 40}
    r = ed.recipe_from_metrics(edited)
    assert r["format"] == "1:1" and r["pace"] == "rapido" and r["captions"]["style"] == "pop" and r["hook"]["enabled"]
    assert r["broll"]["enabled"] and r["color"] == "vivo"


def test_caption_styles_produce_lines():
    chunks = [[(0.5, 0.8, "Oi,"), (0.8, 1.0, "temos")]]
    mp, _ = ed.ac.mapper([(0, 10)])
    for st, name in (("pop", "Cap"), ("karaoke", "Kar"), ("box", "Box"), ("minimal", "Min")):
        lines = ed.caption_events(chunks, mp, st, [], "00D7FF", 10)
        assert lines and lines[0][2] == name
    assert "\\k" in ed.caption_events(chunks, mp, "karaoke", [], "00D7FF", 10)[0][3]
    assert ed.caption_events(chunks, mp, "none", [], "00D7FF", 10) == []


def test_recipe_name_and_price():
    assert ed.valid_recipe_name("Meu estilo 1") and not ed.valid_recipe_name("") and not ed.valid_recipe_name("x" * 41)
    assert ed.edit_credits(0.004) == 1 and ed.edit_credits(0.03) == 2
