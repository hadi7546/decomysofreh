"use client"

import { Logo } from "@/components/logo"

// Last-resort error page: replaces the root layout, so it carries its
// own html/body and inline styles, with our logo on top.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="fa" dir="rtl">
      <body style={{ margin: 0, minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, textAlign: "center", background: "#0d0a08", color: "#f3e5c8", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ width: 96, height: 96 }}>
          <Logo className="size-24" />
        </div>
        <h1 style={{ margin: 0, fontSize: 20 }}>یه چیزی خراب شد</h1>
        <p style={{ margin: 0, opacity: 0.75 }}>سایت در حال به‌روزرسانیه یا یه خطای موقت پیش اومده. یه کم دیگه دوباره امتحان کن.</p>
        <button type="button" onClick={reset} style={{ height: 44, padding: "0 24px", borderRadius: 8, border: 0, background: "#a61e2a", color: "#fff", fontSize: 14, cursor: "pointer" }}>
          تلاش دوباره
        </button>
      </body>
    </html>
  )
}
