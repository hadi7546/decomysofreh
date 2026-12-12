// Normalize a Telegram username from whatever the sender pasted: "@name",
// "name", "t.me/name" or "https://t.me/name". Returns the clean username
// (no @), or null when it cannot be one. Slightly lenient vs Telegram's
// current rules (5-32 chars starting with a letter): 4 chars and a leading
// digit/underscore pass too, so nobody real gets blocked.
export function normalizeTelegram(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  let s = raw.trim()
  s = s.replace(/^(https?:\/\/)?(www\.)?t\.me\//i, "")
  s = s.replace(/^@+/, "").replace(/\/+$/, "")
  // all-digit strings are phone numbers, not usernames
  return /^[A-Za-z0-9_]{4,32}$/.test(s) && /[A-Za-z_]/.test(s) ? s : null
}
