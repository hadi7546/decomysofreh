"use client"

import { useEffect, useState } from "react"

import { Owner } from "@/components/owner"
import { SofrehNotFound } from "@/components/sofreh-not-found"
import { Spinner } from "@/components/ui/spinner"
import type { OwnerPage } from "@/lib/backend"

export function OwnerShell({ id }: { id: string }) {
  const [data, setData] = useState<OwnerPage | null>()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      try {
        const res = await fetch("/api/page/owner/" + encodeURIComponent(id), { cache: "no-store", signal })
        const page: OwnerPage | null = res.ok ? await res.json() : null
        if (!signal.aborted) setData(page?.id === id && typeof page.name === "string" ? page : null)
      } catch {
        if (!signal.aborted) setData(null)
      }
    }
    void load()
    return () => controller.abort()
  }, [id])

  if (data === null) return <SofrehNotFound />
  if (!data) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <Spinner className="size-6 text-muted-foreground" />
      </main>
    )
  }
  return <Owner id={id} name={data.name} themeVars={data.themeVars ?? undefined} deletedAt={data.deletedAt} restoreUntil={data.restoreUntil} />
}
