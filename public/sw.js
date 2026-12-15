// Minimal service worker: only here so the app is installable.
// It caches nothing and changes no request; everything passes through.
// skipWaiting/clients.claim so a new worker (if this file ever grows
// real caching) takes over immediately instead of waiting for every
// tab to close.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))
self.addEventListener("fetch", () => {})
