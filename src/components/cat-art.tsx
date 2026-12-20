import { motion } from "motion/react"
import type { CatRig } from "./walking-cat"

export const SLEEPING_EYES = "M14 24 Q17 28 20 24 M28 24 Q31.5 28 35 24"
export const HAPPY_EYES = "M14 25 Q17 20 20 25 M28 25 Q31.5 20 35 25"

const INK = "#2a1611"
const s = { stroke: INK, strokeWidth: 1.8, strokeLinejoin: "round" as const, strokeLinecap: "round" as const }
export type CatVariant = "cream" | "black" | "garfield"
export const CAT_VARIANTS: { id: CatVariant; label: string }[] = [
  { id: "cream", label: "کرمی" }, { id: "black", label: "مشکی" }, { id: "garfield", label: "گارفیلدی" },
]
const PALETTES: Record<CatVariant, { body: string; light: string; cream: string; stripe: string }> = {
  cream: { body: "#f0dec6", light: "#f8ecd9", cream: "#fffaf0", stripe: "#d3b795" },
  black: { body: "#37333f", light: "#484352", cream: "#5d576c", stripe: "#201d27" },
  garfield: { body: "#e8a558", light: "#f2c078", cream: "#fbe8c8", stripe: "#c67938" },
}

type Palette = typeof PALETTES.cream

function Paw({ P, x, pose }: { P: Palette; x: number; pose?: CatRig["leftPaw"] }) {
  return (
    <g transform={`translate(${x} 59)`}>
      <motion.g style={pose}>
        <path d="M-5 -3 C-5 -10 5 -10 5 -3 C5 1 -5 1 -5 -3Z" fill={P.cream} {...s} strokeWidth="1.5" />
        <path d="M-2 -.6 V-2.6 M1 -.5 V-2.3" {...s} strokeWidth="1.1" />
      </motion.g>
    </g>
  )
}

function Head({ P, rig }: { P: Palette; rig?: CatRig }) {
  return (
    <motion.g style={rig?.head ?? { transform: "translateY(8px) rotate(-7deg)", originX: "25px", originY: "24px", transformBox: "view-box" }}>
      <path d="M11 33 Q25 38 39 32 L38 39 Q25 45 12 40Z" fill="#b8232f" {...s} />
      <motion.g style={rig?.bell}>
        <circle cx="24" cy="43" r="3.8" fill="#e7b45a" {...s} strokeWidth="1.4" />
        <circle cx="22.8" cy="41.7" r=".95" fill="#fff3c9" />
        <path d="M24 45 V46.5" {...s} strokeWidth="1.4" />
      </motion.g>
      <motion.g style={rig?.leftEar}>
        <path d="M8 22 Q6 13 10 6 Q11 4 21 14 L18 22Z" fill={P.light} {...s} />
        <path d="M10 18 L12 10 L17 15Z" fill="#ef9690" {...s} strokeWidth="1.1" />
      </motion.g>
      <motion.g style={rig?.rightEar}>
        <path d="M31 14 Q41 4 42 6 Q46 13 44 22 L34 22Z" fill={P.light} {...s} />
        <path d="M35 15 L40 10 L42 18Z" fill="#ef9690" {...s} strokeWidth="1.1" />
      </motion.g>
      <path d="M8 20 Q10 10 25 10 Q40 10 44 20 Q48 23 46 27 Q48 32 42 33 Q41 37 35 36 Q26 41 16 37 Q10 38 9 34 Q3 33 5 28 Q2 24 8 20Z" fill={P.light} {...s} />
      <ellipse cx="17" cy="17" rx="2.2" ry="3.7" transform="rotate(43 17 17)" fill="#fff1c9" opacity=".65" />
      <path d="M22 13 L23 16 M26 12 V16.5 M30 13 L29 16" stroke={P.stripe} strokeWidth="1.8" strokeLinecap="round" />
      <path d="M9 28 C9 21 19 23 21 20 Q24 17 27 20 C31 24 40 20 41 28 Q42 35 32 35 Q25 38 18 35 Q9 35 9 28Z" fill={P.cream} />
      <motion.path d={rig?.eyes ?? SLEEPING_EYES} fill="none" {...s} />
      <path d="M21 31 Q22.5 33 24 30 Q25.5 33 27 31" fill="none" {...s} strokeWidth="1.3" />
      <path d="M22 28 Q24 27 26 28 Q26 29 24 30.5 Q22 29 22 28Z" fill="#ef9690" {...s} strokeWidth="1.1" />
      <path d="M13 28 L2 26 M13 30 L3 32 M36 28 L48 26 M36 30 L47 32" fill="none" {...s} strokeWidth=".95" />
    </motion.g>
  )
}

export function CatArt({ variant = "garfield", rig }: { variant?: CatVariant; rig?: CatRig }) {
  const P = PALETTES[variant]
  return (
    <svg viewBox="0 0 64 64" width="100%" style={{ display: "block", overflow: "visible" }} aria-hidden="true">
      {rig && <motion.ellipse cx="34" cy="59" rx="26" ry="3.6" fill="#301406" style={rig.shadow} pointerEvents="none" />}
      <motion.g style={rig?.body}>
        <path d="M11 43 Q13 28 34 28 Q52 27 56 40 Q62 46 56 53 Q52 59 41 59 L24 59 Q8 58 11 43Z" fill={P.body} {...s} />
        <path d="M13 46 Q23 42 34 52 Q38 56 47 57 Q20 60 14 53Z" fill={P.cream} />
        <path d="M38 32 Q40 36 37 40 M45 33 Q46 37 44 41 M52 37 Q53 41 51 44 M41 54 Q43 48 48 50" stroke={P.stripe} strokeWidth="1.8" strokeLinecap="round" fill="none" />
      </motion.g>
      <Paw x={15} P={P} pose={rig?.leftPaw} />
      <Paw x={26} P={P} pose={rig?.rightPaw} />
      <Head P={P} rig={rig} />
      <motion.g style={rig?.tail}>
        <path d="M58 40 C52 51 39 46 32 51 Q28 53 29 56 Q27 60 35 60 Q41 63 49 59 Q56 59 59 54 Q64 48 58 40Z" fill={P.light} {...s} />
        <path d="M31 56 Q30 52 37 50 Q36 53 40 54 Q37 55 39 59 Q29 59 31 56Z" fill={P.cream} />
        <path d="M44 49 Q43 52 46 54 M50 48 Q50 51 53 52" stroke={P.stripe} strokeWidth="2" strokeLinecap="round" fill="none" />
      </motion.g>
    </svg>
  )
}
