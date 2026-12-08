// navd_growth_extract.js — roda DENTRO da página do X (Runtime.evaluate) e devolve JSON com os posts visíveis.
// Só lê o DOM: não clica, não digita, não muda nada. Usado por navd_growth.py (Crescer na internet).
// Testado em DOM simulado por src/test/web-growth-extract.test.ts (jsdom).
// Saída: {"state":"ok|login|challenge|empty","items":[{url,postId,author,text,createdAt,lang,metrics}],"profile":{followers}}
(function () {
  function num(raw) {
    if (raw == null) return null;
    var s = String(raw).trim().toLowerCase().replace(/\s+/g, ' ');
    var m = s.match(/([\d.,]+)\s*(k|mil|m|mi|mi\.|b|bi)?\b/);
    if (!m) return null;
    var n = m[1];
    var unit = m[2] || '';
    if (unit) {
      n = n.replace(',', '.');
    } else {
      n = n.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
    }
    var v = parseFloat(n);
    if (!isFinite(v)) return null;
    if (unit === 'k' || unit === 'mil') v *= 1e3;
    else if (unit === 'm' || unit === 'mi' || unit === 'mi.') v *= 1e6;
    else if (unit === 'b' || unit === 'bi') v *= 1e9;
    return Math.round(v);
  }
  var KEYS = {
    replies: /(repl(y|ies)|respostas?|respuestas?)/,
    reposts: /(reposts?|retweets?|repostagens?|republicaciones?)/,
    likes: /(likes?|curtidas?|me gusta)/,
    bookmarks: /(bookmarks?|itens salvos|salvos|salvamentos?|guardados?)/,
    views: /(views?|visualiza(ç|c)(õ|o)es|reproduccion(es)?|visualizaciones)/,
  };
  function metricsFromLabel(label) {
    var out = {};
    if (!label) return out;
    var parts = String(label).toLowerCase().split(/,\s+|\.\s+/);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      for (var k in KEYS) {
        if (KEYS[k].test(p) && out[k] == null) {
          var v = num(p);
          if (v != null) out[k] = v;
        }
      }
    }
    return out;
  }
  var href = String(location.href || '');
  var bodyText = (document.body && document.body.innerText) || '';
  if (/\/i\/flow\/login|\/login(\?|$)/.test(href) || document.querySelector('[data-testid="loginButton"]') && !document.querySelector('article[data-testid="tweet"]')) {
    return JSON.stringify({ state: 'login', items: [] });
  }
  if (/\/account\/access|\/i\/flow\/consent|captcha/.test(href) || document.querySelector('iframe[src*="arkoselabs"], iframe[src*="captcha"]')) {
    return JSON.stringify({ state: 'challenge', items: [] });
  }
  var items = [];
  var seen = {};
  var arts = document.querySelectorAll('article[data-testid="tweet"], article[role="article"]');
  for (var a = 0; a < arts.length && items.length < 60; a++) {
    var art = arts[a];
    var timeEl = art.querySelector('time');
    var link = timeEl && timeEl.closest ? timeEl.closest('a[href*="/status/"]') : null;
    if (!link) link = art.querySelector('a[href*="/status/"]');
    if (!link) continue;
    var h = link.getAttribute('href') || '';
    var mm = h.match(/^\/?([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})/) || h.match(/x\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})/);
    if (!mm) continue;
    var id = mm[2];
    if (seen[id]) continue;
    seen[id] = 1;
    var textEl = art.querySelector('[data-testid="tweetText"]');
    var text = textEl ? (textEl.innerText || textEl.textContent || '') : '';
    var group = art.querySelector('div[role="group"][aria-label]');
    var metrics = metricsFromLabel(group ? group.getAttribute('aria-label') : '');
    var btns = { replies: 'reply', reposts: 'retweet', likes: 'like', bookmarks: 'bookmark' };
    for (var mk in btns) {
      if (metrics[mk] != null) continue;
      var b = art.querySelector('[data-testid="' + btns[mk] + '"], [data-testid="un' + btns[mk] + '"]');
      if (b) { var v = num(b.getAttribute('aria-label') || b.textContent); if (v != null) metrics[mk] = v; }
    }
    if (metrics.views == null) {
      var va = art.querySelector('a[href*="/analytics"]');
      if (va) { var vv = num(va.getAttribute('aria-label') || va.textContent); if (vv != null) metrics.views = vv; }
    }
    items.push({
      url: 'https://x.com/' + mm[1] + '/status/' + id,
      postId: id,
      author: mm[1],
      text: String(text).replace(/\s+/g, ' ').trim().slice(0, 600),
      createdAt: timeEl ? timeEl.getAttribute('datetime') : null,
      lang: textEl ? textEl.getAttribute('lang') : null,
      metrics: metrics,
    });
  }
  var profile = null;
  var fl = document.querySelector('a[href$="/verified_followers"], a[href$="/followers"]');
  if (fl) profile = { followers: num(fl.getAttribute('aria-label') || fl.textContent) };
  return JSON.stringify({ state: items.length ? 'ok' : (bodyText ? 'empty' : 'empty'), items: items, profile: profile });
})()
