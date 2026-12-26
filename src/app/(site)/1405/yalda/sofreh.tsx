export function Sofreh() {
  return (
    <svg className="w-full drop-shadow-2xl" viewBox="0 0 520 390" role="img" aria-label="سفره‌ی یلدا با انار، هندوانه، دیوان حافظ و نامه‌ی مهرشده">
    <defs>
    <pattern id="trim" width="36" height="28" patternUnits="userSpaceOnUse"><rect width="36" height="28" fill="#334B3C"/><path d="M0 14 18 0l18 14-18 14Z" fill="#c5a675"/><path d="m8 14 10-9 10 9-10 9Z" fill="#742d35"/><circle cx="18" cy="14" r="3" fill="#fff1ce"/></pattern>
    <pattern id="field" width="48" height="48" patternUnits="userSpaceOnUse"><path d="M24 0 48 24 24 48 0 24Z" stroke="#a64b49" fill="none"/><path d="m24 14 4 7 6 3-6 3-4 7-4-7-6-3 6-3Z" fill="#a9524b"/></pattern>
    <pattern id="fringe" width="10" height="9" patternUnits="userSpaceOnUse"><path d="M0 1h10M0 5h10" stroke="#bc9761" strokeWidth="2"/></pattern>
    <g id="melon"><path d="M-69 0a69 69 0 0 0 138 0" fill="#334b3c"/><path d="M-61 0a61 61 0 0 0 122 0" fill="#eddbab"/><path d="M-55 0a55 55 0 0 0 110 0" fill="#eb6351"/><path d="M-40 10l4-1m8 18 4-4M-9 37l1-5m23 4-2-5m20-8-4-3m14-11-5-1" stroke="#49252a" strokeWidth="4" strokeLinecap="round"/></g>
    <g id="pom"><circle r="34" fill="#9a252f"/><circle cy="-3" r="31" fill="#cd403e"/><path d="M-10-28l-5-13 12 6 6-12 5 13 11-3-9 12" fill="#bd3037"/><path d="M-21-6q2-10 12-13" fill="none" stroke="#f38965" strokeWidth="6" strokeLinecap="round"/></g>
    <path id="star" d="M0-15Q1-1 12 0 1 1 0 15-1 1-12 0-1-1 0-15" fill="#c5a675"/>
    </defs>
    <g transform="translate(260 195) rotate(-8)">
    <rect x="-230" y="-144" width="460" height="288" fill="url(#fringe)"/>
    <rect x="-216" y="-151" width="432" height="302" rx="4" fill="#742d35"/>
    <rect x="-216" y="-140" width="432" height="280" fill="url(#trim)"/>
    <rect x="-185" y="-114" width="370" height="228" fill="#862f37" stroke="#e6bc7e" strokeWidth="4"/>
    <rect x="-180" y="-109" width="360" height="218" fill="url(#field)"/>
    <g transform="translate(-95 -30)">
    <circle cy="6" r="79" fill="#54222b"/><circle r="79" fill="#f6e8c9" stroke="#ceab71" strokeWidth="4"/>
    <circle r="71" fill="none" stroke="#ac8351" strokeWidth="4" strokeDasharray="2 6"/>
    <use href="#melon" transform="translate(-5 -20) rotate(20) scale(.88)"/>
    <use href="#melon" transform="translate(5 6) rotate(-18) scale(.88)"/>
    </g>
    <g transform="translate(99 -30) rotate(18)">
    <rect x="-50" y="-64" width="108" height="145" rx="5" fill="#49222b"/>
    <rect x="-52" y="-69" width="108" height="145" rx="5" fill="#e9cf9d"/>
    <rect x="-55" y="-75" width="110" height="145" rx="4" fill="#294336"/>
    <path d="M-44-75V70M-38-67h85V61h-85Z" stroke="#d7b675" fill="none" strokeWidth="2"/>
    <path d="M4-56Q9-31 29-30 24-13 41-4 24 5 29 22 9 23 4 48-1 23-21 22-16 5-33-4-16-13-21-30-1-31 4-56Z" fill="#742d35" stroke="#dfbd82" strokeWidth="2"/>
    <text x="4" y="2" textAnchor="middle" fill="#ffe5ab" fontSize="20">حافظ</text>
    <path d="M23 72v31l6-7 6 7V72" fill="#dab268"/>
    </g>
    <g transform="translate(-42 56) rotate(-6)"><rect x="-59" y="-36" width="120" height="83" rx="4" fill="#532529"/><rect x="-60" y="-41" width="120" height="82" rx="4" fill="#f8e7c5"/><path d="M-59 40 0-8 59 40M-59-39 0 9 59-39" fill="#ffefd3" stroke="#c5a675" strokeWidth="2"/><circle r="14" fill="#9c3136"/><use href="#star" transform="scale(.65)"/></g>
    <path d="M0-74Q-3-114-44-109-32-73 0-74M-7-66Q-52-90-48-58-31-46-7-66" fill="#64805b"/>
    <use href="#pom" transform="translate(5 -48) rotate(21)"/>
    <use href="#pom" transform="translate(143 65) rotate(34) scale(.9)"/>
    <use href="#pom" transform="translate(94 75) rotate(-34) scale(.75)"/>
    <use href="#star" x="-147" y="67"/><use href="#star" x="35" y="38"/>
    </g>
    <use href="#star" x="55" y="36"/><use href="#star" x="474" y="347"/>
    </svg>
  )
}
