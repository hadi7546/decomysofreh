import { Landing } from "@/components/landing"
import { UNLOCK_AT } from "@/lib/config"

export default function Home() {
  return <Landing unlockAt={UNLOCK_AT} />
}
