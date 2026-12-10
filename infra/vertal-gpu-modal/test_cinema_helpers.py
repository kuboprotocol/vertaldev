"""Testes das funções puras do Vertal Cinema e do Music Studio (rodam sem GPU):  python -m pytest infra/vertal-gpu-modal -q"""
from vertal_cinema import (cost_usd, default_shots, frames_for, norm_camera, norm_characters, norm_shots, norm_style, out_size,
                           preset_voice, shot_prompts, wan_size)
from vertal_music import master_chain, structure_lyrics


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
