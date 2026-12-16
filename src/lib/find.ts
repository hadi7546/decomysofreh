// Extract a sofreh id from whatever the owner pastes on /login: a full guest
// link (with or without protocol/www, trailing slash, query or hash), an
// owner link (normalized, never double-appended), or a bare id. Client-side
// only; returns null for anything unparseable. No existence check, so the
// page reveals nothing about whether a sofreh is real.
export function parseSofrehId(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  const fromPath = text.match(/\/s\/([A-Za-z0-9_-]+)/)
  if (fromPath) return fromPath[1]
  if (/^[A-Za-z0-9_-]{12,}$/.test(text)) return text
  return null
}
