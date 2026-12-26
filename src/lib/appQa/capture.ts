// Vertal Dev · Fase 7 (absorção do Game Kit) · QA visual de qualquer app do Vibe Code — lado do navegador.
//
// Como o self-test dos jogos (GameSelfTest + diretor do motor), o Preview abre uma cópia invisível do app no MESMO
// sandbox (sem allow-same-origin) em duas larguras: 390 px (celular) e 1440 px (computador). Um script injetado mede o
// DOM (o que estoura a largura, contraste de texto, texto sobre texto, texto minúsculo, imagem quebrada, tela vazia) e
// desenha até 2 telas por largura com html-to-image (MIT, já é dependência do Vertal; o código vai inline, sem CDN).
// Devolve tudo por postMessage { type: "vibe-visualqa" }. Os fatos medidos viram achados grátis (sem cota) e também vão
// junto com cada tela para a visão própria (creative-router "app_qa").

export const APP_QA_VIEWPORTS = [
  { id: 'mobile', width: 390, height: 844, ratio: 1 },
  { id: 'desktop', width: 1440, height: 900, ratio: 0.5 },
] as const
export type AppQaViewport = (typeof APP_QA_VIEWPORTS)[number]['id']

export interface AppQaFacts {
  viewport: AppQaViewport; width: number; height: number; scrollH: number; title: string; headings: string[]
  overflowX: number; wide: string[]; lowContrast: Array<{ text: string; ratio: number; solid: boolean }>
  overlaps: string[]; tinyText: number; brokenImages: number; textChars: number
}
export interface AppQaShot { label: string; image: string; context: Record<string, unknown> }
export interface AppQaCaptureResult { type: 'vibe-visualqa'; ok: boolean; viewport: AppQaViewport; facts?: AppQaFacts; shots: AppQaShot[]; error?: string }
export interface AppQaFinding { text: string; severity: 'high' | 'low'; source: 'dom' | 'vision'; confidence?: number; auto: boolean; category?: string; shots?: string[] }

/** Script que roda DENTRO da cópia invisível do app (string pura: nada do escopo de fora). */
export const CAPTURE_SCRIPT = String.raw`
(function(){
  var VP = window.__VQA_VP || { id: 'mobile', ratio: 1 };
  function post(m){ var msg = Object.assign({ type: 'vibe-visualqa', viewport: VP.id }, m); try { if (window.__VQA_POST) window.__VQA_POST(msg); else parent.postMessage(msg, '*'); } catch (e) {} }
  function lum(c){ var a = c.map(function(v){ v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126*a[0] + 0.7152*a[1] + 0.0722*a[2]; }
  // oklch()/lab()/color(): o Chrome devolve a cor computada assim (Tailwind v4) → converte pintando 1 px num canvas (fase 8).
  var cvx = null;
  function rgba(s){
    var m = /^rgba?\(([^)]+)\)/.exec(s || ''); if (m) { var p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
    if (!s || s === 'transparent' || s === 'none') return null;
    try {
      if (!cvx) { var cv = document.createElement('canvas'); cv.width = cv.height = 1; cvx = cv.getContext('2d', { willReadFrequently: true }); }
      if (!cvx) return null;
      cvx.fillStyle = '#010203'; cvx.fillStyle = s; if (cvx.fillStyle === '#010203') return null;
      cvx.clearRect(0, 0, 1, 1); cvx.fillRect(0, 0, 1, 1); var d = cvx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], Math.round(d[3] / 255 * 100) / 100];
    } catch (e) { return null; }
  }
  // Fundo da tela sem cor própria: color-scheme dark (sem fundo no html/body) pinta o canvas escuro, não branco.
  function canvasBg(){ try { var cs = getComputedStyle(document.documentElement).colorScheme || ''; return /^\s*dark/.test(cs) || (/dark/.test(cs) && !/light/.test(cs)) ? [18, 18, 18, 1] : [255, 255, 255, 1]; } catch (e) { return [255, 255, 255, 1]; } }
  function label(el){ var t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28); var c = (typeof el.className === 'string' ? el.className : '').split(/\s+/).filter(Boolean).slice(0, 2).join('.'); return el.tagName.toLowerCase() + (c ? '.' + c : '') + (t ? ' "' + t + '"' : ''); }
  function bgOf(el){
    for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
      var cs = getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return { c: null };
      var b = rgba(cs.backgroundColor); if (b && b[3] > 0.85) return { c: b };
    }
    return { c: canvasBg() };
  }
  function visible(el, r){ if (r.width < 1 || r.height < 1) return false; var cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.15; }
  function facts(){
    var W = innerWidth, H = innerHeight, de = document.documentElement, body = document.body || de;
    var f = { viewport: VP.id, width: W, height: H, scrollH: Math.max(de.scrollHeight, body.scrollHeight), title: (document.title || '').slice(0, 80), headings: [],
      overflowX: Math.max(0, Math.max(de.scrollWidth, body.scrollWidth) - W), wide: [], lowContrast: [], overlaps: [], tinyText: 0, brokenImages: 0, textChars: 0 };
    var hs = document.querySelectorAll('h1,h2'); for (var i = 0; i < hs.length && f.headings.length < 6; i++) { var ht = (hs[i].innerText || hs[i].textContent || '').replace(/\s+/g, ' ').trim(); if (ht) f.headings.push(ht.slice(0, 60)); }
    var all = body.querySelectorAll('*'); var texts = [];
    for (var k = 0; k < all.length && k < 4000; k++) {
      var el = all[k]; if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|PATH|META|LINK|BR)$/i.test(el.tagName)) continue;
      var r = el.getBoundingClientRect(); if (!visible(el, r)) continue;
      if (f.overflowX > 4 && r.right > W + 4 && f.wide.length < 4) { var p = el.parentElement, pr = p ? p.getBoundingClientRect() : null; if (!pr || pr.right <= W + 4) f.wide.push(label(el)); }
      if (el.tagName === 'IMG' && el.complete && el.naturalWidth === 0 && el.getAttribute('src')) f.brokenImages++;
      var own = ''; for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) own += c.nodeValue; own = own.replace(/\s+/g, ' ').trim();
      if (!own) continue;
      if (r.bottom > 0 && r.top < H) f.textChars += own.length;
      var cs = getComputedStyle(el), size = parseFloat(cs.fontSize) || 16;
      if (VP.id === 'mobile' && size < 11 && own.length > 2) f.tinyText++;
      var fg = rgba(cs.color), bg = bgOf(el);
      if (fg && bg.c && own.length > 2 && f.lowContrast.length < 5) {
        var a = fg[3], mix = [0,1,2].map(function(i){ return fg[i]*a + bg.c[i]*(1-a); });
        var l1 = lum(mix), l2 = lum(bg.c), ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        var large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
        if (ratio < (large ? 2.2 : 3)) f.lowContrast.push({ text: own.slice(0, 40), ratio: Math.round(ratio * 100) / 100, solid: true });
      }
      if (r.top < H * 2 && texts.length < 240) texts.push({ el: el, r: r, t: own.slice(0, 24) });
    }
    for (var x = 0; x < texts.length && f.overlaps.length < 4; x++) for (var y = x + 1; y < texts.length && f.overlaps.length < 4; y++) {
      var A = texts[x], B = texts[y]; if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
      var w = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), h = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
      if (w <= 2 || h <= 2) continue;
      var small = Math.min(A.r.width * A.r.height, B.r.width * B.r.height);
      if (small > 0 && (w * h) / small > 0.35) f.overlaps.push('"' + A.t + '" over "' + B.t + '"');
    }
    return f;
  }
  function bgColor(){ var b = rgba(getComputedStyle(document.body).backgroundColor); if (b && b[3] > 0.5) return 'rgb(' + b[0] + ',' + b[1] + ',' + b[2] + ')'; var h = rgba(getComputedStyle(document.documentElement).backgroundColor); if (h && h[3] > 0.5) return 'rgb(' + h[0] + ',' + h[1] + ',' + h[2] + ')'; var c = canvasBg(); return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }
  function withTimeout(p, ms){ return Promise.race([p, new Promise(function(_, rej){ setTimeout(function(){ rej(new Error('timeout')); }, ms); })]); }
  // Fontes da web embutidas ANTES do desenho (fase 7, 10/12): na cópia sem allow-same-origin o html-to-image não lê as
  // folhas de outra origem (Google Fonts) → desenhava com a fonte reserva, mais larga, e o texto quebrava no meio da
  // palavra (a visão reportava "text cut mid-word"). Aqui: espera document.fonts.ready, junta os @font-face das <style> e
  // dos <link rel=stylesheet> (fetch com CORS), fica só com latin/sem unicode-range e troca cada url() por data: URL.
  function toData(buf, type, href){
    var bytes = new Uint8Array(buf), bin = '';
    for (var i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, Array.prototype.slice.call(bytes, i, i + 32768));
    var ct = (type || '').split(';')[0].trim(); var t = (/^(font\/|application\/(font|x-font))/i.test(ct) ? ct : '') || (/\.woff2(\?|$)/i.test(href) ? 'font/woff2' : /\.woff(\?|$)/i.test(href) ? 'font/woff' : /\.ttf(\?|$)/i.test(href) ? 'font/ttf' : 'application/octet-stream');
    return 'data:' + t + ';base64,' + btoa(bin);
  }
  function faces(css, base){
    var out = []; var m = String(css || '').match(/@font-face\s*\{[^}]*\}/g) || [];
    for (var i = 0; i < m.length; i++) {
      var ur = /unicode-range\s*:\s*([^;}]+)/i.exec(m[i]);
      if (ur && !/U\+0+(?:-|,|;|\s|$)|U\+0000-00FF/i.test(ur[1])) continue; // só o subconjunto latino (pt/es/en)
      out.push(base ? m[i].replace(/url\((['"]?)([^'")]+)\1\)/g, function(_x, q, u){ try { return 'url(' + q + new URL(u, base).href + q + ')'; } catch (e) { return _x; } }) : m[i]);
    }
    return out;
  }
  var fontCssP = null;
  function fontCss(){
    if (fontCssP) return fontCssP;
    fontCssP = (async function(){
      try { if (document.fonts && document.fonts.ready) await withTimeout(document.fonts.ready, 4000); } catch (e) {}
      var list = []; var st = document.querySelectorAll('style');
      for (var i = 0; i < st.length; i++) list = list.concat(faces(st[i].textContent, location.href && location.href !== 'about:srcdoc' ? location.href : ''));
      var links = document.querySelectorAll('link[rel~="stylesheet"][href]');
      for (var k = 0; k < links.length && k < 6; k++) {
        try { var r = await withTimeout(fetch(links[k].href, { mode: 'cors' }), 5000); if (r.ok) list = list.concat(faces(await r.text(), links[k].href)); } catch (e) {}
      }
      if (!list.length) return '';
      var css = list.slice(0, 16).join('\n'), total = 0, urls = css.match(/url\((['"]?)(https?:[^'")]+)\1\)/g) || [];
      for (var u = 0; u < urls.length && u < 16; u++) {
        var href = /url\((['"]?)([^'")]+)\1\)/.exec(urls[u])[2];
        try {
          var fr = await withTimeout(fetch(href, { mode: 'cors' }), 6000); if (!fr.ok) continue;
          var buf = await fr.arrayBuffer(); total += buf.byteLength; if (total > 3500000) break;
          css = css.split(href).join(toData(buf, fr.headers && fr.headers.get('content-type'), href));
        } catch (e) {}
      }
      return css;
    })().catch(function(){ return ''; });
    return fontCssP;
  }
  async function shot(y, h, skipFonts){
    var W = innerWidth;
    var embed = skipFonts ? '' : await fontCss();
    var opts = { width: W, height: h, pixelRatio: VP.ratio, quality: 0.72, backgroundColor: bgColor(), cacheBust: false, skipFonts: !!skipFonts, imagePlaceholder: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
      style: y ? { transform: 'translateY(-' + y + 'px)', transformOrigin: 'top left' } : {} };
    if (embed) opts.fontEmbedCSS = embed;
    return await withTimeout(window.htmlToImage.toJpeg(document.body, opts), 15000);
  }
  async function run(){
    try {
      if (!window.htmlToImage) throw new Error('no_renderer');
      try { window.scrollTo(0, 0); } catch (e) {}
      try { await fontCss(); } catch (e) {}
      var f = facts(); var H = innerHeight; var shots = [];
      var screens = f.scrollH > H * 1.3 ? 2 : 1;
      for (var s = 0; s < screens; s++) {
        var y = s * H, h = Math.min(H, Math.max(1, f.scrollH - y)), img;
        try { img = await shot(y, h, false); } catch (e) { img = await shot(y, h, true); }
        shots.push({ label: (VP.id === 'mobile' ? 'celular 390px' : 'computador 1440px') + ' · tela ' + (s + 1), image: img,
          context: { viewport: VP.id, width: f.width, screen: s + 1, title: f.title, headings: f.headings, overflowX: f.overflowX, wide: f.wide, lowContrast: f.lowContrast, overlaps: f.overlaps, tinyText: f.tinyText, brokenImages: f.brokenImages, textChars: s === 0 ? f.textChars : undefined } });
      }
      post({ ok: true, facts: f, shots: shots });
    } catch (e) { post({ ok: false, shots: [], error: String(e && e.message || e).slice(0, 200) }); }
  }
  var started = false;
  function start(){ if (started) return; started = true; setTimeout(run, window.__VQA_DELAY != null ? window.__VQA_DELAY : 2500); }
  if (document.readyState === 'complete') start(); else { addEventListener('load', start); setTimeout(start, 10000); }
})();
`

/** Injeta (no fim do <body>) a biblioteca de desenho + o script de medida/captura na cópia invisível do app. */
export function buildCaptureHtml(html: string, lib: string, vp: { id: AppQaViewport; ratio: number }, delayMs = 2500): string {
  const safeLib = lib.replace(/<\/script/gi, '<\\/script')
  const tag = `<script>window.__VQA_VP=${JSON.stringify(vp)};window.__VQA_DELAY=${Math.max(0, Math.floor(delayMs))};</script><script>${safeLib}</script><script>${CAPTURE_SCRIPT}</script>`
  return /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${tag}</body>`) : `${html}${tag}`
}

const VP_LABEL: Record<AppQaViewport, string> = { mobile: 'celular 390px', desktop: 'computador 1440px' }

/** Fatos do DOM → achados grátis (sem visão, sem cota). Graves só o que o DOM prova sem dúvida. */
export function factsToFindings(f: AppQaFacts): AppQaFinding[] {
  const out: AppQaFinding[] = []
  const vp = VP_LABEL[f.viewport]
  if (f.overflowX > 8) out.push({ source: 'dom', category: 'overflow', severity: 'high', auto: true, confidence: 1, text: `[visual-qa] ${vp}: a página fica ${f.overflowX}px mais larga que a tela (rolagem lateral)${f.wide.length ? ` — largos demais: ${f.wide.join('; ')}` : ''}. Fix: limite a largura (max-width:100%, min-w-0, flex-wrap, overflow-x-auto só na tabela).` })
  const bad = f.lowContrast.filter((l) => l.solid && l.ratio < 2)
  if (bad.length) out.push({ source: 'dom', category: 'contrast', severity: 'high', auto: true, confidence: 0.95, text: `[visual-qa] ${vp}: texto quase invisível (contraste ${bad.map((l) => `"${l.text}" ${l.ratio}:1`).join(', ')}). Fix: escureça/clareie a cor do texto até pelo menos 4.5:1.` })
  const weak = f.lowContrast.filter((l) => !(l.solid && l.ratio < 2))
  if (weak.length) out.push({ source: 'dom', category: 'contrast', severity: 'low', auto: false, confidence: 0.6, text: `[visual-qa] ${vp}: contraste fraco em ${weak.map((l) => `"${l.text}" ${l.ratio}:1`).join(', ')}.` })
  if (f.overlaps.length) out.push({ source: 'dom', category: 'overlap', severity: f.overlaps.length >= 2 ? 'high' : 'low', auto: f.overlaps.length >= 2, confidence: f.overlaps.length >= 2 ? 0.8 : 0.5, text: `[visual-qa] ${vp}: texto em cima de texto: ${f.overlaps.join('; ')}. Fix: revise posição absoluta/margens negativas e quebre a linha.` })
  if (f.brokenImages) out.push({ source: 'dom', category: 'image', severity: 'high', auto: true, confidence: 1, text: `[visual-qa] ${vp}: ${f.brokenImages} imagem(ns) não carregou(aram). Fix: corrija o src ou use uma imagem que exista no projeto.` })
  if (f.tinyText >= 3) out.push({ source: 'dom', category: 'text', severity: 'low', auto: false, confidence: 0.7, text: `[visual-qa] ${vp}: ${f.tinyText} texto(s) menores que 11px no celular.` })
  if (f.textChars < 3 && f.scrollH < f.height * 1.1) out.push({ source: 'dom', category: 'empty', severity: 'low', auto: false, confidence: 0.5, text: `[visual-qa] ${vp}: a primeira tela está praticamente sem texto (tela vazia ou carregando).` })
  return out
}

/** Rótulo do selo (como o "Auto-QA" dos jogos). */
export function visualQaLabel(s: { phase: 'idle' | 'capturing' | 'vision' | 'done' | 'error'; auto: number; notes: number; checked: number; error?: string }): string {
  if (s.phase === 'capturing') return 'QA visual: abrindo no celular e no computador…'
  if (s.phase === 'vision') return 'QA visual: olhando as telas…'
  if (s.phase === 'error') return `QA visual: ${s.error === 'daily_quota' ? 'limite de hoje atingido (só a medição do layout)' : s.error === 'feature_paused' ? 'pausado pelo admin' : 'não consegui ver as telas agora'}`
  if (s.phase === 'done') return s.auto ? `QA visual: ${s.auto} problema(s) → Corrigir erros${s.notes ? ` · ${s.notes} nota(s)` : ''}` : `QA visual: telas ok${s.checked ? ` (${s.checked} vistas)` : ''}${s.notes ? ` · ${s.notes} nota(s)` : ''}`
  return ''
}
