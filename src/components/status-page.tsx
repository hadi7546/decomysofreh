import { Logo } from "@/components/logo"

// Branded full-page state (404, error, update): our own logo on top so
// these pages never look like the framework default.
export function StatusPage({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <Logo className="size-24" />
      <h1 className="text-xl font-bold">{title}</h1>
      <p className="text-muted-foreground">{text}</p>
      {children}
    </main>
  )
}
