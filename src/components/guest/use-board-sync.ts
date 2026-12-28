import { createContext, useContext, useEffect, useState } from "react"

import { useVisiblePoll } from "@/hooks/use-visible-poll"
import { createBoardRequests, type BoardPage } from "./board-requests"

export const BoardRequestsContext = createContext<ReturnType<typeof createBoardRequests> | null>(null)

export function useBeginBoardMutation() {
  const requests = useContext(BoardRequestsContext)
  if (!requests) throw new Error("Missing guest board request context")
  return requests.beginMutation
}

export function useBoardSync(initialPages: BoardPage[], initialETag: string | null, editing: boolean) {
  const [pages, setPages] = useState(initialPages)
  const sofreh = initialPages[0].sofreh
  const [requests] = useState(() => createBoardRequests(sofreh.id, initialETag))

  useEffect(() => () => requests.dispose(), [requests])

  // Plain viewing uses bootstrap. During placement, include gifts and
  // visibility changes from other clients without touching the draft.
  useVisiblePoll(editing ? sofreh.id : null, 8000, (signal) =>
    requests.refresh(signal, (next) => {
      setPages((current) => {
        const known = new Map(current.map((page) => [page.sofreh.id, page.sofreh]))
        return next.map(({ items, ...page }) => ({
          sofreh: {
            ...(known.get(page.id) ?? sofreh),
            ...page,
            cat: !!page.cat,
            catPosition: page.catPosition,
            catMovable: page.catMovable,
            catX: page.catX,
            catY: page.catY,
            snow: !!page.snow,
            language: sofreh.language,
          },
          items,
        }))
      })
    }),
  )

  return { pages, setPages, requests }
}
