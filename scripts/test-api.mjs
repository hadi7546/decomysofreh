// Each HTTP suite gets its own Go process and database. Do not inherit
// production storage, analytics, credentials or payment configuration.
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

export async function withTestAPI(run) {
  const dir = await mkdtemp(join(tmpdir(), "sofreh-api-"))
  let child
  try {
    const binary = join(dir, "server")
    execFileSync("go", ["build", "-o", binary, "./cmd/server"], {
      cwd: new URL("../backend/", import.meta.url),
      stdio: "inherit",
    })
    const listener = createServer().listen(0, "127.0.0.1")
    await once(listener, "listening")
    const port = listener.address().port
    await new Promise((resolve) => listener.close(resolve))
    const base = "http://127.0.0.1:" + port
    child = spawn(binary, [], {
      stdio: "inherit",
      env: { HOST: "127.0.0.1", PORT: String(port), DATA_DIR: dir },
    })
    await once(child, "spawn")
    for (let i = 0; i < 100; i++) {
      if (child.exitCode != null || child.signalCode) throw new Error("Test backend exited")
      const res = await fetch(base + "/api/status", { signal: AbortSignal.timeout(1000) }).catch(() => null)
      if (res?.ok) {
        await res.body.cancel()
        return await run(base, dir)
      }
      await sleep(50)
    }
    throw new Error("Test backend failed to start")
  } finally {
    if (child?.pid && child.exitCode == null && !child.signalCode) {
      const exited = once(child, "exit")
      child.kill()
      await exited
    }
    await rm(dir, { recursive: true, force: true })
  }
}
