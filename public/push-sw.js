/* WEB_PUSH · avisos do vertal.dev com o site fechado (docs/PUSH-VERTAL-DEV.md).
 * Carregado pelo service worker do site (vite.config.ts → workbox.importScripts). Só mostra o que o servidor do
 * Vertal mandou, cifrado para este aparelho; o toque abre um caminho DENTRO do vertal.dev. */
(function () {
  'use strict';
  function safePath(u) {
    return typeof u === 'string' && /^\/(?!\/)[^\s\\]*$/.test(u) && u.length <= 300 ? u : '/dashboard';
  }

  self.addEventListener('push', function (event) {
    var data = {};
    try {
      data = event.data ? event.data.json() : {};
    } catch (e) {
      data = { title: 'Vertal Dev', body: event.data ? event.data.text() : '' };
    }
    var title = String(data.title || 'Vertal Dev').slice(0, 120);
    var options = {
      body: String(data.body || '').slice(0, 240),
      icon: '/pwa-192x192.png',
      badge: '/pwa-any-192x192.png',
      tag: String(data.tag || 'vertal'),
      renotify: true,
      data: { url: safePath(data.url) },
    };
    event.waitUntil(self.registration.showNotification(title, options));
  });

  self.addEventListener('notificationclick', function (event) {
    event.notification.close();
    var path = safePath(event.notification.data && event.notification.data.url);
    var target = new URL(path, self.location.origin).href;
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
        for (var i = 0; i < list.length; i++) {
          var c = list[i];
          if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
            return c.focus().then(function (w) {
              return w && 'navigate' in w ? w.navigate(target) : w;
            });
          }
        }
        return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
      }),
    );
  });

  // O navegador trocou a assinatura (raro): a página assina de novo na próxima visita (src/lib/webPush/client.ts).
  self.addEventListener('pushsubscriptionchange', function () {});
})();
