import { useId } from "react"

// Coordinates are relative to the shoulder or hip. The paw stays flat
// through stance, then the wrist or hock folds up for the return stroke.
function pose(hind: boolean, x: number, lift: number) {
  const y = 55 - lift
  const joint = (hind ? -5 : 6) + x * .42 + (hind ? -lift * .36 : lift * .38)
  const ankle = x * .75 + (hind ? 8 : 1) + lift * .34
  const h = y - (hind ? 14 : 10)
  const k = 23 - lift * .52
  const r = hind ? 21 : 15
  return {
    leg: `M${-r} -5 Q${-r} 12 ${joint-11} ${k}
      C${joint-10} ${k+6} ${ankle-7} ${h-5} ${ankle-7} ${h}
      L${x-7} ${y+2} H${x+7} L${ankle+7} ${h+2}
      C${ankle+9} ${h-6} ${joint+9} ${k+3} ${joint+11} ${k-3}
      Q${r+2} 8 ${r} -5 Q0 -29 ${-r} -5Z`,
    paw: `translate(${x} ${y}) rotate(${-lift * 1.5})`,
  }
}

const legs = [
  { hind: true, x: 147, phase: .5 },
  { hind: false, x: 70, phase: .32 },
  { hind: true, x: 157, phase: 0 },
  { hind: false, x: 84, phase: .82 },
]

export function animateLegs(groups: NodeListOf<SVGGElement>, cycle: number, stride: number) {
  groups.forEach((g, i) => {
    const { hind, phase } = legs[i]
    const t = (cycle + phase) % 1
    const swing = Math.max(0, (t - .6) / .4)
    const offset = t < .6 ? (t - .3) * 86 : 25.8 * Math.cos(Math.PI * swing)
    const { leg, paw } = pose(hind, offset * stride, 16 * Math.sin(Math.PI * swing) * stride)
    g.firstElementChild!.setAttribute("d", leg)
    g.lastElementChild!.setAttribute("transform", paw)
  })
}

export function CatArt() {
  const id = useId()
  const paint = (name: string) => `url(#${id}-${name})`
  function leg(i: number) {
    const { hind, x } = legs[i]
    const rest = pose(hind, 0, 0)
    return (
      <g data-leg="" transform={`translate(${x} 87)`} fill={i < 2 ? "#c39a7d" : paint("leg")}>
        <path d={rest.leg} />
        <g transform={rest.paw}>
          <path d="M7 -4 Q11 7 4 8 H-11 Q-19 8 -14 1 Q-11 -5 -5 -4 L-4 -7" fill={i < 2 ? "#dcc2aa" : "#fff9ee"} />
          <path d="M-9 7 Q-10 4 -8 3 M-4 7 V4" stroke="#ad846d" strokeWidth="1.3" />
        </g>
      </g>
    )
  }
  return (
    <svg viewBox="0 0 240 160" aria-hidden="true" width="100%" stroke="#593729" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round">
      <defs>
        <linearGradient id={id + "-leg"} x2="0" y2="1">
          <stop stopColor="#f8e4cb" /><stop offset="1" stopColor="#fffdf5" />
        </linearGradient>
        <radialGradient id={id + "-coat"} cx=".37" cy=".29" r=".75">
          <stop stopColor="#fffefa" /><stop offset=".67" stopColor="#fff6e8" /><stop offset="1" stopColor="#dfb994" />
        </radialGradient>
        <linearGradient id={id + "-tail"} x2=".6" y2="1">
          <stop stopColor="#fff9ef" /><stop offset=".6" stopColor="#eac7a0" /><stop offset="1" stopColor="#bd835a" />
        </linearGradient>
        <linearGradient id={id + "-eye"} x2="0" y2="1">
          <stop stopColor="#235354" /><stop offset="1" stopColor="#91dfc1" />
        </linearGradient>
      </defs>
      <ellipse cx="113" cy="150" rx="85" ry="6" fill="#2b140f" opacity=".19" stroke="none" />
      {leg(0)}{leg(1)}
      <g data-part="tail">
        <path fill={paint("tail")} d="M155 66 Q192 68 189 42 C186 22 166 32 169 16 C172 0 206 4 218 25 Q231 46 220 65 L226 61 Q213 101 163 93Z" />
        <path fill="#b77b53" opacity=".6" stroke="none" d="M190 42 Q202 31 220 41 Q209 26 187 33 M189 54 Q203 44 222 55 Q204 51 185 63 M179 67 Q196 60 210 76 Q193 68 177 77" />
        <path fill="#fff9ef" stroke="none" d="M172 15 C177 4 195 8 205 15 L197 14 L201 19 Q189 16 188 27 Q169 24 172 15" />
      </g>
      <g data-part="body">
        <path fill={paint("coat")} d="M51 79 Q61 48 94 54 C123 59 140 43 165 57 Q191 71 174 97 Q154 118 131 111 L135 116 Q117 111 107 115 L111 111 Q92 122 67 112 Q47 103 51 79Z" />
        <path fill="#edcfac" stroke="none" d="M111 56 Q120 55 124 54 L121 74 Q115 65 111 56 M131 53 L143 52 L137 74Z M151 54 Q166 56 172 67 L152 62 L159 67Z" />
      </g>
      {leg(2)}{leg(3)}
      <path fill={paint("leg")} stroke="none" d="M136 83 Q152 49 177 82 L175 93 Q149 106 137 95 M68 84 Q84 59 100 85 L98 98 L74 100Z" />
      <path fill="#d7a977" opacity=".58" stroke="none" d="M172 75 Q158 72 149 80 Q155 78 175 82 M175 86 L158 86 L174 91 M97 87 L87 87 L97 91" />
      <path fill={paint("coat")} d="M54 76 Q48 93 58 106 L59 102 L65 113 L67 109 L73 117 L74 111 Q87 112 96 87" />
      <path fill="#cf273f" d="M49 81 Q71 91 89 65 L94 76 Q83 97 55 93Z" />
      <g data-part="bell">
        <circle cx="60" cy="96" r="7" fill="#fabc31" /><path d="M55 96 H65 M60 100 V103" strokeWidth="2" />
        <circle fill="white" stroke="none" cx="58" cy="93" r="2" />
      </g>
      <g data-part="head">
        <path fill={paint("coat")} d="M18 45 Q12 30 19 14 Q28 15 39 29 L45 27 L43 30 Q50 27 58 30 Q71 17 82 16 Q86 33 79 48 L87 60 L82 59 L87 68 L81 66 Q74 88 47 88 Q19 90 12 70 L7 72 L12 61 L8 63Z" />
        <path fill="#eea5a0" stroke="none" d="M21 39 L21 21 L33 32Z M64 33 L79 22 L75 43Z" />
        <path fill="#dcad80" stroke="none" d="M32 33 L40 31 L40 42Z M42 30 H51 L46 45Z M54 31 L62 34 L51 42Z M13 60 L24 63 L13 65 M80 56 L67 62 L81 60 M79 65 L66 66 L77 70" />
        <path stroke="none" fill="#fffdf3" d="M37 68 Q45 53 43 40 Q46 55 51 68 M75 41 L75 35 L71 42 L71 37 L65 39 M21 40 L22 34 L26 40 L25 35 L30 37" />
        <g data-part="eyes">
          {[30, 58].map(x => (
            <g key={x} transform={`translate(${x} 55)`}>
              <ellipse rx="8.5" ry="9" fill={paint("eye")} stroke="#342321" />
              <ellipse rx="4.6" ry="8" cx="-2" cy="-1" fill="#211e24" stroke="none" />
              <circle r="3" cx="-3" cy="-5" fill="white" stroke="none" />
              <circle r="1.3" cx="4" cy="3" fill="white" stroke="none" />
            </g>
          ))}
        </g>
        <path stroke="none" fill="#fffdfa" d="M43 69 C22 60 24 84 43 77 C62 84 66 60 43 69" />
        <path fill="#ef8e91" strokeWidth="1.8" d="M39 67 Q43 65 47 67 L43 71Z" />
        <path fill="none" strokeWidth="1.8" d="M43 71 Q42 77 37 74 M43 71 Q44 77 49 74" />
        <path fill="none" strokeWidth="1.15" d="M27 70 L3 67 M28 73 L5 78 M59 70 L89 66 M59 73 L88 78" />
      </g>
    </svg>
  )
}
