"use client"

import { BellIcon, BellOffIcon, BellRingIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Drawer, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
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


// Asked once ever on this device, whichever sofreh the owner opens first.
const PROMPT_KEY = "sofreh-push-prompt-asked"

async function subscribePush(id: string): Promise<"on" | "denied" | "off"> {
  const permission = await Notification.requestPermission()
  if (permission !== "granted") return permission === "denied" ? "denied" : "off"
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
  return "on"
}

// A subscription can deliver notifications only with permission. Probing
// getSubscription before consent also breaks some desktop WebKit builds.
// Register the worker on opt-in or through the installation flow.
async function currentSubscription() {
  if (Notification.permission !== "granted") return null
  const reg = await navigator.serviceWorker.getRegistration("/sw.js")
  return reg?.pushManager.getSubscription()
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
        const sub = await currentSubscription()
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
      const result = await subscribePush(id)
      setState(result)
      if (result === "on") toastManager.add({ title: "اعلان روشن شد؛ هر چیدنی تازه‌ای بیاد خبرت می‌کنیم.", type: "success" })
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

// One-time ask when the owner enters their sofreh. Any answer (yes, no, or
// dismissing the sheet) is remembered on this device and never asked again;
// the settings button stays for changing their mind later.
export function PushPrompt({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [iosInstall, setIosInstall] = useState(false)

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        if (localStorage.getItem(PROMPT_KEY)) return
      } catch { return }
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (isIOS() && !isStandalone() && !cancelled) { setIosInstall(true); setOpen(true) }
        return
      }
      if (Notification.permission === "denied") { try { localStorage.setItem(PROMPT_KEY, "1") } catch {} return }
      try {
        const sub = await currentSubscription()
        if (sub) { try { localStorage.setItem(PROMPT_KEY, "1") } catch {} return }
      } catch { return }
      if (!cancelled) setOpen(true)
    }, 900)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [])

  function remember() {
    try { localStorage.setItem(PROMPT_KEY, "1") } catch {}
  }

  function dismiss() {
    remember()
    setOpen(false)
  }

  async function yes() {
    remember()
    setBusy(true)
    try {
      const result = await subscribePush(id)
      if (result === "on") toastManager.add({ title: "اعلان روشن شد؛ هر چیدنی تازه‌ای بیاد خبرت می‌کنیم.", type: "success" })
      else if (result === "denied") toastManager.add({ title: "اعلان توی مرورگر بسته شد؛ از تنظیمات سفره می‌تونی بعداً روشنش کنی.", type: "error" })
    } catch {
      toastManager.add({ title: "اعلان روشن نشد؛ از تنظیمات سفره دوباره امتحان کن.", type: "error" })
    }
    setBusy(false)
    setOpen(false)
  }

  return (
    <Drawer open={open} onOpenChange={(next) => { if (!next && !busy) dismiss() }}>
      <DrawerPopup className="mx-auto max-w-md">
        <DrawerHeader>
          <DrawerTitle className="flex items-center gap-2 text-xl"><BellRingIcon className="size-6 text-gold" />اعلان چیدنی تازه روشن کنم؟</DrawerTitle>
          <DrawerDescription className="text-[15px] leading-7">
            {iosInstall
              ? "برای اعلان روی آیفون، اول سفره رو به صفحهٔ اصلی اضافه کن و از اونجا بازش کن؛ بعد از تنظیمات سفره اعلان رو روشن کن."
              : "هر وقت کسی یه چیدنی روی سفره‌ات بذاره، روی همین دستگاه خبرت می‌کنیم. متن نامه‌ها توی اعلان نمیاد."}
          </DrawerDescription>
        </DrawerHeader>
        <DrawerPanel className="flex gap-2 pb-6">
          {iosInstall ? (
            <Button size="xl" className="flex-1" onClick={dismiss}>فهمیدم</Button>
          ) : (
            <>
              <Button variant="outline" size="xl" className="flex-1" disabled={busy} onClick={dismiss}>نه، نمی‌خوام</Button>
              <Button size="xl" className="flex-1" loading={busy} onClick={yes}>آره، روشن کن</Button>
            </>
          )}
        </DrawerPanel>
      </DrawerPopup>
    </Drawer>
  )
}
