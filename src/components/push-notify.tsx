"use client"

import { BellIcon, BellOffIcon, BellRingIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { toastManager } from "@/components/ui/toast"

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "busy"

const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

function urlBase64ToBytes(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

// Opt-in for Web Push: the owner gets a browser notification when a guest
// places an item. iOS only delivers push to an installed PWA (16.4+), so
// there the button explains the home-screen step instead.
export function PushNotify({ id }: { id: string }) {
  const [state, setState] = useState<State>("loading")

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (!cancelled) setState(isIOS() && !isStandalone() ? "ios-install" : "unsupported")
        return
      }
      if (Notification.permission === "denied") {
        if (!cancelled) setState("denied")
        return
      }
      try {
        const reg = await navigator.serviceWorker.register("/sw.js")
        const sub = await reg.pushManager.getSubscription()
        if (!cancelled) setState(sub ? "on" : "off")
      } catch {
        if (!cancelled) setState("unsupported")
      }
    })()
    return () => { cancelled = true }
  }, [])

  async function enable() {
    setState("busy")
    try {
      const permission = await Notification.requestPermission()
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off")
        return
      }
      const keyRes = await fetch("/api/sofreh/" + id + "/owner/push")
      const keyData = await keyRes.json().catch(() => null)
      if (!keyRes.ok || !keyData?.publicKey) throw new Error("key")
      const reg = await navigator.serviceWorker.register("/sw.js")
      await navigator.serviceWorker.ready
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToBytes(keyData.publicKey),
      })
      const json = sub.toJSON()
      const res = await fetch("/api/sofreh/" + id + "/owner/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      })
      if (!res.ok) throw new Error("save")
      setState("on")
      toastManager.add({ title: "اعلان روشن شد؛ هر چیدنی تازه‌ای بیاد خبرت می‌کنیم.", type: "success" })
    } catch {
      setState("off")
      toastManager.add({ title: "اعلان روشن نشد، دوباره امتحان کن.", type: "error" })
    }
  }

  async function disable() {
    setState("busy")
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js")
      const sub = await reg?.pushManager.getSubscription()
      if (sub) {
        await fetch("/api/sofreh/" + id + "/owner/push", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => null)
        await sub.unsubscribe().catch(() => null)
      }
      setState("off")
      toastManager.add({ title: "اعلان خاموش شد.", type: "success" })
    } catch {
      setState("on")
    }
  }

  if (state === "loading" || state === "unsupported") return null
  if (state === "ios-install") {
    return (
      <p className="rounded-2xl border bg-card p-4 text-sm leading-7 text-muted-foreground">
        برای اعلان روی آیفون، اول سفره رو به صفحهٔ اصلی اضافه کن و از اونجا بازش کن؛ بعد همین‌جا اعلان رو روشن کن.
      </p>
    )
  }
  if (state === "denied") {
    return (
      <p className="flex items-center gap-2 rounded-2xl border bg-card p-4 text-sm leading-7 text-muted-foreground">
        <BellOffIcon className="size-5 shrink-0" />
        اعلان این سایت توی مرورگرت بسته‌ست؛ از تنظیمات مرورگر بازش کن.
      </p>
    )
  }
  if (state === "on") {
    return (
      <Button variant="outline" size="xl" className="w-full" onClick={disable}>
        <BellRingIcon />
        اعلان چیدنی تازه روشنه؛ خاموشش کن
      </Button>
    )
  }
  return (
    <Button variant="outline" size="xl" className="w-full" loading={state === "busy"} onClick={enable}>
      <BellIcon />
      وقتی چیدنی تازه اومد خبرم کن
    </Button>
  )
}
