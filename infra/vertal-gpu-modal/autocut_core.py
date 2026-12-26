"""Vertal AI · AUTOCUT — núcleo puro (sem Modal) do corte profissional de vídeo falado de celular.

Usado pelo app Modal `vertal-autocut` (vertal_autocut.py) e testado em test_autocut_helpers.py.

Passos: transcrição com tempo por palavra (faster-whisper, CPU int8) → revisão da transcrição pela LLM da Vertal
(nomes, "IA", frases de enchimento a tirar) → cortes de silêncio + vícios ("né", "ahn", "tipo"…) + trechos escolhidos
→ zoom alternado 1,0/1,12 por corte → cor (eq/unsharp/vinheta) → áudio (passa-alta, redução de ruído, compressor,
-14 LUFS) → legenda em CAIXA ALTA que "salta", com palavras-chave em destaque (frases nunca quebradas) → cartão final
com título + fades → H.264 (x264 veryfast).
"""
import json
import os
import re
import subprocess
import tempfile

FILLERS = {"né", "ahn", "hã", "hum", "humm", "eh", "éh", "uh", "um", "uhm", "tipo"}
DEFAULTS = {"zoom": 1.12, "crf": 20, "silence_db": -33.0, "silence_min_s": 0.35, "pad_s": 0.13, "max_width": 1080}
LLM_WINDOW_WORDS = 120  # cada janela cabe no modelo próprio (VM CPU: entrada ≤3000 tokens, saída ≤600)


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, **kw)


def probe_duration(p):
    return float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p]).stdout)


def probe_size(p):
    out = run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
               "stream=width,height:stream_side_data=rotation", "-of", "json", p]).stdout
    s = json.loads(out)["streams"][0]
    w, h = s["width"], s["height"]
    rot = 0
    for sd in s.get("side_data_list", []) or []:
        rot = abs(int(sd.get("rotation", 0) or 0))
    if rot in (90, 270):
        w, h = h, w
    return w, h


def has_audio(p):
    out = run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", p]).stdout
    return bool(out.strip())


def out_size(w, h, max_w=1080):
    """Mantém a proporção; o lado menor fica no máximo `max_w` (1080p vertical ou horizontal); sempre par."""
    short = min(w, h)
    if short > max_w:
        k = max_w / short
        w, h = w * k, h * k
    w, h = int(round(w)), int(round(h))
    return w - w % 2, h - h % 2


def transcribe(src, lang=None, model_name="small", download_root=None, cpu_threads=0):
    import numpy as np
    from faster_whisper import WhisperModel
    raw = tempfile.mktemp(suffix=".f32")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", src, "-ac", "1", "-ar", "16000", "-f", "f32le", raw], check=True)
    audio = np.fromfile(raw, dtype=np.float32)  # áudio já decodificado (o pacote av quebra com alguns MP4 de celular)
    os.remove(raw)
    model = WhisperModel(model_name, device="cpu", compute_type="int8", download_root=download_root, cpu_threads=cpu_threads)
    segs, info = model.transcribe(audio, language=lang or None, word_timestamps=True, vad_filter=False)
    words = [[round(w.start, 3), round(w.end, 3), w.word.strip()] for s in segs for w in (s.words or [])]
    return words, (info.language if info else (lang or ""))


def silences(src, db=-33, dur=0.35):
    err = run(["ffmpeg", "-i", src, "-af", f"silencedetect=n={db}dB:d={dur}", "-f", "null", "-"]).stderr
    st = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", err)]
    en = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", err)]
    if len(en) < len(st):
        en.append(probe_duration(src))
    return list(zip(st, en))


def norm(w):
    return re.sub(r"[^\wà-ü]", "", str(w).lower())


def plan_keep(dur, words, sil, extra=(), fillers=True, pad=0.13):
    """Trechos que ficam [(início, fim)], a partir dos silêncios, vícios de fala e trechos extras a remover."""
    gaps = []
    for s, e in sil:
        cs, ce = s + pad, e - pad
        if ce - cs >= 0.15:
            gaps.append((cs, ce))
    for s, e in extra:
        if e > s:
            gaps.append((s, e))
    if fillers:
        for s, e, w in words:
            if norm(w) in FILLERS:
                gaps.append((s - 0.03, e + 0.03))
    first = max(0.0, words[0][0] - 0.15) if words else 0.0
    last = min(dur, words[-1][1] + 0.35) if words else dur
    gaps.append((0, first))
    gaps.append((last, dur + 1))
    gaps.sort()
    merged = []
    for s, e in gaps:
        if merged and s <= merged[-1][1] + 0.05:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e))
        else:
            merged.append((s, e))
    keep, cur = [], 0.0
    for s, e in merged:
        if s - cur > 0.12:
            keep.append((round(cur, 3), round(min(s, dur), 3)))
        cur = max(cur, e)
    return keep


def mapper(keep):
    offs, o = [], 0.0
    for s, e in keep:
        offs.append(o)
        o += e - s
    total = o

    def mp(t):
        for (s, e), of in zip(keep, offs):
            if t < s:
                return of
            if t <= e:
                return of + t - s
        return total
    return mp, total


def chunk_words(words, fixes, keep, phrases=(), max_words=4, max_chars=24):
    def kept(t):
        return any(s <= t <= e for s, e in keep)
    units = []
    for i, (s, e, w) in enumerate(words):
        txt = str(fixes.get(str(i), w)).strip()
        mid = (s + e) / 2
        if txt == "" or not kept(mid) and not kept(s) and not kept(e):
            continue
        if units and (txt.startswith("-") or units[-1][2].endswith("-")):
            ps, pe, pt = units[-1]
            units[-1] = (ps, e, pt + txt)
            continue
        units.append((s, e, txt))
    ph = [p.split() for p in phrases if len(str(p).split()) > 1]
    i, glued = 0, []
    while i < len(units):
        for p in ph:
            seg = units[i:i + len(p)]
            if len(seg) == len(p) and all(norm(a[2]) == norm(b) for a, b in zip(seg, p)):
                glued.append((seg[0][0], seg[-1][1], " ".join(x[2] for x in seg)))
                i += len(p)
                break
        else:
            glued.append(units[i])
            i += 1
    chunks, cur = [], []
    for s, e, txt in glued:
        if cur and len(" ".join(x[2] for x in cur + [(s, e, txt)])) > max_chars + 6:
            chunks.append(cur)
            cur = []
        cur.append((s, e, txt))
        text = " ".join(x[2] for x in cur)
        if len(cur) >= max_words or len(text) >= max_chars or re.search(r"[.!?,]$", txt):
            chunks.append(cur)
            cur = []
    if cur:
        chunks.append(cur)
    return chunks


def ts(x):
    x = max(0, x)
    return f"{int(x // 3600)}:{int(x % 3600 // 60):02d}:{x % 60:05.2f}"


def _hl(text, hl):
    for h in hl:
        text = re.sub(rf"(?<!\w)({re.escape(h)})(?!\w)", r"{\\c&H00D7FF&}\1{\\c&HFFFFFF&}", text)
    return text


def build_ass(chunks, mp, total, W, H, highlight, title, subtitle, font="Montserrat"):
    hl = sorted({h.strip().upper() for h in highlight if h and h.strip()}, key=len, reverse=True)
    fs = int(min(W, H) * 0.07)
    ass = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,{font},{fs},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,{max(3, fs // 12)},2,2,{int(W*0.08)},{int(W*0.08)},{int(H*0.23)},1
Style: Title,{font},{int(fs*1.6)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,1,0,1,5,3,5,40,40,0,1
Style: Sub,{font},{int(fs*0.68)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,4,0,1,3,2,5,40,40,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    for c in chunks:
        text = re.sub(r"\s+", " ", " ".join(x[2] for x in c)).upper().strip(" ,")
        text = re.sub(r"[,.]$", "", text).replace("{", "(").replace("}", ")")
        ev.append([mp(c[0][0]), mp(c[-1][1]), _hl(text, hl)])
    title_start = max(0.0, total - 2.2) if title else total
    for i, e in enumerate(ev):
        nxt = ev[i + 1][0] if i + 1 < len(ev) else title_start
        if nxt - e[1] < 0.6:
            e[1] = nxt - 0.02
        e[1] = max(e[1], e[0] + 0.4)
    pop = "{\\fscx85\\fscy85\\t(0,90,\\fscx100\\fscy100)}"
    for s, e, t in ev:
        if s >= title_start:
            continue
        ass += f"Dialogue: 0,{ts(s)},{ts(min(e, title_start))},Cap,,0,0,0,,{pop}{t}\n"
    if title:
        t = _hl(title.upper().replace("{", "(").replace("}", ")"), hl)
        ass += f"Dialogue: 0,{ts(title_start)},{ts(total)},Title,,0,0,0,,{{\\fad(250,0)\\pos({W//2},{int(H*0.44)})}}{t}\n"
        if subtitle:
            sub = subtitle.upper().replace("{", "(").replace("}", ")")
            ass += f"Dialogue: 0,{ts(title_start+0.3)},{ts(total)},Sub,,0,0,0,,{{\\fad(300,0)\\pos({W//2},{int(H*0.55)})}}{sub}\n"
    return ass


def filter_graph(keep, W, H, total, zoom, ass_path, fontsdir, audio=True):
    n = len(keep)
    fc = [f"[0:v]split={n}" + "".join(f"[v{i}]" for i in range(n))]
    if audio:
        fc.append(f"[0:a]asplit={n}" + "".join(f"[a{i}]" for i in range(n)))
    z = zoom
    for i, (s, e) in enumerate(keep):
        crop = "" if i % 2 == 0 or z <= 1 else \
            f",crop=iw/{z}:ih/{z}:(iw-iw/{z})/2:(ih-ih/{z})*0.35,scale={W}:{H}:flags=lanczos"
        fc.append(f"[v{i}]trim={s}:{e},setpts=PTS-STARTPTS,scale={W}:{H}{crop},setsar=1[vv{i}]")
        if audio:
            d = e - s
            fc.append(f"[a{i}]atrim={s}:{e},asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st={max(0, d-0.03):.3f}:d=0.03[aa{i}]")
    if audio:
        fc.append("".join(f"[vv{i}][aa{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[cv][ca]")
    else:
        fc.append("".join(f"[vv{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0[cv]")
    fc.append(f"[cv]eq=contrast=1.08:saturation=1.15:brightness=-0.03:gamma=0.96,unsharp=5:5:0.5,vignette=PI/6,"
              f"ass={ass_path}:fontsdir={fontsdir},fade=t=in:d=0.3,fade=t=out:st={max(0, total-0.6):.3f}:d=0.6,format=yuv420p[ov]")
    if audio:
        fc.append(f"[ca]highpass=f=80,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=3:attack=5:release=80:makeup=2,"
                  f"loudnorm=I=-14:TP=-1.5:LRA=9,afade=t=out:st={max(0, total-0.6):.3f}:d=0.6,aresample=48000[oa]")
    return ";\n".join(fc)


def render(src, out, words, opts, fontsdir, fixes=None, extra=(), threads=0):
    """Monta o vídeo final. opts: title, subtitle, highlight[list], fillers(bool), zoom, crf, max_width, silence_db, silence_min_s, pad_s."""
    o = {**DEFAULTS, **{k: v for k, v in (opts or {}).items() if v is not None}}
    dur = probe_duration(src)
    sil = silences(src, o["silence_db"], o["silence_min_s"])
    keep = plan_keep(dur, words, sil, extra, bool(o.get("fillers", True)), o["pad_s"])
    if not keep:
        raise ValueError("nothing_to_keep")
    mp, total = mapper(keep)
    W, H = out_size(*probe_size(src), int(o["max_width"]))
    hl = [h for h in (o.get("highlight") or []) if h]
    chunks = chunk_words(words, fixes or {}, keep, hl) if o.get("captions", True) else []
    work = tempfile.mkdtemp()
    ass_path = os.path.join(work, "subs.ass")
    with open(ass_path, "w") as f:
        f.write(build_ass(chunks, mp, total, W, H, hl, o.get("title") or "", o.get("subtitle") or ""))
    fcp = os.path.join(work, "fc.txt")
    audio = has_audio(src)
    with open(fcp, "w") as f:
        f.write(filter_graph(keep, W, H, total, float(o["zoom"]), ass_path, fontsdir, audio))
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", src, "-filter_complex_script", fcp, "-map", "[ov]"]
    if audio:
        cmd += ["-map", "[oa]", "-c:a", "aac", "-b:a", "160k"]
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", str(int(o["crf"])), "-r", "30", "-threads", str(threads),
            "-metadata", "comment=Editado por Vertal AI", "-movflags", "+faststart", out]
    r = run(cmd)
    if r.returncode:
        raise RuntimeError("ffmpeg: " + r.stderr[-600:])
    return {"duration": round(probe_duration(out), 2), "planned": round(total, 2), "cuts": len(keep),
            "source": round(dur, 2), "removed_s": round(dur - total, 2), "size": f"{W}x{H}"}


# ─────────────────────────── revisão da transcrição pela LLM da Vertal ───────────────────────────

LLM_SYSTEM = (
    "Você é editor de vídeo profissional. Recebe a transcrição automática de um vídeo falado, uma palavra por linha no "
    "formato 'índice<TAB>palavra'. Responda SOMENTE um JSON, sem texto fora dele, assim:\n"
    '{"fixes":{"<índice>":"<palavra corrigida>"},"drop":[[<índice inicial>,<índice final>]]}\n'
    "- fixes: só palavras que a transcrição errou (nomes próprios, marcas, siglas como IA/Pix/API, acentos, pontuação "
    "no fim da frase). A chave é o índice; o valor é a palavra corrigida. Valor \"\" apaga a palavra só da legenda.\n"
    "- drop: faixas [início, fim] de índices (inclusivas) para CORTAR do vídeo: vícios e frases de enchimento "
    "(\"né\", \"tipo\", \"cujo qual\", \"e é isso\", \"então assim\"), gaguejos, palavras repetidas por engano, "
    "frases recomeçadas (corte a tentativa errada e deixe a boa). Nunca corte conteúdo com sentido.\n"
    "Na dúvida, não mexa. Lista vazia é uma resposta válida."
)

LLM_META_SYSTEM = (
    "Você é editor de vídeos curtos. Recebe o texto falado de um vídeo. Responda SOMENTE um JSON, sem texto fora dele:\n"
    '{"title":"até 4 palavras","subtitle":"até 4 palavras ou vazio","highlight":["2 a 5 palavras ou nomes-chave"]}\n'
    "title: o assunto/produto/nome principal, curto e forte, para o cartão final. highlight: palavras exatamente como "
    "aparecem no texto (nome de produto, marca, número importante). Mesmo idioma do texto."
)


# Palavras que podem sair num corte da LLM (vícios, muletas e conectivos vazios). Um corte só é aceito se TODAS as
# palavras dele estão aqui, ou se ele repete as palavras logo em seguida (gaguejo / frase recomeçada).
FILLER_WORDS = FILLERS | {
    "cujo", "qual", "então", "entao", "assim", "e", "é", "isso", "aí", "ai", "daí", "dai", "enfim", "ok", "okay", "sabe",
    "entendeu", "beleza", "bem", "ah", "oh", "hmm", "mm", "tá", "ta", "certo", "o", "a", "que", "tipo", "basicamente",
    "like", "so", "well", "you", "know", "basically", "actually", "i", "mean", "pues", "bueno", "este", "o sea",
}


def build_messages(start, ws, context="", fixes=None):
    user = LLM_SYSTEM + ("\n\nContexto dado pelo autor do vídeo: " + context.strip()[:500] if context and context.strip() else "") + \
        "\n\nTRANSCRIÇÃO:\n" + window_prompt(start, ws, fixes) + "\n\nResponda agora SOMENTE o JSON."
    return [{"role": "system", "content": "Responda somente JSON válido."}, {"role": "user", "content": user}]


def build_meta_messages(text, context=""):
    user = LLM_META_SYSTEM + ("\n\nContexto dado pelo autor: " + context.strip()[:500] if context and context.strip() else "") + \
        "\n\nTEXTO:\n" + text[:6000] + "\n\nResponda agora SOMENTE o JSON."
    return [{"role": "system", "content": "Responda somente JSON válido."}, {"role": "user", "content": user}]


def drop_ok(a, b, words):
    span = [norm(w[2]) for w in words[a:b + 1]]
    if span and all(x in FILLER_WORDS or x == "" for x in span):
        return True
    nxt = [norm(w[2]) for w in words[b + 1:b + 1 + len(span)]]
    return len(span) >= 1 and span == nxt  # repetição: "a dona a dona" → corta a primeira


def word_windows(words, size=LLM_WINDOW_WORDS):
    return [(i, words[i:i + size]) for i in range(0, len(words), size)]


def window_prompt(start, ws, fixes=None):
    return "\n".join(f"{start + j}\t{(fixes or {}).get(str(start + j), w[2])}" for j, w in enumerate(ws))


def extract_json(text):
    """Primeiro objeto JSON da resposta (aceita ```json … ```, texto antes/depois)."""
    if not isinstance(text, str):
        return None
    t = re.sub(r"```(?:json)?", "", text)
    a = t.find("{")
    while a != -1:
        depth, instr, esc = 0, False, False
        for k in range(a, len(t)):
            ch = t[k]
            if instr:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    instr = False
            elif ch == '"':
                instr = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    try:
                        v = json.loads(t[a:k + 1])
                        return v if isinstance(v, dict) else None
                    except Exception:  # noqa: BLE001
                        break
        a = t.find("{", a + 1)
    return None


def clean_review(obj, lo, hi, words):
    """Valida a resposta da LLM para a janela [lo, hi): índices dentro da janela, correções curtas, faixas pequenas."""
    fixes, drops = {}, []
    if not isinstance(obj, dict):
        return fixes, drops
    for k, v in (obj.get("fixes") or {}).items() if isinstance(obj.get("fixes"), dict) else []:
        try:
            i = int(k)
        except (TypeError, ValueError):
            continue
        if lo <= i < hi and isinstance(v, str) and len(v) <= 40 and "\n" not in v:
            orig = norm(words[i][2])
            new = norm(v)
            # correção que muda totalmente a palavra longa vira suspeita (a LLM "reescrevendo" a fala): ignora
            if v == "" or not orig or len(orig) <= 3 or _similar(orig, new):
                fixes[str(i)] = v.strip()
    for r in obj.get("drop") or []:
        if not isinstance(r, (list, tuple)) or len(r) != 2:
            continue
        try:
            a, b = int(r[0]), int(r[1])
        except (TypeError, ValueError):
            continue
        if a > b:
            a, b = b, a
        if lo <= a and b < hi and b - a <= 5 and drop_ok(a, b, words):  # até 6 palavras, só vício/repetição
            drops.append([a, b])
    total_drop = sum(b - a + 1 for a, b in drops)
    if total_drop > max(6, (hi - lo) * 0.15):  # cortar mais de 15% da janela = resposta ruim: descarta os cortes
        drops = []
    return fixes, drops


def _similar(a, b):
    if not a or not b:
        return False
    if a in b or b in a:
        return True
    common = sum(1 for x, y in zip(a, b) if x == y)
    return common / max(len(a), len(b)) >= 0.5 or len(set(a) & set(b)) / max(len(set(a)), 1) >= 0.6


def drops_to_ranges(drops, words, pad=0.02):
    out = []
    for a, b in drops:
        out.append((round(words[a][0] - pad, 3), round(words[b][1] + pad, 3)))
    return out


def clean_meta(obj, text):
    if not isinstance(obj, dict):
        return {}
    out = {}
    t = obj.get("title")
    if isinstance(t, str) and 0 < len(t.strip()) <= 40:
        out["title"] = t.strip()
    s = obj.get("subtitle")
    if isinstance(s, str) and len(s.strip()) <= 40:
        out["subtitle"] = s.strip()
    low = norm_text(text)
    hl = []
    for h in obj.get("highlight") or []:
        if isinstance(h, str) and 0 < len(h.strip()) <= 30 and norm_text(h) in low:
            hl.append(h.strip())
    if hl:
        out["highlight"] = hl[:6]
    return out


def norm_text(t):
    return " ".join(norm(w) for w in str(t).split() if norm(w))


def cost_usd(cpu_s, cores, mem_gib, rate_core=0.0000131, rate_gib=0.00000222):
    """Custo Modal (CPU por núcleo físico/s + memória por GiB/s) do tempo que o contêiner ficou ligado."""
    return round(cpu_s * (cores * rate_core + mem_gib * rate_gib), 5)


def credits_for(cost, margin=1.69, credit_usd=0.03):
    """Preço proposto (fórmula aprovada para outras ferramentas): custo × 1,69 ÷ US$0,03, arredondado para cima."""
    import math
    return max(1, math.ceil(cost * margin / credit_usd - 1e-9))
