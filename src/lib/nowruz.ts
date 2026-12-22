// Nowruz mode, prepared at Hadi's order before Yalda: haft-sin sofreh and
// a soft green theme, switched on client-side once Yalda is over so the
// cached shells flip on their own with no deploy. Runs until Sizdah
// Bedar is over (end of 13 Farvardin 1406, Tehran).
//
// Turned OFF for now at Hadi's order on 2026-12-22 («این نوروز رو بردار
// فعلا»): flip NOWRUZ_ENABLED back to true to bring the timer, haft-sin
// sofreh and green theme back.
export const NOWRUZ_ENABLED = false
export const NOWRUZ_FROM = Date.parse("2026-12-22T00:00:00+03:30")
export const NOWRUZ_UNTIL = Date.parse("2027-04-03T00:00:00+03:30")

export const isNowruz = (now: number) =>
  NOWRUZ_ENABLED && now >= NOWRUZ_FROM && now < NOWRUZ_UNTIL
