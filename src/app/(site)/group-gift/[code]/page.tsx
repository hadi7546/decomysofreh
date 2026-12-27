import type { Metadata } from "next"
import { GroupGift } from "@/components/group-gift"
import { HeaderBrand } from "@/components/header-brand"

export const metadata: Metadata = { title: "هدیه گروهی | سفره‌مو بچین", robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

export default async function GroupGiftPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  return <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-5 pt-5 pb-10">
    <header className="flex h-10 items-center"><HeaderBrand /></header>
    <div className="flex flex-1 flex-col justify-center py-10"><GroupGift code={code} /></div>
  </main>
}
