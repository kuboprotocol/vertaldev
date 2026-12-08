"""Testes da caixa do rosto do Vertal Avatar (sem GPU):  python -m pytest infra/vertal-gpu-modal -q"""
import pytest

from vertal_avatar import face_box


def _face(cx=200, cy=200, w=120, h=150):
    # 68 pontos iBUG simplificados: contorno 0-16, sobrancelhas, nariz 27-35 (29 = meio do nariz), olhos, boca.
    pts = [(cx - w / 2 + i * w / 16, cy + h * 0.1 + (abs(8 - i) * -h * 0.05) + h * 0.4) for i in range(17)]
    pts += [(cx - w / 3 + i * w / 15, cy - h * 0.3) for i in range(10)]
    pts += [(cx, cy - h * 0.2 + i * h * 0.08) for i in range(4)]  # 27..30
    pts += [(cx - 10 + i * 5, cy + h * 0.15) for i in range(5)]
    pts += [(cx - w / 4 + (i % 6) * 8, cy - h * 0.15) for i in range(12)]
    pts += [(cx - w / 5 + (i % 10) * 6, cy + h * 0.3) for i in range(20)]
    assert len(pts) == 68
    return pts


def test_box_matches_musetalk_rule():
    lm = _face()
    x1, y1, x2, y2 = face_box(lm, 1000)
    ys = [p[1] for p in lm]
    nose = lm[29][1]
    assert y1 == int(max(0, nose - (max(ys) - nose)))
    assert y2 == int(max(ys)) + 10
    assert x1 == int(min(p[0] for p in lm)) and x2 == int(max(p[0] for p in lm))


def test_box_clamps_to_image():
    lm = _face(cy=20)
    x1, y1, x2, y2 = face_box(lm, 100)
    assert y1 >= 0 and y2 <= 100


def test_tiny_face_is_rejected():
    with pytest.raises(ValueError):
        face_box([(10, 10)] * 68, 100)


def test_song_spec_needs_lyrics_and_clamps_seconds():
    from vertal_avatar import song_spec

    assert song_spec(None) is None
    assert song_spec({"lyrics": "la"}) is None
    s = song_spec({"lyrics": "Brilha, brilha, estrelinha", "seconds": 999, "language": "pt-BR", "style": "  canção   infantil  "})
    assert s["seconds"] == 30 and s["language"] == "pt" and s["style"] == "canção infantil"
    assert song_spec({"lyrics": "Twinkle twinkle", "seconds": 1})["seconds"] == 10
    assert song_spec({"lyrics": "Twinkle twinkle"})["style"].startswith("catchy pop")
