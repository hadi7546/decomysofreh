import { readFile } from "node:fs/promises"
import path from "node:path"
import { cookies } from "next/headers"
import { cache } from "react"

type Snapshot = {
  midnight: { tables: number; items: number; views: number; visitors: number }
  dey3: { tables: number; items: number; pomegranates: number; candles: number; books: number }
  hours: [number, number, number | null][]
}

// Only the admin session may be forwarded. In particular, never authorize
// this page through an older backend's owner-cookie exception.
export const getAdminReport = cache(async () => {
  const jar = await cookies()
  const admin = jar.get("__Host-sofreh_admin")
  if (!admin?.value) return null
  const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:3748"
  const res = await fetch(new URL("/api/report-1405", backend), {
    cache: "no-store",
    redirect: "error",
    headers: { cookie: admin.name + "=" + encodeURIComponent(admin.value) },
    signal: AbortSignal.timeout(15000),
  })
  if (res.status === 403 || res.status === 401 || res.status === 404) return null
  if (!res.ok) throw new Error("Report unavailable")
  return res.json()
})

export async function getPrivateReport(): Promise<Snapshot | null> {
  if (!(await getAdminReport())) return null
  const file = path.join(process.env.DATA_DIR || "./data", "story-growth-1405.json")
  return JSON.parse(await readFile(file, "utf8")) as Snapshot
}
