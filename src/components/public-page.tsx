"use client"

import { useEffect, useState } from "react"

import { Logo } from "@/components/logo"
import { PublicCarpet } from "@/components/public-carpet"
import { sampleTiles, type Tile as CarpetTile } from "@/components/public-carpet-art"
import type { CarpetMessage } from "./public-carpet.worker"

type Result = { tiles: CarpetTile[]; demo?: boolean } | "error" | "loading" | "forbidden"

export function PublicPage() {
  const [result, setResult] = useState<Result>("loading")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const tiles: CarpetTile[] = []
    let worker: Worker | undefined
    const timeout = window.setTimeout(fail, 30000)
    function stop() {
      clearTimeout(timeout)
      worker?.terminate()
    }
    function fail() {
      stop()
      const local = process.env.NODE_ENV === "development" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
      setResult(local ? { tiles: sampleTiles(1010), demo: true } : "error")
    }
    try {
      worker = new Worker(new URL("./public-carpet.worker.ts", import.meta.url))
      worker.onerror = worker.onmessageerror = fail
      worker.onmessage = ({ data }: MessageEvent<CarpetMessage>) => {
        if (Array.isArray(data)) tiles.push(...data)
        else if (data === "error") fail()
        else {
          stop()
          setResult(data === "forbidden" ? data : { tiles })
        }
      }
    } catch {
      fail()
    }
    return stop
  }, [attempt])

  return (
    <main dir="rtl" className="flex h-dvh min-h-80 flex-col bg-[radial-gradient(ellipse_at_center,#43212a,#1d1115_78%)]">
      <header className="flex h-16 shrink-0 items-center justify-between px-5">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" /> سفره‌مو بچین
        </a>
        <a href="/" className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-background">سفره بنداز</a>
      </header>

      {typeof result === "object" && result.tiles.length ? (
        <PublicCarpet tiles={result.tiles} demo={result.demo} />
      ) : (
        <div role="status" className="m-auto px-6 pb-16 text-center leading-8 text-foreground">
          {result === "loading" ? (
            <div className="motion-safe:animate-pulse">
              <Logo className="mx-auto mb-3 size-10 text-gold" />
              در حال چیدن سفره‌ها…
            </div>
          ) : result === "forbidden" ? (
            <>این صفحه فقط برای چند نفر بازه.</>
          ) : result === "error" ? (
            <>دریافت سفره‌ها ممکن نشد.
              <button className="mx-auto block p-2 font-bold text-gold" onClick={() => {
                setResult("loading")
                setAttempt(value => value + 1)
              }}>دوباره تلاش کن</button>
            </>
          ) : <>هنوز سفره‌ای اینجا نیست.<br />از تنظیمات سفره‌ت، «سفره عمومی» رو روشن کن.</>}
        </div>
      )}
    </main>
  )
}
