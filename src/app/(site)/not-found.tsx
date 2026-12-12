import Link from "next/link"

import { Button } from "@/components/ui/button"

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-bold">این سفره پیدا نشد</h1>
      <p className="text-muted-foreground">شاید لینک ناقص کپی شده یا سفره برداشته شده.</p>
      <Button size="xl" render={<Link href="/" />}>
        سفره خودتو بنداز
      </Button>
    </main>
  )
}

// Rendered per request so the CSP nonce in proxy.ts matches its scripts;
// a prerendered 404 would carry no nonce and hydration would be blocked.
export const dynamic = "force-dynamic"
