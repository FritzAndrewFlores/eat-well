// Eat Well — Lightweight Network-First PWA Service Worker
// Ensures installed PWAs update cleanly in a single refresh without serving stale HTML or chunks.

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
  // Always let navigation, API, and non-GET requests go straight to the network
  if (
    request.method !== "GET" ||
    request.mode === "navigate" ||
    request.url.includes("/api/")
  ) {
    return;
  }
});
