const INK = "#2a1611"
const s = { stroke: INK, strokeWidth: 1.8, strokeLinejoin: "round" as const, strokeLinecap: "round" as const }
export type CatVariant = "cream" | "black" | "garfield"
export const CAT_VARIANTS: { id: CatVariant; label: string }[] = [
  { id: "cream", label: "کرمی" }, { id: "black", label: "مشکی" }, { id: "garfield", label: "گارفیلدی" },
]
const PALETTES: Record<CatVariant, { body: string; light: string; cream: string; stripe: string; far: string }> = {
  cream: { body: "#f0dec6", light: "#f8ecd9", cream: "#fffaf0", stripe: "#d3b795", far: "#e2cdae" },
  black: { body: "#37333f", light: "#484352", cream: "#5d576c", stripe: "#201d27", far: "#2b2833" },
  garfield: { body: "#e8a558", light: "#f2c078", cream: "#fbe8c8", stripe: "#c67938", far: "#d98d45" },
}
const ease = "transform .45s cubic-bezier(.34,1.56,.64,1), opacity .3s ease"

export function CatArt({ awake = false, standing = false, variant = "garfield" }: { awake?: boolean; standing?: boolean; variant?: CatVariant }) {
  const P = PALETTES[variant]
  if (standing) return <StandingCat P={P} />
  return (
    <svg viewBox="0 0 64 64" width="100%" style={{ display: "block", overflow: "visible" }} aria-hidden="true">
      <path d="M15 32 Q31 17 47 25 Q55 28 56 34 Q61 37 59 43 Q62 53 49 56 L19 56 Q8 54 11 46 Q7 41 15 32Z" fill={P.body} {...s} />
      <path d="M15 35 Q10 44 16 51 L33 53 Q40 49 37 44 Q40 42 35 36Z" fill={P.cream} />
      <path d="M51 30 Q51 34 48 36 M55 35 Q54 38 52 39 M40 46 Q41 40 46 40" stroke={P.stripe} strokeWidth="1.6" strokeLinecap="round" fill="none" />
      <path d="M13 34 Q26 39 39 32 L38 38 Q27 45 14 40Z" fill="#b8232f" {...s} />
      <circle cx="24" cy="42" r="3.8" fill="#e7b45a" {...s} strokeWidth="1.4" />
      <circle cx="22.8" cy="40.7" r=".95" fill="#fff3c9" />
      <path d="M24 44 V45.5" {...s} strokeWidth="1.4" />
      {/* Head lifts when awake */}
      <g style={{ transform: awake ? "translateY(-3px)" : "translateY(0)", transition: ease }}>
        <path d="M8 20 Q7 13 10 6 Q11 4 18 11 Q25 8 33 11 Q41 4 42 6 Q45 12 44 20 Q48 23 46 27 Q48 32 42 33 Q41 37 35 36 Q26 41 16 37 Q10 38 9 34 Q3 33 5 28 Q2 24 8 20Z" fill={P.light} {...s} />
        {/* Ears perk up when awake */}
        <g style={{ transform: awake ? "rotate(-7deg)" : "rotate(0deg)", transformOrigin: "14px 15px", transition: ease }}>
          <path d="M11 17 L12 10 L16 14Z" fill="#ef9690" {...s} strokeWidth="1.1" />
        </g>
        <g style={{ transform: awake ? "rotate(7deg)" : "rotate(0deg)", transformOrigin: "39px 15px", transition: ease }}>
          <path d="M36 14 L41 10 L41 18Z" fill="#ef9690" {...s} strokeWidth="1.1" />
        </g>
        <ellipse cx="17" cy="17" rx="2.2" ry="3.7" transform="rotate(43 17 17)" fill="#fff1c9" opacity=".65" />
        <path d="M22 13 L23 16 M26 12 V16.5 M30 13 L29 16" stroke={P.stripe} strokeWidth="1.8" strokeLinecap="round" />
        <path d="M9 28 C9 21 19 23 21 20 Q24 17 27 20 C31 24 40 20 41 28 Q42 35 32 35 Q25 38 18 35 Q9 35 9 28Z" fill={P.cream} />
        {/* Closed sleeping eyes */}
        <g style={{ opacity: awake ? 0 : 1, transition: "opacity .25s ease" }}>
          <path d="M14 24 Q17 28 20 24 M28 24 Q31.5 28 35 24" fill="none" {...s} />
        </g>
        {/* Open amber eyes when awake */}
        <g style={{ opacity: awake ? 1 : 0, transition: "opacity .25s ease .1s" }}>
          <ellipse cx="17" cy="25" rx="2.6" ry="3.2" fill="#fffdf5" {...s} strokeWidth="1.2" />
          <ellipse cx="31.5" cy="25" rx="2.6" ry="3.2" fill="#fffdf5" {...s} strokeWidth="1.2" />
          <circle cx="17" cy="25.3" r="1.9" fill="#b96a1e" />
          <circle cx="31.5" cy="25.3" r="1.9" fill="#b96a1e" />
          <ellipse cx="17" cy="25.3" rx=".75" ry="1.7" fill={INK} />
          <ellipse cx="31.5" cy="25.3" rx=".75" ry="1.7" fill={INK} />
          <circle cx="16.3" cy="24.2" r=".55" fill="#fff" />
          <circle cx="30.8" cy="24.2" r=".55" fill="#fff" />
        </g>
        {/* Yawn when awake, small mouth asleep */}
        <g style={{ opacity: awake ? 0 : 1, transition: "opacity .25s ease" }}>
          <path d="M21 31 Q22.5 33 24 30 Q25.5 33 27 31" fill="none" {...s} strokeWidth="1.3" />
        </g>
        <g style={{ opacity: awake ? 1 : 0, transform: awake ? "scale(1)" : "scale(.4)", transformOrigin: "24px 32px", transition: ease }}>
          <ellipse cx="24" cy="32.5" rx="2.6" ry="3.1" fill="#7c2d2d" {...s} strokeWidth="1.2" />
          <ellipse cx="24" cy="34.2" rx="1.7" ry="1.2" fill="#ef9690" />
        </g>
        <path d="M22 28 Q24 27 26 28 Q26 29 24 30.5 Q22 29 22 28Z" fill="#ef9690" {...s} strokeWidth="1.1" />
        <path d="M13 28 L2 26 M13 30 L3 32 M36 28 L48 26 M36 30 L47 32" fill="none" {...s} strokeWidth=".95" />
      </g>
      {[12, 23].map((x) => (
        <g key={x} transform={`translate(${x} 48)`} style={{ transform: awake ? `translate(${x}px,46.5px)` : undefined, transition: ease }}>
          <path d="M0 5 C0 -2 11 -2 11 5 C11 9 0 9 0 5Z" fill={P.cream} {...s} strokeWidth="1.5" />
          <path d="M3 7 V5 M6 7.5 V5.5" {...s} strokeWidth="1.1" />
        </g>
      ))}
      <path d="M58 40 C52 51 39 46 32 51 Q28 53 29 56 Q27 60 35 60 Q41 63 49 59 Q56 59 59 54 Q64 48 58 40Z" fill={P.light} {...s}
        style={{ transform: awake ? "rotate(-4deg)" : "rotate(0deg)", transformOrigin: "56px 44px", transition: ease }} />
      <path d="M31 56 Q30 52 37 50 Q36 53 40 54 Q37 55 39 59 Q29 59 31 56Z" fill={P.cream} />
      <path d="M44 49 Q43 52 46 54 M50 48 Q50 51 53 52" stroke={P.stripe} strokeWidth="2" strokeLinecap="round" fill="none" />
    </svg>
  )
}


function StandingCat({ P }: { P: typeof PALETTES.garfield }) {
  return (
    <svg viewBox="0 0 64 64" width="100%" style={{ display: "block", overflow: "visible" }} aria-hidden="true">
      {/* tail up, trying to balance */}
      <path d="M50 34 Q62 30 60 16 Q59 10 54 12 Q50 14 52 21 Q53 27 47 29Z" fill={P.light} {...s} />
      <path d="M55 17 Q58 18 58 21 M53 23 Q56 24 57 26" stroke={P.stripe} strokeWidth="1.8" strokeLinecap="round" fill="none" />
      {/* far legs */}
      <path d="M24 42 L23 56 Q23 59 27 59 L30 59 Q31 59 30 56 L29 43Z" fill={P.far} {...s} strokeWidth="1.5" />
      <path d="M43 42 L44 56 Q44 59 48 59 L51 59 Q52 59 51 56 L49 42Z" fill={P.far} {...s} strokeWidth="1.5" />
      {/* body */}
      <path d="M17 28 Q24 20 38 21 Q52 22 54 32 Q55 42 46 45 L25 45 Q15 43 15 35 Q15 31 17 28Z" fill={P.body} {...s} />
      <path d="M20 41 Q30 46 45 42 Q40 46 29 45 Q21 45 20 41Z" fill={P.cream} />
      <path d="M34 24 Q35 29 33 33 M41 24 Q42 29 40 33 M48 27 Q48 31 46 34" stroke={P.stripe} strokeWidth="1.6" strokeLinecap="round" fill="none" />
      {/* near legs, splayed for balance */}
      <path d="M19 42 L15 56 Q14 59 18 59 L22 59 Q24 59 23 56 L25 43Z" fill={P.light} {...s} strokeWidth="1.5" />
      <path d="M38 43 L39 56 Q39 59 43 59 L47 59 Q49 59 47 56 L44 42Z" fill={P.light} {...s} strokeWidth="1.5" />
      <path d="M17 57 H21 M41 57 H45" {...s} strokeWidth="1.1" />
      {/* collar */}
      <path d="M13 27 Q20 32 27 27 L26 32 Q19 37 13 32Z" fill="#b8232f" {...s} />
      <circle cx="19" cy="34" r="3.4" fill="#e7b45a" {...s} strokeWidth="1.3" />
      <circle cx="17.9" cy="32.8" r=".85" fill="#fff3c9" />
      {/* head, wide dizzy eyes */}
      <path d="M5 17 Q4 10 7 4 Q8 2 14 9 Q20 6 27 9 Q34 2 35 4 Q38 10 37 17 Q41 20 39 24 Q41 29 35 30 Q34 34 29 33 Q21 37 13 33 Q7 34 6 30 Q0 29 2 25 Q-1 21 5 17Z" fill={P.light} {...s} />
      <path d="M8 14 L9 7 L13 11Z M29 11 L34 7 L34 15Z" fill="#ef9690" {...s} strokeWidth="1.1" />
      <path d="M6 25 C6 19 15 21 17 18 Q20 15 23 18 C26 21 34 18 34 25 Q35 31 27 31 Q20 34 14 31 Q6 31 6 25Z" fill={P.cream} />
      <ellipse cx="13.5" cy="22" rx="2.7" ry="3.4" fill="#fffdf5" {...s} strokeWidth="1.2" />
      <ellipse cx="26.5" cy="22" rx="2.7" ry="3.4" fill="#fffdf5" {...s} strokeWidth="1.2" />
      <circle cx="14.6" cy="20.8" r="1.8" fill="#b96a1e" />
      <circle cx="25.4" cy="23.4" r="1.8" fill="#b96a1e" />
      <ellipse cx="14.6" cy="20.8" rx=".7" ry="1.6" fill={INK} />
      <ellipse cx="25.4" cy="23.4" rx=".7" ry="1.6" fill={INK} />
      <path d="M18 25 Q20 24 22 25 Q22 26 20 27.5 Q18 26 18 25Z" fill="#ef9690" {...s} strokeWidth="1.1" />
      <ellipse cx="20" cy="29.5" rx="2.2" ry="2.6" fill="#7c2d2d" {...s} strokeWidth="1.1" />
      <path d="M9 25 L-1 23 M9 27 L0 29 M32 25 L42 23 M32 27 L41 29" fill="none" {...s} strokeWidth=".95" />
    </svg>
  )
}
