import type { Metadata } from "next"

import { PublicPage } from "@/components/public-page"

export const metadata: Metadata = {
  title: "سفره‌های یلدا | سفره‌مو بچین",
  description: "پُرچیدنی‌ترین و تازه‌ترین سفره‌های عمومی شب یلدا.",
  alternates: { canonical: "/public" },
}

export default function Page() {
  return <PublicPage />
}
