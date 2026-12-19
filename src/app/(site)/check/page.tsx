import type { Metadata } from "next"

import { DiagCheck } from "@/components/diag-check"

export const metadata: Metadata = {
  title: "بررسی اتصال",
  robots: { index: false, follow: false, nocache: true },
}

export default function Page() {
  return <DiagCheck />
}
