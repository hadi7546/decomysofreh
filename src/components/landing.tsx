"use client"

import { ArrowRightIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, ImageUpIcon, MenuIcon, SnowflakeIcon, SproutIcon } from "lucide-react"
import Link from "next/link"
import { memo, useCallback, useEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"

import { UsernameLogin } from "@/components/find-sofreh"
import { SampleItems } from "@/components/haft-sin"
import { Logo } from "@/components/logo"
import { NowruzTimer } from "@/components/nowruz-timer"
import { ShareButton } from "@/components/share"
import { Board, fa, LinkBox } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toastManager } from "@/components/ui/toast"
import { CARPETS, CAT_PRICE, DECOR_BUNDLE_PRICE, designImage, LIMITS, SNOW_PRICE, type CarpetKey } from "@/lib/catalog"
import { CatArt } from "@/components/cat-art"
import { deriveKeys, newKeypair, newSalt, unwrapPrivate } from "@/lib/e2e"
import { PasswordChecklist, passwordChecks } from "@/components/password-checklist"
import { readMySofreh, saveMySofreh, type Mine } from "@/lib/my-sofreh"
import { saveKey } from "@/lib/owner-key"
import { captureRefHost } from "@/lib/ref-host"
import { cn } from "@/lib/utils"

export const jalali = (t: number) =>
  new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", timeZone: "Asia/Tehran" }).format(t)

function LandingIntro({ unlockAt }: { unlockAt: number }) {
  return (
    <NowruzTimer>
      <h1 className="mt-6 md:mt-0 text-[28px] leading-[1.5] font-extrabold text-balance lg:text-5xl lg:leading-[1.4]">
        سفرهٔ یلداتو بنداز،
        <br />
        بقیه برات بچیننش
      </h1>
      <p className="mt-3 text-[15px] leading-7 text-muted-foreground">
        یه سفره انتخاب کن و لینکش رو بفرست. دوستات انار و هندونه و فال حافظ روش می‌ذارن و برات پیام می‌نویسن. پیام‌ها از غروب {jalali(unlockAt)}، شب یلدا،
        برات باز می‌شن.
      </p>
      <Countdown unlockAt={unlockAt} />
    </NowruzTimer>
  )
}

// Calm countdown to the unlock moment; disappears once the messages are open.
function Countdown({ unlockAt }: { unlockAt: number }) {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (now === null) return null
  const diff = unlockAt - now
  if (diff <= 0) return null
  const s = Math.floor(diff / 1000)
  const parts: [number, string][] = [
    [Math.floor(s / 86400), "روز"],
    [Math.floor(s / 3600) % 24, "ساعت"],
    [Math.floor(s / 60) % 60, "دقیقه"],
    [s % 60, "ثانیه"],
  ]
  return (
    <div className="mt-5 md:mt-6">
      <p className="text-sm text-muted-foreground">تا باز شدن پیام‌ها</p>
      <div className="mt-2 grid max-w-sm grid-cols-4 gap-2 md:flex md:max-w-none">
        {parts.map(([v, label]) => (
          <div key={label} className="rounded-xl border border-foreground/10 bg-foreground/[0.03] px-2 py-2 text-center md:min-w-16 md:px-3">
            <div className="text-xl font-extrabold tabular-nums" suppressHydrationWarning>{fa(v)}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">{label}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// Runs a state change inside a directional view transition; data-vt picks the part (see globals.css)
function swap(part: "panel-in" | "panel-out" | "carpet" | "spring", update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }
  // On phones the carpet snapshot/crossfade over the sheet was a visible
  // hitch on every design tap; swap instantly there, keep it on desktop.
  if (part === "carpet" && matchMedia("(max-width: 767px)").matches) return update()
  if (!doc.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return update()
  document.documentElement.dataset.vt = part
  doc.startViewTransition(() => flushSync(update)).finished.finally(() => {
    if (document.documentElement.dataset.vt === part) delete document.documentElement.dataset.vt
  })
}


const previewShapes = ["دایره‌ای", "مربعی", "مستطیلی"]

function SpringPreview({ onBack }: { onBack: React.MouseEventHandler<HTMLButtonElement> }) {
  const [shape, setShape] = useState(0)
  const next = (shape + 1) % previewShapes.length
  return (
    <div className="spring-frame" data-shape={shape}>
      <div className="spring-preview absolute inset-0">
        <SampleItems preview />
      </div>
      <button type="button" className="absolute inset-0 cursor-pointer rounded-[inherit] focus-visible:outline-2 focus-visible:outline-gold"
        aria-label={`هفت‌سین ${previewShapes[shape]}، تغییر به ${previewShapes[next]}`}
        onClick={() => setShape(next)} />
      <button type="button" onClick={onBack}
        className="absolute bottom-1 left-1/2 flex -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full border border-gold/50 bg-background/95 px-3 py-1.5 text-xs font-medium whitespace-nowrap shadow-lg hover:border-gold">
        <ArrowRightIcon className="size-4 text-gold" />
        برگشت به یلدا
      </button>
    </div>
  )
}

function SampleBoard({ design, imageSrc, editing }: {
  design: CarpetKey | "upload"
  imageSrc: string | null
  editing: boolean
}) {
  const [preview, setPreview] = useState(false)
  useEffect(() => {
    if (!preview) return
    if (editing) {
      setPreview(false)
      return
    }
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreview(false)
    }
    window.addEventListener("keydown", close)
    return () => window.removeEventListener("keydown", close)
  }, [editing, preview])

  function toggle(event: React.MouseEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.detail ? event.clientX : rect.left + rect.width / 2
    const y = event.detail ? event.clientY : rect.top + rect.height / 2
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
    const style = document.documentElement.style
    style.setProperty("--spring-origin", `${x}px ${y}px`)
    style.setProperty("--spring-radius", `${radius}px`)
    swap("spring", () => setPreview(value => !value))
  }

  return (
    <div className="vt-carpet relative mx-auto mt-6 grid aspect-[3/4] place-items-center max-w-[300px] md:mt-0 md:max-w-[min(100%,calc((100dvh-8rem)*0.75))]">
      {preview ? (
        <SpringPreview onBack={toggle} />
      ) : (
        <Board design={design} imageSrc={imageSrc}>
          <SampleItems />
        </Board>
      )}
      {!editing && !preview && (
        <button type="button" onClick={toggle} aria-label="پیش‌نمایش هفت‌سین"
          className="group absolute inset-0 flex cursor-pointer items-end justify-center rounded-sm pb-[3%] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold">
          <span className="flex items-center gap-1.5 rounded-full border border-gold/40 bg-background/90 px-3 py-1.5 text-xs font-medium text-foreground shadow-lg transition-colors group-hover:border-gold">
            <SproutIcon className="size-4 text-gold" />
            یه نگاه به بهار
          </span>
        </button>
      )}
    </div>
  )
}

function useCreateForm() {
  const [name, setName] = useState("")
  const [username, setUsername] = useState("")
  const [usernameState, setUsernameState] = useState<"idle"|"checking"|"available"|"taken"|"invalid">("idle")
  const [tab, setTab] = useState<"carpet" | "upload">("carpet")
  const [carpet, setCarpet] = useState<CarpetKey>("toranj")
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [password, setPassword] = useState("")
  const [password2, setPassword2] = useState("")
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<Mine | null>(null)
  // referral source: a guest who tapped «سفره خودتو بنداز» on another
  // sofreh arrives with ?from=<that sofreh>; kept here through the form
  // steps and forwarded on submit (the server validates it)
  const [from, setFrom] = useState<string | null>(null)
  // admin referral link (?ref=<code>): carries its own creation
  // capacity, forwarded on submit and to /api/status
  const [ref, setRef] = useState<string | null>(null)
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    setFrom(params.get("from"))
    setRef(params.get("ref"))
  }, [])

  useEffect(() => {
    const u = username.trim().toLowerCase().replace(/^@/, "")
    if (!u) { setUsernameState("idle"); return }
    if (!/^[a-z0-9][a-z0-9_.-]{4,29}$/.test(u)) { setUsernameState("invalid"); return }
    setUsernameState("checking")
    let active = true
    const t = setTimeout(async () => {
      const res = await fetch("/api/username/check?username=" + encodeURIComponent(u)).catch(() => null)
      const d = await res?.json().catch(() => null)
      if (!active) return
      setUsernameState(d?.available ? "available" : d?.valid ? "taken" : "invalid")
    }, 350)
    return () => { active = false; clearTimeout(t) }
  }, [username])

  useEffect(() => {
    if (!file) return setPreview(null)
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function continueToPassword(e: React.FormEvent<HTMLFormElement>, next: () => void) {
    e.preventDefault()
    if (!name.trim()) return toastManager.add({ title: "اسمت رو وارد کن.", type: "error" })
    if (!username.trim()) return toastManager.add({ title: "یه نام کاربری برای خودت انتخاب کن.", type: "error" })
    if (usernameState !== "available") return toastManager.add({ title: usernameState === "taken" ? "این نام کاربری گرفته شده، یه دونه دیگه انتخاب کن." : usernameState === "checking" ? "یه لحظه صبر کن، دارم نام کاربری رو چک می‌کنم…" : "نام کاربری معتبر انتخاب کن.", type: "error" })
    if (tab === "upload") {
      if (!file) return toastManager.add({ title: "یه عکس انتخاب کن.", type: "error" })
      if (file.size > 2 * 1024 * 1024) return toastManager.add({ title: "عکس باید کمتر از ۲ مگابایت باشه.", type: "error" })
    }
    next()
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!passwordChecks(password).every((c) => c.ok)) return toastManager.add({ title: "رمز باید حداقل ۸ حرف باشه و حرف و عدد و کاراکتر ویژه داشته باشه.", type: "error" })
    if (password !== password2) return toastManager.add({ title: "رمز و تکرارش یکی نیستن.", type: "error" })
    const form = new FormData()
    form.set("name", name.trim())
    form.set("website", "")
    form.set("design", tab === "upload" ? "upload" : carpet)
    form.set("username", username.trim().toLowerCase().replace(/^@/, ""))
    if (tab === "upload" && file) form.set("image", file)
    setBusy(true)
    // the password never leaves the browser: send authKey and the wrapped private key instead
    const kdfSalt = newSalt()
    const { authKey, wrapKey } = await deriveKeys(password, kdfSalt)
    const { pubKey, wrappedKey } = await newKeypair(wrapKey)
    form.set("kdfSalt", kdfSalt)
    form.set("authKey", authKey)
    form.set("pubKey", pubKey)
    form.set("wrappedKey", wrappedKey)
    if (from) form.set("from", from)
    if (ref) form.set("referralCode", ref)
    const refHost = captureRefHost()
    if (refHost) form.set("refHost", refHost)
    const res = await fetch("/api/sofreh", { method: "POST", body: form }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.id) return toastManager.add({ title: data?.error ?? "اینترنت قطع شد، دوباره امتحان کن.", type: "error" })
    await saveKey(data.id, await unwrapPrivate(wrapKey, wrappedKey))
    const mine: Mine = { id: data.id, name: name.trim(), design: tab === "upload" ? "upload" : carpet, imageSrc: tab === "upload" ? preview : null }
    saveMySofreh(mine)
    setMade(mine)
  }

  return { name, setName, username, setUsername, usernameState, tab, setTab, carpet, setCarpet, file, setFile, preview, password, setPassword, password2, setPassword2, busy, made, continueToPassword, submit, ref }
}

type Form = ReturnType<typeof useCreateForm>

const FULL_MESSAGE = "متاسفانه برای انداختن سفره جدید جا نداریم."
const FULL_MESSAGE_2 = "یکم بگردید توی سفره‌ها تا جای جدید پیدا کنیم."
const FULL_DONATE_TEXT = "ما در تلاش هستیم تا ظرفیت سرورها رو ارتقا بدیم تا شما بتونید سفره‌های بیشتری پهن کنید؛ می‌تونید از ما در لینک زیر حمایت کنید."

function SocialButtons() {
  return (
    <>
      <p className="mt-3 text-center text-[13px] leading-6 text-muted-foreground sm:mt-4 sm:text-sm sm:leading-7">برای اطلاع از آخرین بروزرسانی‌ها:</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
      <Button size="xl" variant="outline" className="flex h-10 w-full text-sm sm:h-12 sm:text-base" render={<a href="https://t.me/decomysofreh" target="_blank" rel="noopener noreferrer" />}>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-4">
          <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
        </svg>
        تلگرام
      </Button>
      <Button size="xl" variant="outline" className="flex h-10 w-full text-sm sm:h-12 sm:text-base" render={<a href="https://www.instagram.com/decomysofreh" target="_blank" rel="noopener noreferrer" />}>
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-4">
              <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
            </svg>
        اینستاگرام
      </Button>
      </div>
    </>
  )
}

// Big social buttons under the home sofreh, shown while creation is open.
// The full-capacity box keeps its own SocialButtons.
function HomeSocial() {
  return (
    <div className="mx-auto mt-4 w-full max-w-md md:mt-5">
      <p className="text-center text-sm text-muted-foreground">اخبار و هدایا</p>
      <div className="mt-2 grid grid-cols-2 gap-2.5">
        <Button size="xl" variant="outline" className="flex h-12 w-full text-base sm:h-14 sm:text-lg" render={<a href="https://t.me/decomysofreh" target="_blank" rel="noopener noreferrer" />}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5 sm:size-6" aria-hidden>
            <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/>
          </svg>
          تلگرام
        </Button>
        <Button size="xl" variant="outline" className="flex h-12 w-full text-base sm:h-14 sm:text-lg" render={<a href="https://www.instagram.com/decomysofreh" target="_blank" rel="noopener noreferrer" />}>
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5 sm:size-6" aria-hidden>
            <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
          </svg>
          اینستاگرام
        </Button>
      </div>
    </div>
  )
}

function FullCapacity({ className }: { className?: string }) {
  return (
    <div className={className}>
      <div className="rounded-xl border border-gold/40 bg-gold/8 px-4 py-3 text-center text-gold">
        <p className="text-[15px] leading-7 font-medium">{FULL_MESSAGE}</p>
        <p className="mt-1 text-sm leading-7">{FULL_MESSAGE_2}</p>
      </div>
      <p className="mt-3 text-center text-sm leading-7 text-muted-foreground">{FULL_DONATE_TEXT}</p>
      <Button size="xl" className="mt-2.5 flex h-10 w-full text-sm sm:mt-3 sm:h-12 sm:text-base" render={<a href="https://daramet.com/decomysofreh" target="_blank" rel="noopener noreferrer" />}>
        دونیت
      </Button>
      <SocialButtons />
    </div>
  )
}

function HourlyFull({ retryAt, className }: { retryAt: number | null; className?: string }) {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const remain = retryAt && now !== null ? Math.max(0, Math.ceil((retryAt - now) / 1000)) : null
  const mm = remain !== null ? Math.floor(remain / 60) : null
  const ss = remain !== null ? remain % 60 : null
  return (
    <div className={className}>
      <div className="rounded-xl border border-gold/40 bg-gold/8 px-4 py-3 text-center text-gold">
        <p className="text-[15px] leading-7 font-medium">ظرفیت این ساعت تکمیله.</p>
        {remain !== null && remain > 0 && (
          <p className="mt-1 text-sm leading-7">
            حدود{" "}
            <span className="font-bold tabular-nums" suppressHydrationWarning>
              {fa(mm ?? 0)}:{String(ss ?? 0).padStart(2, "0").replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)])}
            </span>{" "}
            دیگه دوباره باز می‌شه.
          </p>
        )}
      </div>
      <p className="mt-3 text-center text-sm leading-7 text-muted-foreground">{FULL_DONATE_TEXT}</p>
      <Button size="xl" className="mt-2.5 flex h-10 w-full text-sm sm:mt-3 sm:h-12 sm:text-base" render={<a href="https://daramet.com/decomysofreh" target="_blank" rel="noopener noreferrer" />}>
        دونیت
      </Button>
      <SocialButtons />
    </div>
  )
}

function ReferralNotice({ remaining, className }: { remaining: number | null; className?: string }) {
  if (remaining === null) return null
  return (
    <p className={cn("rounded-xl border border-gold/40 bg-gold/8 px-4 py-2.5 text-center text-sm leading-6 text-gold", className)}>
      {remaining > 0 ? (
        <>
          با لینک رفرال اومدی؛ <span className="font-bold tabular-nums">{fa(remaining)}</span> جای ساخت سفره برات مونده.
        </>
      ) : (
        "ظرفیت این لینک رفرال تموم شده."
      )}
    </p>
  )
}

export function Landing({ unlockAt }: { unlockAt: number }) {
  // The home page is a cached static shell, so capacity comes from the
  // browser: ask /api/status on mount and every 30s. null = not known yet,
  // the call to action stays disabled for that first moment.
  const [full, setFull] = useState<boolean | null>(null)
  const [hourlyFull, setHourlyFull] = useState(false)
  const [retryAt, setRetryAt] = useState<number | null>(null)
  // admin referral link state from /api/status: slots left on the code
  const [referralRemaining, setReferralRemaining] = useState<number | null>(null)
  // paid sales toggle from /api/status; closed hides the decor showcase
  const [paidEnabled, setPaidEnabled] = useState(true)
  const f = useCreateForm()
  const applyStatus = useCallback((d: { full?: boolean; hourlyFull?: boolean; retryAt?: number; paidEnabled?: boolean; referral?: { valid?: boolean; remaining?: number } }) => {
    if (typeof d.paidEnabled === "boolean") setPaidEnabled(d.paidEnabled)
    setFull(!!d.full)
    setHourlyFull(!!d.hourlyFull)
    setRetryAt(typeof d.retryAt === "number" ? d.retryAt : null)
    setReferralRemaining(d.referral && typeof d.referral.remaining === "number" ? d.referral.remaining : null)
  }, [])
  const statusUrl = useCallback(() => {
    const params = new URLSearchParams()
    const refHost = captureRefHost()
    if (refHost) params.set("refHost", refHost)
    if (f.ref) params.set("ref", f.ref)
    const q = params.toString()
    return q ? "/api/status?" + q : "/api/status"
  }, [f.ref])
  useEffect(() => {
    let live = true
    const check = () =>
      fetch(statusUrl(), { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => live && applyStatus(d))
        .catch(() => live && setFull((v) => v ?? false))
    check()
    const t = setInterval(check, 30_000)
    return () => {
      live = false
      clearInterval(t)
    }
  }, [statusUrl, applyStatus])
  // When the hourly countdown runs out, recheck right away instead of
  // leaving the full box up until the next 30s poll.
  useEffect(() => {
    if (!retryAt) return
    let cancelled = false
    let t: ReturnType<typeof setTimeout>
    const check = () => {
      fetch(statusUrl(), { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          if (cancelled) return
          applyStatus(d)
          // Still full but the server time is already past (clock skew or
          // the freed slot was taken): keep rechecking instead of leaving
          // a stuck zero countdown until the 30s poll.
          if (d.hourlyFull && (!d.retryAt || d.retryAt <= Date.now() + 1000)) {
            t = setTimeout(check, 2000)
          }
        })
        .catch(() => {
          if (!cancelled) t = setTimeout(check, 2000)
        })
    }
    const wait = retryAt - Date.now()
    t = setTimeout(check, wait > 0 ? wait + 300 : 2000)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [retryAt, statusUrl, applyStatus])
  const [open, setOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menuOpen) return
    const close = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false)
    }
    document.addEventListener("pointerdown", close)
    document.addEventListener("keydown", esc)
    return () => {
      document.removeEventListener("pointerdown", close)
      document.removeEventListener("keydown", esc)
    }
  }, [menuOpen])
  const [loginOpen, setLoginOpen] = useState(false)
  const [mine, setMine] = useState<Mine | null | undefined>(undefined)
  const [showForm, setShowForm] = useState(false)
  const [passwordStep, setPasswordStep] = useState(false)
  const [decorStep, setDecorStep] = useState(false)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMine(readMySofreh())
  }, [])
  // decorations come after the password: once the sofreh exists,
  // show the showcase once before handing over the link
  useEffect(() => {
    if (f.made && paidEnabled) setDecorStep(true)
  }, [f.made, paidEnabled])

  const uploaded = f.tab === "upload" && !!f.preview

  return (
    <main className={cn("mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 pt-5 md:pb-10", full ? "pb-[31rem]" : "pb-40")}>
      <header className="flex h-10 items-center justify-between">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold"><Logo className="size-6" />سفره‌مو بچین</a>
        <div className="flex items-center gap-1">
          {!full && (
            <a href="https://daramet.com/decomysofreh" target="_blank" rel="noopener noreferrer" className="px-2 text-sm text-muted-foreground transition hover:text-foreground">
              دونیت
            </a>
          )}
          <Link href="/about" className="px-2 text-sm text-muted-foreground transition hover:text-foreground">
            درباره
          </Link>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label="منو"
              className="inline-flex size-9 items-center justify-center rounded-full text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground"
            >
              <MenuIcon className="size-5" />
            </button>
            {menuOpen && (
              <nav
                role="menu"
                aria-label="منو"
                className="absolute end-0 top-full z-50 mt-1 w-44 overflow-hidden rounded-xl border border-foreground/10 bg-background py-1 shadow-lg"
              >
                {[
                  ["/faq", "سوالات متداول"],
                  ["/privacy", "حریم خصوصی"],
                  ["/contact", "ثبت خرید"],
                ].map(([href, label]) => (
                  <Link
                    key={href}
                    href={href}
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="block px-4 py-2.5 text-sm transition hover:bg-foreground/5"
                  >
                    {label}
                  </Link>
                ))}
              </nav>
            )}
          </div>
        </div>
      </header>
      <div className={cn("flex flex-col md:grid md:flex-1 md:items-center md:gap-10 lg:gap-16", (passwordStep || decorStep) && showForm ? "md:grid-cols-[minmax(0,30rem)] md:justify-center" : "md:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]")}>
      <div className={cn("order-2", (passwordStep || decorStep) && showForm && "md:hidden")}>
        <SampleBoard design={uploaded ? "upload" : f.carpet} imageSrc={uploaded ? f.preview : null}
          editing={showForm || open || !!f.made} />
      {full === false && !showForm && !f.made && <HomeSocial />}
      </div>
      <div className="md:order-1">
      <div className="vt-panel hidden md:block">
        <div className="mt-6 md:mt-0">
          {showForm || f.made ? (
            <>
              {!f.made && (
                <button type="button" onClick={() => swap("panel-out", () => passwordStep ? setPasswordStep(false) : setShowForm(false))} className="mb-5 inline-flex items-center gap-1 text-sm text-muted-foreground transition hover:text-foreground">
                  <ArrowRightIcon className="size-4" />
                  بازگشت
                </button>
              )}
              <InlineCreate f={f} unlockAt={unlockAt} passwordStep={passwordStep} setPasswordStep={setPasswordStep} decorStep={decorStep} setDecorStep={setDecorStep} />
            </>
          ) : (
            <>
              <LandingIntro unlockAt={unlockAt} />
              <div className="mt-8 space-y-3">
                <ReferralNotice remaining={referralRemaining} className="max-w-xs" />
                {full ? (
                  hourlyFull ? (
                    <HourlyFull retryAt={retryAt} className="max-w-xs" />
                  ) : (
                    <FullCapacity className="max-w-xs" />
                  )
                ) : (
                  <Button size="xl" className="w-full max-w-xs" disabled={full === null} onClick={() => swap("panel-in", () => setShowForm(true))}>
                    سفره بنداز
                  </Button>
                )}
                {mine === undefined ? null : mine ? (
                  <Button size="xl" variant="secondary" className="w-full max-w-xs" render={<Link href={"/s/" + mine.id + "/owner"} />}>
                    سفره‌ی من
                  </Button>
                ) : (
                  <Button size="xl" variant="secondary" className="w-full max-w-xs" onClick={() => setLoginOpen(true)}>
                    ورود به سفره
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="md:hidden">
          <LandingIntro unlockAt={unlockAt} />
          <ReferralNotice remaining={referralRemaining} className="mt-4" />
      </div>
      </div>
      </div>
      <div className={cn("fixed inset-x-0 bottom-0 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] md:hidden", full ? "bg-background" : "bg-background/95")}>
          <div className="mx-auto flex w-full max-w-md flex-col gap-2.5">
          {full ? (
            hourlyFull ? (
              <HourlyFull retryAt={retryAt} className="w-full" />
            ) : (
              <FullCapacity className="w-full" />
            )
          ) : (
            <Button size="xl" className="flex w-full" disabled={full === null} onClick={() => setOpen(true)}>
              سفره بنداز
            </Button>
          )}
          {mine === undefined ? null : mine ? (
            <Button size="xl" variant="secondary" className="flex w-full" render={<Link href={"/s/" + mine.id + "/owner"} />}>
              سفره‌ی من
            </Button>
          ) : (
            <Button size="xl" variant="secondary" className="flex w-full" onClick={() => setLoginOpen(true)}>
              ورود به سفره
            </Button>
          )}
          </div>
        </div>
      <CreateDrawer open={open} onOpenChange={setOpen} unlockAt={unlockAt} f={f} paidEnabled={paidEnabled} />
      <Drawer open={loginOpen} onOpenChange={setLoginOpen}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          <DrawerHeader>
            <DrawerTitle className="text-xl">ورود به سفره</DrawerTitle>
            <DrawerDescription>با نام کاربری و رمزت وارد شو؛ نام کاربری نداری؟ لینک سفره‌ت رو بچسبون. بعد از ورود، ساعت ۶ غروب شب یلدا نامه‌ها پایین سفره‌ات باز می‌شن.</DrawerDescription>
          </DrawerHeader>
          <DrawerPanel>
            <UsernameLogin idPrefix="home-" bare />
          </DrawerPanel>
        </DrawerPopup>
      </Drawer>
    </main>
  )
}

// Memoized, thumbnails are pre-rendered images: form typing re-renders the
// landing tree, and inline carpet SVGs made the sheet heavy to open and type in.
const DesignPicker = memo(function DesignPicker({ carpet, onPick }: { carpet: CarpetKey; onPick: (k: CarpetKey) => void }) {
  const track = useRef<HTMLDivElement>(null)
  const keys = Object.keys(CARPETS) as CarpetKey[]
  const scroll = (dir: 1 | -1) => track.current?.scrollBy({ left: dir * (track.current.clientWidth * 0.8), behavior: "smooth" })
  return (
    <div className="relative">
      <div ref={track} className="flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="طرح‌های فرش">
        {keys.map((k) => (
          <button key={k} type="button" onClick={() => onPick(k)} aria-pressed={carpet === k} aria-label={CARPETS[k]} className="group w-[38%] shrink-0 snap-center space-y-1.5 text-center outline-none sm:w-[30%]">
            <span className={cn("block overflow-hidden rounded-lg ring-2 ring-transparent ring-offset-2 ring-offset-background transition", carpet === k ? "ring-gold" : "opacity-75 group-hover:opacity-100")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={designImage(k, 240)} width={240} height={320} alt="" className="block aspect-[3/4] w-full" draggable={false} />
            </span>
            <span className={cn("block text-xs", carpet === k ? "font-bold text-foreground" : "text-muted-foreground")}>{CARPETS[k]}</span>
          </button>
        ))}
      </div>
      <button type="button" onClick={() => scroll(1)} aria-label="طرح‌های قبلی" className="absolute top-[calc(50%-11px)] -right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-foreground/10 bg-background/90 shadow backdrop-blur transition hover:bg-muted"><ChevronRightIcon className="size-5" /></button>
      <button type="button" onClick={() => scroll(-1)} aria-label="طرح‌های بعدی" className="absolute top-[calc(50%-11px)] -left-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-foreground/10 bg-background/90 shadow backdrop-blur transition hover:bg-muted"><ChevronLeftIcon className="size-5" /></button>
    </div>
  )
})

function CreateFields({ f, idPrefix }: { f: Form; idPrefix: string }) {
  const id = (n: string) => idPrefix + n
  const { setCarpet } = f
  const pickCarpet = useCallback((k: CarpetKey) => swap("carpet", () => setCarpet(k)), [setCarpet])
  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={id("name")}>اسمت</Label>
        <Input id={id("name")} name="name" required maxLength={LIMITS.name} value={f.name} onChange={(e) => f.setName(e.target.value)} placeholder="مثلاً تارا" className="h-11 text-base" autoComplete="given-name" />
      </div>
      <div className="space-y-2">
        <Label htmlFor={id("username")}>نام کاربری</Label>
        <Input id={id("username")} name="username" required dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={5} maxLength={30} value={f.username} onChange={(e) => f.setUsername(e.target.value)} placeholder="tara_2026" className="h-11 text-left text-base" aria-invalid={f.usernameState === "taken" || f.usernameState === "invalid"} />
        <p className={"text-xs leading-6 " + (f.usernameState === "available" ? "text-green-600" : f.usernameState === "taken" || f.usernameState === "invalid" ? "text-destructive" : "text-muted-foreground")}>
          {f.usernameState === "checking" ? "دارم چک می‌کنم…" : f.usernameState === "available" ? "این نام کاربری آزاده ✓" : f.usernameState === "taken" ? "این نام کاربری گرفته شده." : f.usernameState === "invalid" ? "۵ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا آندرلاین." : "خودت انتخابش کن؛ بعداً با همین نام کاربری و رمزت وارد می‌شی."}
        </p>
      </div>
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="absolute h-0 w-0 opacity-0" />
      <Tabs value={f.tab} onValueChange={(v) => swap("carpet", () => f.setTab(v as typeof f.tab))}>
        <TabsList className="w-full">
          <TabsTrigger value="carpet" className="flex-1">طرح فرش</TabsTrigger>
          <TabsTrigger value="upload" className="flex-1">عکس خودم</TabsTrigger>
        </TabsList>
        <TabsContent value="carpet" className="pt-3">
          <DesignPicker carpet={f.carpet} onPick={pickCarpet} />
        </TabsContent>
        <TabsContent value="upload" className="pt-3">
          <label className="flex cursor-pointer items-center gap-4 rounded-xl border border-dashed border-input p-3 transition hover:bg-muted">
            {f.preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={f.preview} alt="" className="aspect-[3/4] w-16 rounded-md object-cover" />
            ) : (
              <span className="flex aspect-[3/4] w-16 items-center justify-center rounded-md bg-muted">
                <ImageUpIcon className="size-6 text-muted-foreground" />
              </span>
            )}
            <span className="space-y-1">
              <span className="block text-[15px] font-medium">{f.file ? "عوض کردن عکس" : "انتخاب عکس سفره"}</span>
              <span className="block text-xs text-muted-foreground">JPG، PNG یا WebP تا ۲ مگابایت</span>
            </span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => swap("carpet", () => f.setFile(e.target.files?.[0] ?? null))} />
          </label>
          <p className="mt-2 text-xs leading-6 text-muted-foreground">مسئولیت تمامی تصاویر آپلودشده به عهده‌ی خود کاربره و سایت هیچ مسئولیتی در قبالشون نداره.</p>
        </TabsContent>
      </Tabs>
    </>
  )
}

function CreateDone({ made, unlockAt, button = true }: { made: Mine; unlockAt: number; button?: boolean }) {
  const origin = typeof window === "undefined" ? "" : location.origin
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <LinkBox url={origin + "/s/" + made.id} label="کپی لینک سفره" />
        <ShareButton name={made.name} url={origin + "/s/" + made.id} card={made.design ? { design: made.design, imageSrc: made.imageSrc, items: [], count: 0 } : undefined} className="w-full" />
      </div>
      <div className="space-y-2 rounded-xl border border-gold/40 bg-gold/8 p-4">
        <p className="text-[15px] font-bold text-gold">صفحه‌ی مخصوص خودت</p>
        <p className="text-sm leading-6 text-foreground/90">
          پیام‌ها از غروب {jalali(unlockAt)}، شب یلدا، توی <span dir="ltr" className="font-mono text-[13px]">{"/s/" + made.id + "/owner"}</span> با رمزی که گذاشتی برات باز می‌شن.
        </p>
        <LinkBox url={origin + "/s/" + made.id + "/owner"} label="کپی لینک صفحه‌ی خودت" />
        <p className="text-sm leading-6 text-foreground/90">اگه رمز رو فراموش کنی، راهی برای پس گرفتنش نیست. یه جای امن نگهش دار.</p>
      </div>
      {button && (
        <Button size="xl" variant="outline" className="w-full" render={<Link href={"/s/" + made.id + "/owner"} />}>
          برو به سفره‌ام
        </Button>
      )}
    </div>
  )
}


// Ad-like showcase of the paid decorations, shown once after the
// sofreh is created (password already taken) and before the link.
// It never blocks: both buttons continue to the link, and buying
// happens from the owner آراستنی‌ها tab.
function DecorShowcase({ f, onContinue }: { f: Form; onContinue: () => void }) {
  const [preview, setPreview] = useState<"snow" | "cat" | "both">("both")
  const uploaded = f.tab === "upload" && !!f.preview
  const flakes = [8, 18, 27, 36, 45, 54, 63, 72, 81, 90, 13, 32, 50, 68, 86, 23, 41, 59, 77]
  return (
    <div className="space-y-4">
      <div className="text-center">
        <p className="text-xs font-bold text-gold">آراستنی‌های سفره</p>
        <h2 id="inline-decor-title" className="mt-1 text-2xl font-extrabold">سفره‌ت رو قشنگ‌تر کن</h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">برف روی سفره‌ت بباره یا یه گربهٔ پشمالو یه گوشه‌ش بخوابه. مهمون‌ها هم می‌بیننش.</p>
      </div>
      <div className="relative mx-auto w-full max-w-[300px]">
        {(preview === "cat" || preview === "both") && (
          <span className="absolute -top-9 start-[16%] z-10 block w-20 drop-shadow-[0_6px_10px_rgba(0,0,0,0.45)]" aria-hidden>
            <CatArt />
          </span>
        )}
        <Board design={uploaded ? "upload" : f.carpet} imageSrc={uploaded ? f.preview : null} className="w-full shadow-[0_0_55px_-14px_var(--gold)]" />
        {(preview === "snow" || preview === "both") && (
          <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]" aria-hidden>
            {flakes.map((left, i) => (
              <span key={i} className="absolute rounded-full bg-white/90" style={{ left: left + "%", top: ((i * 37) % 92) + "%", width: 3 + (i % 3), height: 3 + (i % 3), opacity: 0.45 + (i % 4) * 0.14 }} />
            ))}
          </span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-xl border bg-muted/40 p-1" role="radiogroup" aria-label="پیش‌نمایش آراستنی">
        {([["both", "هر دو"], ["snow", "برف ❄️"], ["cat", "گربه"]] as const).map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={preview === v} onClick={() => setPreview(v)}
            className={cn("h-9 cursor-pointer rounded-lg text-sm font-bold transition-colors", preview === v ? "bg-gold text-black shadow" : "text-muted-foreground hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-2.5">
        <div className="flex items-center gap-3.5 rounded-2xl border-2 border-gold bg-gold/15 p-3.5 shadow-[0_0_35px_-12px_var(--gold)]">
          <span className="relative grid size-11 shrink-0 place-items-center rounded-xl border border-gold/50 bg-gold/15 px-1"><span className="block w-9"><CatArt /></span><SnowflakeIcon className="absolute -end-1.5 -top-1.5 size-4 text-white drop-shadow" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold">هر دو با هم ❄️🐱</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">برف و گربهٔ پشمالو با هم؛ {fa(SNOW_PRICE + CAT_PRICE - DECOR_BUNDLE_PRICE)} تومان ارزون‌تر از خرید جدا.</p>
          </div>
          <span className="shrink-0 text-left"><span className="block text-xs text-muted-foreground line-through">{fa(SNOW_PRICE + CAT_PRICE)}</span><span className="block text-base font-extrabold text-[#e7b45a]">{fa(DECOR_BUNDLE_PRICE)} تومان</span></span>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-gold/35 bg-gold/8 p-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-gold/35 bg-gold/10 text-gold"><SnowflakeIcon className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">برف روی سفره ❄️</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">روی کل صفحه سفره‌ت برف می‌باره و روی لبهٔ دکمه‌ها می‌شینه.</p>
          </div>
          <span className="shrink-0 text-sm font-bold text-[#e7b45a]">{fa(SNOW_PRICE)} تومان</span>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-gold/35 bg-gold/8 p-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-gold/35 bg-gold/10 px-1"><span className="block w-9"><CatArt /></span></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">گربهٔ پشمالو</p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">یه گوشهٔ صفحهٔ مهمون‌ها خوابیده؛ می‌تونن نازش کنن و جابه‌جاش کنن.</p>
          </div>
          <span className="shrink-0 text-sm font-bold text-[#e7b45a]">{fa(CAT_PRICE)} تومان</span>
        </div>
      </div>
      <p className="text-center text-xs leading-5 text-muted-foreground">سفره‌ت ساخته شد. خریدش از تب «آراستنی‌ها»ی صفحهٔ خودته. هزینه‌ش برای سایته.</p>
      <div className="flex gap-3">
        <Button type="button" size="xl" variant="outline" className="flex-1" onClick={onContinue}>فعلاً نه</Button>
        <Button type="button" size="xl" className="flex-[2]" onClick={onContinue}>گرفتن لینک سفره</Button>
      </div>
    </div>
  )
}

function PasswordForm({ f, back, idPrefix, inline = false }: { f: Form; back: () => void; idPrefix: string; inline?: boolean }) {
  const id = (n: string) => idPrefix + n
  const checks = passwordChecks(f.password)
  const allOk = checks.every((c) => c.ok)
  const matches = f.password.length > 0 && f.password === f.password2
  return (
    <form noValidate onSubmit={f.submit} className="space-y-5">
      <p className="rounded-xl border border-gold/40 bg-gold/8 p-4 text-sm leading-6">
        این رمز رو نگه دار؛ شب یلدا برای باز کردن نامه‌ها لازمش داری و اگه گمش کنی نامه‌ها باز نمی‌شن.
        {" "}<strong>اگه گمش کنی راهی برای بازیابی رمز نیست.</strong>
      </p>
      <div className={inline ? "space-y-5" : "grid grid-cols-2 gap-3"}>
        <div className="space-y-2">
          <Label htmlFor={id("password")}>رمز صفحه‌ی خودت</Label>
          <Input id={id("password")} name="password" type="password" required minLength={8} maxLength={200} autoComplete="new-password" value={f.password} onChange={(e) => f.setPassword(e.target.value)} className="h-11 text-base" />
        </div>
        <div className="space-y-2">
          <Label htmlFor={id("password2")}>تکرار رمز</Label>
          <Input id={id("password2")} name="password2" type="password" required minLength={8} maxLength={200} autoComplete="new-password" value={f.password2} onChange={(e) => f.setPassword2(e.target.value)} className="h-11 text-base" />
        </div>
      </div>
      <PasswordChecklist password={f.password} password2={f.password2} />
      <div className="flex gap-3">
        <Button type="button" size="xl" variant="outline" disabled={f.busy} onClick={back}>برگشت</Button>
        <Button type="submit" size="xl" className="flex-1" loading={f.busy} disabled={f.busy || !allOk || !matches}>ساختن سفره</Button>
      </div>
    </form>
  )
}

function InlineCreate({ f, unlockAt, passwordStep, setPasswordStep, decorStep, setDecorStep }: { f: Form; unlockAt: number; passwordStep: boolean; setPasswordStep: (v: boolean) => void; decorStep: boolean; setDecorStep: (v: boolean) => void }) {
  if (f.made && decorStep) {
    return (
      <section className="stagger space-y-5" aria-labelledby="inline-decor-title">
        <DecorShowcase f={f} onContinue={() => swap("panel-in", () => setDecorStep(false))} />
      </section>
    )
  }
  if (f.made) {
    return (
      <section className="space-y-5" aria-labelledby="inline-done-title">
        <div>
          <h2 id="inline-done-title" className="text-2xl font-extrabold">سفره‌ات آماده‌ست</h2>
          <p className="mt-1 text-[15px] leading-7 text-muted-foreground">این لینک رو برای دوستات بفرست تا سفره‌ات رو بچینن.</p>
        </div>
        <CreateDone made={f.made} unlockAt={unlockAt} />
      </section>
    )
  }
  if (passwordStep) {
    return (
      <section className="stagger space-y-5" aria-labelledby="inline-password-title">
        <h2 id="inline-password-title" className="text-2xl font-extrabold">رمز سفره‌ت</h2>
        <PasswordForm f={f} back={() => swap("panel-out", () => setPasswordStep(false))} idPrefix="d-" inline />
      </section>
    )
  }
  return (
    <form noValidate onSubmit={(e) => f.continueToPassword(e, () => swap("panel-in", () => setPasswordStep(true)))} className="stagger space-y-5" aria-labelledby="inline-create-title">
      <h2 id="inline-create-title" className="sr-only">ساختن سفره</h2>
      <CreateFields f={f} idPrefix="d-" />
      <Button type="submit" size="xl" className="w-full">ادامه</Button>
    </form>
  )
}

function CreateDrawer({ open, onOpenChange, unlockAt, f, paidEnabled }: { open: boolean; onOpenChange: (o: boolean) => void; unlockAt: number; f: Form; paidEnabled: boolean }) {
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [decorSeen, setDecorSeen] = useState(false)
  if (f.made && !decorSeen && paidEnabled) {
    return (
      <Drawer key="decor" open={open} onOpenChange={(value) => { if (!value) setDecorSeen(true) }}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          <DrawerPanel>
            <DecorShowcase f={f} onContinue={() => setDecorSeen(true)} />
          </DrawerPanel>
        </DrawerPopup>
      </Drawer>
    )
  }
  if (passwordOpen && !f.made) {
    return (
      <Drawer key="password" open={open} onOpenChange={(value) => { if (!value && !f.busy) setPasswordOpen(false) }}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          <DrawerHeader>
            <DrawerTitle className="text-xl">رمز سفره‌ت</DrawerTitle>
          </DrawerHeader>
          <DrawerPanel>
            <PasswordForm f={f} back={() => setPasswordOpen(false)} idPrefix="" />
          </DrawerPanel>
        </DrawerPopup>
      </Drawer>
    )
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerPopup showBar className="mx-auto max-w-md">
        {f.made ? (
          <>
            <DrawerHeader>
              <DrawerTitle className="text-xl">سفره‌ات آماده‌ست</DrawerTitle>
              <DrawerDescription>این لینک رو برای دوستات بفرست تا سفره‌ات رو بچینن.</DrawerDescription>
            </DrawerHeader>
            <DrawerPanel>
              <CreateDone made={f.made} unlockAt={unlockAt} button={false} />
            </DrawerPanel>
            <DrawerFooter>
              <Button size="xl" className="w-full" render={<Link href={"/s/" + f.made.id + "/owner"} />}>
                برو به سفره‌ام
              </Button>
            </DrawerFooter>
          </>
        ) : (
          <form noValidate onSubmit={(e) => f.continueToPassword(e, () => setPasswordOpen(true))} className="contents">
            <DrawerHeader>
              <DrawerTitle className="text-xl">سفره‌ی تو</DrawerTitle>
              <DrawerDescription>پیام‌ها از غروب {jalali(unlockAt)}، شب یلدا، برات باز می‌شن.</DrawerDescription>
            </DrawerHeader>
            <DrawerPanel className="space-y-5">
              <CreateFields f={f} idPrefix="" />
            </DrawerPanel>
            <DrawerFooter>
              <Button type="submit" size="xl" className="w-full">ادامه</Button>
            </DrawerFooter>
          </form>
        )}
      </DrawerPopup>
    </Drawer>
  )
}
