

export function SidePanel({ title, children, className }: { title?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={(className ? className + " " : "") + "rounded-2xl border bg-card p-5"}>
      {title && <h2 className="mb-4 text-xl font-bold">{title}</h2>}
      {children}
    </div>
  )
}
