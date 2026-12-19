// Daramet donate page via its webintent URL (amount + code prefilled
// by the server). On Android, wrap it in an intent:// link so it
// opens in the external browser instead of an in-app webview
// (Instagram/Telegram). Some webviews silently ignore the intent
// scheme, which used to leave the payer stuck on the sheet, so if
// the page is still in front after a short wait we fall back to
// opening the plain Daramet URL. Returns true when the click was
// handled here (caller should preventDefault), false to let the
// plain link behave normally.
export function openDaramet(url: string): boolean {
  if (typeof navigator === "undefined" || !/Android/i.test(navigator.userAgent)) return false
  let intentUrl: string
  try {
    const u = new URL(url)
    intentUrl =
      "intent://" + u.host + u.pathname + u.search +
      "#Intent;scheme=https;S.browser_fallback_url=" + encodeURIComponent(url) + ";end"
  } catch {
    return false
  }
  let settled = false
  const cancel = () => {
    settled = true
    window.clearTimeout(timer)
    document.removeEventListener("visibilitychange", onHidden)
    window.removeEventListener("pagehide", cancel)
    window.removeEventListener("blur", cancel)
  }
  const onHidden = () => {
    if (document.hidden) cancel()
  }
  const timer = window.setTimeout(() => {
    if (settled || document.hidden) return
    cancel()
    window.location.href = url
  }, 1800)
  document.addEventListener("visibilitychange", onHidden)
  window.addEventListener("pagehide", cancel)
  window.addEventListener("blur", cancel)
  window.location.href = intentUrl
  return true
}
