"use client"

import { createContext, useContext } from "react"

import type { ThemeVars } from "@/lib/catalog"

// Carries a sofreh page's theme variables (src/lib/theme.ts) to components
// that render through portals, mainly drawers, which escape the themed page
// container in the DOM but not in the React tree.
const ThemeVarsContext = createContext<ThemeVars | undefined>(undefined)

export function ThemeVarsProvider({ vars, children }: { vars?: ThemeVars; children: React.ReactNode }) {
  return <ThemeVarsContext.Provider value={vars}>{children}</ThemeVarsContext.Provider>
}

export const useThemeVars = () => useContext(ThemeVarsContext)
