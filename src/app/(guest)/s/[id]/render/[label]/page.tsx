import { Guest } from "@/components/guest-shell"
import { guestMetadata } from "@/lib/guest-metadata"

// Only the proxy supplies these parameters, from the public Go metadata.
// No cookies, board contents or visitor-specific state enter this shell.
// The label prefix is the guest language the owner picked (n = Persian,
// e = English); the rest is the base64url display name.
type Props = { params: Promise<{ id: string; label: string }> }

export function generateStaticParams() {
  return []
}

export async function generateMetadata({ params }: Props) {
  const { id, label } = await params
  return guestMetadata({ id, name: Buffer.from(label.slice(1), "base64url").toString("utf8"), language: label[0] === "e" ? "en" : "fa" })
}

export default async function CachedGuest({ params }: Props) {
  const { id, label } = await params
  return <Guest id={id} initialLanguage={label[0] === "e" ? "en" : "fa"} />
}
