// Minimal service worker: only here so the app is installable.
// It caches nothing and changes no request; everything passes through.
// skipWaiting/clients.claim so a new worker (if this file ever grows
// real caching) takes over immediately instead of waiting for every
// tab to close.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))
self.addEventListener("fetch", () => {})

// Web Push: a guest placed an item on the owner's sofreh. The payload is
// JSON {title, body, url}; it never contains the letter text.
self.addEventListener("push", (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = {} }
  const title = data.title || "سفره‌مو بچین"
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "یه چیدنی تازه روی سفره‌ات نشست.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      dir: "rtl",
      lang: "fa",
      data: { url: data.url || "/" },
    })
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || "/"
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (new URL(client.url).pathname === url && "focus" in client) return client.focus()
      }
      return self.clients.openWindow(url)
    })
  )
})
