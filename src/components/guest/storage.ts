import { type ItemKind } from "@/lib/catalog"

export type SavedPayOrder = { kind: ItemKind; id: string; code: string; amount: number; token: string; darametUrl?: string; verified?: boolean; channel?: "donation" | "plus"; productUrl?: string }

function payStoreKey(sofrehId: string) {
  return "paid-order:" + sofrehId
}

export function readSavedPayOrder(sofrehId: string): SavedPayOrder | null {
  try {
    const raw = localStorage.getItem(payStoreKey(sofrehId))
    if (!raw) return null
    const v = JSON.parse(raw) as SavedPayOrder
    if (!v?.id || !v?.code || !v?.token || !v?.kind) return null
    return v
  } catch {
    return null
  }
}

export function writeSavedPayOrder(sofrehId: string, order: SavedPayOrder) {
  try { localStorage.setItem(payStoreKey(sofrehId), JSON.stringify(order)) } catch {}
}

// The guest's own letter text, kept only on this device so the edit
// form can prefill it; the sealed copy on the server cannot be read
// back by the guest (only the owner key opens it).
function letterStoreKey(itemId: string) {
  return "my-letter:" + itemId
}
export function readSavedLetter(itemId: string): { guest: string; message: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(letterStoreKey(itemId)) ?? "null") as { guest?: string; message?: string } | null
    return v && typeof v.message === "string" ? { guest: v.guest ?? "", message: v.message } : null
  } catch {
    return null
  }
}
export function writeSavedLetter(itemId: string, guest: string, message: string) {
  try { localStorage.setItem(letterStoreKey(itemId), JSON.stringify({ guest, message })) } catch {}
}
export function clearSavedLetter(itemId: string) {
  try { localStorage.removeItem(letterStoreKey(itemId)) } catch {}
}

export function clearSavedPayOrder(sofrehId: string) {
  try { localStorage.removeItem(payStoreKey(sofrehId)) } catch {}
}

// Daramet donate page via its webintent URL (amount + code prefilled
// by the server in darametUrl). On Android, wrap it in an intent://
// link so it opens in the external browser instead of an in-app
// webview (Instagram/Telegram), with the plain URL as fallback.
export function darametOpenUrl(url: string) {
  if (typeof navigator === "undefined" || !/Android/i.test(navigator.userAgent)) return url
  try {
    const u = new URL(url)
    return "intent://" + u.host + u.pathname + u.search + "#Intent;scheme=https;S.browser_fallback_url=" + encodeURIComponent(url) + ";end"
  } catch {
    return url
  }
}
