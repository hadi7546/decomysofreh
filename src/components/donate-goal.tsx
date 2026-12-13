// Daramet donation goal bar («تامین هزینه‌های سرور»), embedded as an
// iframe so the amount stays live. The CSP frame-src in proxy.ts allows
// only panel.daramet.com. Lazy so it never blocks first paint.
export function DonateGoal({ className }: { className?: string }) {
  return (
    <iframe
      src="https://panel.daramet.com/overlays/goal?t=GP6JuyCBOqBWAlcggg2T0w%3D%3D"
      title="هدف دونیت: تامین هزینه‌های سرور"
      loading="lazy"
      scrolling="no"
      className={className}
      style={{ width: "100%", height: 120, border: 0, display: "block", overflow: "hidden", borderRadius: 12 }}
    />
  )
}
