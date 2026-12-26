"""Vertal AI · EDITOR — núcleo puro (sem Modal) do editor de vídeo falado (o "Opus" da Vertal).

Estende o Autocut (autocut_core.py, que continua igual) com:
  • limpeza: vícios/gaguejos (já existia), pausas longas (silêncio) e RESPIRAÇÕES (buracos entre palavras pelo tempo da
    transcrição, mesmo quando o áudio não chega a ser "silêncio");
  • legenda com ESTILOS (pop · karaoke · caixa · minimal) e posição (embaixo/meio);
  • GANCHO nos primeiros ~2,8 s, de uma biblioteca de modelos (pergunta, alerta, número, segredo, lista), com o texto
    escrito pela LLM da Vertal a partir da fala (ou um texto de reserva sem LLM);
  • NÚMEROS falados viram sobreposição animada (contagem + barra; dois números próximos viram gráfico comparando);
  • B-ROLL: imagens/vídeos (gerados pelos motores PRÓPRIOS da Vertal) com movimento lento por cima da fala; sem
    imagem, um "cartão" de palavra-chave animado (CPU, sem custo);
  • até 3 VARIANTES (gancho, ritmo e legenda diferentes) para teste A/B/C;
  • formatos 9:16 · 1:1 · 16:9 (corte centrado no rosto ou fundo desfocado quando cortar perderia demais);
  • RECEITAS: estilo salvo (dicionário validado) aplicado por nome; "copiar vídeo de referência" mede ritmo, cortes,
    legenda, gancho e enquadramento de um vídeo e devolve uma receita.

Testes: test_editor_helpers.py. Motor Modal: vertal_autocut.py (rotas /edit, /analyze).
"""
import json
import math
import os
import re
import subprocess
import tempfile

import autocut_core as ac

# ───────────────────────────────────────── receitas / opções ─────────────────────────────────────────

FORMATS = {"9:16": (9, 16), "1:1": (1, 1), "16:9": (16, 9), "4:5": (4, 5), "original": None}
CAPTION_STYLES = ("pop", "karaoke", "box", "minimal", "none")
CAPTION_POS = ("bottom", "middle")
HOOK_TEMPLATES = ("pergunta", "alerta", "numero", "segredo", "lista")
PACES = {  # ritmo: silêncio mínimo para cortar, folga nas bordas, respiração mínima entre palavras
    "rapido": {"silence_min_s": 0.25, "pad_s": 0.08, "breath_s": 0.22},
    "normal": {"silence_min_s": 0.35, "pad_s": 0.13, "breath_s": 0.30},
    "calmo": {"silence_min_s": 0.55, "pad_s": 0.18, "breath_s": 0.45},
}
COLORS = {
    "vivo": "eq=contrast=1.10:saturation=1.25:brightness=-0.02:gamma=0.96,unsharp=5:5:0.5,vignette=PI/6",
    "natural": "eq=contrast=1.05:saturation=1.08:gamma=0.98,unsharp=5:5:0.35",
    "cinema": "eq=contrast=1.12:saturation=0.92:brightness=-0.04:gamma=0.94,colorbalance=rs=0.04:bs=-0.04:rh=-0.02:bh=0.05,vignette=PI/5",
}
HIGHLIGHT_COLORS = {"amarelo": "00D7FF", "verde": "66FF33", "roxo": "FF5AB4", "ciano": "FFE600", "laranja": "0099FF", "branco": "FFFFFF"}

DEFAULT_RECIPE = {
    "format": "9:16",
    "captions": {"style": "pop", "position": "bottom", "highlight_color": "amarelo"},
    "hook": {"enabled": True, "template": "pergunta", "text": ""},
    "numbers": True,
    "broll": {"enabled": False, "max": 3},
    "pace": "normal",
    "zoom": 1.12,
    "color": "vivo",
    "cleanup": {"fillers": True, "pauses": True, "breaths": True},
    "end_card": True,
    "variants": 1,
}

# As 3 variantes padrão do teste A/B/C (só o que muda em relação à receita).
VARIANT_PRESETS = [
    {"label": "A", "hook": {"template": None}, "captions": {"style": None}},  # a receita como está
    {"label": "B", "hook": {"template": "alerta"}, "captions": {"style": "karaoke"}, "pace": "rapido", "zoom": 1.16},
    {"label": "C", "hook": {"template": "numero"}, "captions": {"style": "box"}, "pace": "calmo", "zoom": 1.06},
]

MAX_VARIANTS = 3
MAX_BROLL = 4
MAX_NUMBERS = 4
HOOK_S = 2.8


def _bool(v, d):
    if isinstance(v, bool):
        return v
    if isinstance(v, str) and v.strip():
        return v.strip().lower() in ("1", "true", "yes", "on", "sim")
    if isinstance(v, (int, float)):
        return bool(v)
    return d


def _pick(v, allowed, d):
    v = str(v).strip().lower() if isinstance(v, str) else v
    return v if v in allowed else d


def _clean_text(s, n=60):
    if not isinstance(s, str):
        return ""
    s = re.sub(r"[\r\n\t{}\\]+", " ", s).strip()
    return s[:n]


def normalize_recipe(raw):
    """Receita validada (tudo com padrão). Aceita a receita salva ou os campos soltos de um pedido."""
    r = raw if isinstance(raw, dict) else {}
    d = DEFAULT_RECIPE
    cap = r.get("captions") if isinstance(r.get("captions"), dict) else {}
    if isinstance(r.get("captions"), (bool, str)) and not isinstance(r.get("captions"), dict):
        cap = {"style": r.get("captions") if isinstance(r.get("captions"), str) else ("pop" if r.get("captions") else "none")}
    hook = r.get("hook") if isinstance(r.get("hook"), dict) else ({"enabled": _bool(r.get("hook"), True)} if r.get("hook") is not None else {})
    br = r.get("broll") if isinstance(r.get("broll"), dict) else ({"enabled": _bool(r.get("broll"), False)} if r.get("broll") is not None else {})
    cl = r.get("cleanup") if isinstance(r.get("cleanup"), dict) else {}
    try:
        zoom = float(r.get("zoom", d["zoom"]))
    except (TypeError, ValueError):
        zoom = d["zoom"]
    try:
        nvar = int(r.get("variants", d["variants"]))
    except (TypeError, ValueError):
        nvar = 1
    try:
        bmax = int(br.get("max", d["broll"]["max"]))
    except (TypeError, ValueError):
        bmax = d["broll"]["max"]
    return {
        "format": r.get("format") if r.get("format") in FORMATS else d["format"],
        "captions": {
            "style": _pick(cap.get("style"), CAPTION_STYLES, d["captions"]["style"]),
            "position": _pick(cap.get("position"), CAPTION_POS, d["captions"]["position"]),
            "highlight_color": _pick(cap.get("highlight_color"), HIGHLIGHT_COLORS, d["captions"]["highlight_color"]),
        },
        "hook": {
            "enabled": _bool(hook.get("enabled"), d["hook"]["enabled"]),
            "template": _pick(hook.get("template"), HOOK_TEMPLATES, d["hook"]["template"]),
            "text": _clean_text(hook.get("text"), 70),
        },
        "numbers": _bool(r.get("numbers"), d["numbers"]),
        "broll": {"enabled": _bool(br.get("enabled"), d["broll"]["enabled"]), "max": max(0, min(MAX_BROLL, bmax))},
        "pace": _pick(r.get("pace"), PACES, d["pace"]),
        "zoom": max(1.0, min(1.3, zoom)),
        "color": _pick(r.get("color"), COLORS, d["color"]),
        "cleanup": {k: _bool(cl.get(k), d["cleanup"][k]) for k in ("fillers", "pauses", "breaths")},
        "end_card": _bool(r.get("end_card"), d["end_card"]),
        "variants": max(1, min(MAX_VARIANTS, nvar)),
    }


def _deep_merge(a, b):
    out = dict(a)
    for k, v in (b or {}).items():
        if v is None:
            continue
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def variant_recipes(recipe):
    """Lista de receitas, uma por variante (1 a 3). Cada variante muda gancho/legenda/ritmo e nunca repete o gancho."""
    base = normalize_recipe(recipe)
    n = base["variants"]
    out, used = [], set()
    for i in range(n):
        v = _deep_merge(base, {k: val for k, val in VARIANT_PRESETS[i].items() if k != "label"})
        v = normalize_recipe({**v, "variants": 1})
        if v["hook"]["template"] in used:
            v["hook"]["template"] = next(t for t in HOOK_TEMPLATES if t not in used)
        used.add(v["hook"]["template"])
        if i > 0:
            v["hook"]["text"] = ""  # o texto escolhido vale só para a A; as outras usam o gancho do próprio modelo
        v["label"] = VARIANT_PRESETS[i]["label"]
        out.append(v)
    return out


RECIPE_NAME_RE = re.compile(r"^[\wÀ-ÿ][\wÀ-ÿ .\-]{0,39}$")


def valid_recipe_name(name):
    return isinstance(name, str) and bool(RECIPE_NAME_RE.match(name.strip()))


# ───────────────────────────────────────── formato / enquadramento ─────────────────────────────────────────

def target_size(src_w, src_h, fmt, max_short=1080):
    """(W, H, modo) do quadro final. modo = 'crop' (recorta) ou 'blur' (cabe inteiro sobre fundo desfocado)."""
    if fmt not in FORMATS or FORMATS[fmt] is None:
        w, h = ac.out_size(src_w, src_h, max_short)
        return w, h, "none"
    aw, ah = FORMATS[fmt]
    tr, sr = aw / ah, src_w / src_h
    # recortar perderia mais de 45% da largura/altura → fundo desfocado (ex.: vertical → 16:9)
    keep = min(tr / sr, sr / tr)
    mode = "crop" if keep >= 0.55 else "blur"
    if mode == "crop":
        if sr > tr:  # fonte mais larga: corta laterais
            cw, ch = src_h * tr, src_h
        else:
            cw, ch = src_w, src_w / tr
    elif tr >= 1:  # blur, quadro horizontal: altura da fonte
        ch = src_h
        cw = ch * tr
    else:  # blur, quadro vertical: largura da fonte
        cw = src_w
        ch = cw / tr
    short = min(cw, ch)
    k = min(1.0, max_short / short)
    if mode == "blur":  # nunca amplia a pessoa: o quadro fica no máximo do tamanho da fonte
        k = min(k, min(src_w, src_h) / short)
    W, H = int(round(cw * k)), int(round(ch * k))
    return W - W % 2, H - H % 2, mode


def frame_filter(src_w, src_h, W, H, mode, face_y=0.38):
    """Cadeia de filtro que leva a fonte ao quadro W×H (sem setsar)."""
    if mode == "none":
        return f"scale={W}:{H}:flags=lanczos"
    if mode == "crop":
        tr = W / H
        if src_w / src_h > tr:
            cw, ch = f"ih*{tr:.6f}", "ih"
            x, y = f"(iw-ih*{tr:.6f})/2", "0"
        else:
            cw, ch = "iw", f"iw/{tr:.6f}"
            x, y = "0", f"(ih-iw/{tr:.6f})*{face_y:.2f}"
        return f"crop={cw}:{ch}:{x}:{y},scale={W}:{H}:flags=lanczos"
    # blur: fundo = cobre o quadro + desfoque; frente = cabe inteira
    bw, bh = (W // 6) - (W // 6) % 2, (H // 6) - (H // 6) % 2  # desfoque em baixa resolução (barato) e depois amplia
    return (f"split=2[bgsrc][fgsrc];[bgsrc]scale={bw}:{bh}:force_original_aspect_ratio=increase,crop={bw}:{bh},"
            f"boxblur=6:2,eq=brightness=-0.08,scale={W}:{H}:flags=bilinear[bg];[fgsrc]scale={W}:{H}:force_original_aspect_ratio=decrease[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2")


# ───────────────────────────────────────── cortes (respiração) ─────────────────────────────────────────

def breath_gaps(words, min_gap=0.30, pad=0.06):
    """Buracos entre palavras ≥ min_gap viram corte (respiração/pausa curta que o silencedetect não pega)."""
    out = []
    for (s0, e0, _), (s1, e1, _) in zip(words, words[1:]):
        g = s1 - e0
        if g >= min_gap:
            out.append((round(e0 + pad, 3), round(s1 - pad, 3)))
    return [(a, b) for a, b in out if b - a >= 0.12]


# ───────────────────────────────────────── números falados ─────────────────────────────────────────

NUM_WORDS = {
    "zero": 0, "um": 1, "uma": 1, "dois": 2, "duas": 2, "três": 3, "tres": 3, "quatro": 4, "cinco": 5, "seis": 6, "sete": 7,
    "oito": 8, "nove": 9, "dez": 10, "onze": 11, "doze": 12, "quinze": 15, "vinte": 20, "trinta": 30, "quarenta": 40,
    "cinquenta": 50, "sessenta": 60, "setenta": 70, "oitenta": 80, "noventa": 90, "cem": 100, "cento": 100, "duzentos": 200,
    "trezentos": 300, "quinhentos": 500, "mil": 1000,
}
SCALE_WORDS = {"mil": 1e3, "milhão": 1e6, "milhao": 1e6, "milhões": 1e6, "milhoes": 1e6, "bilhão": 1e9, "bilhao": 1e9,
               "bilhões": 1e9, "bilhoes": 1e9, "thousand": 1e3, "million": 1e6, "millions": 1e6, "billion": 1e9, "billions": 1e9}
UNIT_WORDS = {"%": "%", "por": None, "cento": "%", "percent": "%", "reais": "R$", "real": "R$", "dólares": "US$", "dolares": "US$",
              "dólar": "US$", "dollars": "US$", "vezes": "x", "x": "x", "dias": "dias", "horas": "horas", "minutos": "min",
              "segundos": "s", "anos": "anos", "meses": "meses", "pessoas": "pessoas", "clientes": "clientes", "usuários": "usuários",
              "usuarios": "usuários", "vendas": "vendas", "comerciantes": "comerciantes", "empresas": "empresas"}
# só palavras de número "fortes" sozinhas viram destaque (evita "um", "uma", "dois" do dia a dia)
STRONG_ALONE = {"cem", "mil", "milhões", "milhoes", "bilhões", "bilhoes", "milhão", "milhao", "bilhão", "bilhao"}


def _num_token(t):
    """Valor numérico de um token com dígitos ('1.000', '2,5', '30%', 'R$50', '10x'), ou None."""
    s = t.strip().lower().replace("r$", "").replace("us$", "").rstrip(".,;:!?")
    pct = s.endswith("%")
    s = s.rstrip("%x")
    if not re.fullmatch(r"\d{1,3}(\.\d{3})+(,\d+)?|\d+(,\d+)?|\d+\.\d+", s):
        return None, pct
    if re.fullmatch(r"\d{1,3}(\.\d{3})+(,\d+)?", s):
        s = s.replace(".", "").replace(",", ".")
    else:
        s = s.replace(",", ".")
    try:
        return float(s), pct
    except ValueError:
        return None, pct


def find_numbers(words, fixes=None, max_items=MAX_NUMBERS, min_spacing=4.0):
    """Números falados → [{i0, i1, t0, t1, value, unit, label, text}] (tempo da fonte). Espaçados ≥ min_spacing s."""
    fixes = fixes or {}
    toks = [(w[0], w[1], str(fixes.get(str(i), w[2]))) for i, w in enumerate(words)]
    found = []
    i = 0
    while i < len(toks):
        s, e, t = toks[i]
        low = ac.norm(t)
        raw = t.strip().lower()
        val, pct = _num_token(t)
        if val is None and low in NUM_WORDS:
            if low in STRONG_ALONE or (i + 1 < len(toks) and (ac.norm(toks[i + 1][2]) in SCALE_WORDS or ac.norm(toks[i + 1][2]) in UNIT_WORDS)):
                val = float(NUM_WORDS[low]) if low not in SCALE_WORDS else None
        if val is None and low in SCALE_WORDS and low in STRONG_ALONE:
            # "milhões de comerciantes" (sem número antes) → destaque só da palavra
            unit_txt = ""
            j = i + 1
            if j < len(toks) and ac.norm(toks[j][2]) == "de" and j + 1 < len(toks):
                unit_txt = toks[j + 1][2].strip(" ,.;:!?")
                j += 1
                if j + 1 < len(toks) and not re.search(r"[,.;:!?]$", toks[j][2]) and len(unit_txt) < 12 and len(toks[j + 1][2]) > 3:
                    unit_txt += " " + toks[j + 1][2].strip(" ,.;:!?")  # "pequenos comerciantes"
                    j += 1
            found.append({"i0": i, "i1": j if unit_txt else i, "t0": s, "t1": toks[j if unit_txt else i][1], "value": None,
                          "unit": "", "label": unit_txt, "text": t.strip(" ,.;:!?").upper()})
            i = j + 1
            continue
        if val is None:
            i += 1
            continue
        j = i
        unit = "%" if pct else ("R$" if raw.startswith("r$") else ("US$" if raw.startswith("us$") else ("x" if raw.endswith("x") else "")))
        if j + 1 < len(toks) and ac.norm(toks[j + 1][2]) in SCALE_WORDS:
            val *= SCALE_WORDS[ac.norm(toks[j + 1][2])]
            j += 1
        label = ""
        if j + 1 < len(toks):
            nx = ac.norm(toks[j + 1][2])
            if nx == "por" and j + 2 < len(toks) and ac.norm(toks[j + 2][2]) == "cento":
                unit, j = "%", j + 2
            elif nx in UNIT_WORDS and UNIT_WORDS[nx]:
                u = UNIT_WORDS[nx]
                if u in ("%", "R$", "US$", "x"):
                    unit = u
                else:
                    label = u
                j += 1
            elif nx == "de" and j + 2 < len(toks):
                label = toks[j + 2][2].strip(" ,.;:!?")
                j += 2
        found.append({"i0": i, "i1": j, "t0": s, "t1": toks[j][1], "value": val, "unit": unit, "label": label,
                      "text": fmt_number(val, unit)})
        i = j + 1
    out, last = [], -1e9
    for f in found:
        if f["t0"] - last >= min_spacing:
            out.append(f)
            last = f["t0"]
        if len(out) >= max_items:
            break
    return out


def fmt_number(v, unit=""):
    if v is None:
        return ""
    if v >= 1e9:
        s = f"{v / 1e9:.1f}".rstrip("0").rstrip(".").replace(".", ",") + " BI"
    elif v >= 1e6:
        s = f"{v / 1e6:.1f}".rstrip("0").rstrip(".").replace(".", ",") + " MI"
    elif v >= 1e4:
        s = f"{int(v):,}".replace(",", ".")
    elif v == int(v):
        s = f"{int(v):,}".replace(",", ".")
    else:
        s = f"{v:.1f}".replace(".", ",")
    if unit in ("R$", "US$"):
        return f"{unit} {s}"
    if unit in ("%", "x"):
        return f"{s}{unit}"
    return s


def group_charts(nums, window=5.0):
    """Números de mesma unidade a ≤ window s viram um gráfico comparando (lista de grupos)."""
    groups = []
    for n in nums:
        if groups and n["value"] is not None and groups[-1][-1]["value"] is not None and n["unit"] == groups[-1][-1]["unit"] \
                and n["t0"] - groups[-1][0]["t0"] <= window and len(groups[-1]) < 3:
            groups[-1].append(n)
        else:
            groups.append([n])
    return groups


# ───────────────────────────────────────── gancho ─────────────────────────────────────────

HOOK_STYLE = {  # (cor do texto BGR, cor da caixa BGR com alfa, contorno)
    "pergunta": ("&H00111111", "&H00FFFFFF"),
    "alerta": ("&H00FFFFFF", "&H002020E0"),
    "numero": ("&H00111111", "&H0000D7FF"),
    "segredo": ("&H0000D7FF", "&H00111111"),
    "lista": ("&H00FFFFFF", "&H00B4325A"),
}


def fallback_hooks(text, title="", nums=None):
    """Ganchos sem LLM (texto de reserva por modelo), tirados da própria fala."""
    t = (title or "").strip(" .,!?")
    if not t:  # sem título: frases genéricas (nunca recortar a fala no meio)
        n = (nums or [None])[0]
        numtxt = (n["text"] + (" " + n["label"] if n.get("label") else "")).strip() if n else ""
        return {"pergunta": "Você já viu isso?", "alerta": "Pare tudo e veja isso", "numero": numtxt[:40] or "1 ideia que muda tudo",
                "segredo": "O segredo que ninguém conta", "lista": "3 coisas que você precisa saber"}
    n = (nums or [None])[0]
    numtxt = (n["text"] + (" " + n["label"] if n.get("label") else "")).strip() if n else ""
    return {
        "pergunta": f"Você conhece {t}?" if len(t) < 34 else "Você já viu isso?",
        "alerta": f"Pare tudo: {t}" if len(t) < 30 else "Pare tudo e veja isso",
        "numero": f"{numtxt}: {t}" if numtxt and len(numtxt + t) < 36 else (numtxt or f"1 ideia: {t}")[:40],
        "segredo": f"O segredo de {t}" if len(t) < 30 else "O segredo que ninguém conta",
        "lista": f"3 coisas sobre {t}" if len(t) < 30 else "3 coisas que você precisa saber",
    }


HOOK_SYSTEM = (
    "Você escreve GANCHOS para vídeos curtos (Reels/Shorts/TikTok). Recebe o texto falado do vídeo. Responda SOMENTE um JSON:\n"
    '{"hooks":{"pergunta":"…","alerta":"…","numero":"…","segredo":"…","lista":"…"},'
    '"broll":[{"word":<índice da palavra>,"keyword":"1-2 palavras","prompt":"descrição visual curta em inglês"}]}\n'
    "Cada gancho: até 7 palavras, no idioma do vídeo, verdadeiro em relação ao que é dito (não invente números nem promessas). "
    "pergunta = pergunta curiosa; alerta = 'pare/atenção'; numero = começa com um número QUE APARECE na fala (se não houver, use um "
    "fato da fala); segredo = 'o segredo de…'; lista = 'N coisas/motivos…'. broll: 2 a 4 momentos com algo concreto para mostrar "
    "(objeto, lugar, ação), índice da palavra onde a imagem entra. Nunca rosto de pessoa real, nome de pessoa, marca de terceiros ou texto "
    "na imagem."
)


def build_hook_messages(words, fixes=None, context=""):
    fixes = fixes or {}
    txt = "\n".join(f"{i}\t{fixes.get(str(i), w[2])}" for i, w in enumerate(words))[:9000]
    user = HOOK_SYSTEM + ("\n\nContexto do autor: " + context.strip()[:400] if context and context.strip() else "") + \
        "\n\nTEXTO (índice<TAB>palavra):\n" + txt + "\n\nResponda agora SOMENTE o JSON."
    return [{"role": "system", "content": "Responda somente JSON válido."}, {"role": "user", "content": user}]


def clean_hooks(obj, words, text_norm):
    """Valida ganchos e B-roll da LLM. Gancho 'numero' só vale se o número estiver na fala."""
    hooks, broll = {}, []
    if not isinstance(obj, dict):
        return hooks, broll
    h = obj.get("hooks") if isinstance(obj.get("hooks"), dict) else {}
    for k in HOOK_TEMPLATES:
        v = _clean_text(h.get(k), 60)
        if not v or len(v.split()) > 9:
            continue
        digits = re.findall(r"\d+", v)
        if k == "lista":
            digits = [d for d in digits if int(d) > 10]  # "3 motivos" é estilo de lista, não um dado
        if digits and not all(d in text_norm for d in digits):
            continue  # número inventado
        hooks[k] = v
    for b in obj.get("broll") or []:
        if not isinstance(b, dict):
            continue
        try:
            i = int(b.get("word"))
        except (TypeError, ValueError):
            continue
        kw, pr = _clean_text(b.get("keyword"), 24), _clean_text(b.get("prompt"), 200)
        if 0 <= i < len(words) and kw and pr:
            broll.append({"word": i, "keyword": kw, "prompt": pr})
    return hooks, broll[:MAX_BROLL]


# ───────────────────────────────────────── B-roll ─────────────────────────────────────────

def plan_broll(items, words, mp, total, dur_s=2.2, hook_s=HOOK_S, min_gap=3.5, max_items=3):
    """[{word, keyword, prompt, path?}] → [{t (editado), d, keyword, prompt, path}] sem sobrepor gancho/fim nem uns aos outros."""
    out, last = [], -1e9
    end_lim = total - 2.6
    for it in sorted(items, key=lambda x: x["word"]):
        w = words[it["word"]]
        t = mp(w[0])
        if t < hook_s + 0.3 or t + dur_s > end_lim or t - last < min_gap:
            continue
        out.append({"t": round(t, 3), "d": dur_s, "keyword": it.get("keyword", ""), "prompt": it.get("prompt", ""), "path": it.get("path")})
        last = t + dur_s
        if len(out) >= max_items:
            break
    return out


# ───────────────────────────────────────── legendas (ASS) ─────────────────────────────────────────

def _esc(s):
    return str(s).replace("{", "(").replace("}", ")").replace("\\", "/")


def _hl(text, hl, color="00D7FF", back="FFFFFF"):
    for h in hl:
        text = re.sub(rf"(?<!\w)({re.escape(h)})(?!\w)", rf"{{\\c&H{color}&}}\1{{\\c&H{back}&}}", text, flags=re.I)
    return text


def caption_events(chunks, mp, style, hl, color, cut_at):
    """Linhas Dialogue das legendas no estilo pedido (já no tempo editado)."""
    if style == "none":
        return []
    ev = []
    for c in chunks:
        words = [_esc(x[2]) for x in c]
        text = re.sub(r"\s+", " ", " ".join(words)).strip(" ,")
        text = re.sub(r"[,.]$", "", text)
        ev.append([mp(c[0][0]), mp(c[-1][1]), text, [(mp(x[0]), mp(x[1]), _esc(x[2])) for x in c]])
    for i, e in enumerate(ev):
        nxt = ev[i + 1][0] if i + 1 < len(ev) else cut_at
        if nxt - e[1] < 0.6:
            e[1] = nxt - 0.02
        e[1] = max(e[1], e[0] + 0.4)
    lines = []
    for s, e, t, ws in ev:
        if s >= cut_at:
            continue
        e = min(e, cut_at)
        if style == "pop":
            lines.append((s, e, "Cap", "{\\fscx85\\fscy85\\t(0,90,\\fscx100\\fscy100)}" + _hl(t.upper(), hl, color)))
        elif style == "karaoke":
            parts, cur = [], s
            for ws_, we_, wt in ws:
                if ws_ > cur:
                    parts.append(f"{{\\k{int(round((ws_ - cur) * 100))}}}")
                parts.append(f"{{\\k{max(1, int(round((we_ - ws_) * 100)))}}}{wt.upper()} ")
                cur = we_
            lines.append((s, e, "Kar", "".join(parts).strip()))
        elif style == "box":
            lines.append((s, e, "Box", "{\\fad(60,0)}" + _hl(t, hl, color, "FFFFFF")))
        else:  # minimal
            lines.append((s, e, "Min", "{\\fad(80,80)}" + t))
    return lines


def number_events(groups, mp, W, H, hook_end):
    """Sobreposições de número: contagem (12 passos em 0,6 s) + barra que cresce; grupo de 2–3 = gráfico de barras."""
    lines = []
    fs = int(min(W, H) * 0.12)
    bar_w, bar_h = int(W * 0.62), max(10, int(H * 0.018))
    x0 = (W - bar_w) // 2
    y = int(H * 0.17)
    for g in groups:
        t0 = max(mp(g[0]["t0"]), hook_end + 0.1)
        t1 = t0 + 1.9 + 0.5 * (len(g) - 1)
        if len(g) == 1:
            n = g[0]
            label = _esc(n.get("label") or "").upper()
            if n["value"] is None:  # "MILHÕES de comerciantes"
                lines.append((t0, t1, "Num", f"{{\\pos({W // 2},{y})\\fscx60\\fscy60\\t(0,160,\\fscx100\\fscy100)\\fad(80,200)}}{_esc(n['text'])}"))
            else:
                v, unit = n["value"], n["unit"]
                steps = 12
                for k in range(steps):
                    a = t0 + 0.6 * k / steps
                    b = t0 + 0.6 * (k + 1) / steps
                    cur = v * (k + 1) / steps
                    cur = round(cur) if v >= 10 or v == int(v) else round(cur, 1)
                    lines.append((a, b, "Num", f"{{\\pos({W // 2},{y})}}{_esc(fmt_number(cur, unit))}"))
                lines.append((t0 + 0.6, t1, "Num", f"{{\\pos({W // 2},{y})\\fad(0,200)}}{_esc(n['text'])}"))
                fill = min(1.0, v / 100.0) if unit == "%" else 1.0
                by = y + int(fs * 0.75)
                lines.append((t0, t1, "BarBg", f"{{\\pos({x0},{by})\\p1\\fad(80,200)}}m 0 0 l {bar_w} 0 {bar_w} {bar_h} 0 {bar_h}{{\\p0}}"))
                lines.append((t0, t1, "Bar", f"{{\\pos({x0},{by})\\fscx0\\t(0,600,\\fscx100)\\p1\\fad(80,200)}}m 0 0 l {int(bar_w * fill)} 0 "
                              f"{int(bar_w * fill)} {bar_h} 0 {bar_h}{{\\p0}}"))
                if label:
                    lines.append((t0 + 0.2, t1, "NumLbl", f"{{\\pos({W // 2},{by + bar_h + int(fs * 0.45)})\\fad(150,200)}}{label}"))
            if n["value"] is None and label:
                lines.append((t0 + 0.2, t1, "NumLbl", f"{{\\pos({W // 2},{y + int(fs * 0.85)})\\fad(150,200)}}{label}"))
        else:  # gráfico comparando 2–3 números da mesma unidade
            mx = max(n["value"] for n in g) or 1
            row_h = int(bar_h * 2.6)
            for r, n in enumerate(g):
                ry = y + r * (row_h + int(fs * 0.55))
                w = max(4, int(bar_w * n["value"] / mx))
                st = int(r * 250)
                lines.append((t0, t1, "NumSm", f"{{\\pos({x0},{ry})\\an1\\fad({120 + st},200)}}{_esc(n['text'])} {_esc((n.get('label') or '').upper())}"))
                lines.append((t0, t1, "Bar", f"{{\\pos({x0},{ry + 6})\\fscx0\\t({st},{st + 600},\\fscx100)\\p1\\fad(80,200)}}m 0 0 l {w} 0 {w} {row_h} 0 {row_h}{{\\p0}}"))
    return lines


def hook_events(text, template, W, H, hook_s=HOOK_S):
    if not text:
        return []
    fg, _ = HOOK_STYLE.get(template, HOOK_STYLE["pergunta"])
    y = int(H * 0.15)
    t = _esc(text.upper() if template in ("alerta", "numero", "lista") else text)
    return [(0.0, hook_s, f"Hook_{template}", f"{{\\move({W // 2},{y - 40},{W // 2},{y},0,180)\\fad(120,220)}}{t}")]


def broll_card_events(items, W, H, color):
    """Cartão de palavra-chave (B-roll sem imagem): fundo escuro + palavra grande que cresce."""
    lines = []
    for b in items:
        if b.get("path"):
            continue
        t0, t1 = b["t"], b["t"] + b["d"]
        lines.append((t0, t1, "CardBg", f"{{\\pos(0,0)\\p1\\fad(150,150)}}m 0 0 l {W} 0 {W} {H} 0 {H}{{\\p0}}"))
        lines.append((t0, t1, "Card", f"{{\\pos({W // 2},{H // 2})\\fscx70\\fscy70\\t(0,{int(b['d'] * 1000)},\\fscx112\\fscy112)\\fad(150,150)\\c&H{color}&}}"
                      f"{_esc(b['keyword'].upper())}"))
    return lines


def build_edit_ass(W, H, recipe, cap_lines, hook_lines, num_lines, card_lines, title, subtitle, total, hl, font="Montserrat"):
    fs = int(min(W, H) * 0.07)
    pos = recipe["captions"]["position"]
    mv = int(H * 0.23) if pos == "bottom" else int(H * 0.42)
    hc = HIGHLIGHT_COLORS[recipe["captions"]["highlight_color"]]
    hook_fs = int(min(W, H) * 0.075)
    styles = [
        f"Style: Cap,{font},{fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,{max(3, fs // 12)},2,2,{int(W*0.08)},{int(W*0.08)},{mv},1",
        f"Style: Kar,{font},{fs},&H00{hc},&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,{max(3, fs // 12)},2,2,{int(W*0.08)},{int(W*0.08)},{mv},1",
        f"Style: Box,{font},{int(fs*0.82)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H50000000,1,0,0,0,100,100,0,0,3,{max(6, fs // 5)},0,2,{int(W*0.1)},{int(W*0.1)},{mv},1",
        f"Style: Min,{font},{int(fs*0.7)},&H00FFFFFF,&H00FFFFFF,&H00202020,&H00000000,0,0,0,0,100,100,0,0,1,2,1,2,{int(W*0.1)},{int(W*0.1)},{int(mv*0.8)},1",
        f"Style: Num,{font},{int(min(W, H) * 0.12)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,{max(4, fs // 9)},3,5,0,0,0,1",
        f"Style: NumSm,{font},{int(fs*0.75)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,3,2,1,0,0,0,1",
        f"Style: NumLbl,{font},{int(fs*0.62)},&H00{hc},&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,2,0,1,3,2,5,0,0,0,1",
        f"Style: Bar,{font},20,&H00{hc},&H00{hc},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1",
        f"Style: BarBg,{font},20,&H80FFFFFF,&H80FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1",
        f"Style: CardBg,{font},20,&H20101010,&H20101010,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1",
        f"Style: Card,{font},{int(min(W, H) * 0.13)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,2,0,1,{max(4, fs // 8)},3,5,{int(W*0.06)},{int(W*0.06)},0,1",
        f"Style: Title,{font},{int(fs*1.6)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,1,0,1,5,3,5,40,40,0,1",
        f"Style: Sub,{font},{int(fs*0.68)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,4,0,1,3,2,5,40,40,0,1",
    ]
    for tpl, (fg, box) in HOOK_STYLE.items():
        styles.append(f"Style: Hook_{tpl},{font},{hook_fs},{fg},{fg},{box},{box},1,0,0,0,100,100,0,0,3,{max(10, hook_fs // 3)},0,8,"
                      f"{int(W*0.07)},{int(W*0.07)},0,1")
    ass = (f"[Script Info]\nScriptType: v4.00+\nPlayResX: {W}\nPlayResY: {H}\nWrapStyle: 0\n\n[V4+ Styles]\n"
           "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, "
           "ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
           + "\n".join(styles) + "\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
    layer = {"CardBg": 3, "Card": 4, "Hook": 6, "Num": 5, "NumSm": 5, "NumLbl": 5, "Bar": 5, "BarBg": 4, "Cap": 7, "Kar": 7, "Box": 7, "Min": 7}
    for s, e, st, txt in card_lines + cap_lines + num_lines + hook_lines:
        lay = layer.get(st.split("_")[0], 1)
        ass += f"Dialogue: {lay},{ac.ts(s)},{ac.ts(e)},{st},,0,0,0,,{txt}\n"
    if title:
        ts0 = max(0.0, total - 2.2)
        ass += f"Dialogue: 2,{ac.ts(ts0)},{ac.ts(total)},Title,,0,0,0,,{{\\fad(250,0)\\pos({W//2},{int(H*0.44)})}}{_hl(_esc(title.upper()), hl, hc)}\n"
        if subtitle:
            ass += f"Dialogue: 2,{ac.ts(ts0+0.3)},{ac.ts(total)},Sub,,0,0,0,,{{\\fad(300,0)\\pos({W//2},{int(H*0.55)})}}{_esc(subtitle.upper())}\n"
    return ass


# ───────────────────────────────────────── montagem ─────────────────────────────────────────

def edit_filter_graph(keep, src_wh, W, H, mode, total, zoom, color, ass_path, fontsdir, broll, audio=True, face_y=0.38):
    n = len(keep)
    fc = [f"[0:v]{frame_filter(src_wh[0], src_wh[1], W, H, mode, face_y)},setsar=1[base]",
          f"[base]split={n}" + "".join(f"[v{i}]" for i in range(n))]
    if audio:
        fc.append(f"[0:a]asplit={n}" + "".join(f"[a{i}]" for i in range(n)))
    z = zoom
    for i, (s, e) in enumerate(keep):
        crop = "" if i % 2 == 0 or z <= 1 else f",crop=iw/{z}:ih/{z}:(iw-iw/{z})/2:(ih-ih/{z})*0.35,scale={W}:{H}:flags=lanczos"
        fc.append(f"[v{i}]trim={s}:{e},setpts=PTS-STARTPTS{crop},setsar=1[vv{i}]")
        if audio:
            d = e - s
            fc.append(f"[a{i}]atrim={s}:{e},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st={max(0, d-0.03):.3f}:d=0.03[aa{i}]")
    if audio:
        fc.append("".join(f"[vv{i}][aa{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[cv0][ca]")
    else:
        fc.append("".join(f"[vv{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0[cv0]")
    cur = "cv0"
    k = 1
    for j, b in enumerate([b for b in broll if b.get("path")]):
        d, t = b["d"], b["t"]
        fc.append(f"[{k}:v]scale={int(W*1.18)}:{int(H*1.18)}:force_original_aspect_ratio=increase,crop={int(W*1.18)}:{int(H*1.18)},"
                  f"fps=30,crop={W}:{H}:x='(iw-{W})*t/{d}':y='(ih-{H})/2',setsar=1,format=yuva420p,"
                  f"fade=t=in:st=0:d=0.2:alpha=1,fade=t=out:st={d-0.2:.2f}:d=0.2:alpha=1,setpts=PTS-STARTPTS+{t}/TB[b{j}]")
        fc.append(f"[{cur}][b{j}]overlay=0:0:eof_action=pass:enable='between(t,{t},{t + d})'[cb{j}]")
        cur = f"cb{j}"
        k += 1
    fc.append(f"[{cur}]{COLORS[color]},ass={ass_path}:fontsdir={fontsdir},fade=t=in:d=0.3,fade=t=out:st={max(0, total-0.6):.3f}:d=0.6,format=yuv420p[ov]")
    if audio:
        fc.append(f"[ca]highpass=f=80,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=3:attack=5:release=80:makeup=2,"
                  f"loudnorm=I=-14:TP=-1.5:LRA=9,afade=t=out:st={max(0, total-0.6):.3f}:d=0.6,aresample=48000[oa]")
    return ";\n".join(fc)


def plan_edit(src, words, recipe, fixes=None, extra=(), sil=None, dur=None):
    """Cortes da variante (trechos que ficam) — puro o bastante para testar com silêncios dados."""
    r = normalize_recipe(recipe)
    p = PACES[r["pace"]]
    dur = dur if dur is not None else ac.probe_duration(src)
    if sil is None:
        sil = ac.silences(src, -33, p["silence_min_s"]) if r["cleanup"]["pauses"] else []
    elif not r["cleanup"]["pauses"]:
        sil = []
    gaps = list(extra)
    if r["cleanup"]["breaths"]:
        gaps += breath_gaps(words, p["breath_s"])
    return ac.plan_keep(dur, words, sil, gaps, r["cleanup"]["fillers"], p["pad_s"])


def render_edit(src, out, words, recipe, fontsdir, fixes=None, extra=(), hook_text="", title="", subtitle="", highlight=(),
                broll_items=(), threads=0, sil_cache=None, max_short=1080):
    """Monta UMA variante. recipe = receita da variante (normalize_recipe). broll_items = [{word, keyword, prompt, path?}]."""
    r = normalize_recipe(recipe)
    dur = ac.probe_duration(src)
    p = PACES[r["pace"]]
    key = p["silence_min_s"]
    if sil_cache is not None and key in sil_cache:
        sil = sil_cache[key]
    else:
        sil = ac.silences(src, -33, p["silence_min_s"])
        if sil_cache is not None:
            sil_cache[key] = sil
    keep = plan_edit(src, words, r, fixes, extra, sil, dur)
    if not keep:
        raise ValueError("nothing_to_keep")
    mp, total = ac.mapper(keep)
    sw, sh = ac.probe_size(src)
    W, H, mode = target_size(sw, sh, r["format"], max_short)
    hl = [h for h in (highlight or []) if h]
    hc = HIGHLIGHT_COLORS[r["captions"]["highlight_color"]]
    end_at = max(0.0, total - 2.2) if (r["end_card"] and title) else total
    chunks = ac.chunk_words(words, fixes or {}, keep, hl) if r["captions"]["style"] != "none" else []
    cap = caption_events(chunks, mp, r["captions"]["style"], [h.upper() if r["captions"]["style"] in ("pop",) else h for h in hl], hc, end_at)
    hook_lines = hook_events(hook_text, r["hook"]["template"], W, H) if r["hook"]["enabled"] and hook_text else []
    hook_end = HOOK_S if hook_lines else 0.0
    nums = find_numbers(words, fixes) if r["numbers"] else []
    nums = [n for n in nums if any(s <= (n["t0"] + n["t1"]) / 2 <= e for s, e in keep)]
    num_lines = number_events(group_charts(nums), mp, W, H, hook_end)
    num_lines = [x for x in num_lines if x[0] < end_at]
    broll = plan_broll(list(broll_items), words, mp, total, max_items=r["broll"]["max"]) if r["broll"]["enabled"] else []
    card_lines = broll_card_events(broll, W, H, hc)
    work = tempfile.mkdtemp()
    ass_path = os.path.join(work, "subs.ass")
    with open(ass_path, "w") as f:
        f.write(build_edit_ass(W, H, r, cap, hook_lines, num_lines, card_lines, title if r["end_card"] else "", subtitle, total, hl))
    audio = ac.has_audio(src)
    fcp = os.path.join(work, "fc.txt")
    with open(fcp, "w") as f:
        f.write(edit_filter_graph(keep, (sw, sh), W, H, mode, total, r["zoom"], r["color"], ass_path, fontsdir, broll, audio))
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", src]
    for b in broll:
        if b.get("path"):
            if re.search(r"\.(mp4|mov|webm)$", b["path"], re.I):
                cmd += ["-t", str(b["d"] + 0.2), "-i", b["path"]]
            else:
                cmd += ["-loop", "1", "-framerate", "30", "-t", str(b["d"] + 0.2), "-i", b["path"]]
    cmd += ["-filter_complex_script", fcp, "-map", "[ov]"]
    if audio:
        cmd += ["-map", "[oa]", "-c:a", "aac", "-b:a", "160k"]
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-r", "30", "-threads", str(threads),
            "-metadata", "comment=Editado por Vertal AI Editor", "-movflags", "+faststart", out]
    res = ac.run(cmd)
    if res.returncode:
        raise RuntimeError("ffmpeg: " + res.stderr[-800:])
    return {"duration": round(ac.probe_duration(out), 2), "planned": round(total, 2), "cuts": len(keep), "source": round(dur, 2),
            "removed_s": round(dur - total, 2), "size": f"{W}x{H}", "format": r["format"], "frame_mode": mode,
            "captions": r["captions"]["style"], "hook": {"template": r["hook"]["template"], "text": hook_text} if hook_lines else None,
            "numbers": [{"text": n["text"], "label": n.get("label", "")} for n in nums], "broll": [{"t": b["t"], "keyword": b["keyword"],
            "kind": "image" if b.get("path") else "card"} for b in broll], "pace": r["pace"]}


# ───────────────────────────────────────── copiar vídeo de referência ─────────────────────────────────────────

def scene_cuts(src, thr=0.3):
    err = ac.run(["ffmpeg", "-i", src, "-vf", f"select='gt(scene,{thr})',showinfo", "-f", "null", "-"]).stderr
    return [float(x) for x in re.findall(r"pts_time:([\d.]+)", err)]


def frame_bands(src, fps=1.0, max_frames=40, w=180):
    """Fração de pixels de LETRA por faixa (topo/meio/baixo) em quadros amostrados. Letra = branco forte com contorno
    escuro a ≤2 px (legenda/gancho de vídeo editado); parede branca sem contorno não conta."""
    import numpy as np
    sw, sh = ac.probe_size(src)
    h = int(round(w * sh / sw))
    h -= h % 2
    p = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-vf", f"fps={fps},scale={w}:{h},format=gray", "-frames:v", str(max_frames),
                        "-f", "rawvideo", "-"], capture_output=True)
    buf = np.frombuffer(p.stdout, dtype=np.uint8)
    n = buf.size // (w * h)
    if n == 0:
        return [], (w, h)
    frames = buf[: n * w * h].reshape(n, h, w)
    out = []
    for f in frames:
        bright = f > 215
        dark = f < 60
        near = np.zeros_like(dark)
        for dy in (-2, 0, 2):
            for dx in (-2, 0, 2):
                near |= np.roll(np.roll(dark, dy, axis=0), dx, axis=1)
        rows = (bright & near).mean(axis=1)
        out.append({"top": float(rows[: int(h * 0.33)].mean()), "mid": float(rows[int(h * 0.33): int(h * 0.62)].mean()),
                    "low": float(rows[int(h * 0.62): int(h * 0.9)].mean())})
    return out, (w, h)


def saturation(src):
    err = ac.run(["ffmpeg", "-i", src, "-vf", "fps=1,signalstats,metadata=print:key=lavfi.signalstats.SATAVG", "-frames:v", "30",
                  "-f", "null", "-"]).stderr
    v = [float(x) for x in re.findall(r"SATAVG=([\d.]+)", err)]
    return sum(v) / len(v) if v else 0.0


def recipe_from_metrics(m):
    """Métricas do vídeo de referência → receita (regras simples e explicáveis)."""
    w, h = m["width"], m["height"]
    ar = w / h
    fmt = "9:16" if ar < 0.7 else ("4:5" if ar < 0.9 else ("1:1" if ar < 1.2 else "16:9"))
    wps = m.get("words_per_s") or 0
    cpm = m.get("cuts_per_min") or 0
    gap = m.get("median_gap_s")
    if cpm >= 18 or wps >= 2.6:
        pace = "rapido"
    elif wps and wps < 2.0 and cpm < 10:
        pace = "calmo"
    else:
        pace = "normal"
    bands = m.get("text_bands") or {}
    low, mid, top = bands.get("low", 0), bands.get("mid", 0), bands.get("top", 0)
    has_caps = max(low, mid) >= 0.004
    pos = "middle" if mid > low * 1.15 else "bottom"
    style = "none"
    if has_caps:
        style = "pop" if max(low, mid) >= 0.008 else "minimal"
    hook = (m.get("first3_top") or 0) >= 0.004
    sat = m.get("saturation") or 0
    color = "vivo" if sat >= 30 else ("cinema" if sat < 10 else "natural")
    zoom = 1.16 if pace == "rapido" else (1.06 if pace == "calmo" else 1.12)
    return normalize_recipe({
        "format": fmt, "captions": {"style": style, "position": pos}, "hook": {"enabled": hook, "template": "pergunta"},
        "pace": pace, "zoom": zoom, "color": color, "numbers": True, "broll": {"enabled": (m.get("hard_cuts_per_min") or 0) >= 3, "max": 3},
        "cleanup": {"fillers": True, "pauses": True, "breaths": pace != "calmo"},
    })


def analyze_reference(src, words=None):
    """Mede o vídeo de referência e devolve {metrics, recipe}. words = transcrição (opcional; dá o ritmo da fala)."""
    dur = ac.probe_duration(src)
    w, h = ac.probe_size(src)
    hard = scene_cuts(src, 0.3)  # troca de cena (B-roll, outro plano)
    cuts = hard + scene_cuts(src, 0.08)  # + "pulos" de corte/zoom
    bands, _ = frame_bands(src, fps=max(0.5, min(2.0, 30.0 / max(dur, 1))))
    avg = {k: round(sum(b[k] for b in bands) / len(bands), 4) for k in ("top", "mid", "low")} if bands else {}
    first = [b for i, b in enumerate(bands) if i < 3] if bands else []
    m = {"duration_s": round(dur, 2), "width": w, "height": h, "scene_cuts": len(cuts), "hard_cuts_per_min": round(len(hard) / max(dur / 60, 1e-6), 1),
         "cuts_per_min": round(len(set(round(c, 1) for c in cuts)) / max(dur / 60, 1e-6), 1), "text_bands": avg,
         "first3_top": round(sum(b["top"] for b in first) / len(first), 4) if first else 0.0,
         "saturation": round(saturation(src), 1), "loudness_note": "medido na edição"}
    if words:
        speech = max(1e-6, words[-1][1] - words[0][0])
        gaps = sorted(max(0.0, b[0] - a[1]) for a, b in zip(words, words[1:]))
        m["words"] = len(words)
        m["words_per_s"] = round(len(words) / speech, 2)
        m["median_gap_s"] = round(gaps[len(gaps) // 2], 3) if gaps else None
        m["long_pauses"] = sum(1 for g in gaps if g >= 0.6)
    return {"metrics": m, "recipe": recipe_from_metrics(m), "estimated": True}


# ───────────────────────────────────────── custo ─────────────────────────────────────────

def edit_credits(cost_usd, margin=1.69, credit_usd=0.03):
    return max(1, math.ceil(cost_usd * margin / credit_usd - 1e-9))


def price_table(cost_per_min_by_variants):
    """{n_variantes: custo/min} → {n: créditos por bloco de 4 min} (fórmula custo × 1,69 ÷ US$0,03, para cima)."""
    return {n: edit_credits(c * 4) for n, c in cost_per_min_by_variants.items()}


def dumps(o):
    return json.dumps(o, ensure_ascii=False)
