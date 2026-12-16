// Teórico DGT service worker (v2). Network first so phones always get the latest version,
// with the saved copy as the offline fallback. Bump VERSION to drop old caches (v1 used dgt-v1..v10).
const VERSION = "dgt-v13";
const FILES = ["/carnet", "/carnet/en", "/carnet/manifest.webmanifest",
  "/carnet/icons/icon-192.png", "/carnet/icons/icon-512.png", "/carnet/icons/maskable-512.png", "/carnet/icons/apple-touch-icon.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r ||
      (e.request.mode === "navigate" ? caches.match(new URL(e.request.url).pathname.startsWith("/carnet/en") ? "/carnet/en" : "/carnet") : undefined)))
  );
});
