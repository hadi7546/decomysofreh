import { designPalettes, normalize, type Tile } from "./public-carpet-art"

type Wire = [string, string, number, string, string, string]
export type CarpetMessage = Tile[] | "done" | "forbidden" | "error"

async function load() {
  const response = await fetch("/api/public-page")
  if (response.status === 403) return postMessage("forbidden")
  if (!response.ok) throw new Error()
  const { tiles } = await response.json()
  if (!Array.isArray(tiles)) throw new Error()

  // Bound each structured clone so receiving the result doesn't become
  // another single long task on the UI thread.
  let batch: Tile[] = []
  for (const [id, name, , design, dots, image] of tiles as Wire[]) {
    batch.push({ id, name, searchName: normalize(name),
      design: designPalettes.has(design) ? design : "toranj", dots, image })
    if (batch.length === 1024) {
      postMessage(batch)
      batch = []
    }
  }
  if (batch.length) postMessage(batch)
  postMessage("done")
}

load().catch(() => postMessage("error"))
