"use client"

import Link from "next/link"

import { StatusPage } from "@/components/status-page"
import { Button } from "@/components/ui/button"

export default function Error({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <StatusPage title="یه چیزی خراب شد" text="سایت در حال به‌روزرسانیه یا یه خطای موقت پیش اومده. یه کم دیگه دوباره امتحان کن.">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button size="xl" onClick={reset}>
          تلاش دوباره
        </Button>
        <Button size="xl" variant="outline" render={<Link href="/" />}>
          برگرد خونه
        </Button>
      </div>
    </StatusPage>
  )
}
