"use client"

import Link from "next/link"
import { useState } from "react"

import { CDN_BASE } from "@/lib/catalog"
import { fa } from "@/lib/format"
import type { AdminGalleryItem } from "@/lib/backend"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { relativeTime, when } from "@/components/admin/common"
import { EmptyState } from "@/components/admin/primitives"

const PAGE_SIZE = 60

export function GalleryPage({ total, items: initial }: { total: number; items: AdminGalleryItem[] }) {
  const [items, setItems] = useState(initial)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)

  async function loadMore() {
    setLoading(true)
    setFailed(false)
    const res = await fetch(`/api/page/admin/gallery?limit=${PAGE_SIZE}&offset=${items.length}`).catch(() => null)
    const data = await res?.json().catch(() => null)
    setLoading(false)
    if (!res?.ok || !data) return setFailed(true)
    setItems(prev => {
      const byId = new Map(prev.map(item => [item.id, item]))
      for (const item of data.items) byId.set(item.id, item)
      return Array.from(byId.values())
    })
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <p className="text-sm text-muted-foreground">
          {fa(total)} عکس آپلودشده
          {items.length < total && <> · {fa(items.length)} تاش نشون داده شده</>}
        </p>
        {items.length === 0 ? (
          <div className="mt-4">
            <EmptyState title="هنوز عکسی آپلود نشده" hint="سفره‌هایی که با عکس دلخواه ساخته بشن اینجا میان." />
          </div>
        ) : (
          <ul className="mt-4 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {items.map((it) => (
              <li key={it.id}>
                <Link
                  href={"/s/" + it.id}
                  target="_blank"
                  prefetch={false}
                  className="group block overflow-hidden rounded-xl border bg-muted/30 transition hover:border-gold/40"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${CDN_BASE}/api/sofreh/${it.id}/image?w=240`}
                    alt={"سفره‌ی " + it.name}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[3/4] w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                  />
                  <span className="block px-3 py-2">
                    <span className="block truncate text-sm font-medium">سفره‌ی {it.name}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground" title={when(it.createdAt)}>
                      {relativeTime(it.createdAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {failed && <p role="alert" className="mt-3 text-center text-sm text-destructive">نشد بیارمش، دوباره امتحان کن.</p>}
        {items.length < total && (
          <div className="mt-4 border-t pt-3">
            <Button variant="outline" size="sm" loading={loading} onClick={loadMore} className="w-full">
              {failed ? "تلاش دوباره" : "نمایش بیشتر"}
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}
