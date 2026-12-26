import type { Metadata } from "next"

export const metadata: Metadata = {
  title: { absolute: "گزارش یلدای ۱۴۰۵" },
  robots: { index: false },
}

export default function ReportLayout({ children }: { children: React.ReactNode }) {
  return children
}
