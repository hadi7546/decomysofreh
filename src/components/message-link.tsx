"use client"

import { ImageDownIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { ItemArt } from "@/components/art/items"
import { Logo } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ITEMS } from "@/lib/catalog"
import { parseMessageLink, renderMessageImage, shareOrDownload, type MessageCard } from "@/lib/owner-export"

// Viewer for a shared letter link. The letter itself lives in the URL
// fragment, which the browser never sends to the server; this page only
// reads it locally and renders it here.
export function MessageLink() {
  const [card, setCard] = useState<MessageCard | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setCard(parseMessageLink(location.hash))
  }, [])

  async function download() {
    if (!card || busy) return
    setBusy(true)
    const file = await renderMessageImage(card)
    setBusy(false)
    if (file) await shareOrDownload(file, "پیام " + card.guest)
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pt-5 pb-12">
      <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
        <Logo className="size-6" />
        سفره‌مو بچین
      </a>
      {card === undefined ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="size-6 text-muted-foreground" />
        </div>
      ) : card === null ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <h1 className="text-2xl font-extrabold">این لینک پیام کامل نیست</h1>
          <p className="mt-2 text-[15px] leading-7 text-muted-foreground">لینک رو کامل کپی کن و دوباره بازش کن.</p>
        </div>
      ) : (
        <section className="mt-8 rounded-3xl border border-gold/35 bg-card p-6 text-center shadow-[0_0_55px_-18px_var(--gold)]">
          <ItemArt kind={card.kind} className="item-shadow mx-auto w-28" />
          <h1 className="mt-3 text-2xl font-extrabold">{card.guest}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {ITEMS[card.kind]}
            {card.sofrehName ? " برای سفره‌ی " + card.sofrehName : ""}
          </p>
          <div className="mx-auto mt-5 h-px w-24 bg-gold/50" />
          <p className="mt-5 text-[17px] leading-9 whitespace-pre-wrap">{card.message}</p>
          {card.fal && (
            <div className="mt-10">
              <p className="text-lg font-extrabold text-gold">فال حافظ</p>
              <p className="mt-1 text-sm text-muted-foreground">{card.fal.title}، از گنجور</p>
              <div className="mt-6 space-y-5">
                {card.fal.couplets.map(([a, b], i) => (
                  <p key={i} className="text-[16px] leading-8">
                    {a}
                    <br />
                    {b}
                  </p>
                ))}
              </div>
              {card.fal.summary && <p className="mt-8 text-[15px] leading-8 text-muted-foreground">{card.fal.summary}</p>}
            </div>
          )}
          <Button size="xl" className="mt-7 w-full" loading={busy} onClick={download}>
            <ImageDownIcon />
            دانلود عکس پیام
          </Button>
        </section>
      )}
    </main>
  )
}
