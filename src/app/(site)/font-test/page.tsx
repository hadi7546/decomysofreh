import type { Metadata } from "next"

import { FontTest } from "@/components/font-test"

// Unlinked test page: try every site font on realistic content without
// changing the font of the whole site.
export const metadata: Metadata = {
  title: "تست فونت | سفره‌مو بچین",
  robots: { index: false, follow: false },
}

export default function FontTestPage() {
  return <FontTest />
}
