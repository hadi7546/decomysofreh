export const SITE_URL = process.env.SITE_URL ?? "https://decomysofreh.ir"
// Sunset of Yalda night 1405: 30 Azar, 18:00 Tehran
export const UNLOCK_AT = Date.parse(process.env.UNLOCK_AT ?? "2026-12-21T18:00:00+03:30")
// A guest may move what they placed for 60 seconds; the window starts
// when they press «جابه‌جاش کن» and never extends.
export const MOVE_WINDOW_MS = 60_000
// Voice notes: raw recorded audio is capped at 5MB; the sealed file is a little larger (GCM tag).
// The recorder still stops at 480s at 16kbps (about 1MB); the higher cap
// only lets browsers that ignore the bitrate hint keep their take.
// Video messages are capped at 5MB. At 800kbps video + 64kbps audio
// a full 45s take is about 4.9MB, safely under the cap.
export const MAX_VIDEO_RAW = 5 * 1024 * 1024
export const MAX_AUDIO_RAW = 5 * 1024 * 1024
// Picture attachments: a 1MB cap keeps letter uploads light; other file
// types keep the server's 10MB limit.
export const MAX_PIC = 1024 * 1024
