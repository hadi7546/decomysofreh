import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { Owner } from "@/components/owner"
import { getSofreh } from "@/lib/db"

export const metadata: Metadata = { title: "سفره‌ی من", robots: { index: false, follow: false } }

export default async function OwnerPage({ params }: { params: Promise<{ id: string }> }) {
  const sofreh = getSofreh((await params).id)
  if (!sofreh) notFound()
  return <Owner id={sofreh.id} name={sofreh.name} />
}
