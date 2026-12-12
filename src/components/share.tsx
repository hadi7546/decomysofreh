"use client"

import { CheckIcon, CopyIcon, ImageDownIcon, Share2Icon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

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

  // The share carries a picture of the sofreh too: the same 1200x630 image
  // link previews use. Prefetched on mount so the click can hand it to
  // navigator.share synchronously (Safari drops the user gesture if we
  // await a fetch first); any failure just falls back to link-only.
  const imageUrl = url.replace(/\/$/, "") + "/opengraph-image"
  const fileRef = useRef<File | null>(null)
  const fetchRef = useRef<Promise<File | null> | null>(null)

  function fetchImage() {
    if (!fetchRef.current) {
      fetchRef.current = fetch(imageUrl)
        .then((r) => (r.ok ? r.blob() : null))
        .then((blob) => {
          const file = blob ? new File([blob], "sofreh.png", { type: blob.type || "image/png" }) : null
          fileRef.current = file
          return file
        })
        .catch(() => null)
    }
    return fetchRef.current
  }

  useEffect(() => {
    if (typeof navigator.share === "function" && typeof navigator.canShare === "function") fetchImage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl])

  async function share() {
    if (typeof navigator.share === "function") {
      // Some apps drop `url` when files are attached, so the link rides
      // inside the text as well; it always travels.
      const withImage = (file: File) => ({ files: [file], title, text: text + "\n" + url, url })
      try {
        const file = fileRef.current ?? (await fetchImage())
        if (file && navigator.canShare?.(withImage(file))) return await navigator.share(withImage(file))
        return await navigator.share({ title, text, url })
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
        // e.g. gesture expired while fetching: one link-only retry, then dialog
        try {
          return await navigator.share({ title, text, url })
        } catch (err2) {
          if (err2 instanceof DOMException && err2.name === "AbortError") return
        }
      }
    }
    setOpen(true)
  }

  return (
    <>
      <Button size="xl" className={className} onClick={share} onPointerEnter={fetchImage} onTouchStart={fetchImage}>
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
            <Button variant="outline" size="xl" className="w-full justify-start" render={<a href={imageUrl} download="sofreh.png" />}>
              <ImageDownIcon />
              دانلود عکس سفره
            </Button>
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
