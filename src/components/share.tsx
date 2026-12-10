"use client"

import { CheckIcon, CopyIcon, Share2Icon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard"

export function ShareButton({ name, url, className }: { name: string; url: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const { copyToClipboard, isCopied } = useCopyToClipboard()
  const title = "سفره‌ی یلدای " + name
  const text = "سفره‌ی یلدای " + name + " رو بچین! یه چیزی روش بذار و یه پیام بنویس، شب یلدا باز می‌شه."
  const e = encodeURIComponent
  const links = [
    { label: "تلگرام", href: "https://t.me/share/url?url=" + e(url) + "&text=" + e(text) },
    { label: "واتس‌اپ", href: "https://wa.me/?text=" + e(text + "\n" + url) },
    { label: "ایکس", href: "https://x.com/intent/post?text=" + e(text) + "&url=" + e(url) },
  ]

  async function share() {
    if (typeof navigator.share === "function") {
      try {
        return await navigator.share({ title, text, url })
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
      }
    }
    setOpen(true)
  }

  return (
    <>
      <Button size="xl" className={className} onClick={share}>
        <Share2Icon />
        اشتراک
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-xl">اشتراک سفره</DialogTitle>
            <DialogDescription>لینک سفره رو برای دوستات بفرست.</DialogDescription>
          </DialogHeader>
          <DialogPanel className="stagger grid gap-2 pb-6">
            {links.map((l) => (
              <Button key={l.label} variant="outline" size="xl" className="w-full justify-start" render={<a href={l.href} target="_blank" rel="noopener noreferrer" />}>
                {l.label}
              </Button>
            ))}
            <Button variant="secondary" size="xl" className="w-full justify-start" onClick={() => copyToClipboard(url)}>
              {isCopied ? <CheckIcon /> : <CopyIcon />}
              {isCopied ? "کپی شد" : "کپی لینک"}
            </Button>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  )
}
