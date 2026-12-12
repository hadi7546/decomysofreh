import { readFileSync } from "node:fs"
import os from "node:os"

// Admin-only host/container metrics. Inside the container /proc/loadavg,
// /proc/stat and /proc/meminfo still describe the host; the cgroup files
// describe this container (CPU cap 1.75 cores in production).

export type ServerMetrics = {
  load: [number, number, number]
  cores: number
  cpuCap: number | null
  hostCpuPct: number
  containerCpuPct: number | null
  memTotal: number
  memUsed: number
  memAvailable: number
  rss: number
  heapUsed: number
  heapTotal: number
}

type Sample = { t: number; hostIdle: number; hostTotal: number; cgUsec: number | null }

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return null
  }
}

function sample(): Sample {
  const stat = read("/proc/stat")?.split("\n")[0] ?? ""
  const fields = stat.split(/\s+/).slice(1).map(Number)
  const hostTotal = fields.reduce((a, b) => a + (b || 0), 0)
  const hostIdle = (fields[3] || 0) + (fields[4] || 0)
  const cg = read("/sys/fs/cgroup/cpu.stat")
  const m = cg?.match(/^usage_usec (\d+)$/m)
  return { t: Date.now(), hostIdle, hostTotal, cgUsec: m ? Number(m[1]) : null }
}

let last: Sample | null = null

export async function serverMetrics(): Promise<ServerMetrics> {
  const now = sample()
  let prev = last
  if (!prev || now.t - prev.t < 100) {
    await new Promise((r) => setTimeout(r, 250))
    prev = now
  }
  const cur = sample()
  last = cur
  const dtMs = Math.max(1, cur.t - prev.t)

  const dTotal = cur.hostTotal - prev.hostTotal
  const dIdle = cur.hostIdle - prev.hostIdle
  const hostCpuPct = dTotal > 0 ? Math.min(100, Math.max(0, (1 - dIdle / dTotal) * 100)) : 0
  // Docker-style: 100% = one full core, so the 1.75 cap reads as 175%.
  const containerCpuPct =
    cur.cgUsec != null && prev.cgUsec != null
      ? Math.max(0, ((cur.cgUsec - prev.cgUsec) / (dtMs * 1000)) * 100)
      : null

  const loadParts = (read("/proc/loadavg") ?? "").split(/\s+/).map(Number)
  const load: [number, number, number] = [loadParts[0] || 0, loadParts[1] || 0, loadParts[2] || 0]

  const cpuMax = read("/sys/fs/cgroup/cpu.max")?.trim().split(/\s+/)
  const cpuCap =
    cpuMax && cpuMax[0] !== "max" && Number(cpuMax[1]) > 0 ? Number(cpuMax[0]) / Number(cpuMax[1]) : null

  const meminfo = read("/proc/meminfo") ?? ""
  const kb = (key: string) => Number(meminfo.match(new RegExp("^" + key + ":\\s+(\\d+) kB", "m"))?.[1] ?? 0) * 1024
  const memTotal = kb("MemTotal") || os.totalmem()
  const memAvailable = kb("MemAvailable") || os.freemem()

  const mem = process.memoryUsage()
  return {
    load,
    cores: os.cpus().length,
    cpuCap,
    hostCpuPct,
    containerCpuPct,
    memTotal,
    memUsed: Math.max(0, memTotal - memAvailable),
    memAvailable,
    rss: mem.rss,
    heapUsed: mem.heapUsed,
    heapTotal: mem.heapTotal,
  }
}
