import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useAdminApp } from "./app"
import { when } from "./common"

export const statuses = {
  new: "جدید",
  "in-progress": "در حال بررسی",
  waiting: "منتظر پاسخ کاربر",
  resolved: "بسته",
}

type TicketNote = { author: string; createdAt: number; body: string }

export type Workflow = {
  status: keyof typeof statuses
  assignee: string
  version: number
  staff: string[]
  notes: TicketNote[]
  purchases?: { code: string; status: string; createdAt: number }[] | null
  history?: { id: string; order: boolean; createdAt: number }[] | null
}

export const selectClass = "h-10 min-w-0 rounded-xl border bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-gold"

const templates = [
  ["پیگیری", "سلام، پیامت رو دریافت کردیم و داریم بررسی می‌کنیم. نتیجه رو همین‌جا بهت خبر می‌دیم."],
  ["لینک سفره", "لطفاً لینک صفحهٔ عمومی سفره یا نام کاربری‌ات رو بفرست. رمزت رو برای کسی نفرست."],
  ["پیگیری خرید", "لطفاً کد سفارش و زمان تقریبی پرداخت رو بفرست. به اطلاعات کارت یا رمز نیازی نیست."],
]
export function QuickReplies({ draft, insert }: { draft: string; insert: (value: string) => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted-foreground">پاسخ آماده</span>
      {templates.map(([name, text]) => {
        const next = draft ? draft + "\n" + text : text
        return <button key={name} type="button" className="rounded-full border bg-card px-3 py-2 hover:border-gold disabled:opacity-50" disabled={next.length > 2000} onClick={() => insert(next)}>{name}</button>
      })}
    </div>
  )
}

export function TicketWorkflow({ id, workflow, closed, onSave, onConflict }: {
  id: string
  workflow: Workflow
  closed: boolean
  onSave: (value: Workflow) => void
  onConflict: () => void
}) {
  const { drafts, slug } = useAdminApp()
  const key = "note:" + id
  const [status, setStatus] = useState(workflow.status)
  const [assignee, setAssignee] = useState(workflow.assignee)
  const [note, setNote] = useState(() => drafts.get(key) ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const dirty = status !== workflow.status || assignee !== workflow.assignee || Boolean(note.trim())

  async function save() {
    if (!dirty || busy) return
    setBusy(true)
    setError("")
    const res = await fetch("/api/admin/ticket-workflow", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, assignee, note, version: workflow.version }),
    }).catch(() => null)
    const result = await res?.json().catch(() => null)
    setBusy(false)
    if (res?.status === 409) return onConflict()
    if (!res?.ok || !result?.version) return setError("تغییرات ثبت نشد. مسئول و وضعیت را بررسی کنید و دوباره تلاش کنید.")
    if (drafts.get(key) === note) drafts.delete(key)
    setNote("")
    onSave({ ...workflow, status, assignee, version: result.version, notes: result.note ? [result.note, ...workflow.notes].slice(0, 50) : workflow.notes })
  }

  return (
    <div className="space-y-3 border-t px-4 py-4 sm:px-5">
      <div className="flex flex-wrap gap-3">
        <label className="grid min-w-36 flex-1 gap-1.5 text-xs">وضعیت
          <select className={selectClass} value={status} disabled={busy || closed} onChange={e => setStatus(e.target.value as Workflow["status"])}>
            {Object.entries(statuses).map(([v, label]) => <option key={v} value={v} disabled={v === "resolved"}>{label}</option>)}
          </select>
        </label>
        <label className="grid min-w-36 flex-1 gap-1.5 text-xs">مسئول پیگیری
          <select className={selectClass} value={assignee} disabled={busy || closed} onChange={e => setAssignee(e.target.value)}>
            <option value="">بدون مسئول</option>
            {workflow.staff.map(name => <option key={name} value={name}>@{name}</option>)}
          </select>
        </label>
      </div>
      <details className="rounded-xl border bg-accent/30 px-3 text-sm" open={Boolean(drafts.get(key)) || undefined}>
        <summary className="cursor-pointer py-3 font-medium">یادداشت داخلی · فقط برای مدیران ({workflow.notes.length.toLocaleString("fa-IR")})</summary>
        {!closed && <Textarea aria-label="یادداشت داخلی" className="mb-3 bg-background text-base" placeholder="این یادداشت برای کاربر ارسال نمی‌شود" rows={2} maxLength={2000} disabled={busy} value={note} onChange={e => {
          const value = e.target.value
          setNote(value)
          if (value) drafts.set(key, value)
          else drafts.delete(key)
        }} />}
        {workflow.notes.map((n, i) => <div key={i} className="border-t py-2">
          <div className="text-xs text-muted-foreground">{n.author ? "@" + n.author : "مدیر اصلی"} · {when(n.createdAt)}</div>
          <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{n.body}</p>
        </div>)}
      </details>
      {!closed && <Button size="sm" variant="outline" loading={busy} disabled={!dirty || busy} onClick={save}>ذخیرهٔ پیگیری</Button>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!!(workflow.history?.length || workflow.purchases?.length) && <details className="text-sm">
        <summary className="cursor-pointer py-2 text-muted-foreground">گفت‌وگوها و خریدهای اخیر همین مرورگر</summary>
        {workflow.history?.map(h => <a key={h.id} className="block py-2 text-gold underline-offset-4 hover:underline" href={`/${slug}/${h.order ? "orders" : "contacts"}/${encodeURIComponent(h.id)}`}>{h.order ? "سفارش" : "پیام"} · {when(h.createdAt)}</a>)}
        {workflow.purchases?.map((p,i) => <p key={i} className="py-2"><bdi>{p.code || "ثبت خرید"}</bdi> · {p.status === "approved" ? "تأیید شده" : p.status === "rejected" ? "رد شده" : "منتظر بررسی"} · {when(p.createdAt)}</p>)}
      </details>}
    </div>
  )
}
