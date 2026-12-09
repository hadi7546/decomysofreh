export const SITE_URL = process.env.SITE_URL ?? "https://decomysofreh.ir"
// Sunset of Yalda night 1405: 30 Azar, 18:00 Tehran
export const UNLOCK_AT = Date.parse(process.env.UNLOCK_AT ?? "2026-12-21T18:00:00+03:30")
export const DATA_DIR = process.env.DATA_DIR ?? "./data"
// Admin kill switch: comma-separated sofreh ids to hide
export const HIDDEN = new Set((process.env.HIDDEN_SOFREHS ?? "").split(",").map((s) => s.trim()).filter(Boolean))
export const MAX_ITEMS = 200
