import type { ReactElement, ReactNode } from "react"

// Standalone SVG markup from a JSX tree, for server-side rasterizing (the OG
// share image). Next blocks react-dom/server in app routes, so the element
// tree is serialized by hand; the art components are pure and hook-free.
const KEEP_CAMEL = new Set(["viewBox", "preserveAspectRatio", "patternUnits", "baseFrequency", "numOctaves", "stdDeviation"])
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")

export function serializeSvg(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return ""
  if (typeof node === "string" || typeof node === "number") return esc(String(node))
  if (Array.isArray(node)) return node.map(serializeSvg).join("")
  const el = node as ReactElement<Record<string, unknown>>
  if (typeof el.type === "function") return serializeSvg((el.type as (p: Record<string, unknown>) => ReactNode)(el.props))
  if (typeof el.type !== "string") return serializeSvg(el.props.children as ReactNode) // fragment
  const attrs = Object.entries(el.props)
    .filter(([k, v]) => k !== "children" && v != null && v !== false)
    .map(([k, v]) => {
      const name = k === "className" ? "class" : KEEP_CAMEL.has(k) ? k : k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())
      return ` ${name}="${esc(v === true ? "true" : String(v))}"`
    })
    .join("")
  const children = serializeSvg(el.props.children as ReactNode)
  return children ? `<${el.type}${attrs}>${children}</${el.type}>` : `<${el.type}${attrs}/>`
}
