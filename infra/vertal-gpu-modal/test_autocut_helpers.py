"""Testes das regras puras do Vertal AI Autocut (python -m pytest infra/vertal-gpu-modal -q)."""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import autocut_core as ac  # noqa: E402

W = [[0.5, 0.8, "Oi,"], [0.8, 1.0, "meu"], [1.0, 1.2, "nome"], [1.2, 1.3, "é"], [1.3, 1.7, "Lássio"], [1.7, 2.0, "Boj,"],
     [2.6, 2.8, "né?"], [2.8, 3.0, "cujo"], [3.0, 3.2, "qual"], [3.2, 3.6, "organiza"], [3.6, 3.9, "a"], [3.9, 4.2, "dona"],
     [4.2, 4.4, "a"], [4.4, 4.7, "dona"], [4.7, 5.0, "Maria."]]


def test_plan_keep_cuts_silence_fillers_and_edges():
    keep = ac.plan_keep(6.0, W, [(2.0, 2.6)], extra=[(2.8, 3.2)], fillers=True, pad=0.13)
    assert keep[0][0] >= 0.3 and keep[0][0] < 0.5          # começa perto da 1ª palavra
    assert all(not (s < 2.4 < e) for s, e in keep)            # silêncio cortado
    assert all(not (s < 2.7 < e) for s, e in keep)            # "né" cortado
    assert all(not (s < 3.0 < e) for s, e in keep)            # faixa extra cortada
    assert keep[-1][1] <= 5.4                                 # termina logo depois da última palavra


def test_plan_keep_without_fillers_keeps_ne():
    keep = ac.plan_keep(6.0, W, [], fillers=False)
    assert any(s <= 2.7 <= e for s, e in keep)


def test_mapper_maps_into_edited_timeline():
    mp, total = ac.mapper([(1.0, 2.0), (3.0, 4.5)])
    assert total == 2.5
    assert mp(1.5) == 0.5 and mp(3.5) == 1.5 and mp(2.5) == 1.0 and mp(9) == 2.5


def test_chunks_apply_fixes_drop_words_and_keep_phrases_together():
    fixes = {"4": "Laércio", "5": "Borges,"}
    chunks = ac.chunk_words(W, fixes, [(0, 10)], phrases=["dona maria"])
    texts = [" ".join(x[2] for x in c) for c in chunks]
    joined = " ".join(texts)
    assert "Laércio Borges," in joined and "Lássio" not in joined
    assert any("dona Maria." in t for t in texts)   # frase destacada nunca quebra
    assert all(len(c) <= 4 for c in chunks)


def test_build_ass_highlight_title_and_escape():
    chunks = ac.chunk_words(W, {}, [(0, 10)])
    mp, total = ac.mapper([(0, 10)])
    ass = ac.build_ass(chunks, mp, total, 1080, 1920, ["dona maria"], "Dona Maria {Pix}", "por Vertal")
    assert "PlayResX: 1080" in ass and "Montserrat" in ass
    assert "\\c&H00D7FF&" in ass
    assert "DONA MARIA (PIX)" in ass.replace("{\\c&H00D7FF&}", "").replace("{\\c&HFFFFFF&}", "")
    assert "POR VERTAL" in ass


def test_out_size_caps_short_side_and_even():
    assert ac.out_size(2160, 3840) == (1080, 1920)
    assert ac.out_size(721, 1281) == (720, 1280)
    assert ac.out_size(3840, 2160, 720) == (1280, 720)


def test_extract_json_handles_fences_and_text():
    assert ac.extract_json('```json\n{"fixes":{"1":"x"}}\n```') == {"fixes": {"1": "x"}}
    assert ac.extract_json('Claro! {"a": "b}"} fim') == {"a": "b}"}
    assert ac.extract_json("sem json") is None


def test_clean_review_accepts_fillers_repeats_and_rejects_content():
    obj = {"fixes": {"4": "Laércio", "5": "Borges,", "9": "banana voadora", "99": "x", "2": ""},
           "drop": [[7, 8], [6, 6], [9, 10], [10, 11]]}
    fixes, drops = ac.clean_review(obj, 0, len(W), W)
    assert fixes["4"] == "Laércio" and fixes["5"] == "Borges," and fixes["2"] == ""
    assert "9" not in fixes and "99" not in fixes          # reescrita / fora da janela
    assert [7, 8] in drops and [6, 6] in drops              # "cujo qual", "né"
    assert [9, 10] not in drops                             # "organiza a" tem conteúdo
    assert [10, 11] in drops                                # "a dona" repetido logo depois


def test_clean_review_drops_everything_when_too_much_is_cut():
    obj = {"drop": [[0, 3], [6, 8]]}
    _, drops = ac.clean_review(obj, 0, len(W), W)
    assert drops == [] or all(ac.drop_ok(a, b, W) for a, b in drops)


def test_drops_to_ranges_and_meta():
    assert ac.drops_to_ranges([[7, 8]], W) == [(2.78, 3.22)]
    meta = ac.clean_meta({"title": "Dona Maria Pix", "subtitle": "por Vertal", "highlight": ["dona maria", "inventado"]},
                         "a dona maria da esquina")
    assert meta == {"title": "Dona Maria Pix", "subtitle": "por Vertal", "highlight": ["dona maria"]}


def test_build_messages_includes_context_and_indices():
    m = ac.build_messages(10, W[:2], "quem fala: Laércio Borges")
    assert m[0]["role"] == "system" and "Laércio Borges" in m[1]["content"] and "10\tOi," in m[1]["content"]


def test_cost_and_credits():
    c = ac.cost_usd(100, 4, 6)
    assert abs(c - 100 * (4 * 0.0000131 + 6 * 0.00000222)) < 1e-5
    assert ac.credits_for(0.0) == 1
    assert ac.credits_for(0.03) == 2      # 0,03 × 1,69 ÷ 0,03 = 1,69 → 2
    assert ac.credits_for(0.0177) == 1
