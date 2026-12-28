import { createContext, useContext } from "react"
import { fa } from "@/components/sofreh"
import { humanSize, humanSizeEn, type Sofreh } from "@/lib/catalog"

// Guest language: the owner picks it in settings (Sofreh.language).
// Persian is the default and every string below keeps its Persian
// text first; t() only swaps in English for an English sofreh.
export const LangCtx = createContext(false)
export function useLang() {
  const en = useContext(LangCtx)
  return {
    en,
    t: (faText: string, enText: string) => (en ? enText : faText),
    num: (n: number) => (en ? n.toLocaleString("en-US") : fa(n)),
    size: (n: number) => (en ? humanSizeEn(n) : humanSize(n)),
    // Server errors are Persian; an English guest gets a plain
    // English fallback instead of a message they cannot read.
    err: (serverError: string | undefined, faText: string, enText: string) => (en ? enText : (serverError ?? faText)),
  }
}
