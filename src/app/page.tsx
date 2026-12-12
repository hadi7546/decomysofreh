import { Landing } from "@/components/landing"
import { UNLOCK_AT } from "@/lib/config"
import { sofrehCapReachedCached } from "@/lib/db"

export const dynamic = "force-dynamic"

export default function Home() {
  return <Landing unlockAt={UNLOCK_AT} full={sofrehCapReachedCached()} />
}
