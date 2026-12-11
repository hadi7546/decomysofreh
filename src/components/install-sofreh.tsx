"use client"

import { SmartphoneIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Drawer, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))

const isStandalone = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)

// "Add this sofreh to the home screen", owner view only. On Android/Chrome the
// browser offers the native install prompt; on iOS Safari it shows the manual
// steps (there is no install prompt there). Hidden when already installed or
// when the browser offers nothing.
export function InstallSofreh() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const [ios, setIos] = useState(false)
  const [showIos, setShowIos] = useState(false)
  const [installed, setInstalled] = useState(false)

  useEffect(() => {
    if (isStandalone()) {
      setInstalled(true)
      return
    }
    setIos(isIOS())
    // the service worker only makes the app installable; it caches nothing
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => null)
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setPromptEvent(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => setInstalled(true)
    window.addEventListener("beforeinstallprompt", onPrompt)
    window.addEventListener("appinstalled", onInstalled)
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt)
      window.removeEventListener("appinstalled", onInstalled)
    }
  }, [])

  if (installed) return null
  if (promptEvent) {
    return (
      <Button
        variant="outline"
        size="xl"
        className="w-full"
        onClick={async () => {
          await promptEvent.prompt()
          const choice = await promptEvent.userChoice.catch(() => null)
          if (choice?.outcome === "accepted") setInstalled(true)
          setPromptEvent(null)
        }}
      >
        <SmartphoneIcon />
        اضافه به صفحهٔ اصلی
      </Button>
    )
  }
  if (ios) {
    return (
      <>
        <Button variant="outline" size="xl" className="w-full" onClick={() => setShowIos(true)}>
          <SmartphoneIcon />
          اضافه به صفحهٔ اصلی
        </Button>
        <Drawer open={showIos} onOpenChange={setShowIos}>
          <DrawerPopup showBar className="mx-auto max-w-md">
            <DrawerHeader>
              <DrawerTitle className="text-xl">اضافه به صفحهٔ اصلی</DrawerTitle>
              <DrawerDescription>این سفره رو روی صفحهٔ اصلی گوشیت بذار تا هر وقت خواستی با یه ضربه بازش کنی.</DrawerDescription>
            </DrawerHeader>
            <DrawerPanel className="space-y-3 pb-6 text-[15px] leading-8">
              <p>۱. پایین صفحه، دکمهٔ اشتراک‌گذاری رو بزن.</p>
              <p>۲. «Add to Home Screen» رو انتخاب کن.</p>
              <p>۳. «Add» رو بزن.</p>
            </DrawerPanel>
          </DrawerPopup>
        </Drawer>
      </>
    )
  }
  return null
}
