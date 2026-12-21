import type { Metadata } from "next"

import { MessageLink } from "@/components/message-link"

export const metadata: Metadata = {
  title: "پیام سفره‌ی یلدا | سفره‌مو بچین",
  robots: { index: false, follow: false },
}

export default function MessagePage() {
  return <MessageLink />
}
