"use client"

import { CheckIcon } from "lucide-react"

import { cn } from "@/lib/utils"

// Password rules for new sofrehs, checked in the browser only: the
// password never reaches the server (only the derived authKey does), so
// the server cannot validate its composition without breaking E2E.
// Existing sofrehs and login are unaffected. Persian letters count as
// letters and Persian digits count as digits.
export function passwordChecks(password: string) {
  return [
    { label: "حداقل ۸ حرف", ok: [...password].length >= 8 },
    { label: "یه حرف", ok: /\p{L}/u.test(password) },
    { label: "یه عدد", ok: /\p{Nd}/u.test(password) },
    { label: "یه کاراکتر ویژه مثل ! یا @", ok: /[^\p{L}\p{N}\s]/u.test(password) },
  ]
}

export function PasswordChecklist({ password, password2 }: { password: string; password2: string }) {
  const checks = passwordChecks(password)
  const matches = password.length > 0 && password === password2
  const row = (label: string, ok: boolean) => (
    <li key={label} className={cn("flex items-center gap-1.5 text-xs leading-5 transition-colors", ok ? "font-semibold text-gold" : "text-muted-foreground")}>
      <span className={cn("flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors", ok ? "border-gold bg-gold text-background" : "border-muted-foreground/40")}>
        {ok && <CheckIcon className="size-3" strokeWidth={3} />}
      </span>
      {label}
    </li>
  )
  return (
    <ul aria-live="polite" className="!mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
      {checks.map((c) => row(c.label, c.ok))}
      {row("تکرار رمز یکی باشه", matches)}
    </ul>
  )
}
