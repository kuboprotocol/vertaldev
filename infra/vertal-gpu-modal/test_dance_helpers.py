"""Testes das regras puras do vertal_dance (sem GPU): python -m pytest infra/vertal-gpu-modal/test_dance_helpers.py"""
import importlib.util
import pathlib
import sys
import types

sys.modules.setdefault("modal", types.SimpleNamespace(
    App=lambda *a, **k: types.SimpleNamespace(function=lambda *a, **k: (lambda f: f), cls=lambda *a, **k: (lambda c: c)),
    Volume=types.SimpleNamespace(from_name=lambda *a, **k: None), Dict=types.SimpleNamespace(from_name=lambda *a, **k: None),
    Image=types.SimpleNamespace(debian_slim=lambda *a, **k: _Img()), Secret=types.SimpleNamespace(from_name=lambda *a, **k: None),
    enter=lambda *a, **k: (lambda f: f), method=lambda *a, **k: (lambda f: f), asgi_app=lambda *a, **k: (lambda f: f),
    concurrent=lambda *a, **k: (lambda f: f)))


class _Img:
    def __getattr__(self, _):
        return lambda *a, **k: self


spec = importlib.util.spec_from_file_location("vertal_dance", pathlib.Path(__file__).with_name("vertal_dance.py"))
vd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vd)


def test_segments():
    assert vd.segments_for(77) == 1
    assert vd.segments_for(78) == 2
    assert vd.segments_for(208) == 3
    assert vd.frame_count(13) == 208


def test_clamp_seconds():
    assert vd.clamp_seconds(None) == 12.0
    assert vd.clamp_seconds(100) == 30.0
    assert vd.clamp_seconds(1) == 4.0


def test_kinetic_beats_finds_stops():
    import math
    sp = [abs(math.sin(i * math.pi / 12)) for i in range(96)]  # paradas a cada 0,5 s a 24 fps
    k = vd.kinetic_beats(sp, 24)
    assert len(k) >= 6
    assert all(b - a >= 0.25 for a, b in zip(k, k[1:]))


def test_warp_hits_beats_and_is_monotonic():
    kin = [0.55, 1.05, 1.62, 2.1, 2.58, 3.2]
    beats = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0]
    pts = vd.warp_map(kin, beats, 4.0, 3.5)
    outs = [a for a, _ in pts]
    srcs = [b for _, b in pts]
    assert outs == sorted(outs) and srcs == sorted(srcs)
    assert (0.5, 0.55) in pts and (1.5, 1.62) in pts
    assert pts[-1][0] == 3.5


def test_warp_rejects_crazy_stretch():
    pts = vd.warp_map([3.0], [0.5], 4.0, 2.0)  # 6× mais rápido: não puxa
    assert pts[1][0] == 2.0


def test_src_time_pingpong():
    pts = [(0.0, 0.0), (10.0, 10.0)]
    assert vd.src_time(2.0, pts, 4.0) == 2.0
    assert abs(vd.src_time(5.0, pts, 4.0) - 3.0) < 1e-9
    assert abs(vd.src_time(9.0, pts, 4.0) - 1.0) < 1e-9


def test_layout_and_price():
    assert vd.layout_slots(1, 720) == [(360, 0.80)]
    xs = [x for x, _ in vd.layout_slots(5, 720)]
    assert xs == sorted(xs) and xs[2] == 360
    assert vd.price_usd(1.0) == 4.33
    assert vd.cost_usd(1000) == 1.097


def test_beat_grid_fills_sparse_detection():
    g = vd.beat_grid(120, [1.0, 3.0, 5.0], 6.0)
    assert len(g) == 12 and abs(g[1] - g[0] - 0.5) < 1e-6 and 1.0 in g
    assert vd.beat_grid(120, [0.5 * i for i in range(12)], 6.0) == [0.5 * i for i in range(12)]
