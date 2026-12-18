import { useEffect, useState } from "react"

// React Activity reconnects effects when revisiting a panel. Editable lists
// retain their local changes until the admin explicitly refreshes the page.
export function useAdminList<T>(path: string, field: string) {
  const [list, setList] = useState<T[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (list || failed) return
    const ctl = new AbortController()
    async function read() {
      try {
        const res = await fetch(path, { signal: ctl.signal })
        if (!res.ok) throw new Error()
        const rows = (await res.json())[field]
        if (!Array.isArray(rows)) throw new Error()
        if (!ctl.signal.aborted) setList(rows)
      } catch {
        if (!ctl.signal.aborted) setFailed(true)
      }
    }
    void read()
    return () => ctl.abort()
  }, [path, field, list, failed])
  return { list, setList, failed, retry: () => setFailed(false) }
}
