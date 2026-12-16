// Cambia VERSION cada vez que publiques cambios para que los móviles descarguen la nueva versión.
const VERSION = "dgt-v10";
const FILES = ["/carnet", "/carnet/en", "/carnet/app.js", "/carnet/q.js", "/carnet/q_en.js", "/carnet/online.js", "/carnet/manifest.webmanifest",
  "/carnet/icons/icon-192.png", "/carnet/icons/icon-512.png", "/carnet/icons/maskable-512.png", "/carnet/icons/apple-touch-icon.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Primero la red (para recibir mejoras), y si no hay conexión, la copia guardada.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, {ignoreSearch: true}).then(r => r || caches.match(new URL(e.request.url).pathname.startsWith("/carnet/en") ? "/carnet/en" : "/carnet")))
  );
});
