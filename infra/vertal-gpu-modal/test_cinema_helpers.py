"""Testes das funções puras do Vertal Cinema e do Music Studio (rodam sem GPU):  python -m pytest infra/vertal-gpu-modal -q"""
from vertal_cinema import (bed_mix_filter, cost_usd, default_shots, featured_instrument, featured_list, fit_bpm, foley_allowed, foley_negative,
                           foley_prompt, frames_for, master_filter, norm_camera, norm_characters, norm_shots, norm_style, out_size,
                           preset_voice, scene_sources, score_plan, shot_prompts, wan_size)
from vertal_music import instrumental_sections, master_chain, structure_lyrics, studio_caption


def test_sizes_frames_and_styles():
    assert frames_for(5) == 121 and frames_for(3) == 73 and frames_for(9) == 121
    assert wan_size("9:16") == (704, 1280) and out_size("9:16") == (1080, 1920) and out_size("16:9") == (1920, 1080)
    assert norm_style("novelinha") == "micro_serie" and norm_style("3d") == "animacao_3d" and norm_style("??") == "realista"
    assert norm_camera("low_angle") == "contra_plongee" and norm_camera("??") == "plano_medio"


def test_shots_characters_and_prompts():
    chars = norm_characters([{"id": "ana", "description": "curly hair, white dress", "voice": "pt-br-feminina"}, {"id": "x"}])
    assert len(chars) == 1 and isinstance(chars[0]["seed"], int)
    shots = norm_shots([{"action": "plays violin", "camera": "drone", "characters": ["ana"], "seconds": 9}], "", 10, "realista")
    assert shots[0]["seconds"] == 5.0
    key, motion, seed = shot_prompts(shots[0], chars, "realista")
    assert "small distant figure" in key and "aerial" in key and seed == chars[0]["seed"]
    key2, _, _ = shot_prompts({**shots[0], "camera": "close"}, chars, "realista")
    assert "curly hair, white dress" in key2 and "close-up" in key2
    d = default_shots("Uma cena. Outra cena.", 12, "realista")
    assert len(d) == 3 and sum(s["seconds"] for s in d) == 12


def test_voice_and_cost():
    assert preset_voice("pt-br-masculina", "pt").endswith("/pt-br-masculina.mp3")
    assert preset_voice("", "en", "a young woman").endswith("/en-female.mp3")
    assert abs(cost_usd({"H100": 100, "L4": 10}) - (0.1097 + 0.00222)) < 1e-9


def test_music_structure_and_master():
    assert structure_lyrics("", False) == "[Instrumental]"
    out = structure_lyrics("linha 1\nlinha 2\n\nrefrão 1\nrefrão 2", False)
    assert out.startswith("[intro]") and "[verse]\nlinha 1" in out and out.count("[chorus]") == 2 and out.endswith("[outro]")
    assert structure_lyrics("[verse]\nja tem", False) == "[verse]\nja tem"
    assert "print_format=json" in master_chain(None)
    m = {"input_i": "-10", "input_tp": "-0.5", "input_lra": "6", "input_thresh": "-20", "target_offset": "0.1"}
    assert "measured_I=-10" in master_chain(m) and "linear=true" in master_chain(m)


def test_scene_sound_matches_picture():
    shots = norm_shots([
        {"action": "aerial shot of the skyline, a young woman plays violin on a rooftop", "camera": "drone", "seconds": 5},
        {"action": "Ana plays the violin passionately, the wind moves her hair", "camera": "plano_medio", "seconds": 5,
         "sound": {"sources": ["violin", "wind"], "playing": "violin", "energy": "building"}},
        {"action": "Ana closes her eyes, a tear runs down her cheek as she plays the last note", "camera": "close", "seconds": 5},
    ], "", 15, "realista")
    assert shots[1]["sound"]["playing"] == "violin"
    assert "violin" in scene_sources(shots[0], "rooftop") and "city" in scene_sources(shots[0], "rooftop")
    assert "footsteps" not in scene_sources(shots[2], "")  # "a tear runs" não é passo
    assert featured_instrument(shots[0]) == "violin" and featured_list(shots) == ["violin", "violin", "violin"]
    plan = score_plan(shots, {"prompt": "emotional cinematic film score"}, "realista", "rooftop")
    assert plan["lead"] == "violin" and plan["caption"].startswith("solo violin lead melody")
    assert "clearly audible" in plan["caption"] and plan["bpm"] in (48, 96, 144) or plan["bpm"] == 96
    assert plan["sections"].startswith("[Intro - violin solo]") and plan["sections"].count("[") == 3
    assert foley_prompt(shots[2], "", "violin").startswith("a violin being played with a bow")  # sem trilha: o foley toca
    assert "violin" not in foley_prompt(shots[1], "rooftop", "violin", True) and "wind" in foley_prompt(shots[1], "rooftop", "violin", True)
    assert "music" in foley_negative(True) and "music" not in foley_negative(False)
    piano = norm_shots([{"action": "a man sits at the piano in the rain and plays", "seconds": 4}], "", 4, "realista")[0]
    assert featured_instrument(piano) == "piano" and "rain falling" in foley_prompt(piano)
    quiet = norm_shots([{"action": "a guitar hangs on the wall of an empty room", "seconds": 4}], "", 4, "realista")[0]
    assert featured_instrument(quiet) is None and "guitar" not in foley_prompt(quiet)


def test_bpm_cuts_on_bars_and_regions():
    assert fit_bpm([5, 5, 5], 76) == 96 and fit_bpm([4, 4, 4], 120) == 120 and fit_bpm([], 0) == 90
    assert foley_allowed({"region": "BR"}) and foley_allowed({}) and not foley_allowed({"region": "DE"})
    assert not foley_allowed({"region": "GB"}) and not foley_allowed({"region": "KR"}) and not foley_allowed({"scene_sound": False})


def test_mix_and_master_filters():
    fc = bed_mix_filter(1, True, True, 15.0)
    assert any("sidechaincompress" in x for x in fc) and fc[-1].endswith("[pre]") and any("[mus2][fol2]amix" in x for x in fc)
    assert bed_mix_filter(0, True, False, 10.0)[-1] == "[bed]anull[pre]"
    assert "print_format=json" in master_filter(None, 10.0)
    m = {"input_i": "-20", "input_tp": "-3", "input_lra": "8", "input_thresh": "-30", "target_offset": "0.2"}
    assert "linear=true" in master_filter(m, 10.0) and "I=-14" in master_filter(m, 10.0)
    assert instrumental_sections("[Intro - violin solo]\n\n[Outro]") == "[Intro - violin solo]\n\n[Outro]"
    assert instrumental_sections("") == "[Instrumental]"
    assert "punchy" not in studio_caption("solo violin", "score") and "punchy" in studio_caption("pop")
