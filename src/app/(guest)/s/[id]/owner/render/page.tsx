import type { Metadata } from "next"

import { OwnerShell } from "@/components/owner-shell"

export function generateStaticParams() {
  return []
}

type Props = { params: Promise<{ id: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  return {
    title: "سفره‌ی من",
    robots: { index: false, follow: false },
    manifest: "/s/" + id + "/manifest.webmanifest",
  }
}

export default async function OwnerRenderPage({ params }: Props) {
  const { id } = await params
  return <OwnerShell key={id} id={id} />
}
