import { notFound } from "next/navigation"

import { getAdminReport } from "../../story/report"
import { FullReport } from "./full-report"

export const dynamic = "force-dynamic"

export default async function YaldaPage() {
  const report = await getAdminReport()
  if (!report) notFound()
  return <FullReport report={report} />
}
