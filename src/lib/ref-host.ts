// Original external referrer host for this tab session. Captured on
// every page load (most arrivals land on a guest page first, then
// navigate home with an internal referrer), kept in sessionStorage so
// in-site navigation does not lose it. A fresh external referrer
// always wins over a stored one, so arriving again from another site
// in the same tab updates it. Sent on create and with the home status
// check so a visitor from a blocked site sees the capacity-full home.
const KEY = "sofreh-ref-host"

export function captureRefHost(): string | null {
  try {
    if (document.referrer) {
      const h = new URL(document.referrer).hostname
      if (h && h !== location.hostname) {
        sessionStorage.setItem(KEY, h)
        return h
      }
    }
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}
