export const SITE_URL = process.env.SITE_URL ?? "https://decomysofreh.ir"
// Sunset of Yalda night 1405: 30 Azar, 18:00 Tehran
export const UNLOCK_AT = Date.parse(process.env.UNLOCK_AT ?? "2026-12-21T18:00:00+03:30")
export const DATA_DIR = process.env.DATA_DIR ?? "./data"
// Admin kill switch: comma-separated sofreh ids to hide
export const HIDDEN = new Set((process.env.HIDDEN_SOFREHS ?? "").split(",").map((s) => s.trim()).filter(Boolean))
export const MAX_ITEMS = 35
// A guest may move what they placed for 60 seconds after placing it; the window never extends.
export const MOVE_WINDOW_MS = 60_000
// Voice notes: raw recorded audio is capped at 1MB; the sealed file is a little larger (GCM tag).
// At 16kbps that is about 524 seconds of audio; the recorder stops at 480s
// so the time stop (which keeps the take) fires just before the size cap
// (which discards it).
export const MAX_AUDIO_RAW = 1024 * 1024
export const MAX_AUDIO_SEALED = MAX_AUDIO_RAW + 1024
// Guests may attach a file when placing on these logical sofrehs (by group id).
// Files are owner-only: only the owner can see or download them, like the letters.
export const FILE_UPLOAD_GROUPS = new Set(["1ZLq6SgjyZi1mFWH"])
export const MAX_FILE = 10 * 1024 * 1024
