import { ChevronLeft, CircleAlert, ClipboardCheck, CreditCard, Flag, Mail, ShoppingBag, WalletCards } from "lucide-react"
import { fa } from "@/lib/format"
import type { AdminRates, ServerMetrics } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useAdminApp } from "./app"

export function DashboardTasks({ rates, server, onServer }: {
  rates: AdminRates
  server: ServerMetrics
  onServer: () => void
}) {
  const { navigate, refresh } = useAdminApp()
  const tasks = rates.tasks
  const queues = [
    ["contacts", "unanswered", "پیام بی‌پاسخ", tasks?.unanswered, Mail],
    ["orders", "open", "سفارش باز", tasks?.orders, ShoppingBag],
    ["paid", "claims", "خرید منتظر بررسی", tasks?.claims, ClipboardCheck],
    ["paid", "pending", "پرداخت در انتظار", tasks?.pending, CreditCard],
    ["paid", "failed", "رد، انقضا یا بازگشت", tasks?.failed, CircleAlert],
    ["sofrehs", "reported", "سفره با گزارش تخلف", tasks?.reported, Flag],
  ] as const
  const capacity = rates.maxSofrehs > 0 && rates.count >= rates.maxSofrehs * 0.9
  const alerts = [
    tasks?.diskUsed != null && tasks.diskUsed >= 85 && `دیسک سرور ${fa(tasks.diskUsed)}٪ پر است`,
    server.memTotal > 0 && server.memUsed >= server.memTotal * 0.9 && "مصرف حافظه بالای ۹۰٪ است",
    server.cores > 0 && server.load[0] > server.cores * 1.5 && "بار پردازشی سرور بالاست",
  ].filter(Boolean)
  const alertStyle = "flex min-h-11 w-full items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/5 px-3 py-2 text-start text-xs font-bold leading-6 text-foreground hover:bg-rose-500/10"

  return (
    <section aria-label="صف رسیدگی" className="space-y-3 rounded-2xl border border-gold/25 bg-card p-3 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-extrabold">صف رسیدگی</h2>
        <span className="text-xs text-muted-foreground">
          به‌روز شده در {new Date(rates.at).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </header>
      {capacity && (
        <button type="button" className={alertStyle} onClick={() => navigate("settings")}>
          <CircleAlert className="size-4 shrink-0 text-rose-500" />
          {rates.full ? "ظرفیت ساخت سفره تکمیل شده" : `فقط ${fa(rates.remaining)} سفره تا تکمیل ظرفیت`}
          <ChevronLeft className="ms-auto size-4" />
        </button>
      )}
      {alerts.length > 0 && (
        <button type="button" className={alertStyle} onClick={onServer}>
          <CircleAlert className="size-4 shrink-0 text-rose-500" />
          {alerts.join(" · ")}
          <ChevronLeft className="ms-auto size-4 shrink-0" />
        </button>
      )}
      {tasks ? (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
            {queues.map(([key, filter, label, count, Icon]) => (
              <button key={filter} type="button" onClick={() => navigate(key, null, filter)}
                className="group flex min-h-16 items-center gap-2 rounded-xl border bg-background/50 px-2 py-2 text-start transition-colors hover:border-gold/50 hover:bg-gold/5 sm:px-3">
                <Icon className={cn("size-4 shrink-0 sm:size-5", count ? "text-gold" : "text-muted-foreground")} />
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-extrabold tabular-nums">{fa(count ?? 0)}</span>
                  <span className="block text-[11px] leading-5 text-muted-foreground sm:text-xs">{label}</span>
                </span>
                <ChevronLeft className="size-3.5 shrink-0 text-muted-foreground group-hover:text-gold" />
              </button>
            ))}
          </div>
          <button type="button" onClick={() => navigate("paid")} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-gold/5 px-3 py-2.5 text-start text-xs leading-6 hover:bg-gold/10">
            <WalletCards className="size-4 text-gold" />
            <span>درآمد تأییدشدهٔ سفارش‌های امروز</span>
            <strong className="text-sm tabular-nums">{fa(tasks.today)} تومان</strong>
            <span className="ms-auto text-muted-foreground">دیروز {fa(tasks.yesterday)} تومان</span>
            <ChevronLeft className="size-4 text-gold" />
          </button>
        </>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">صف رسیدگی بار نشد.
          <button type="button" className="ms-2 font-bold text-gold" onClick={refresh}>تلاش دوباره</button>
        </p>
      )}
    </section>
  )
}
