import Link from "next/link"

import { Logo } from "@/components/logo"

// Shared Persian 404 for a sofreh link that does not resolve: the
// guest page, the owner page and the client shell all land here
// instead of Next's default English error page. Plain Links only:
// the client Button throws "Event handlers cannot be passed to
// Client Component props" when a server component renders it with
// render={<Link/>}, which is what turned this page into a Next error.
export function SofrehNotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <Logo className="size-24 opacity-90" />
      <h1 className="text-2xl font-extrabold">این سفره پیدا نشد</h1>
      <p className="leading-7 text-muted-foreground">
        شاید لینک ناقص کپی شده یا این سفره برداشته شده.
        <br />
        لینک رو دوباره چک کن، یا سفره‌ی خودتو بنداز.
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
        <Link href="/" className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-6 text-sm font-medium text-primary-foreground">
          سفره خودتو بنداز
        </Link>
        <Link href="/find" className="inline-flex h-12 items-center justify-center rounded-lg border px-6 text-sm font-medium">
          سفره‌مو پیدا کن
        </Link>
      </div>
    </main>
  )
}
