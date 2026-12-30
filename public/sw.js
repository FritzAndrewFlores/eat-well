// Eat Well — Network-First PWA Service Worker (WebAPK + Share Target compatible)
// Keeps installed PWAs always fresh on 1 refresh while satisfying Chrome WebAPK installability.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Only intercept same-origin GET navigations (network-first, never stale)
  if (
    request.method === "GET" &&
    url.origin === self.location.origin &&
    request.mode === "navigate"
  ) {
    event.respondWith(fetch(request));
  }
});
