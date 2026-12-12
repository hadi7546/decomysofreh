// Minimal service worker: only here so the app is installable.
// It caches nothing and changes no request; everything passes through.
self.addEventListener("fetch", () => {})
