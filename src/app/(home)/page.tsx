import { Landing } from "@/components/landing"
import { UNLOCK_AT } from "@/lib/config"

// Static shell, regenerated at most every 30s. The capacity state is NOT
// baked in: Landing asks /api/status in the browser, so it flips as soon
// as the cap is reached or raised. unlockAt is baked at build time (the
// countdown itself ticks client-side).
export const revalidate = 30

export default function Home() {
  return <Landing unlockAt={UNLOCK_AT} />
}
