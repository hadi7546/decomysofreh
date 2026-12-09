const API = "https://api.ganjoor.net/api/ganjoor"
const HAFEZ_GHAZALS_CAT = 24

export type Ghazal = { id: number; title: string; couplets: [string, string][]; summary: string | null }

async function get(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error("ganjoor " + r.status)
  return r.json()
}

let ids: Promise<number[]> | undefined
export function ghazalIds() {
  ids ??= get(`${API}/cat/${HAFEZ_GHAZALS_CAT}?poems=true`)
    .then((d: { cat: { poems: { id: number }[] } }) => d.cat.poems.map((p) => p.id))
    .catch((e) => {
      ids = undefined
      throw e
    })
  return ids
}

const poems = new Map<number, Promise<Ghazal>>()
export function ghazal(id: number) {
  let p = poems.get(id)
  if (!p) {
    p = get(`${API}/poem/${id}?catInfo=false&catPoems=false&rhymes=false&recitations=false&images=false&songs=false&comments=false&verseDetails=true&navigation=false&relatedpoems=false`).then(
      (d: { id: number; title: string; poemSummary?: string | null; verses: { versePosition: number; text: string }[] }) => {
        const couplets: [string, string][] = []
        for (const v of d.verses) {
          if (v.versePosition === 0) couplets.push([v.text, ""])
          else if (v.versePosition === 1 && couplets.length) couplets[couplets.length - 1][1] = v.text
        }
        // Ganjoor labels some summaries as AI-written; keep the text, drop the label
        const summary = d.poemSummary?.replace(/\u00a0/g, " ").replace(/^هوش مصنوعی:\s*/, "").trim() || null
        return { id: d.id, title: d.title, couplets, summary }
      }
    )
    p.catch(() => poems.delete(id))
    poems.set(id, p)
  }
  return p
}

export async function isGhazal(id: unknown) {
  return Number.isInteger(id) && (await ghazalIds()).includes(id as number)
}
