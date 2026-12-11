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


def test_frame_count_snaps_small_tail():
    assert vd.frame_count(5) == 77  # 80 → 77: 1 segmento em vez de 2
    assert vd.segments_for(vd.frame_count(5)) == 1
    assert vd.frame_count(10) == 149  # 160 → 149: 2 segmentos em vez de 3
    assert vd.segments_for(vd.frame_count(10)) == 2
    assert vd.frame_count(4) == 77
    assert vd.frame_count(12) == 192  # sobra grande fica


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
    assert vd.layout_slots(1, 720) == [(360, 0.80, 0.0)]
    sl = vd.layout_slots(5, 720)
    xs = [x for x, _, _ in sl]
    assert xs == sorted(xs) and xs[2] == 360
    # 5 pessoas: duas fileiras, a de trás menor e mais alta, pintada primeiro
    back = [i for i, (_, _, dy) in enumerate(sl) if dy > 0]
    assert back == [1, 3] and all(sl[i][1] < sl[2][1] for i in back)
    assert vd.draw_order(sl, 720)[:2] == back and vd.draw_order(sl, 720)[-1] == 2
    assert vd.price_usd(1.0) == 4.33
    assert vd.cost_usd(1000) == 1.097


def test_beat_grid_fills_sparse_detection():
    g = vd.beat_grid(120, [1.0, 3.0, 5.0], 6.0)
    assert len(g) == 12 and abs(g[1] - g[0] - 0.5) < 1e-6 and 1.0 in g
    assert vd.beat_grid(120, [0.5 * i for i in range(12)], 6.0) == [0.5 * i for i in range(12)]


def test_segments_with_prev5():
    assert vd.PREV == 5
    assert vd.segments_for(208, 5) == 3 and vd.segments_for(208, 1) == 3
    assert vd.segments_for(150, 5) == 3 and vd.segments_for(150, 1) == 2


def test_key_alpha_and_despill():
    import numpy as np

    k = vd.KEYS["green"]
    px = np.array([[[0, 177, 64], [0, 70, 25], [200, 150, 120], [20, 20, 20], [60, 90, 140], [255, 255, 255]]], np.uint8)
    a = vd.key_alpha(px, k)[0]
    assert a[0] == 0 and a[1] == 0  # fundo e fundo na sombra
    assert all(a[2:] == 1)  # pele, preto, jeans, branco
    F, K = np.array([200, 120, 100], np.float32), np.array(k, np.float32)
    mixed = (0.5 * F + 0.5 * K)[None, None]
    d = vd.despill(mixed, np.array([[0.5]], np.float32), k)
    assert np.abs(d[0, 0] - F).max() < 2  # a cor do fundo misturada sai (borrão fica cor de pele)
    d1 = vd.despill(np.array([[[120, 200, 110]]], np.float32), np.array([[1.0]], np.float32), k)
    assert d1[0, 0, 1] <= 120 and d1[0, 0, 0] == 120
    assert vd.measure_key(np.full((64, 36, 3), (10, 180, 60), np.uint8), k) == (10.0, 180.0, 60.0)


def test_pick_key_avoids_green_clothes():
    import numpy as np

    assert vd.pick_key(np.full((10, 10, 3), (200, 40, 40), np.uint8)) == "green"
    assert vd.pick_key(np.full((10, 10, 3), (20, 140, 80), np.uint8)) == "blue"


def test_smoothing_kills_jitter():
    import numpy as np

    rng = np.random.default_rng(0)
    T = 40
    k = np.zeros((T, 2, 3), np.float32)
    k[:, :, 0] = 100 + rng.normal(0, 4, (T, 2))
    k[:, :, 1] = 50
    k[:, :, 2] = 0.9
    k[10, 1, 2] = 0.1  # ponto sem confiança fica como está
    sm = vd.smooth_track(k)
    assert sm[:, 0, 0].std() < 0.6 * k[:, 0, 0].std()
    assert sm[10, 1, 0] == k[10, 1, 0]
    b = vd.smooth_boxes([(10 + (i % 2) * 6, 60 + (i % 2) * 6, 20, 90) for i in range(20)])
    assert np.ptp(b[3:-3, 0]) <= 1


def test_screen_needs_a_name_for_public_figure():
    assert vd.screen_verdict({"public_figure": True, "name": None}) == (True, [])
    assert vd.screen_verdict({"public_figure": True, "name": "unknown"}) == (True, [])
    assert vd.screen_verdict({"public_figure": True, "name": "Neymar"}) == (False, ["public_figure"])
    assert vd.screen_verdict({"minor": True, "public_figure": False}) == (False, ["minor"])
    assert vd.screen_verdict({"nudity": True}) == (False, ["nudity"])


def test_smooth_boxes_keeps_aspect_and_tight_rows():
    import numpy as np

    b = vd.smooth_boxes([(10, 50, 0, 80)] * 10)
    assert (b[:, 1] - b[:, 0] == 40).all() and (b[:, 3] - b[:, 2] == 80).all()
    y0, y1 = vd.tight_rows(263, 1197, 1248)
    assert y0 < 263 and y1 >= 1197 and (263 - y0) / (y1 - y0) > 0.1
    assert vd.tight_rows(0, 1247, 1248) == (0, 1248)


def test_key_cover_detects_textured_background():
    import numpy as np

    sam = np.zeros((200, 100), np.uint8)
    sam[50:150, 40:60] = 255
    clean = np.zeros((200, 100), np.float32)
    clean[50:150, 40:60] = 1
    assert vd.key_cover(clean, sam) > 0.99
    messy = clean.copy()
    messy[:40, :] = 1  # fundo inventado que a chave não reconhece
    assert vd.key_cover(messy, sam) < 0.9


def test_alpha_contrast():
    import numpy as np

    a = vd.alpha_contrast(np.array([0.0, 0.25, 0.5, 0.8, 1.0]))
    assert a[0] == 0 and 0 < a[1] < 0.3 and 0.3 < a[2] < 0.6 and a[4] == 1


def test_temporal_clean_keeps_fast_limb():
    import numpy as np

    # braço (bloco) que muda de lugar a cada quadro: a v2 (min com mediana de 3) apagava; a v3 mantém
    T, H, W = 5, 120, 80
    a = np.zeros((T, H, W), np.float32)
    a[:, 40:110, 30:50] = 1.0  # corpo parado
    for t in range(T):
        a[t, 20:40, 5 + t * 12:15 + t * 12] = 1.0  # antebraço rápido, encostado no corpo? não: solto e grande
    out = vd.temporal_clean(a)
    for t in range(T):
        assert out[t, 20:40, 5 + t * 12:15 + t * 12].mean() > 0.95
    v2 = a.copy()
    v2[1:-1] = np.minimum(a[1:-1], np.median(np.stack([a[:-2], a[1:-1], a[2:]]), axis=0))
    assert v2[2, 20:40, 29:39].mean() < 0.1  # prova do defeito antigo


def test_temporal_clean_removes_isolated_speck():
    import numpy as np

    T, H, W = 3, 200, 200
    a = np.zeros((T, H, W), np.float32)
    a[:, 50:190, 80:120] = 1.0
    a[1, 5:9, 5:9] = 1.0  # cisco só num quadro, longe do corpo
    out = vd.temporal_clean(a)
    assert out[1, 5:9, 5:9].max() == 0.0
    assert out[1, 100, 100] == 1.0


def test_edge_decontam_pulls_interior_color():
    import numpy as np

    H, W = 100, 100
    f = np.zeros((H, W, 3), np.float32)
    f[...] = (0, 177, 64)
    f[20:80, 20:80] = (200, 150, 120)  # pele
    f[20:80, 20:22] = (160, 190, 80)  # borda amarelada (derramamento)
    a = np.zeros((H, W), np.float32)
    a[20:80, 20:80] = 1.0
    a[20:80, 20:22] = 0.6
    out = vd.edge_decontam(f, a)
    g_edge = out[30:70, 20:22, 1].mean()
    assert g_edge < 175  # verde da borda caiu em direção à pele
    assert abs(out[50, 50] - f[50, 50]).max() < 1e-3  # interior intacto


def test_face_schedule_mostly_smile_with_neutral_breaks():
    s = vd.face_schedule(208)
    assert len(s) == 208
    assert all(0.0 <= w <= 1.0 for w in s)
    assert sum(1 for w in s if w == 1.0) > 0.6 * 208
    assert min(s) == 0.0
    assert max(abs(a - b) for a, b in zip(s, s[1:])) <= 0.21  # transição suave


def test_segment_qa_flags_bad_segment():
    import numpy as np

    T, H, W = 208, 60, 40
    a = np.zeros((T, H, W), np.uint8)
    a[:, 10:55, 15:25] = 255
    covers = [(t, 0.98) for t in range(T)]
    covers = [(t, 0.5 if 80 <= t < 150 else c) for t, c in covers]  # 2º segmento com fundo não chroma
    qa = vd.segment_qa(a, covers)
    assert len(qa) == 3
    assert qa[0]["ok"] and not qa[1]["ok"]


def test_despill_skin_green_cast_but_not_yellow_clothes():
    import numpy as np

    f = np.zeros((4, 4, 3), np.float32)
    f[0, 0] = (220, 210, 120)  # perna com reflexo verde → corrige
    f[0, 1] = (200, 156, 130)  # pele normal → igual
    f[0, 2] = (230, 210, 40)  # camiseta amarela → igual
    a = np.ones((4, 4), np.float32)
    out = vd.despill(f, a, (0, 177, 64))
    assert out[0, 0, 1] <= 181
    assert abs(out[0, 1, 1] - 156) < 1e-3
    assert abs(out[0, 2, 1] - 210) < 1e-3
