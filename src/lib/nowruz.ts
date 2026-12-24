// Tehran civil time. Tahvil follows the official 1406 calendar.
export const NOWRUZ_FROM = Date.parse("2026-12-22T00:00:00+03:30")
export const HAFT_SIN_FROM = Date.parse("2027-02-20T00:00:00+03:30")
export const TAHVIL = Date.parse("2027-03-20T23:54:43+03:30")
export const NOWRUZ_UNTIL = Date.parse("2027-04-03T00:00:00+03:30")

export const isNowruz = (now: number) => now >= NOWRUZ_FROM && now < NOWRUZ_UNTIL

export function springPalette(now: number) {
  const progress = (now - NOWRUZ_FROM) / (TAHVIL - NOWRUZ_FROM)
  const percent = (p: number) => Math.min(100, Math.max(0, p * 100)).toFixed(4) + "%"
  // Fresh growth appears in the highlights first, then spreads to larger surfaces.
  return {
    "--buds": percent(Math.sqrt(Math.max(0, progress))),
    "--leaves": percent(progress),
    "--shade": percent(progress ** 1.4),
  }
}

// Seven replacements, 13 Tehran midnights apart, from 2 Dey through 20 Esfand.
const STEP = 13 * 86400000
const SIN_UNTIL = Date.parse("2027-03-11T00:00:00+03:30")
export const SIN_DATES = Array.from({ length: 7 }, (_, i) => SIN_UNTIL - (6 - i) * STEP)

export function sinCount(now: number) {
  return isNowruz(now) ? SIN_DATES.filter(date => date <= now).length : 0
}
