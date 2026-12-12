// Instant feedback on admin navigation: without a loading boundary a click
// shows nothing until the server render lands, and link prefetch returns an
// empty shell. Generic pulse blocks only, no admin labels, so a wrong slug
// or the login screen never flashes admin structure.
export default function Loading() {
  return (
    <div aria-hidden className="animate-pulse space-y-4">
      <div className="h-8 w-44 rounded-lg bg-muted/60" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="h-28 rounded-2xl bg-muted/50" />
        <div className="h-28 rounded-2xl bg-muted/50" />
        <div className="h-28 rounded-2xl bg-muted/50" />
        <div className="h-28 rounded-2xl bg-muted/50" />
      </div>
      <div className="h-72 rounded-2xl bg-muted/40" />
      <div className="h-48 rounded-2xl bg-muted/40" />
    </div>
  )
}
