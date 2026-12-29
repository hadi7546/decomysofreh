"use client"

import { CheckIcon, CopyIcon, ImageDownIcon, CameraIcon, Share2Icon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard"
import { renderShareImage, renderStoryImage, type ShareCard } from "@/lib/share-image"
import type { SofrehLanguage } from "@/lib/catalog"

export function ShareButton({ name, url, card, className, language = "fa" }: { name: string; url: string; card?: ShareCard; className?: string; language?: SofrehLanguage }) {
  const [open, setOpen] = useState(false)
  const { copyToClipboard, isCopied } = useCopyToClipboard()
  const en = language === "en"
  const title = en ? name + "'s Yalda sofreh" : "سفره‌ی یلدای " + name
  const text = en
    ? "Set " + name + "'s Yalda sofreh! Place something on it and write a message. It opens on Yalda night."
    : "سفره‌ی یلدای " + name + " رو بچین! یه چیزی روش بذار و یه پیام بنویس، شب یلدا باز می‌شه."
  const e = encodeURIComponent
  const links = [
    { label: en ? "Telegram" : "تلگرام", href: "https://t.me/share/url?url=" + e(url) + "&text=" + e(text) },
    { label: en ? "WhatsApp" : "واتس‌اپ", href: "https://wa.me/?text=" + e(text + "\n" + url) },
    { label: en ? "X" : "ایکس", href: "https://x.com/intent/post?text=" + e(text) + "&url=" + e(url) },
  ]

  // The share carries a picture of the sofreh too: the same 1200x630 card
  // link previews use, rendered on this device with canvas so sharing costs
  // the server nothing. Prepared on mount so the click can hand it to
  // navigator.share synchronously (Safari drops the user gesture if we
  // await first); client render failure falls back to the server image,
  // then to link-only.
  const imageUrl = url.replace(/\/$/, "") + "/opengraph-image"
  const fileRef = useRef<File | null>(null)
  const fetchRef = useRef<Promise<File | null> | null>(null)
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null)
  const cardKey = card ? [name, card.design, card.imageSrc ?? "", card.count, card.language ?? "fa", card.items.map((i) => i.kind + ":" + i.x.toFixed(3) + ":" + i.y.toFixed(3)).join(",")].join("|") : ""

  const generation = useRef(0)
  const storyRef = useRef<Promise<File | null> | null>(null)
  function fetchImage() {
    if (!fetchRef.current) {
      const current = generation.current
      fetchRef.current = (async () => {
        const rendered = card ? await renderShareImage(name, card) : null
        if (current !== generation.current) return null
        if (rendered) {
          fileRef.current = rendered
          setDownloadUrl(URL.createObjectURL(rendered))
          return rendered
        }
        const blob = await fetch(imageUrl)
          .then((r) => (r.ok ? r.blob() : null))
          .catch(() => null)
        if (current !== generation.current) return null
        const file = blob ? new File([blob], "sofreh.png", { type: blob.type || "image/png" }) : null
        fileRef.current = file
        return file
      })()
    }
    return fetchRef.current
  }

  useEffect(() => {
    setDownloadUrl(null)
    storyRef.current = null
    fetchRef.current = null
    fileRef.current = null
    if (typeof navigator.share === "function" && typeof navigator.canShare === "function") fetchImage()
    return () => {
      generation.current++
      storyRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl, cardKey])

  useEffect(() => {
    if (downloadUrl) return () => URL.revokeObjectURL(downloadUrl)
  }, [downloadUrl])

  async function shareStory() {
    if (!card) return
    storyRef.current ??= renderStoryImage(name, card)
    const pending = storyRef.current
    const file = await pending
    if (!file || pending !== storyRef.current) return
    if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
      try {
        return await navigator.share({ files: [file], title, text: text + "\n" + url, url })
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return
      }
    }
    const a = document.createElement("a")
    a.href = URL.createObjectURL(file)
    a.download = "sofreh-story.png"
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }

  async function share() {
    if (typeof navigator.share === "function") {
      // Some apps drop `url` when files are attached, so the link rides
      // inside the text as well; it always travels.
      const withImage = (file: File) => ({ files: [file], title, text: text + "\n" + url, url })
      try {
        const current = generation.current
        const file = fileRef.current ?? (await fetchImage())
        if (current !== generation.current) return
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
        {en ? "Share" : "اشتراک"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogPopup className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-xl">{en ? "Share the sofreh" : "اشتراک سفره"}</DialogTitle>
            <DialogDescription>{en ? "Send the sofreh link to your friends." : "لینک سفره رو برای دوستات بفرست."}</DialogDescription>
          </DialogHeader>
          <DialogPanel className="stagger grid gap-2 pb-6">
            {links.map((l) => (
              <Button key={l.label} variant="outline" size="xl" className="w-full justify-start" render={<a href={l.href} target="_blank" rel="noopener noreferrer" />}>
                {l.label}
              </Button>
            ))}
            <Button variant="outline" size="xl" className="w-full justify-start" render={<a href={downloadUrl ?? imageUrl} download="sofreh.png" />}>
              <ImageDownIcon />
              {en ? "Download the sofreh picture" : "دانلود عکس سفره"}
            </Button>
            {card && (
              <Button variant="outline" size="xl" className="w-full justify-start" onClick={shareStory}>
                <CameraIcon />
                {en ? "Instagram story picture" : "عکس استوری اینستاگرام"}
              </Button>
            )}
            <Button variant="secondary" size="xl" className="w-full justify-start" onClick={() => copyToClipboard(url)}>
              {isCopied ? <CheckIcon /> : <CopyIcon />}
              {isCopied ? (en ? "Copied" : "کپی شد") : en ? "Copy link" : "کپی لینک"}
            </Button>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  )
}
