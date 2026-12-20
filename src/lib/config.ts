export const SITE_URL = process.env.SITE_URL ?? "https://decomysofreh.ir"
// Sunset of Yalda night 1405: 30 Azar, 18:00 Tehran
export const UNLOCK_AT = Date.parse(process.env.UNLOCK_AT ?? "2026-12-21T18:00:00+03:30")
// A guest may move what they placed for 60 seconds; the window starts
// when they press «جابه‌جاش کن» and never extends.
export const MOVE_WINDOW_MS = 60_000
// Voice notes: raw recorded audio is capped at 1MB; the sealed file is a little larger (GCM tag).
// At 16kbps that is about 524 seconds of audio; the recorder stops at 480s
// so the time stop (which keeps the take) fires just before the size cap
// (which discards it).
// Video messages: same 1MB cap as voice and pictures. At 220kbps video
// + 24kbps audio a full 30s take is about 0.9MB, under the cap.
export const MAX_VIDEO_RAW = 1024 * 1024
export const MAX_AUDIO_RAW = 1024 * 1024
// Picture attachments: a 1MB cap keeps letter uploads light; other file
// types keep the server's 10MB limit.
export const MAX_PIC = 1024 * 1024
