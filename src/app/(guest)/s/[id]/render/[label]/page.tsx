import { Guest } from "@/components/guest-shell"
import { guestMetadata } from "@/lib/guest-metadata"

// Only the proxy supplies these parameters, from the public Go metadata.
// No cookies, board contents or visitor-specific state enter this shell.
type Props = { params: Promise<{ id: string; label: string }> }

export function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: Props) {
  const { id, label } = await params
  return guestMetadata({ id, name: Buffer.from(label.slice(1), "base64url").toString("utf8") })
}

export default async function CachedGuest({ params }: Props) {
  return <Guest id={(await params).id} />
}
