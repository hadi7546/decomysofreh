"use client"

import { BookOpenIcon, ChevronDownIcon, ChevronLeftIcon, ChevronUpIcon, DownloadIcon, FileDownIcon, AtSignIcon, ClapperboardIcon, GlobeIcon, EyeIcon, EyeOffIcon, HeartIcon, ImageDownIcon, ImageUpIcon, KeyRoundIcon, LanguagesIcon, LinkIcon, LogOutIcon, MicIcon, SnowflakeIcon, PaperclipIcon, PencilIcon, PlayIcon, ScrollTextIcon, SearchIcon, SettingsIcon, Share2Icon, Trash2Icon, VideoIcon, XIcon } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useRef, useState } from "react"

import { AdminSofrehPanel } from "@/components/admin-sofreh-panel"
import { ItemArt } from "@/components/art/items"
import { FalDrawer } from "@/components/guest"
import { FalView } from "@/components/fal"
import { InstallSofreh } from "@/components/install-sofreh"
import { PushNotify, PushPrompt } from "@/components/push-notify"
import { Logo } from "@/components/logo"
import { jalali } from "@/components/landing"
import { ShareButton } from "@/components/share"
import { WalkingCat } from "./walking-cat"
import { VideoPlayer } from "./video-message"
import { VoicePlayer } from "./voice-player"
import { CatArt, CAT_VARIANTS, type CatVariant } from "./cat-art"
import { SnowOverlay } from "@/components/snow"
import { Board, fa, imageSrc, LinkBox, Placed, ThemeBackdrop } from "@/components/sofreh"
import { ThemeVarsProvider } from "@/components/theme-context"
import { Button } from "@/components/ui/button"
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { toastManager } from "@/components/ui/toast"
import { CARPETS, designImage, ITEMS, CAT_POSITIONS, CAT_PRICE, DECOR_BUNDLE_PRICE, SNOW_PRICE, humanSize, type CarpetKey, type CatPosition, type PublicItem, type Sofreh, type SofrehLanguage, type ThemeVars } from "@/lib/catalog"
import { decryptWrappedPkcs8, deriveKeys, open as openSealed, openBytes, isVideoEnc, openVideoBytes, type VideoEnc, openFileBytes, openFileMeta, type AudioEnc, type FileEnc, type FileMeta, type Sealed } from "@/lib/e2e"
import type { Ghazal } from "@/lib/types"
import { clearMySofrehIf, saveMySofrehRecord } from "@/lib/my-sofreh"
import { changePassword, forgetKey, loadKey, ownerAuthKey, ownerLogin, unlockWithPassword } from "@/lib/owner-key"
import { PasswordChecklist, passwordChecks } from "@/components/password-checklist"
import { canRecordVideo, downloadFile, messageImageFilename, messageLink, renderMessageImage, renderVoiceVideo, shareOrDownload, shareTextLink, voiceFilename } from "@/lib/owner-export"
import { cn } from "@/lib/utils"
import { openDaramet } from "@/lib/daramet-open"
import { matchesSearch } from "@/lib/message-search"

type OwnerItem = PublicItem & { message?: string; messageAppend?: string; enc?: Sealed | null; encAppend?: Sealed[] | null; falId?: number | null; videoEnc?: VideoEnc | null; audioEnc?: AudioEnc | null; fileEnc?: FileEnc | null }

// Decrypted media for one letter's PDF export: the photo is painted
// into the page, voice/video/file ride inside the PDF as attachments.
type PdfMedia = {
  photo: Blob | null
  files: { name: string; mime: string; data: Uint8Array; desc: string }[]
  failed: number
}

// The fal endpoint is cheap and cached server-side, but on Yalda night the
// request crosses the saturated frontend; one failed fetch used to leave
// the poem stuck on its loading line forever. Retry a few times.
async function fetchFal(id?: number): Promise<Ghazal | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, attempt * 900))
    const res = await fetch(id ? "/api/fal?id=" + id : "/api/fal").catch(() => null)
    if (res?.ok) return (await res.json().catch(() => null)) as Ghazal | null
  }
  return null
}

// An attached picture is previewed inline; anything else stays a download.
const isImageName = (n: string) => /\.(jpe?g|png|gif|webp|avif|bmp|ico)$/i.test(n)
type Data = { sofreh: Sofreh; unlockAt: number; unlocked: boolean; pages: { sofreh: Sofreh; items: OwnerItem[] }[]; keys: { kdfSalt: string; wrappedKey: string } }

const ONBOARDING_SLIDES = [
  { icon: null, title: "یلدات مبارک", text: "سفره‌ات باز شد. ممنون که سفره‌ات رو به ما سپردی و این شب رو با ما شریک شدی؛ حالا نوبت خوندن حرف‌هاییه که برات چیدن." },
  { icon: BookOpenIcon, title: "یه فال حافظ از طرف ما", text: "قبل از خوندن پیام‌ها، یه فال حافظ مهمون ما باش. می‌خوای ما برات فال بگیریم؟", fal: true },
  { icon: PlayIcon, title: "خواندن پیام‌ها", text: "با دکمه‌ی «خواندن پیام‌ها» از اولین پیام شروع کن و با اسکرول، یکی‌یکی همه رو بخون؛ نامه، عکس، پیام صوتی، پیام ویدیویی و فال حافظ هر مهمون همون‌جا کناره‌ست." },
  { icon: ImageDownIcon, title: "عکس و لینک پیام", text: "روی هر پیام که بزنی می‌تونی ازش عکس بگیری یا لینکش رو برای بقیه بفرستی. هرکی لینک رو داشته باشه همون پیام رو می‌بینه، پس با خیال راحت فقط برای آدمش بفرست." },
  { icon: ScrollTextIcon, title: "ویدیوی پیام صوتی", text: "پیام‌های صوتی رو می‌تونی به ویدیو تبدیل کنی؛ صدای مهمونت با متن نامه و موج صدا، آماده‌ی اشتراک گذاشتن." },
  { icon: FileDownIcon, title: "خروجی PDF نامه‌ها", text: "همه‌ی نامه‌هات رو می‌تونی توی یه PDF با قالب و لوگوی سایت بگیری و پیش خودت نگه داری. دکمه‌ی «خروجی PDF نامه‌ها» پایین سفره‌ست؛ فایل روی همین دستگاه خودت ساخته می‌شه و اگه خواستی می‌تونی روش رمز هم بذاری." },
  { icon: HeartIcon, title: "سفره‌ات پیش توئه", text: "لینک سفره از این به بعد تو «تنظیمات سفره»ست تا صفحه‌ت خلوت بمونه. یلدای گرمی داشته باشی؛ برو سراغ پیام‌ها." },
]

function Onboarding({ name, slide, setSlide, onDone }: { name: string; slide: number; setSlide: (n: number) => void; onDone: () => void }) {
  const last = slide === ONBOARDING_SLIDES.length - 1
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { document.body.style.overflow = prev }
  }, [])
  const scroller = useRef<HTMLDivElement>(null)
  const [fal, setFal] = useState<Ghazal | null>(null)
  const [falBusy, setFalBusy] = useState(false)
  const [falFailed, setFalFailed] = useState(false)
  const [falOpen, setFalOpen] = useState(false)
  const [lockDone, setLockDone] = useState(false)
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const t = setTimeout(() => setLockDone(true), reduced ? 150 : 2300)
    return () => clearTimeout(t)
  }, [])
  const next = () => {
    if (last) return onDone()
    scroller.current?.scrollBy({ left: -scroller.current.clientWidth, behavior: "smooth" })
  }
  async function drawFal() {
    if (falBusy || fal) return
    setFalBusy(true)
    setFalFailed(false)
    const ghazal = await fetchFal()
    setFalBusy(false)
    if (ghazal) { setFal(ghazal); setFalOpen(true) }
    else setFalFailed(true)
  }
  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#0d0a08] text-[#f6eddd]" role="dialog" aria-label="خوش‌آمد شب یلدا">
      {!lockDone && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#0d0a08]" aria-label="باز شدن سفره">
          <svg aria-hidden="true" viewBox="0 0 64 64" fill="none" stroke="#e7b45a" strokeWidth="3" strokeLinecap="round"
            className="onboarding-lock size-40 drop-shadow-[0_0_24px_rgba(231,180,90,0.55)] sm:size-48">
            <path d="M20 31V21a12 12 0 0 1 24 0v10" />
            <rect x="13" y="30" width="38" height="28" rx="7" fill="#17110e" />
            <circle cx="32" cy="42" r="2" fill="#e7b45a" />
            <path d="M32 44v4" />
          </svg>
          <p className="mt-8 text-2xl font-extrabold">سفره‌ات باز شد</p>
        </div>
      )}
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between px-6 pt-6 sm:pt-8">
        <span className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold"><Logo className="size-6" />سفره‌مو بچین</span>
        <button type="button" onClick={onDone} className="text-sm text-[#f6eddd]/70">رد کن</button>
      </div>
      <div
        ref={scroller}
        className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={(e) => setSlide(Math.round(Math.abs(e.currentTarget.scrollLeft) / e.currentTarget.clientWidth))}
      >
        {ONBOARDING_SLIDES.map((s, i) => (
          <section
            key={s.title}
            className={"flex w-full shrink-0 snap-center flex-col items-center justify-center overflow-y-auto px-8 py-8 text-center sm:px-12 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" + (i === 0 ? " onboarding-welcome" : i === slide ? " onboarding-page-in" : "")}
          >
            {s.icon ? <s.icon className={("fal" in s && s.fal ? "size-24 sm:size-32" : "size-16 sm:size-20") + " text-gold"} strokeWidth={1.25} /> : (
<Logo className="size-36 shrink-0 sm:size-44" />
            )}
            <h2 className={(s.icon ? "mt-10" : "mt-12") + ("fal" in s && s.fal ? " text-4xl font-extrabold sm:text-6xl" : " text-3xl font-extrabold sm:text-4xl")}>{i === 0 ? s.title + "، " + name : s.title}</h2>
            <p className={"mt-5 text-[#f6eddd]/80 " + ("fal" in s && s.fal ? "max-w-2xl text-xl leading-10 sm:text-2xl sm:leading-[3rem]" : "max-w-md text-[17px] leading-9 sm:max-w-xl sm:text-lg sm:leading-10")}>{s.text}</p>
            {"fal" in s && s.fal && !fal && (
              <div className="mt-10 flex w-full max-w-xl flex-col gap-3">
                <Button size="xl" className="w-full" loading={falBusy} onClick={drawFal}>
                  <BookOpenIcon />
                  آره، فال بگیرید
                </Button>
                <Button size="xl" variant="outline" className="w-full border-white/25 bg-transparent text-[#f6eddd] hover:bg-white/10" onClick={next}>
                  نه، بریم سراغ پیام‌ها
                </Button>
                {falFailed && <p className="text-sm text-[#f6eddd]/70">فال باز نشد، دوباره امتحان کن.</p>}
              </div>
            )}
            {"fal" in s && s.fal && fal && !falOpen && (
              <Button size="xl" className="mt-10 w-full max-w-xl" onClick={() => setFalOpen(true)}>
                <BookOpenIcon />
                دیدن فال
              </Button>
            )}
          </section>
        ))}
      </div>
      <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-5 px-6 pb-10 sm:pb-12">
        <div className="flex gap-2">
          {ONBOARDING_SLIDES.map((s, i) => (
            <span key={s.title} className={"size-2 rounded-full " + (i === slide ? "bg-gold" : "bg-white/25")} />
          ))}
        </div>
        <Button size="xl" className="w-full max-w-md" onClick={next}>
          {last ? "شروع کنیم" : "بعدی"}
        </Button>
      </div>
      {fal && falOpen && (
        <div className="absolute inset-0 z-20 flex flex-col overflow-hidden bg-[#0d0a08]" role="dialog" aria-label="فال حافظ">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 pt-3 sm:px-10 sm:pt-8">
            <span className="inline-flex items-center gap-2 text-base font-bold text-gold sm:text-lg"><Logo className="size-7" />یه فال حافظ از طرف ما</span>
            <button type="button" onClick={onDone} className="text-sm text-[#f6eddd]/70">رد کن</button>
          </div>
          <div
            className="mx-auto min-h-0 w-full max-w-6xl flex-1 overflow-y-auto px-5 py-3 text-start sm:px-10 sm:py-12"
            style={{ "--foreground": "#f6eddd", "--card": "#17110e", "--muted-foreground": "#cfbea6", "--gold": "#e7b45a", "--border": "rgba(246,237,221,0.16)" } as React.CSSProperties}
          >
            <FalView key={fal.id} ghazal={fal} animate large />
          </div>
          <div className="mx-auto flex w-full max-w-6xl justify-center px-6 pb-4 sm:px-10 sm:pb-10">
            <Button size="xl" className="w-full max-w-xl" onClick={() => { setFalOpen(false); next() }}>
              بعدی
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function Owner({ id, name, themeVars, deletedAt, restoreUntil }: { id: string; name: string; themeVars?: ThemeVars; deletedAt?: number; restoreUntil?: number }) {
  const [data, setData] = useState<Data | "login" | null>(null)
  const [open, setOpen] = useState<OwnerItem | null>(null)
  // the private key lives only in this browser; messages are decrypted here
  const [key, setKey] = useState<CryptoKey | null | undefined>(undefined)
  const [plain, setPlain] = useState<Record<string, string>>({})
  // decrypted voice notes, one blob URL per item, fetched only when the owner taps play
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({})
  const [audioBusy, setAudioBusy] = useState<string | null>(null)
  // sealed attachments: metadata decrypted here, bytes fetched+decrypted on open
  const [fileMetas, setFileMetas] = useState<Record<string, FileMeta>>({})
  const [fileUrls, setFileUrls] = useState<Record<string, string>>({})
  const [fileBusy, setFileBusy] = useState<string | null>(null)
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [logoutBusy, setLogoutBusy] = useState(false)
  const [tab, setTab] = useState<"sofreh" | "arastani" | "settings">("sofreh")
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deletePassword, setDeletePassword] = useState("")
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [preview, setPreview] = useState<"snow" | "cat" | null>(null)
  // paid sales toggle; closed hides buy cards, owned decor stays usable
  const [paidEnabled, setPaidEnabled] = useState(true)
  useEffect(() => {
    fetch("/api/status", { cache: "no-store" }).then((r) => r.json()).then((d) => { if (typeof d.paidEnabled === "boolean") setPaidEnabled(d.paidEnabled) }).catch(() => {})
  }, [])
  const [exportBusy, setExportBusy] = useState<string | null>(null)
  const [exportProgress, setExportProgress] = useState(0)
  const [reelsOpen, setReelsOpen] = useState(false)
  // Search runs here, over the already-decrypted messages; the query
  // and letter text never go to the server.
  const [msgQuery, setMsgQuery] = useState("")
  const reelsRef = useRef<HTMLDivElement>(null)
  const scrollReels = useCallback((dir: 1 | -1) => {
    const el = reelsRef.current
    if (el) el.scrollBy({ top: dir * el.clientHeight, behavior: "smooth" })
  }, [])
  useEffect(() => {
    if (!reelsOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); scrollReels(1) }
      else if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); scrollReels(-1) }
      else if (e.key === "Escape") setReelsOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [reelsOpen, scrollReels])
  // Hafez ghazals for divan items, fetched once per fal id for reels/exports
  const [falMap, setFalMap] = useState<Record<number, Ghazal>>({})
  const [falFailed, setFalFailed] = useState<Record<number, boolean>>({})
  const [readerExpanded, setReaderExpanded] = useState<Record<string, boolean>>({})
  const [tafsirExpanded, setTafsirExpanded] = useState<Record<string, boolean>>({})
  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [onboardingSlide, setOnboardingSlide] = useState(0)

  function startPreview(kind: "snow" | "cat") {
    setPreview(kind)
    setTab("sofreh")
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  // Leave this sofreh on this device: end the session on the server, drop
  // the wrapped key and the saved-sofreh entry, clear any cache storage,
  // then go home. Signing back in needs the password again.
  async function logout(pageIds: string[]) {
    setLogoutBusy(true)
    await fetch("/api/sofreh/" + id + "/owner/logout", { method: "POST" }).catch(() => null)
    await Promise.all(pageIds.map((pid) => forgetKey(pid)))
    clearMySofrehIf(pageIds)
    if ("caches" in window) {
      const keys = await caches.keys().catch(() => [] as string[])
      await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)))
    }
    location.href = "/"
  }

  // Delete the whole sofreh: password again, then the server hides
  // every page. Restorable for one day, then purged for good.
  async function deleteSofreh(pageIds: string[]) {
    setDeleteBusy(true)
    setDeleteError(null)
    const authKey = await ownerAuthKey(id, deletePassword).catch(() => null)
    const res = authKey
      ? await fetch("/api/sofreh/" + id + "/owner/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ authKey }),
        }).catch(() => null)
      : null
    if (!res?.ok) {
      setDeleteBusy(false)
      const d = await res?.json().catch(() => null)
      return setDeleteError(d?.error ?? "حذف نشد، دوباره امتحان کن.")
    }
    // Soft-deleted: keep the key and saved entry so restoring within
    // the grace day is one password away. Reload lands on the
    // restore screen.
    void pageIds
    location.reload()
  }

  // Delete one item from this sofreh (e.g. an offensive one). The
  // drawer asks for confirmation first; the server checks the owner
  // session against the item's sofreh.
  async function deleteItem(it: OwnerItem): Promise<boolean> {
    const res = await fetch("/api/item/" + it.id, { method: "DELETE" }).catch(() => null)
    if (!res?.ok) {
      const d = await res?.json().catch(() => null)
      toastManager.add({ title: d?.error ?? "حذف نشد، دوباره امتحان کن.", type: "error" })
      return false
    }
    setOpen(null)
    toastManager.add({ title: "چیدنی حذف شد.", type: "success" })
    await load()
    return true
  }

  // Fetch and decrypt a voice note here; the plain bytes never leave
  // this device except inside an export the owner asks for.
  async function audioBlob(it: OwnerItem): Promise<Blob | null> {
    if (!key || !it.audioEnc) return null
    const res = await fetch("/api/item/" + it.id + "/audio").catch(() => null)
    if (!res?.ok) return null
    try {
      const bytes = new Uint8Array(await res.arrayBuffer())
      const plainBytes = await openBytes(key, it.audioEnc, bytes)
      return new Blob([plainBytes], { type: it.audioEnc.mime })
    } catch {
      return null
    }
  }

  async function playAudio(it: OwnerItem) {
    if (!key || !it.audioEnc || audioUrls[it.id]) return
    setAudioBusy(it.id)
    const blob = await audioBlob(it)
    setAudioBusy(null)
    if (!blob) return toastManager.add({ title: "صدا باز نشد، دوباره امتحان کن.", type: "error" })
    setAudioUrls((m) => ({ ...m, [it.id]: URL.createObjectURL(blob) }))
  }

  async function loadFile(it: OwnerItem, silent = false): Promise<string | null> {
    if (fileUrls[it.id]) return fileUrls[it.id]
    if (!key || !it.fileEnc || fileBusy === it.id) return null
    setFileBusy(it.id)
    const res = await fetch("/api/item/" + it.id + "/file").catch(() => null)
    if (!res?.ok) {
      setFileBusy(null)
      if (!silent) toastManager.add({ title: "عکس باز نشد، دوباره امتحان کن.", type: "error" })
      return null
    }
    try {
      const bytes = new Uint8Array(await res.arrayBuffer())
      const plainBytes = await openFileBytes(key, it.fileEnc, bytes)
      const meta = fileMetas[it.id] ?? (await openFileMeta(key, it.fileEnc).catch(() => null))
      if (meta) setFileMetas((m) => ({ ...m, [it.id]: meta }))
      const url = URL.createObjectURL(new Blob([plainBytes], { type: meta?.mime || "application/octet-stream" }))
      setFileUrls((m) => ({ ...m, [it.id]: url }))
      setFileBusy(null)
      return url
    } catch {
      if (!silent) toastManager.add({ title: "عکس باز نشد، دوباره امتحان کن.", type: "error" })
    }
    setFileBusy(null)
    return null
  }

  // Attached photo source for reels/exports: sealed photos are decrypted
  // on this device first; legacy plaintext photos load owner-only.
  async function photoSrc(it: OwnerItem): Promise<string | null> {
    if (!it.fileEnc) return it.fileName && isImageName(it.fileName) ? "/api/item/" + it.id + "/file" : null
    if (!key) return null
    const meta = fileMetas[it.id] ?? (await openFileMeta(key, it.fileEnc).catch(() => null))
    if (!meta || !(meta.mime.startsWith("image/") || isImageName(meta.name))) return null
    return loadFile(it)
  }
  const hasPhoto = (it: OwnerItem) =>
    it.fileEnc ? !!(fileMetas[it.id] && (fileMetas[it.id].mime.startsWith("image/") || isImageName(fileMetas[it.id].name))) : !!(it.fileName && isImageName(it.fileName))

  const load = useCallback(async () => {
    const res = await fetch("/api/sofreh/" + id + "/owner", { cache: "no-store" }).catch(() => null)
    if (res?.status === 401) return setData("login")
    if (!res?.ok) return toastManager.add({ title: "اینترنت قطع شد، صفحه رو دوباره باز کن.", type: "error" })
    const d = (await res.json()) as Data
    // Signed in to this sofreh (fresh login or a live session): it becomes
    // the saved sofreh on this device, replacing the previous one. A
    // failed login never reaches here, so it saves nothing.
    saveMySofrehRecord(d.sofreh)
    setData(d)
  }, [id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  useEffect(() => {
    if (typeof data !== "object" || !data?.unlocked) return
    loadKey(id).then((k) => setKey(k ?? null))
  }, [data, id])

  // Yalda-night welcome: once per device, before the owner dives into
  // the unlocked features.
  useEffect(() => {
    if (typeof data !== "object" || !data?.unlocked) return
    if (!localStorage.getItem("yalda-onboarding-v1")) setOnboardingOpen(true)
  }, [data])

  useEffect(() => {
    if (typeof data !== "object" || !data || !key) return
    // Main letter plus any chunks the guest appended later, joined
    // in order; each chunk was sealed separately in the guest browser.
    Promise.all(
      data.pages
        .flatMap((p) => p.items)
        .filter((it) => it.enc || it.encAppend?.length)
        .map(async (it) => {
          const parts: string[] = []
          if (it.enc) parts.push(await openSealed(key, it.enc).catch(() => "این پیام باز نشد."))
          for (const chunk of it.encAppend ?? []) parts.push(await openSealed(key, chunk).catch(() => "این پیام باز نشد."))
          return [it.id, parts.join("\n\n")] as const
        }),
    ).then((pairs) => setPlain(Object.fromEntries(pairs)))
    Promise.all(
      data.pages
        .flatMap((p) => p.items)
        .filter((it) => it.fileEnc)
        .map(async (it) => [it.id, await openFileMeta(key, it.fileEnc!).catch(() => null)] as const),
    ).then((pairs) => setFileMetas(Object.fromEntries(pairs.filter(([, m]) => m)) as Record<string, FileMeta>))
  }, [data, key])

  // Opening a letter with a sealed picture fetches+decrypts it for preview.
  useEffect(() => {
    if (open?.fileEnc && key && !fileUrls[open.id]) void loadFile(open)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key])

  // Reels reading: decrypt attached photos ahead of scrolling to them,
  // one at a time and silently, so a sofreh full of photos does not
  // burst the rate limit or toast errors the owner never asked for.
  useEffect(() => {
    if (!reelsOpen || typeof data !== "object" || !data?.unlocked) return
    let stop = false
    void (async () => {
      for (const it of data.pages.flatMap((pg) => pg.items)) {
        if (stop) return
        if (hasPhoto(it) && it.fileEnc && !fileUrls[it.id]) await loadFile(it, true)
      }
    })()
    return () => { stop = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reelsOpen, data, fileMetas])

  async function falFor(it: OwnerItem): Promise<Ghazal | null> {
    if (!it.falId) return null
    if (falMap[it.falId]) return falMap[it.falId]
    const ghazal = await fetchFal(it.falId)
    if (ghazal) {
      setFalMap((m) => ({ ...m, [ghazal.id]: ghazal }))
      setFalFailed((m) => ({ ...m, [it.falId!]: false }))
    } else {
      setFalFailed((m) => ({ ...m, [it.falId!]: true }))
    }
    return ghazal
  }

  // Reels reading: bring each divan item's ghazal in before it scrolls by.
  useEffect(() => {
    if (!reelsOpen || typeof data !== "object" || !data?.unlocked) return
    const ids = [...new Set(data.pages.flatMap((pg) => pg.items).map((it) => it.falId).filter((v): v is number => !!v))]
    let stop = false
    void (async () => {
      for (const falId of ids.filter((falId) => !falMap[falId])) {
        if (stop) return
        await falFor({ falId } as OwnerItem)
      }
    })()
    return () => { stop = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reelsOpen, data])

  if (deletedAt) return <Restore id={id} name={name} restoreUntil={restoreUntil ?? deletedAt + 24 * 60 * 60 * 1000} themeVars={themeVars} />

  if (data === null)
    return (
      <ThemeVarsProvider vars={themeVars}>
      <main className={"flex min-h-dvh items-center justify-center" + (themeVars ? " isolate" : "")} style={themeVars as React.CSSProperties}>
        {themeVars && <ThemeBackdrop />}
        <Spinner className="size-6 text-muted-foreground" />
      </main>
      </ThemeVarsProvider>
    )
  if (data === "login") return <Login id={id} name={name} onDone={load} themeVars={themeVars} />

  const { sofreh, unlocked, unlockAt } = data
  const pages = data.pages.map((p) => ({
    sofreh: p.sofreh,
    items: p.items.map((it) =>
      it.enc || it.encAppend?.length
        ? { ...it, message: plain[it.id] ?? "این پیام هنوز باز نشده." }
        : it.messageAppend
          ? { ...it, message: [it.message, it.messageAppend].filter(Boolean).join("\n\n") }
          : it,
    ),
  }))
  const items = pages.flatMap((p) => p.items)
  const searching = unlocked && msgQuery.trim().length > 0
  const visibleItems = searching ? items.filter((it) => matchesSearch(msgQuery, it.guest, it.message, ITEMS[it.kind])) : items
  // The reader follows the same list the owner sees: filtered while
  // searching, everything otherwise. Its counter uses this length.
  const readerItems = visibleItems
  // Username is the user's, stored on the first page; a continuation page
  // opening must not prompt for it again.
  const username = sofreh.username ?? pages.find((p) => p.sofreh.username)?.sofreh.username ?? null
  const needsKey = unlocked && key === null && items.some((it) => it.enc || it.fileEnc)
  const shareUrl = location.origin + "/s/" + sofreh.id

  // Exports after unlock, all rendered on this device from the already
  // decrypted letters: picture, link and voice video.
  const cardFor = (it: OwnerItem) => ({ sofrehName: sofreh.name, guest: it.guest, kind: it.kind, message: it.message ?? "" })
  const cardWithFal = async (it: OwnerItem) => {
    const ghazal = await falFor(it)
    return { ...cardFor(it), fal: ghazal ? { title: ghazal.title, couplets: ghazal.couplets, summary: ghazal.summary } : null }
  }

  async function exportMessageImage(it: OwnerItem) {
    if (exportBusy) return
    setExportBusy("image:" + it.id)
    const file = await renderMessageImage({ ...(await cardWithFal(it)), photoSrc: await photoSrc(it) })
    setExportBusy(null)
    if (!file) return toastManager.add({ title: "عکس ساخته نشد، دوباره امتحان کن.", type: "error" })
    downloadFile(new File([file], messageImageFilename(it.guest, it.id), { type: file.type }))
    toastManager.add({ title: "عکس پیام دانلود شد.", type: "success" })
  }

  async function exportMessageLink(it: OwnerItem) {
    const url = messageLink(location.origin, await cardWithFal(it))
    const result = await shareTextLink(url, "پیام " + it.guest).catch(() => null)
    if (result === "copied") toastManager.add({ title: "لینک پیام کپی شد. هرکی لینک رو داشته باشه پیام رو می‌بینه.", type: "success" })
  }

  async function exportVoiceVideo(it: OwnerItem) {
    if (exportBusy) return
    if (!canRecordVideo()) return toastManager.add({ title: "این مرورگر ویدیو ساختن رو پشتیبانی نمی‌کنه.", type: "error" })
    setExportBusy("voice:" + it.id)
    setExportProgress(0)
    const blob = await audioBlob(it)
    const file = blob ? await renderVoiceVideo({ ...(await cardWithFal(it)), photoSrc: await photoSrc(it), design: sofreh.design, imageSrc: imageSrc(sofreh) }, blob, setExportProgress) : null
    setExportBusy(null)
    if (!file) return toastManager.add({ title: "ویدیوی صدا ساخته نشد، دوباره امتحان کن.", type: "error" })
    await shareOrDownload(file, "پیام صوتی " + it.guest)
  }

  async function downloadAudio(it: OwnerItem) {
    if (exportBusy || !it.audioEnc) return
    setExportBusy("audio:" + it.id)
    const blob = audioUrls[it.id]
      ? await fetch(audioUrls[it.id]).then((r) => r.blob()).catch(() => null)
      : await audioBlob(it)
    setExportBusy(null)
    if (!blob) return toastManager.add({ title: "صدا دانلود نشد، دوباره امتحان کن.", type: "error" })
    downloadFile(new File([blob], voiceFilename(it.guest, it.audioEnc.mime, it.id), { type: blob.type || it.audioEnc.mime }))
    toastManager.add({ title: "صدا دانلود شد.", type: "success" })
  }

  // Fetch + decrypt one letter's media for the PDF export, on this
  // device only. Each piece that fails is counted and skipped; the
  // letter itself still exports.
  async function pdfMedia(it: OwnerItem): Promise<PdfMedia> {
    const out: PdfMedia = { photo: null, files: [], failed: 0 }
    if (it.audioEnc) {
      const blob = await audioBlob(it)
      if (blob) {
        // A webm/opus attachment has no player in most PDF readers,
        // so the voice rides as MP3; if transcoding fails the
        // original is embedded and counted in the failure toast.
        const mp3 = it.audioEnc.mime.includes("mpeg") ? null : await import("@/lib/voice-mp3").then((m) => m.voiceToMp3(blob)).catch(() => null)
        if (mp3) out.files.push({ name: voiceFilename(it.guest, "audio/mpeg", it.id), mime: "audio/mpeg", data: mp3, desc: "پیام صوتی " + it.guest })
        else {
          out.files.push({ name: voiceFilename(it.guest, it.audioEnc.mime, it.id), mime: it.audioEnc.mime, data: new Uint8Array(await blob.arrayBuffer()), desc: "پیام صوتی " + it.guest })
          if (!it.audioEnc.mime.includes("mpeg")) out.failed++
        }
      } else out.failed++
    }
    if (key && isVideoEnc(it.videoEnc)) {
      try {
        const res = await fetch("/api/item/" + it.id + "/video")
        if (!res.ok) throw new Error()
        const bytes = await openVideoBytes(key, it.videoEnc, new Uint8Array(await res.arrayBuffer()))
        const ext = it.videoEnc.mime.includes("mp4") ? "mp4" : "webm"
        const name = messageImageFilename(it.guest, it.id).replace(/^پیام-/, "پیام-ویدیویی-").replace(/\.png$/, "." + ext)
        out.files.push({ name, mime: it.videoEnc.mime, data: bytes, desc: "پیام ویدیویی " + it.guest })
      } catch {
        out.failed++
      }
    } else if (isVideoEnc(it.videoEnc)) out.failed++
    if (it.fileEnc || it.fileName) {
      try {
        let bytes: Uint8Array<ArrayBuffer>
        let meta: FileMeta | null = fileMetas[it.id] ?? null
        if (it.fileEnc) {
          if (!key) throw new Error()
          const res = await fetch("/api/item/" + it.id + "/file")
          if (!res.ok) throw new Error()
          bytes = await openFileBytes(key, it.fileEnc, new Uint8Array(await res.arrayBuffer()))
          meta = meta ?? (await openFileMeta(key, it.fileEnc).catch(() => null))
        } else {
          // Legacy plaintext attachment, owner-only endpoint.
          const res = await fetch("/api/item/" + it.id + "/file")
          if (!res.ok) throw new Error()
          bytes = new Uint8Array(await res.arrayBuffer())
          meta = { name: it.fileName!, mime: res.headers.get("content-type") || "application/octet-stream", size: bytes.length }
        }
        const name = meta?.name || "file"
        const mime = meta?.mime || "application/octet-stream"
        if (mime.startsWith("image/") || isImageName(name)) out.photo = new Blob([bytes], { type: mime })
        else out.files.push({ name, mime, data: bytes, desc: "فایل " + it.guest })
      } catch {
        out.failed++
      }
    }
    return out
  }

  // No username yet: the sofreh itself stays hidden behind a blocking
  // bottom sheet until the owner picks one. Nothing of the board, the
  // items or the share link renders before that; the only way out
  // besides picking a username is logging out.
  if (!username)
    return (
      <ThemeVarsProvider vars={themeVars}>
        <main className={"mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 pt-5 pb-12" + (themeVars ? " isolate" : "")} style={themeVars as React.CSSProperties}>
          {themeVars && <ThemeBackdrop />}
          <header className="flex h-10 items-center">
            <span className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
              <Logo className="size-6" />
              سفره‌مو بچین
            </span>
          </header>
          <Drawer
            open
            disablePointerDismissal
            onOpenChange={(_open, details) => details.cancel()}
          >
            <DrawerPopup className="mx-auto max-w-md">
              <DrawerHeader>
                <DrawerTitle className="text-xl">یه نام کاربری برای خودت انتخاب کن</DrawerTitle>
                <DrawerDescription className="text-[15px] leading-7">
                  سفره‌ت سر جاشه و پیام‌هات پاک نشدن. برای ادامه یه نام کاربری انتخاب کن؛ بعداً با همین نام کاربری و رمزت وارد می‌شی.
                </DrawerDescription>
              </DrawerHeader>
              <DrawerPanel className="space-y-3 pb-6">
                <UsernameClaim id={id} initial={null} prompt bare />
                <Button
                  variant="ghost"
                  size="lg"
                  className="w-full text-muted-foreground"
                  loading={logoutBusy}
                  onClick={() => logout([id, ...data.pages.map((p) => p.sofreh.id)])}
                >
                  <LogOutIcon />
                  خروج از سفره
                </Button>
              </DrawerPanel>
            </DrawerPopup>
          </Drawer>
        </main>
      </ThemeVarsProvider>
    )

  const effectsFields = (
    <div className="grid gap-3">
      {paidEnabled && !sofreh.catPaid && !sofreh.snowPaid && (
        <PaidEffect kind="bundle" id={id} paid={false} enabled={false} onPreview={() => startPreview("snow")} onChanged={() => {
          setPreview(null)
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, catPaid: true, cat: true, snowPaid: true, snowEnabled: true, snow: true }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, catPaid: true, cat: true, snowPaid: true, snowEnabled: true, snow: true } })) } : d))
        }} />
      )}
      {(paidEnabled || sofreh.catPaid) && <PaidEffect kind="cat" id={id} paid={!!sofreh.catPaid} enabled={!!sofreh.cat} position={sofreh.catPosition ?? "top-left"} movable={sofreh.catMovable ?? true} point={sofreh.catX != null && sofreh.catY != null ? { x: sofreh.catX, y: sofreh.catY } : null} sofrehName={sofreh.name} sofrehImage={sofreh.design === "upload" ? imageSrc(sofreh) : designImage(sofreh.design, 540)} onCatSettingsChanged={(catMovable, catX, catY) => setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, catMovable, catX, catY }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, catMovable, catX, catY } })) } : d))} onPreview={() => startPreview("cat")} onChanged={(catPaid, cat) => {
          if (catPaid) setPreview(null)
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, catPaid, cat }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, catPaid, cat } })) } : d))
        }} />}
      {(paidEnabled || sofreh.snowPaid) && <PaidEffect kind="snow" id={id} paid={!!sofreh.snowPaid} enabled={!!sofreh.snowEnabled} onPreview={() => startPreview("snow")} onChanged={(snowPaid, snowEnabled) => {
          if (snowPaid) setPreview(null)
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, snowPaid, snowEnabled, snow: snowPaid && snowEnabled }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, snowPaid, snowEnabled, snow: snowPaid && snowEnabled } })) } : d))
      }} />}
    </div>
  )

  const settingsFields = (
    <>
      <div className="grid gap-3 lg:grid-cols-2">
        <RenameSofreh id={id} initial={sofreh.name} onRenamed={(name) => {
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, name }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, name } })) } : d))
          saveMySofrehRecord({ ...sofreh, name })
        }} />
        <HideNamesToggle id={id} initial={sofreh.hideNames} onChanged={(hideNames) => {
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, hideNames } } : d))
        }} />
        {username && (
          <VisibilityToggle id={id} username={username} initial={sofreh.usernameShare ?? true} onChanged={(usernameShare) => {
            setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, usernameShare }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, usernameShare } })) } : d))
          }} />
        )}
        <PublicToggle id={id} initial={sofreh.public ?? false} eligible={sofreh.design !== "upload" && !sofreh.image} onChanged={(value) => {
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, public: value }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, public: value } })) } : d))
        }} />
        <LanguagePicker id={id} initial={sofreh.language ?? "fa"} onChanged={(language) => {
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, language }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, language } })) } : d))
        }} />
        <div className="lg:col-span-2">
          <DesignEditor id={id} initial={sofreh.design} onChanged={(design, image) => {
            setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, design, image }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, design, image } })) } : d))
          }} />
        </div>
      </div>
      <div className="mt-5 border-t pt-4">
        <Button variant="destructive" size="xl" className="w-full" onClick={() => { setDeletePassword(""); setDeleteError(null); setDeleteOpen(true) }}>
          <Trash2Icon />
          حذف سفره
        </Button>
      </div>
    </>
  )

  return (
    <ThemeVarsProvider vars={themeVars}>
    <main className={"mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 pt-5 pb-12" + (themeVars ? " isolate" : "")} style={themeVars as React.CSSProperties}>
      {themeVars && <ThemeBackdrop />}
      {(sofreh.snow || preview === "snow") && <SnowOverlay />}
      {(preview === "cat" || (sofreh.cat && tab === "sofreh")) && <WalkingCat label="نوازش گربه" position={sofreh.catPosition} movable={sofreh.catMovable ?? true} point={sofreh.catX != null && sofreh.catY != null ? { x: sofreh.catX, y: sofreh.catY } : null} />}
      {preview && (
        <div className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-2xl border border-gold/40 bg-card/95 p-3 shadow-[0_10px_40px_-10px_rgba(0,0,0,0.7)] backdrop-blur" role="status">
          <div className="flex items-start gap-2.5">
            {preview === "cat" ? <span className="w-9"><CatArt /></span> : <SnowflakeIcon className="mt-0.5 size-5 shrink-0 text-gold" />}
            <p className="min-w-0 flex-1 text-sm leading-6">
              <strong className="font-bold">پیش‌نمایش {preview === "cat" ? "گربهٔ پشمالو" : "برف ❄️"}</strong> فقط برای توئه و مهمون‌ها نمی‌بیننش؛ تا وقتی خودت نبندیش می‌مونه.
            </p>
            <button type="button" aria-label="بستن پیش‌نمایش" onClick={() => setPreview(null)} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground transition hover:bg-muted">
              <XIcon className="size-4" />
            </button>
          </div>
          <Button size="lg" className="mt-2.5 w-full" onClick={() => { setPreview(null); setTab("arastani") }}>
            خرید {preview === "cat" ? "گربهٔ پشمالو" : "برف روی سفره"}
          </Button>
        </div>
      )}
      <PushPrompt id={id} />
      <header className="flex h-10 items-center justify-between">
        <a href="/" className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold">
          <Logo className="size-6" />
          سفره‌مو بچین
        </a>
        <Button variant="ghost" size="sm" onClick={() => setLogoutOpen(true)}>
          <LogOutIcon />
          خروج از سفره
        </Button>
      </header>
      <Dialog open={logoutOpen} onOpenChange={setLogoutOpen}>
        <DialogPopup className="max-w-sm">
          <DialogHeader>
            <DialogTitle>از این سفره خارج بشی؟</DialogTitle>
            <DialogDescription>
              نشستت بسته می‌شه و کش این سفره از این دستگاه پاک می‌شه. برای برگشتن باید دوباره رمزت رو بزنی؛ خود سفره و پیام‌ها سر جاشون می‌مونن.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel className="flex gap-2">
            <Button variant="outline" size="xl" className="flex-1" onClick={() => setLogoutOpen(false)}>
              نه، بمونم
            </Button>
            <Button
              size="xl"
              className="flex-1"
              loading={logoutBusy}
              onClick={() => logout([id, ...data.pages.map((p) => p.sofreh.id)])}
            >
              آره، خارج شو
            </Button>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
      <nav role="tablist" aria-label="بخش‌های سفره" className={"mx-auto mt-5 grid w-full max-w-md gap-1 rounded-2xl border bg-card p-1 " + (unlocked ? "grid-cols-2" : "grid-cols-3")}>
        <button type="button" role="tab" aria-selected={tab === "sofreh"} onClick={() => setTab("sofreh")} className={"h-11 rounded-xl text-[15px] font-bold transition " + (tab === "sofreh" ? "bg-gold text-black shadow" : "text-muted-foreground hover:bg-muted")}>
          سفره
        </button>
        {!unlocked && (
        <button type="button" role="tab" aria-selected={tab === "arastani"} onClick={() => setTab("arastani")} className={"h-11 rounded-xl text-[15px] font-bold transition " + (tab === "arastani" ? "bg-gold text-black shadow" : "text-muted-foreground hover:bg-muted")}>
          آراستنی‌ها
        </button>
        )}
        <button type="button" role="tab" aria-selected={tab === "settings"} onClick={() => setTab("settings")} className={"h-11 rounded-xl text-[15px] font-bold transition " + (tab === "settings" ? "bg-gold text-black shadow" : "text-muted-foreground hover:bg-muted")}>
          تنظیمات
        </button>
      </nav>

      {tab === "sofreh" ? (
      <div className="flex flex-col lg:mt-4 lg:grid lg:grid-cols-[minmax(0,auto)_27rem] lg:justify-center lg:items-start lg:gap-10">
      <section className="contents lg:order-1 lg:block lg:min-w-0">
      <h1 className="mt-4 text-2xl leading-[1.6] font-extrabold lg:mt-0 lg:text-3xl">سفره‌ی یلدای {sofreh.name}</h1>
      {unlocked && items.length > 0 && <p className="mt-1 text-[15px] text-muted-foreground">یلدات مبارک. پیام‌ها پایین سفره‌ان، روی هر کدوم بزن تا کاملش رو بخونی.</p>}
      <div className="order-2 mt-6 space-y-10">
        {[...pages].reverse().map((p, i) => {
          const newest = i === 0
          const n = pages.length - i
          return (
            <div key={p.sofreh.id} className="space-y-2">
              {pages.length > 1 && (
                <p className={"text-center text-sm " + (newest ? "font-bold text-gold" : "text-muted-foreground")}>
                  {newest ? "آخرین سفره" : "سفرهٔ " + fa(n) + " از " + fa(pages.length)}
                </p>
              )}
              <Board design={p.sofreh.design} imageSrc={imageSrc(p.sofreh)} className={"mx-auto max-w-[380px] lg:w-[min(32rem,calc((100dvh-15rem)*0.75))] lg:max-w-none " + (newest ? "shadow-[0_0_55px_-14px_var(--gold)]" : "")}>
                {p.items.map((it) => (
                  <Placed key={it.id} item={it} label={it.guest} compact={items.length > 15} aria-label={ITEMS[it.kind] + " از " + it.guest} onClick={() => setOpen(it)} />
                ))}
              </Board>
            </div>
          )
        })}
      </div>
      {pages.length > 1 && <p className="order-2 mt-4 text-center text-sm text-muted-foreground">صفحه‌های قبلی، پایین‌تر همین صفحه‌ان.</p>}

      </section>

      <aside className="contents lg:sticky lg:top-8 lg:order-2 lg:block">
      {unlocked ? null : <div className="order-3 mt-6 lg:mt-0"><Countdown unlockAt={unlockAt} count={items.length} /></div>}
      {needsKey && (
        <div className="order-3 mt-4">
          <UnlockKey onPassword={async (pw) => {
            const k = await unlockWithPassword(id, pw, data.keys.wrappedKey).catch(() => null)
            if (k) setKey(k)
            return !!k
          }} />
        </div>
      )}

      {unlocked && items.length > 0 && (
        <div className="order-4 mt-6 space-y-1.5 lg:mt-0">
          <Button size="xl" className="w-full" disabled={readerItems.length === 0} onClick={() => setReelsOpen(true)}>
            <PlayIcon />
            خواندن پیام‌ها
          </Button>
        </div>
      )}

      <section className="order-5 mt-8 lg:mt-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-extrabold">
            {unlocked ? "پیام‌ها" : "این سفره رو برات چیدن"}
            {items.length > 0 && <span className="rounded-full bg-gold/15 px-2.5 py-0.5 text-[13px] font-bold text-gold">{fa(items.length)}</span>}
          </h2>
          {unlocked && items.length > 0 && <ExportLettersPdf sofrehName={sofreh.name} items={items} fileMetas={fileMetas} falMap={falMap} onNeedFal={(id) => falFor({ falId: id } as OwnerItem)} onLoadMedia={pdfMedia} />}
        </div>
        {unlocked && items.length > 0 && (
          <div className="mb-3">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                value={msgQuery}
                onChange={(e) => setMsgQuery(e.target.value)}
                placeholder="جست‌وجو بین پیام‌ها"
                aria-label="جست‌وجو بین پیام‌ها"
                className="h-12 rounded-2xl ps-11 pe-11 text-base [&::-webkit-search-cancel-button]:hidden"
              />
              {msgQuery && (
                <button type="button" aria-label="پاک کردن جست‌وجو" onClick={() => setMsgQuery("")} className="absolute end-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground">
                  <XIcon className="size-5" />
                </button>
              )}
            </div>
            {searching && (
              <p className="mt-2 px-1 text-sm text-muted-foreground" role="status">
                {visibleItems.length > 0 ? fa(visibleItems.length) + " پیام پیدا شد" : "پیامی پیدا نشد"}
              </p>
            )}
          </div>
        )}
        {items.length === 0 && <p className="rounded-2xl border border-dashed p-5 text-center text-muted-foreground">هنوز کسی چیزی نچیده. لینک سفره رو بفرست.</p>}
        {searching && visibleItems.length === 0 && (
          <p className="rounded-2xl border border-dashed p-5 text-center text-muted-foreground">پیامی پیدا نشد. یه کلمهٔ دیگه رو امتحان کن.</p>
        )}
        {/* own scroll box: a long guest list must not stretch the page.
            Base UI sizes scroll content to fit-content, so one wide card
            (attachment chips, long guest name) widens the whole list past
            the column and RTL clips every card's left edge; pin it to 0. */}
        <ScrollArea className="max-h-[30rem] lg:max-h-[calc(100dvh-17rem)] [&_[data-slot=scroll-area-content]]:min-w-0!">
        <ul className="space-y-2.5 pe-2.5">
          {visibleItems.map((it) => {
            const file = fileMetas[it.id] ? fileMetas[it.id].name + " · " + humanSize(fileMetas[it.id].size) : it.fileName && it.fileSize != null ? it.fileName + " · " + humanSize(it.fileSize) : null
            return (
            <li key={it.id}>
              <button type="button" onClick={() => setOpen(it)} className="group flex w-full items-start gap-3.5 rounded-[1.35rem] border border-border/70 bg-card/80 p-4 text-start shadow-[0_10px_30px_-18px_rgb(0_0_0/0.8)] transition duration-200 hover:-translate-y-0.5 hover:border-gold/40 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">
                <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-muted ring-1 ring-border/60">
                  <ItemArt kind={it.kind} className="item-shadow w-10" />
                </span>
                <span className="min-w-0 flex-1 pt-0.5 text-start">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[17px] leading-7 font-extrabold">{it.guest}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{ITEMS[it.kind]}</span>
                  </span>
                  <span className="mt-0.5 line-clamp-2 text-start text-[15px] leading-7 text-muted-foreground">{unlocked ? it.message : "نامه‌اش شب یلدا باز می‌شه"}</span>
                  {unlocked && (file || it.audioEnc || isVideoEnc(it.videoEnc) || it.falId) && (
                    <span className="mt-2.5 flex flex-wrap gap-1.5">
                      {it.audioEnc && <span className="inline-flex items-center gap-1 rounded-full bg-gold/12 px-2.5 py-1 text-[13px] font-bold text-gold"><MicIcon className="size-3.5" />پیام صوتی</span>}
                      {it.falId && <span className="inline-flex items-center gap-1 rounded-full bg-gold/12 px-2.5 py-1 text-[13px] font-bold text-gold"><BookOpenIcon className="size-3.5" />فال حافظ</span>}
                      {isVideoEnc(it.videoEnc) && <span className="inline-flex items-center gap-1 rounded-full bg-gold/12 px-2.5 py-1 text-[13px] font-bold text-gold"><VideoIcon className="size-3.5" />{sofreh.language === "en" ? "Video message" : "پیام ویدیویی"}</span>}
                      {file && <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-gold/12 px-2.5 py-1 text-[13px] font-bold text-gold"><PaperclipIcon className="size-3.5 shrink-0" /><span className="truncate">{file}</span></span>}
                    </span>
                  )}
                </span>
                <ChevronLeftIcon className="mt-4 size-5 shrink-0 text-muted-foreground/60 transition group-hover:-translate-x-0.5 group-hover:text-gold" />
              </button>
            </li>
            )
          })}
        </ul>
        </ScrollArea>
      </section>

      </aside>
      </div>
      ) : tab === "arastani" && !unlocked ? (
      <section className="mx-auto mt-6 w-full max-w-3xl">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><SnowflakeIcon className="size-5" />آراستنی‌های سفره</h2>
        <p className="mb-3 text-sm text-muted-foreground">آراستنی‌های صفحه سفره‌ت رو همین‌جا بخر و روشن و خاموش کن.</p>
        {effectsFields}
      </section>
      ) : (
      <section className="mx-auto mt-6 w-full max-w-3xl space-y-8">
        <div className="space-y-2">
          <h2 className="text-lg font-bold">لینک سفره</h2>
          <p className="text-sm text-muted-foreground">لینک سفره برای دوستات:</p>
          <LinkBox url={shareUrl} label="کپی لینک سفره" />
          {username && (sofreh.usernameShare ?? true) && (
            <>
              <p className="pt-1 text-sm text-muted-foreground">لینک با نام کاربری:</p>
              <LinkBox url={location.origin + "/@" + username} label="کپی لینک نام کاربری" />
            </>
          )}
          <ShareButton name={sofreh.name} url={shareUrl} language={sofreh.language ?? "fa"} card={{ design: sofreh.design, imageSrc: imageSrc(sofreh), items: pages[0]?.items ?? [], count: items.length, language: sofreh.language ?? "fa" }} className="w-full" />
          <InstallSofreh />
          <PushNotify id={id} />
        </div>
        <div>
          <h2 className="mb-1 flex items-center gap-2 text-lg font-bold"><SettingsIcon className="size-5" />تنظیمات سفره</h2>
          <p className="mb-3 text-sm text-muted-foreground">اسم سفره، طرح، اسم مهمون‌ها و نام کاربری‌ش رو همین‌جا عوض کن.</p>
          {settingsFields}
          <ChangePassword id={id} />
          <div className="mt-6 border-t border-foreground/10 pt-5">
            <p className="mb-3 text-sm font-bold">اخبار و هدایا</p>
            <div className="flex flex-wrap gap-2">
              <a href="https://t.me/decomysofreh" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-foreground/10 bg-foreground/[0.03] px-4 py-2 text-sm transition hover:bg-foreground/5">تلگرام</a>
              <a href="https://www.instagram.com/decomysofreh" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-foreground/10 bg-foreground/[0.03] px-4 py-2 text-sm transition hover:bg-foreground/5">اینستاگرام</a>
            </div>
          </div>
        </div>
      </section>
      )}

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogPopup className="max-w-sm">
          <DialogHeader>
            <DialogTitle>سفره رو حذف کنی؟</DialogTitle>
            <DialogDescription>
              هشدار: سفره و همه‌ی پیام‌ها، صداها و فایل‌هاش حذف می‌شن و لینکش دیگه کار نمی‌کنه. تا یک روز می‌تونی با رمزت از همین صفحه برش گردونی؛ بعد از اون برای همیشه پاک می‌شه و هیچ‌کس نمی‌تونه برش گردونه.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="delete-password">برای تأیید، رمزت رو دوباره بزن</Label>
              <Input
                id="delete-password"
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                className="h-11 text-base"
                aria-invalid={!!deleteError}
              />
              {deleteError && (
                <p role="alert" className="text-sm text-destructive-foreground">
                  {deleteError}
                </p>
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="xl" className="flex-1" onClick={() => setDeleteOpen(false)}>
                نه، نگهش دار
              </Button>
              <Button
                variant="destructive"
                size="xl"
                className="flex-1"
                loading={deleteBusy}
                disabled={!deletePassword}
                onClick={() => deleteSofreh([id, ...data.pages.map((p) => p.sofreh.id)])}
              >
                آره، حذف کن
              </Button>
            </div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>

      {onboardingOpen && unlocked && !needsKey && (
        <Onboarding
          name={sofreh.name}
          slide={onboardingSlide}
          setSlide={setOnboardingSlide}
          onDone={() => { localStorage.setItem("yalda-onboarding-v1", "1"); setOnboardingOpen(false) }}
        />
      )}

      {reelsOpen && unlocked && (
        <div ref={reelsRef} className="fixed inset-0 z-[60] snap-y snap-proximity overflow-y-auto bg-[#0d0a08] bg-[radial-gradient(70rem_45rem_at_50%_-10%,rgba(231,180,90,0.14),transparent_60%)] text-[#f6eddd] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="dialog" aria-label="خواندن پیام‌ها">
          <button type="button" aria-label="بستن" onClick={() => setReelsOpen(false)} className="fixed top-5 end-5 z-10 flex size-11 items-center justify-center rounded-full bg-white/10 backdrop-blur transition hover:bg-white/20"><XIcon className="size-6" /></button>
          <div className="fixed bottom-8 start-8 z-10 hidden flex-col gap-2 lg:flex">
            <button type="button" aria-label="پیام قبلی" onClick={() => scrollReels(-1)} className="flex size-11 items-center justify-center rounded-full border border-white/15 bg-white/10 backdrop-blur transition hover:border-[#e7b45a]/60 hover:bg-white/20"><ChevronUpIcon className="size-6" /></button>
            <button type="button" aria-label="پیام بعدی" onClick={() => scrollReels(1)} className="flex size-11 items-center justify-center rounded-full border border-white/15 bg-white/10 backdrop-blur transition hover:border-[#e7b45a]/60 hover:bg-white/20"><ChevronDownIcon className="size-6" /></button>
          </div>
          {readerItems.map((it, i) => {
            const longMessage = (it.message?.length ?? 0) > 420
            const expanded = !!readerExpanded[it.id]
            const fal = it.falId ? falMap[it.falId] : undefined
            const longTafsir = (fal?.summary?.length ?? 0) > 360
            const tafsirOpen = !!tafsirExpanded[it.id]
            const fileMeta = fileMetas[it.id]
            const fileIsImage = fileMeta ? fileMeta.mime.startsWith("image/") || isImageName(fileMeta.name) : it.fileName ? isImageName(it.fileName) : false
            const hasMedia = hasPhoto(it) || !!it.audioEnc || isVideoEnc(it.videoEnc) || !!it.fileEnc || !!it.fileName
            return (
            <section key={it.id} className="relative flex h-dvh snap-start flex-col items-center overflow-hidden px-6 pt-14 pb-6 text-center sm:px-8 lg:px-16 lg:py-10">
              <div className="relative flex min-h-0 w-full max-w-md flex-1 flex-col items-center lg:max-w-3xl lg:rounded-[2rem] lg:border lg:border-white/10 lg:bg-white/[0.035] lg:px-16 lg:py-10 lg:shadow-[0_30px_90px_-30px_rgba(0,0,0,0.9)]">
                <div className="flex w-full shrink-0 items-center gap-4">
                  <span className="h-px flex-1 bg-gradient-to-l from-[#e7b45a]/50 to-transparent" />
                  <p className="rounded-full border border-[#e7b45a]/30 bg-[#e7b45a]/10 px-3.5 py-1 text-sm font-bold text-[#e7b45a]">{fa(i + 1)} از {fa(readerItems.length)}</p>
                  <span className="h-px flex-1 bg-gradient-to-r from-[#e7b45a]/50 to-transparent" />
                </div>
                <ItemArt kind={it.kind} className={"item-shadow shrink-0 " + (hasMedia ? "mt-3 h-14 w-14 object-contain sm:h-16 sm:w-16 lg:h-20 lg:w-20" : "mt-5 h-24 w-24 object-contain sm:h-28 sm:w-28 lg:h-32 lg:w-32")} />
                <h3 className="mt-3 max-w-full truncate text-[26px] leading-tight font-extrabold lg:text-4xl">{it.guest}</h3>
                <p className="mt-1 text-sm text-[#cfbea6] lg:text-[15px]">{ITEMS[it.kind]} برای سفره‌ی {sofreh.name}</p>
                {hasPhoto(it) && (it.fileEnc ? fileUrls[it.id] : "/api/item/" + it.id + "/file") && (
                  <img src={it.fileEnc ? fileUrls[it.id] : "/api/item/" + it.id + "/file"} alt={"عکس " + it.guest} className="mt-4 max-h-[20dvh] w-full shrink-0 rounded-3xl object-contain lg:max-h-[26dvh]" />
                )}
                {hasPhoto(it) && it.fileEnc && !fileUrls[it.id] && <p className="mt-4 shrink-0 text-sm text-[#cfbea6]">دارم عکس رو باز می‌کنم…</p>}
                {!fileIsImage && it.fileEnc && key && (
                  fileUrls[it.id] && fileMeta ? (
                    <a href={fileUrls[it.id]} download={fileMeta.name} className="mt-4 flex w-full shrink-0 items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-start text-[15px] font-bold text-[#e7b45a] transition hover:bg-white/10 lg:max-w-md">
                      <PaperclipIcon className="size-5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{fileMeta.name}</span>
                      <span className="shrink-0 text-sm font-normal text-[#cfbea6]">{humanSize(fileMeta.size)}</span>
                    </a>
                  ) : (
                    <Button variant="outline" size="xl" className="mt-4 w-full shrink-0 border-white/20 bg-transparent text-[#f6eddd] hover:bg-white/10 lg:max-w-md" loading={fileBusy === it.id} onClick={() => void loadFile(it)}>
                      <PaperclipIcon /> باز کردن فایل ضمیمه
                    </Button>
                  )
                )}
                {!fileIsImage && !it.fileEnc && it.fileName && it.fileSize != null && (
                  <a href={"/api/item/" + it.id + "/file"} className="mt-4 flex w-full shrink-0 items-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-start text-[15px] font-bold text-[#e7b45a] transition hover:bg-white/10 lg:max-w-md">
                    <PaperclipIcon className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{it.fileName}</span>
                    <span className="shrink-0 text-sm font-normal text-[#cfbea6]">{humanSize(it.fileSize)}</span>
                  </a>
                )}
                {it.audioEnc && key && (audioUrls[it.id] ? (
                  <VoicePlayer src={audioUrls[it.id]} onDownload={() => void downloadAudio(it)} downloadBusy={exportBusy === "audio:" + it.id} className="mt-4 shrink-0 lg:max-w-md" />
                ) : (
                  <Button size="xl" className="mt-4 w-full shrink-0 lg:max-w-md" loading={audioBusy === it.id} onClick={() => playAudio(it)}><PlayIcon /> پخش پیام صوتی</Button>
                ))}
                {key && isVideoEnc(it.videoEnc) && (
                  <div className="mt-4 w-full shrink-0 lg:max-w-md">
                    <OwnerVideo id={it.id} meta={it.videoEnc} priv={key} english={sofreh.language === "en"} />
                  </div>
                )}
                {!key && (it.audioEnc || isVideoEnc(it.videoEnc) || it.fileEnc) && (
                  <p className="mt-4 shrink-0 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-6 text-[#cfbea6]">برای شنیدن و دیدن ضمیمه‌ها، اول با رمزت قفل پیام‌ها رو باز کن.</p>
                )}
                <div className="mt-5 min-h-0 w-full flex-1 overflow-y-auto overscroll-contain px-1 [scrollbar-color:rgba(231,180,90,0.45)_transparent] [scrollbar-width:thin] lg:mt-7 lg:max-w-2xl lg:px-6 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#e7b45a]/40 [&::-webkit-scrollbar-track]:bg-transparent">
                  <p className={"text-start text-[18px] leading-9 whitespace-pre-wrap lg:text-[20px] lg:leading-10 " + (longMessage && !expanded ? "line-clamp-6" : "")}>{it.message}</p>
                  {longMessage && (
                    <button type="button" aria-expanded={expanded} onClick={() => setReaderExpanded((m) => ({ ...m, [it.id]: !expanded }))} className="mt-3 inline-flex items-center gap-1 rounded-full border border-[#e7b45a]/35 bg-[#e7b45a]/10 px-4 py-1.5 text-sm font-bold text-[#e7b45a] transition hover:bg-[#e7b45a]/20">
                      {expanded ? "کمتر" : "بیشتر"}
                      <ChevronDownIcon className={"size-4 transition " + (expanded ? "rotate-180" : "")} />
                    </button>
                  )}
                  {it.kind === "divan" && !it.falId && (
                    <p className="mt-10 pb-4 text-sm text-[#cfbea6]">این مهمون فالی کنار پیامش نگرفته.</p>
                  )}
                  {it.falId && (
                    fal ? (
                      <div className="mt-10 border-t border-white/10 pt-8 pb-10 text-center">
                        <p className="text-xl font-extrabold text-[#e7b45a]">فال حافظ</p>
                        <p className="mt-2 text-sm text-[#cfbea6]">{fal.title}، از گنجور</p>
                        <div className="mt-7 space-y-6">
                          {fal.couplets.map(([a, b], ci) => (
                            <p key={ci} className="text-[17px] leading-9 lg:text-lg lg:leading-10">
                              {a}
                              <br />
                              <span className="text-[#f6eddd]/85">{b}</span>
                            </p>
                          ))}
                        </div>
                        {fal.summary && (
                          <div className="mt-9 rounded-3xl border border-white/10 bg-white/[0.04] p-5 text-start">
                            <p className="font-extrabold text-[#e7b45a]">تفسیر</p>
                            <p className={"mt-2 text-[15px] leading-8 text-[#f6eddd]/90 " + (longTafsir && !tafsirOpen ? "line-clamp-4" : "")}>{fal.summary}</p>
                            {longTafsir && (
                              <button type="button" aria-expanded={tafsirOpen} onClick={() => setTafsirExpanded((m) => ({ ...m, [it.id]: !tafsirOpen }))} className="mt-3 inline-flex items-center gap-1 text-sm font-bold text-[#e7b45a]">
                                {tafsirOpen ? "کمتر" : "بیشتر"}
                                <ChevronDownIcon className={"size-4 transition " + (tafsirOpen ? "rotate-180" : "")} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    ) : falFailed[it.falId] ? (
                      <div className="mt-10 pb-6">
                        <p className="text-sm text-[#cfbea6]">فال حافظ باز نشد.</p>
                        <Button variant="outline" size="lg" className="mt-3 border-white/20 bg-transparent text-[#f6eddd] hover:bg-white/10" onClick={() => { setFalFailed((m) => ({ ...m, [it.falId!]: false })); void falFor(it) }}>
                          <BookOpenIcon /> دوباره باز کن
                        </Button>
                      </div>
                    ) : (
                      <p className="mt-10 pb-4 text-sm text-[#cfbea6]">دارم فال حافظ رو باز می‌کنم…</p>
                    )
                  )}
                </div>
                <div className="mt-4 grid w-full shrink-0 grid-cols-2 gap-2 lg:max-w-2xl">
                  <Button size="lg" className="min-w-0 px-2" disabled={!!exportBusy} onClick={() => void exportMessageLink(it)}>
                    <Share2Icon /> اشتراک‌گذاری
                  </Button>
                  <Button variant="outline" size="lg" className="min-w-0 border-white/20 bg-transparent px-2 text-[#f6eddd] hover:bg-white/10" loading={exportBusy === "image:" + it.id} disabled={!!exportBusy && exportBusy !== "image:" + it.id} onClick={() => void exportMessageImage(it)}>
                    <ImageDownIcon /> عکس پیام
                  </Button>
                  {it.audioEnc && (
                    <Button variant="outline" size="lg" className="min-w-0 border-white/20 bg-transparent px-2 text-[#f6eddd] hover:bg-white/10" loading={exportBusy === "voice:" + it.id} disabled={!!exportBusy && exportBusy !== "voice:" + it.id} onClick={() => void exportVoiceVideo(it)}>
                      <ClapperboardIcon /> ویدیوی صدا
                    </Button>
                  )}
                  {it.audioEnc && (
                    <Button variant="outline" size="lg" className="min-w-0 border-white/20 bg-transparent px-2 text-[#f6eddd] hover:bg-white/10" loading={exportBusy === "audio:" + it.id} disabled={!!exportBusy && exportBusy !== "audio:" + it.id} onClick={() => void downloadAudio(it)}>
                      <DownloadIcon /> دانلود صدا
                    </Button>
                  )}
                </div>
                <p className="mt-3 flex shrink-0 items-center gap-1.5 text-xs text-[#cfbea6]"><ChevronDownIcon className="size-4 animate-bounce text-[#e7b45a]" />{i + 1 < items.length ? "اسکرول کن تا پیام بعدی" : "آخرین پیام بود"}</p>
              </div>
            </section>
            )
          })}
        </div>
      )}
      <ItemDrawer english={sofreh.language === "en"} item={open} unlocked={unlocked} unlockAt={unlockAt} priv={key ?? null} audioUrl={open ? audioUrls[open.id] : undefined} audioBusy={open ? audioBusy === open.id : false} onPlay={playAudio} fileMeta={open ? fileMetas[open.id] : undefined} fileUrl={open ? fileUrls[open.id] : undefined} fileBusy={open ? fileBusy === open.id : false} onLoadFile={loadFile} exportBusy={exportBusy} exportProgress={exportProgress} onExportImage={exportMessageImage} onExportLink={exportMessageLink} onExportVoice={exportVoiceVideo} onDownloadAudio={downloadAudio} onDelete={deleteItem} onClose={() => setOpen(null)} />
      <AdminSofrehPanel id={id} />
    </main>
    </ThemeVarsProvider>
  )
}

function RenameSofreh({ id, initial, onRenamed }: { id: string; initial: string; onRenamed: (name: string) => void }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const next = name.trim()
    if (!next || next === initial || busy) return
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/rename", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) return toastManager.add({ title: data?.error ?? "اسم عوض نشد، دوباره امتحان کن.", type: "error" })
    setName(data.name)
    onRenamed(data.name)
    toastManager.add({ title: "اسم سفره عوض شد.", type: "success" })
  }

  return (
    <form onSubmit={submit} className="flex items-end gap-3.5 rounded-2xl border bg-card p-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-muted/40 text-muted-foreground">
        <PencilIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <Label htmlFor="rename-sofreh" className="text-sm font-bold">اسم سفره</Label>
        <Input
          id="rename-sofreh"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          className="h-10 text-base"
        />
      </div>
      <Button type="submit" size="lg" className="h-10 px-4" loading={busy} disabled={!name.trim() || name.trim() === initial}>
        ثبت
      </Button>
    </form>
  )
}

function UsernameClaim({ id, initial, prompt = false, bare = false }: { id: string; initial: string | null; prompt?: boolean; bare?: boolean }) {
  const [username, setUsername] = useState(initial ?? "")
  const [state, setState] = useState<"idle"|"checking"|"available"|"taken"|"invalid">("idle")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (initial) return
    const u = username.trim().toLowerCase().replace(/^@/, "")
    if (!u) { setState("idle"); return }
    if (!/^[a-z0-9][a-z0-9_.-]{4,29}$/.test(u)) { setState("invalid"); return }
    setState("checking")
    const t = setTimeout(async () => {
      const res = await fetch("/api/username/check?username=" + encodeURIComponent(u)).catch(() => null)
      const d = await res?.json().catch(() => null)
      setState(d?.available ? "available" : d?.valid ? "taken" : "invalid")
    }, 350)
    return () => clearTimeout(t)
  }, [username, initial])
  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (initial || state !== "available") return
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/username", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: username.trim().toLowerCase().replace(/^@/, "") }) }).catch(() => null)
    const d = await res?.json().catch(() => null); setBusy(false)
    if (!res?.ok) return toastManager.add({ title: d?.error ?? "ثبت نشد، دوباره امتحان کن.", type: "error" })
    setUsername(d.username); toastManager.add({ title: "نام کاربری‌ات ثبت شد.", type: "success" }); location.reload()
  }
  return (
    <form onSubmit={submit} className={bare ? "space-y-3" : "flex items-center gap-3.5 rounded-2xl border bg-card p-4" + (prompt ? " border-gold/60 shadow-[0_0_35px_-14px_var(--gold)]" : "")}>
      <div className="min-w-0 flex-1 space-y-1.5">
        <Label htmlFor="owner-username" className="text-sm font-bold">{bare ? "نام کاربری" : prompt ? "یه نام کاربری برای خودت انتخاب کن" : "نام کاربری"}</Label>
        <Input id="owner-username" dir="ltr" autoCapitalize="none" spellCheck={false} autoFocus={bare} minLength={5} maxLength={30} disabled={!!initial} value={username} onChange={(e)=>setUsername(e.target.value)} placeholder="tara_2026" className={(bare ? "h-11" : "h-10") + " text-left text-base"} />
        <p className={"text-xs " + (state==="available" ? "text-green-600" : state==="taken"||state==="invalid" ? "text-destructive" : "text-muted-foreground")}>{initial ? "با همین نام کاربری و رمزت وارد می‌شی." : state==="checking" ? "دارم چک می‌کنم…" : state==="available" ? "این نام کاربری آزاده ✓" : state==="taken" ? "این نام کاربری گرفته شده." : state==="invalid" ? "۵ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا آندرلاین." : bare ? "۵ تا ۳۰ حرف انگلیسی، عدد، نقطه، خط تیره یا آندرلاین." : prompt ? "هنوز نام کاربری نداری؛ خودت انتخابش کن تا بعداً با نام کاربری و رمزت وارد بشی." : "خودت انتخابش کن؛ بعداً با نام کاربری و رمزت وارد می‌شی."}</p>
      </div>
      {!initial && <Button type="submit" size={bare ? "xl" : "lg"} className={bare ? "w-full" : undefined} loading={busy} disabled={state !== "available"}>ثبت نام کاربری</Button>}
    </form>
  )
}

function HideNamesToggle({ id, initial, onChanged }: { id: string; initial: boolean; onChanged?: (hideNames: boolean) => void }) {
  const [hideNames, setHideNames] = useState(initial)
  const [busy, setBusy] = useState(false)

  async function toggle() {
    const next = !hideNames
    setHideNames(next)
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/hide-names", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hideNames: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) {
      setHideNames(!next)
      return toastManager.add({ title: "ثبت نشد، دوباره امتحان کن.", type: "error" })
    }
    setHideNames(data.hideNames)
    onChanged?.(data.hideNames)
  }

  return (
    <div className="flex items-center gap-3.5 rounded-2xl border bg-card p-4">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border transition-colors", hideNames ? "border-gold/35 bg-gold/10 text-gold" : "bg-muted/40 text-muted-foreground")}>
        <EyeOffIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">پنهان کردن اسم‌ها</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">اسم مهمون‌ها روی سفره دیده نمی‌شه. خودت همچنان اسم‌ها رو می‌بینی.</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={hideNames}
        aria-label="پنهان کردن اسم‌ها"
        disabled={busy}
        onClick={toggle}
        className={cn(
          "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
          hideNames ? "border-gold/50 bg-gold" : "border-input bg-muted",
        )}
      >
        <span className={cn("absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-white shadow transition-all duration-200", hideNames ? "start-[calc(100%-1.375rem)]" : "start-0.5")}>
          {busy && <Spinner className="size-3 text-neutral-700" />}
        </span>
      </button>
    </div>
  )
}

function DesignEditor({ id, initial, onChanged }: { id: string; initial: Sofreh["design"]; onChanged: (design: Sofreh["design"], image: string | null) => void }) {
  const [design, setDesign] = useState<Sofreh["design"]>(initial)
  const [busy, setBusy] = useState(false)

  async function apply(form: FormData, next: Sofreh["design"]) {
    if (busy) return
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/design", { method: "POST", body: form }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) return toastManager.add({ title: data?.error ?? "طرح عوض نشد، دوباره امتحان کن.", type: "error" })
    setDesign(data.design)
    onChanged(data.design, data.image ?? null)
    toastManager.add({ title: "طرح سفره عوض شد.", type: "success" })
  }

  function pick(key: CarpetKey) {
    if (key === design) return
    const form = new FormData()
    form.set("design", key)
    void apply(form, key)
  }

  function pickPhoto(file: File | undefined) {
    if (!file) return
    if (file.size > 2 * 1024 * 1024) return toastManager.add({ title: "عکس باید کمتر از ۲ مگابایت باشه.", type: "error" })
    const form = new FormData()
    form.set("design", "upload")
    form.set("image", file)
    void apply(form, "upload")
  }

  return (
    <div className="rounded-2xl border bg-card p-4">
      <p className="text-sm font-bold">ویرایش طرح سفره</p>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">یه طرح فرش دیگه انتخاب کن یا عکس خودت رو بذار.</p>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {(Object.keys(CARPETS) as CarpetKey[]).map((k) => (
          <button key={k} type="button" disabled={busy} onClick={() => pick(k)} aria-pressed={design === k} aria-label={CARPETS[k]} className="space-y-1 text-center outline-none disabled:opacity-60">
            <span className={cn("block aspect-[3/4] overflow-hidden rounded-lg border-2 bg-muted/40 transition", design === k ? "border-gold" : "border-transparent")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={designImage(k, 240)} width={240} height={320} alt="" className="block size-full object-cover" draggable={false} />
            </span>
            <span className={cn("block text-[11px]", design === k ? "font-bold text-foreground" : "text-muted-foreground")}>{CARPETS[k]}</span>
          </button>
        ))}
        <label className="space-y-1 text-center">
          <span className={cn("grid aspect-[3/4] w-full cursor-pointer place-items-center rounded-lg border-2 border-dashed transition", design === "upload" ? "border-gold text-gold" : "border-border text-muted-foreground")}>
            <ImageUpIcon className="size-6" />
          </span>
          <span className={cn("block text-[11px]", design === "upload" ? "font-bold text-foreground" : "text-muted-foreground")}>عکس خودم</span>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={busy} onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = "" }} />
        </label>
      </div>
      {busy && <p className="mt-2 text-xs text-muted-foreground">دارم ثبت می‌کنم…</p>}
    </div>
  )
}

// Opt-in for the public page (/public). Only sofrehs using a built-in
// design appear there, so with a custom photo the toggle is explained
// and (while off) disabled; an already-on toggle stays usable so the
// owner can always turn it off.
export function PublicToggle({ id, initial, eligible, onChanged }: { id: string; initial: boolean; eligible: boolean; onChanged: (on: boolean) => void }) {
  const [on, setOn] = useState(initial)
  const [busy, setBusy] = useState(false)
  const disabled = busy || (!eligible && !on)

  async function toggle() {
    const next = !on
    setOn(next)
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/public", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ public: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) {
      setOn(!next)
      return toastManager.add({ title: "ثبت نشد، دوباره امتحان کن.", type: "error" })
    }
    setOn(data.public)
    onChanged(data.public)
  }

  return (
    <div className="flex items-center gap-3.5 rounded-2xl border bg-card p-4">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border transition-colors", on && eligible ? "border-gold/35 bg-gold/10 text-gold" : "bg-muted/40 text-muted-foreground")}>
        <GlobeIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">سفره عمومی</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          {eligible
            ? "توی صفحه‌ی سفره‌های عمومی کنار بقیه دیده می‌شه و همه می‌تونن وارد سفره‌ت بشن. فقط سفره‌هایی که از طرح‌های خود سایت استفاده می‌کنن اونجا نمایش داده می‌شن؛ نامه‌ها همچنان رمز‌شده و خصوصی‌ان."
            : on
              ? "عمومی بودنش روشنه، ولی چون الان عکس خودت روی سفره‌ست توی صفحه‌ی سفره‌های عمومی نمایش داده نمی‌شه. اگه یکی از طرح‌های خود سایت رو انتخاب کنی، اونجا دیده می‌شه."
              : "الان عکس خودت روی سفره‌ست، برای همین نمی‌تونه توی صفحه‌ی سفره‌های عمومی نمایش داده بشه. اگه یکی از طرح‌های خود سایت رو انتخاب کنی، می‌تونی عمومی‌ش کنی."}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="سفره عمومی"
        disabled={disabled}
        onClick={toggle}
        className={cn(
          "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
          on ? "border-gold/50 bg-gold" : "border-input bg-muted",
        )}
      >
        <span className={cn("absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-white shadow transition-all duration-200", on ? "start-[calc(100%-1.375rem)]" : "start-0.5")}>
          {busy && <Spinner className="size-3 text-neutral-700" />}
        </span>
      </button>
    </div>
  )
}

function VisibilityToggle({ id, username, initial, onChanged }: { id: string; username: string; initial: boolean; onChanged: (on: boolean) => void }) {
  const title = "اشتراک با نام کاربری"
  const [on, setOn] = useState(initial)
  const [busy, setBusy] = useState(false)

  async function toggle() {
    const next = !on
    setOn(next)
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/username-share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usernameShare: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) {
      setOn(!next)
      return toastManager.add({ title: "ثبت نشد، دوباره امتحان کن.", type: "error" })
    }
    setOn(data.usernameShare)
    onChanged(data.usernameShare)
  }

  return (
    <div className="flex items-center gap-3.5 rounded-2xl border bg-card p-4">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border transition-colors", on ? "border-gold/35 bg-gold/10 text-gold" : "bg-muted/40 text-muted-foreground")}>
        <AtSignIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">{title}</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          {on ? <>هرکی لینک <span dir="ltr" className="font-mono">decomysofreh.ir/@{username}</span> رو باز کنه به سفره‌ت می‌رسه.</> : "لینک نام کاربری خاموشه و به سفره‌ت نمی‌رسه."}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={title}
        disabled={busy}
        onClick={toggle}
        className={cn(
          "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
          on ? "border-gold/50 bg-gold" : "border-input bg-muted",
        )}
      >
        <span className={cn("absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-white shadow transition-all duration-200", on ? "start-[calc(100%-1.375rem)]" : "start-0.5")}>
          {busy && <Spinner className="size-3 text-neutral-700" />}
        </span>
      </button>
    </div>
  )
}

// The language guests see this sofreh in. English is for sharing with
// English-speaking guests; the home page and this owner page stay
// Persian either way.
function LanguagePicker({ id, initial, onChanged }: { id: string; initial: SofrehLanguage; onChanged: (language: SofrehLanguage) => void }) {
  const [language, setLanguage] = useState<SofrehLanguage>(initial)
  const [busy, setBusy] = useState(false)

  async function pick(next: SofrehLanguage) {
    if (next === language || busy) return
    const prev = language
    setLanguage(next)
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/language", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) {
      setLanguage(prev)
      return toastManager.add({ title: "ثبت نشد، دوباره امتحان کن.", type: "error" })
    }
    setLanguage(data.language)
    onChanged(data.language)
    toastManager.add({ title: data.language === "en" ? "سفره‌ت انگلیسی شد؛ لینک اشتراکی انگلیسی باز می‌شه." : "سفره‌ت فارسی شد.", type: "success" })
  }

  return (
    <div className="flex items-center gap-3.5 rounded-2xl border bg-card p-4">
      <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border transition-colors", language === "en" ? "border-gold/35 bg-gold/10 text-gold" : "bg-muted/40 text-muted-foreground")}>
        <LanguagesIcon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">زبان سفره</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">مهمون‌ها سفره رو با این زبان می‌بینن و لینک اشتراکی هم با همین زبان فرستاده می‌شه.</p>
        <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-xl border bg-muted/40 p-1" role="radiogroup" aria-label="زبان سفره">
          {(
            [
              ["fa", "فارسی"],
              ["en", "English"],
            ] as [SofrehLanguage, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={language === value}
              disabled={busy}
              onClick={() => pick(value)}
              className={cn(
                "h-9 cursor-pointer rounded-lg text-sm font-bold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
                language === value ? "bg-gold text-black shadow" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}


// Where each legacy corner sits in the preview, as viewport percents,
// until the owner taps an exact spot.
const CAT_POINT_FALLBACK: Record<CatPosition, { x: number; y: number }> = {
  "top-left": { x: 28, y: 20 },
  "top-right": { x: 78, y: 20 },
  "middle-left": { x: 14, y: 52 },
  "middle-right": { x: 86, y: 52 },
  "bottom-left": { x: 16, y: 84 },
  "bottom-right": { x: 84, y: 84 },
}

// Owner picks the cat's spot on a preview of their own sofreh: tap or
// drag the cat there. The toggle decides whether guests may then drag
// it around or it stays fixed exactly where the owner put it.
export function CatPlacePicker({ movable, point, variant, sofrehName, sofrehImage, onSave }: {
  movable: boolean
  point: { x: number; y: number }
  variant: CatVariant
  sofrehName?: string
  sofrehImage?: string | null
  onSave: (movable: boolean, point: { x: number; y: number }) => void
}) {
  const [draft, setDraft] = useState(point)
  const dragging = useRef(false)
  useEffect(() => { if (!dragging.current) setDraft(point) }, [point.x, point.y]) // eslint-disable-line react-hooks/exhaustive-deps

  function pointFromEvent(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.round(Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100)) * 10) / 10,
      y: Math.round(Math.max(7, Math.min(93, ((e.clientY - rect.top) / rect.height) * 100)) * 10) / 10,
    }
  }

  return (
    <div className="mt-3">
      <div className="flex items-center gap-3 rounded-xl border bg-muted/30 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold">مهمون بتونه گربه رو تکون بده</p>
          <p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
            {movable ? "مهمون‌ها می‌تونن گربه رو بکشن هرجا خواستن." : "گربه ثابت می‌مونه همون‌جایی که خودت گذاشتی؛ مهمون فقط می‌تونه نازش کنه."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={movable}
          aria-label="مهمون بتونه گربه رو تکون بده"
          onClick={() => onSave(!movable, draft)}
          className={cn(
            "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            movable ? "border-gold/50 bg-gold" : "border-input bg-muted",
          )}
        >
          <span className={cn("absolute top-1/2 size-5 -translate-y-1/2 rounded-full bg-white shadow transition-all duration-200", movable ? "start-[calc(100%-1.375rem)]" : "start-0.5")} />
        </button>
      </div>
      <p className="mt-3 mb-2 text-xs font-bold text-muted-foreground">جای گربه رو روی سفره‌ت انتخاب کن</p>
      <div
        role="slider"
        aria-label="جای گربه روی سفره"
        aria-valuetext={`x ${Math.round(draft.x)}، y ${Math.round(draft.y)}`}
        tabIndex={0}
        className="relative aspect-[4/5] cursor-pointer touch-none overflow-hidden rounded-2xl border bg-[#1d100c] outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50"
        onPointerDown={(e) => {
          dragging.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          setDraft(pointFromEvent(e))
        }}
        onPointerMove={(e) => { if (dragging.current) setDraft(pointFromEvent(e)) }}
        onPointerUp={(e) => {
          if (!dragging.current) return
          dragging.current = false
          const next = pointFromEvent(e)
          setDraft(next)
          onSave(movable, next)
        }}
        onPointerCancel={() => { dragging.current = false; setDraft(point) }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 5 : 2
          const next = { ...draft }
          if (e.key === "ArrowLeft") next.x -= step
          else if (e.key === "ArrowRight") next.x += step
          else if (e.key === "ArrowUp") next.y -= step
          else if (e.key === "ArrowDown") next.y += step
          else return
          e.preventDefault()
          next.x = Math.max(8, Math.min(92, next.x))
          next.y = Math.max(7, Math.min(93, next.y))
          setDraft(next)
          onSave(movable, next)
        }}
      >
        <p className="absolute inset-x-0 top-4 px-4 text-center text-base font-bold text-[#f3e2c7]">سفرهٔ {sofrehName ?? "یلدا"}</p>
        <p className="absolute inset-x-0 top-11 z-10 px-4 text-center text-[11px] text-[#cbb59a]">مهمون‌ها سفره‌ت رو این‌طوری می‌بینن</p>
        {sofrehImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={sofrehImage} alt="" draggable={false} className="absolute inset-x-[14%] bottom-[7%] aspect-[3/4] w-[72%] rounded-md object-cover shadow-[0_18px_40px_rgba(0,0,0,0.55)]" />
        )}
        <span
          className="pointer-events-none absolute w-20 -translate-x-1/2 -translate-y-1/2 drop-shadow-[0_6px_6px_rgba(48,20,6,0.45)]"
          style={{ left: draft.x + "%", top: draft.y + "%" }}
        >
          <CatArt variant={variant} />
        </span>
        <span className="absolute inset-x-0 bottom-2 text-center text-[11px] font-bold text-[#e7b45a]">بزن یا بکش تا گربه همون‌جا بشینه</span>
      </div>
    </div>
  )
}

// Paid effects go through the same Daramet order flow as paid items: create order,
// one bottom sheet to pay on Daramet with the exact amount and code,
// then claim; the server grants the effect only after verification.
function PaidEffect({ kind, id, paid, enabled, position, movable = true, point, sofrehName, sofrehImage, onPreview, onChanged, onPositionChanged, onCatSettingsChanged }: { kind: "snow" | "cat" | "bundle"; id: string; paid: boolean; enabled: boolean; position?: CatPosition; movable?: boolean; point?: { x: number; y: number } | null; sofrehName?: string; sofrehImage?: string | null; onPreview: () => void; onChanged: (paid: boolean, enabled: boolean) => void; onPositionChanged?: (position: CatPosition) => void; onCatSettingsChanged?: (movable: boolean, x: number, y: number) => void }) {
  const cat = kind === "cat"
  const bundle = kind === "bundle"
  const title = bundle ? "هر دو با هم ❄️🐱" : cat ? "گربهٔ پشمالو" : "برف روی سفره ❄️"
  const price = bundle ? DECOR_BUNDLE_PRICE : cat ? CAT_PRICE : SNOW_PRICE
  const [busy, setBusy] = useState(false)
  const [order, setOrder] = useState<{ id: string; code: string; token: string; darametUrl: string } | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [status, setStatus] = useState<"idle" | "pending" | "mismatch">("idle")
  const storeKey = "yalda-" + kind + "-order:" + id
  const [catVariant, setCatVariant] = useState<CatVariant>("cream")
  useEffect(() => {
    const v = localStorage.getItem("yalda-cat-variant")
    if (v === "cream" || v === "black" || v === "garfield") setCatVariant(v)
  }, [])
  function pickVariant(v: CatVariant) {
    setCatVariant(v)
    try { localStorage.setItem("yalda-cat-variant", v) } catch {}
  }
  async function saveCatSettings(nextMovable: boolean, nextPoint: { x: number; y: number }) {
    const prevMovable = movable
    const prevPoint = point ?? CAT_POINT_FALLBACK[position ?? "top-left"]
    onCatSettingsChanged?.(nextMovable, nextPoint.x, nextPoint.y)
    const res = await fetch("/api/sofreh/" + id + "/owner/cat-position", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ movable: nextMovable, x: nextPoint.x, y: nextPoint.y }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (!res?.ok || !data?.ok) {
      onCatSettingsChanged?.(prevMovable, prevPoint.x, prevPoint.y)
      toastManager.add({ title: data?.error ?? "ثبت نشد، دوباره امتحان کن.", type: "error" })
    }
  }

  // An effect order survives closing the sheet / reloading, so paying on
  // Daramet and coming back resumes the same order instead of minting
  // a fresh unpaid one every tap.
  useEffect(() => {
    if (paid) return
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey) ?? "null") as { id?: string; code?: string; token?: string; darametUrl?: string } | null
      if (saved?.id && saved.code && saved.token && saved.darametUrl) {
        setOrder({ id: saved.id, code: saved.code, token: saved.token, darametUrl: saved.darametUrl })
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, paid])

  // Auto-verify in the background while an effect order is open, like the
  // paid-item sheet: returning from Daramet unlocks the effect on its own,
  // without needing the check button. Backoff keeps Daramet traffic
  // under the server gate.
  useEffect(() => {
    if (!order || paid) return
    let stop = false
    const check = async () => {
      if (stop) return
      const res = await fetch("/api/paid-order/" + order.id + "/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: order.token, background: true }),
      }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (stop) return
      if (data?.status === "verified" || data?.status === "used") {
        stop = true
        try { localStorage.removeItem(storeKey) } catch {}
        setOrder(null)
        setSheetOpen(false)
        onChanged(true, true)
        toastManager.add({ title: "پرداخت تأیید شد، " + title + " فعال شد.", type: "success" })
      } else if (data?.reason === "amount_mismatch") setStatus("mismatch")
    }
    let delay = 6000
    let timer: ReturnType<typeof setTimeout>
    const loop = async () => {
      if (stop) return
      if (!document.hidden) await check()
      if (stop) return
      timer = setTimeout(loop, delay)
      delay = Math.min(30000, Math.round(delay * 1.6))
    }
    timer = setTimeout(loop, 800)
    const onVis = () => { if (!document.hidden) void check() }
    document.addEventListener("visibilitychange", onVis)
    window.addEventListener("focus", onVis)
    return () => {
      stop = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVis)
      window.removeEventListener("focus", onVis)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id, paid])

  async function toggle() {
    if (busy) return
    const next = !enabled
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/" + kind, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: next }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || !data?.ok) return toastManager.add({ title: data?.error ?? "ثبت نشد، دوباره امتحان کن.", type: "error" })
    onChanged(true, data[kind + "Enabled"])
  }

  async function startOrder() {
    if (busy) return
    setBusy(true)
    const res = await fetch("/api/sofreh/" + id + "/owner/" + kind + "-order", { method: "POST" }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) return toastManager.add({ title: data?.error ?? "سفارش ساخته نشد، دوباره امتحان کن.", type: "error" })
    if (data[kind + "Paid"]) {
      onChanged(true, data[kind + "Enabled"] ?? true)
      return toastManager.add({ title: title + " قبلاً خریداری شده.", type: "success" })
    }
    const fresh = { id: data.order.id, code: data.order.code, token: data.token, darametUrl: data.darametUrl }
    setOrder(fresh)
    try { localStorage.setItem(storeKey, JSON.stringify(fresh)) } catch {}
    setStatus("idle")
    setSheetOpen(true)
  }

  async function claim() {
    if (!order || busy) return
    setBusy(true)
    for (let i = 0; i < 3; i++) {
      const res = await fetch("/api/paid-order/" + order.id + "/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: order.token }),
      }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (data?.status === "verified" || data?.status === "used") {
        setBusy(false)
        try { localStorage.removeItem(storeKey) } catch {}
        setOrder(null)
        setSheetOpen(false)
        onChanged(true, true)
        return toastManager.add({ title: "پرداخت تأیید شد، " + title + " فعال شد.", type: "success" })
      }
      if (data?.reason === "amount_mismatch") setStatus("mismatch")
      else setStatus("pending")
      if (i < 2) await new Promise((r) => setTimeout(r, data?.retryAfterMs ?? 3000))
    }
    setBusy(false)
  }

  return (
    <div className={cn("rounded-2xl border bg-card p-4", bundle && "border-2 border-gold bg-gold/10 shadow-[0_0_35px_-14px_var(--gold)]")}>
      <div className="flex items-center gap-3.5">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border transition-colors", paid && enabled ? "border-gold/35 bg-gold/10 text-gold" : "bg-muted/40 text-muted-foreground")}>
          {cat || bundle ? <CatArt variant={catVariant} /> : <SnowflakeIcon className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{title}</p>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            {bundle ? "برف و گربهٔ پشمالو با هم، " + fa(SNOW_PRICE + CAT_PRICE - DECOR_BUNDLE_PRICE) + " تومان ارزون‌تر از خرید جدا. هزینه‌ش برای سایته." : cat && (!paid || enabled) ? "یه گوشهٔ صفحهٔ مهمون‌ها خوابیده؛ با فشار دادنش می‌تونی نازش کنی." : paid
              ? enabled
                ? "روی کل صفحه سفره‌ت برف می‌باره و مهمون‌ها هم می‌بیننش."
                : "خریداری شده؛ هر وقت خواستی روشنش کن."
              : "روی کل صفحه سفره‌ت برف می‌باره؛ مهمون‌ها هم می‌بیننش. هزینه‌ش برای سایته."}
          </p>
        </div>
        {paid ? (
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={title}
            disabled={busy}
            onClick={toggle}
            className={cn(
              "relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors duration-200 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
              enabled ? "border-gold/50 bg-gold" : "border-input bg-muted",
            )}
          >
            <span className={cn("absolute top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full bg-white shadow transition-all duration-200", enabled ? "start-[calc(100%-1.375rem)]" : "start-0.5")}>
              {busy && <Spinner className="size-3 text-neutral-700" />}
            </span>
          </button>
        ) : bundle ? <span className="shrink-0 text-left"><span className="block text-xs text-muted-foreground line-through">{fa(SNOW_PRICE + CAT_PRICE)}</span><span className="block text-base font-extrabold text-[#e7b45a]">{fa(price)} تومان</span></span> : <span className="shrink-0 text-sm font-bold text-[#e7b45a]">{fa(price)} تومان</span>
        }
      </div>
      {cat && (
        <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="رنگ گربه">
          {CAT_VARIANTS.map((v) => (
            <button key={v.id} type="button" role="radio" aria-checked={catVariant === v.id} onClick={() => pickVariant(v.id)}
              className={cn("cursor-pointer rounded-xl border p-2 text-xs font-bold transition-colors", catVariant === v.id ? "border-gold/60 bg-gold/10" : "bg-muted/30 hover:bg-muted/60")}>
              <span className="mx-auto block w-12"><CatArt variant={v.id} /></span>
              {v.label}
            </button>
          ))}
        </div>
      )}
      {cat && paid && (
        <CatPlacePicker
          movable={movable}
          point={point ?? CAT_POINT_FALLBACK[position ?? "top-left"]}
          variant={catVariant}
          sofrehName={sofrehName}
          sofrehImage={sofrehImage}
          onSave={saveCatSettings}
        />
      )}
      {!paid && (
        <>
          <Button size="xl" variant="outline" className="mt-3 w-full" onClick={onPreview}>
            <EyeIcon />
            پیش‌نمایش {title}
          </Button>
          <p className="mt-1.5 text-center text-xs text-muted-foreground">قبل از خرید، روی سفره خودت ببینش.</p>
          <Button size="xl" className="mt-2.5 w-full" loading={busy && !order} onClick={() => (order ? setSheetOpen(true) : startOrder())}>
            {(order ? "ادامه پرداخت " : "خرید ") + title}
          </Button>
        </>
      )}
      <Drawer open={sheetOpen && !!order && !paid} onOpenChange={setSheetOpen}>
        <DrawerPopup showBar showCloseButton className="mx-auto max-w-md">
          <DrawerHeader className="items-center text-center">
            <span className="mb-1 grid size-14 place-items-center rounded-full bg-gold/15 text-gold">
              {cat || bundle ? <CatArt variant={catVariant} /> : <SnowflakeIcon className="size-7" />}
            </span>
            <DrawerTitle className="text-xl">پرداخت تو دارمت</DrawerTitle>
            <DrawerDescription className="text-[15px] font-normal leading-7 text-foreground">
              صفحه‌ای که بهش منتقل می‌شید صفحه دونیت به سایته، <strong className="font-bold text-[#e7b45a]">یعنی هزینه‌ای که پرداخت می‌کنید برای خود سایته.</strong> توی دارمت دقیقاً <strong className="font-bold text-[#e7b45a]">{fa(price)} تومان</strong> پرداخت کنید و <strong className="font-bold text-[#e7b45a]">مبلغ و متن دونیت رو تغییر ندید</strong> تا تأیید خودکار به مشکل نخوره. کد سفارشتون <span dir="ltr" className="font-mono font-bold">{order?.code}</span> ـه و با زدن دکمه پرداخت کپی هم می‌شه.
            </DrawerDescription>
          </DrawerHeader>
          <DrawerFooter className="flex-col gap-2 sm:flex-col">
            <Button
              size="xl"
              className="w-full"
              render={
                <a
                  href={order?.darametUrl ?? "https://daramet.com/decomysofreh"}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    if (!order) return
                    navigator.clipboard?.writeText(order.code).catch(() => {})
                    void fetch("/api/paid-order/" + order.id + "/pay-click", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: order.token }), keepalive: true }).catch(() => {})
                    if (openDaramet(order.darametUrl)) e.preventDefault()
                  }}
                />
              }
            >
              پرداخت تو دارمت
            </Button>
            <Button size="xl" variant="outline" className="w-full" loading={busy} disabled={busy} onClick={claim}>
              {busy ? "دارم چک می‌کنم…" : status === "idle" ? "برگشتم، پرداخت رو چک کن" : "دوباره چک کن"}
            </Button>
            {!busy && status === "pending" && <p className="text-center text-sm text-muted-foreground">پرداخت هنوز تو دارمت دیده نشد.</p>}
            {!busy && status === "mismatch" && <p className="text-center text-sm text-muted-foreground">کد پیدا شد، ولی مبلغ درست نیست.</p>}
          </DrawerFooter>
        </DrawerPopup>
      </Drawer>
    </div>
  )
}

function Countdown({ unlockAt, count }: { unlockAt: number; count: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  if (now >= unlockAt) {
    return (
      <Button size="xl" className="mt-6 w-full" onClick={() => location.reload()}>
        غروب یلدا شد، پیام‌ها رو باز کن
      </Button>
    )
  }
  const left = Math.floor((unlockAt - now) / 1000)
  const parts = [
    [Math.floor(left / 86400), "روز"],
    [Math.floor((left % 86400) / 3600), "ساعت"],
    [Math.floor((left % 3600) / 60), "دقیقه"],
    [left % 60, "ثانیه"],
  ] as const
  return (
    <div className="mt-6 rounded-2xl border bg-card p-5 text-center">
      <p className="text-[15px] text-muted-foreground">
        {count ? fa(count) + " پیام منتظرته." : "هنوز پیامی نیومده."} پیام‌ها از ساعت ۶ غروب {jalali(unlockAt)}، شب یلدا، همین‌جا پایین سفره‌ات باز می‌شن؛ روی هر چیدنی بزن تا نامه‌اش رو بخونی.
      </p>
      <div className="mt-4 grid grid-cols-4 gap-2">
        {parts.map(([n, label]) => (
          <div key={label} className="rounded-xl bg-muted py-2">
            <div className="text-2xl font-bold text-gold tabular-nums">{fa(n)}</div>
            <div className="text-xs text-muted-foreground">{label}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Restore({ id, name, restoreUntil, themeVars }: { id: string; name: string; restoreUntil: number; themeVars?: ThemeVars }) {
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const leftHours = Math.max(0, Math.ceil((restoreUntil - Date.now()) / 3600000))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const authKey = await ownerAuthKey(id, password).catch(() => null)
    const res = authKey
      ? await fetch("/api/sofreh/" + id + "/owner/restore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ authKey }),
        }).catch(() => null)
      : null
    if (res?.ok) return location.reload()
    setBusy(false)
    const d = await res?.json().catch(() => null)
    setError(d?.error ?? "برنگشت، دوباره امتحان کن.")
  }

  return (
    <ThemeVarsProvider vars={themeVars}>
    <main className={"mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 pb-16" + (themeVars ? " isolate" : "")} style={themeVars as React.CSSProperties}>
      {themeVars && <ThemeBackdrop />}
      <a href="/" className="mb-8 inline-flex items-center gap-1.5 self-start text-[15px] font-bold text-gold">
        <Logo className="size-6" />
        سفره‌مو بچین
      </a>
      <h1 className="text-2xl leading-[1.6] font-extrabold">سفره‌ی {name} حذف شده</h1>
      <p className="mt-1 text-[15px] leading-7 text-muted-foreground">
        هنوز حدود {fa(leftHours)} ساعت فرصت داری برش گردونی. بعد از اون برای همیشه پاک می‌شه. برای برگردوندنش رمزت رو بزن.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="restore-password">رمز</Label>
          <Input
            id="restore-password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 text-base"
            aria-invalid={!!error}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" size="xl" className="w-full" loading={busy}>
          برگردوندن سفره
        </Button>
      </form>
    </main>
    </ThemeVarsProvider>
  )
}

function Login({ id, name, onDone, themeVars }: { id: string; name: string; onDone: () => void; themeVars?: ThemeVars }) {
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await ownerLogin(id, password).catch(() => ({ error: "اینترنت قطع شد، دوباره امتحان کن." }))
    setBusy(false)
    if (!r.error) return onDone()
    setError(r.error)
  }

  return (
    <ThemeVarsProvider vars={themeVars}>
    <main className={"mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-6 pb-16" + (themeVars ? " isolate" : "")} style={themeVars as React.CSSProperties}>
      {themeVars && <ThemeBackdrop />}
      <a href="/" className="mb-8 inline-flex items-center gap-1.5 self-start text-[15px] font-bold text-gold">
        <Logo className="size-6" />
        سفره‌مو بچین
      </a>
      <h1 className="text-2xl leading-[1.6] font-extrabold">سفره‌ی {name}</h1>
      <p className="mt-1 text-[15px] text-muted-foreground">این صفحه مخصوص خودته. رمزی رو که موقع ساختن سفره گذاشتی وارد کن.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="password">رمز</Label>
          <Input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-11 text-base"
            aria-invalid={!!error}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" size="xl" className="w-full" loading={busy}>
          ورود
        </Button>
      </form>
    </main>
    </ThemeVarsProvider>
  )
}

// Change password from the logged-in session, no current password
// needed. The session stays valid after the change.
function ChangePassword({ id }: { id: string }) {
  const [password, setPassword] = useState("")
  const [password2, setPassword2] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const valid = passwordChecks(password).every((c) => c.ok) && password === password2
  return (
    <div className="mt-6 border-t border-foreground/10 pt-5">
      <h3 className="mb-1 flex items-center gap-2 text-base font-bold"><KeyRoundIcon className="size-5" />تغییر رمز</h3>
      <p className="mb-3 text-sm leading-6 text-muted-foreground">
        رمز جدید رو بزن؛ رمز قبلی لازم نیست و بعد از عوض شدنش هم از سفره بیرون نمی‌ری. هشدار: هر کسی که به همین حساب واردشده دسترسی داشته باشه می‌تونه رمز رو عوض کنه، پس گوشی و مرورگرت رو دست کسی نده.
      </p>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!valid || busy) return
          setBusy(true)
          setError(null)
          setDone(false)
          const r = await changePassword(id, password).catch(() => ({ error: "رمز عوض نشد، دوباره امتحان کن." }))
          setBusy(false)
          if (r.error) return setError(r.error)
          setPassword("")
          setPassword2("")
          setDone(true)
          toastManager.add({ title: "رمزت عوض شد.", type: "success" })
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="new-password">رمز جدید</Label>
          <Input id="new-password" type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="new-password2">تکرار رمز جدید</Label>
          <Input id="new-password2" type="password" required autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} className="h-11 text-base" aria-invalid={password2.length > 0 && password !== password2} />
        </div>
        <PasswordChecklist password={password} password2={password2} />
        {error && <p role="alert" className="text-sm leading-6 text-destructive-foreground">{error}</p>}
        {done && <p className="text-sm font-bold text-gold">رمزت عوض شد. از این به بعد با رمز جدید وارد شو.</p>}
        <Button type="submit" size="xl" className="w-full" loading={busy} disabled={!valid}>تغییر رمز</Button>
      </form>
    </div>
  )
}

function UnlockKey({ onPassword }: { onPassword: (password: string) => Promise<boolean> }) {
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  return (
    <form
      className="mt-6 space-y-3 rounded-2xl border border-gold/40 bg-card p-5"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(false)
        const ok = await onPassword(password)
        setBusy(false)
        setError(!ok)
      }}
    >
      <p className="text-[15px] leading-7">پیام‌ها رمزنگاری شدن و فقط با رمز خودت باز می‌شن. رمزت رو بزن تا روی این دستگاه باز بشن.</p>
      <Input type="password" required autoComplete="current-password" aria-label="رمز" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" aria-invalid={error} />
      {error && <p role="alert" className="text-sm text-destructive-foreground">رمز درست نیست.</p>}
      <Button type="submit" size="xl" className="w-full" loading={busy}>
        باز کردن پیام‌ها
      </Button>
    </form>
  )
}

function ItemDrawer({
  english,
  item,
  unlocked,
  unlockAt,
  priv,
  audioUrl,
  audioBusy,
  onPlay,
  fileMeta,
  fileUrl,
  fileBusy,
  onLoadFile,
  exportBusy,
  exportProgress,
  onExportImage,
  onExportLink,
  onExportVoice,
  onDownloadAudio,
  onDelete,
  onClose,
}: {
  english: boolean
  item: OwnerItem | null
  unlocked: boolean
  unlockAt: number
  priv: CryptoKey | null
  audioUrl?: string
  audioBusy?: boolean
  onPlay?: (it: OwnerItem) => void
  fileMeta?: FileMeta
  fileUrl?: string
  fileBusy?: boolean
  onLoadFile?: (it: OwnerItem) => void
  exportBusy?: string | null
  exportProgress?: number
  onExportImage?: (it: OwnerItem) => void
  onExportLink?: (it: OwnerItem) => void
  onExportVoice?: (it: OwnerItem) => void
  onDownloadAudio?: (it: OwnerItem) => void
  onDelete?: (it: OwnerItem) => Promise<boolean>
  onClose: () => void
}) {
  const [fal, setFal] = useState<Ghazal | null>(null)
  const [falOpen, setFalOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  useEffect(() => { setDeleteOpen(false) }, [item?.id])

  async function openFal() {
    if (fal?.id !== item?.falId) {
      setBusy(true)
      const ghazal = item?.falId ? await fetchFal(item.falId) : null
      setBusy(false)
      if (!ghazal) return toastManager.add({ title: "الان به دیوان حافظ دسترسی نداریم، کمی بعد امتحان کن.", type: "error" })
      setFal(ghazal)
    }
    setFalOpen(true)
  }

  return (
    <>
      <Drawer open={!!item} onOpenChange={(o) => !o && onClose()}>
        <DrawerPopup showBar className="mx-auto w-full max-w-[min(100vw,28rem)] lg:max-w-3xl">
          {item && (
            <>
              <DrawerHeader className="flex-row items-center gap-3 lg:px-8">
                <ItemArt kind={item.kind} className="item-shadow w-14 shrink-0 lg:w-16" />
                <div>
                  <DrawerTitle className="text-xl lg:text-2xl">{item.guest}</DrawerTitle>
                  <DrawerDescription>{ITEMS[item.kind]}</DrawerDescription>
                </div>
              </DrawerHeader>
              <DrawerPanel className="min-w-0 space-y-4 overflow-x-hidden lg:px-8">
                {unlocked && item.audioEnc && priv && (
                  audioUrl ? (
                    <VoicePlayer src={audioUrl} autoPlay onDownload={() => onDownloadAudio?.(item)} downloadBusy={exportBusy === "audio:" + item.id} />
                  ) : (
                    <Button variant="outline" size="xl" className="w-full" loading={audioBusy} onClick={() => onPlay?.(item)}>
                      <PlayIcon />
                      پخش صدا
                    </Button>
                  )
                )}
                {unlocked && priv && isVideoEnc(item.videoEnc) && <OwnerVideo key={item.id} id={item.id} meta={item.videoEnc} priv={priv} english={english} />}
                {unlocked ? (
                  <p className="text-[17px] leading-8 whitespace-pre-wrap lg:text-[19px] lg:leading-10">{item.message}</p>
                ) : (
                  <p className="rounded-xl bg-muted p-4 text-muted-foreground">پیامش از غروب {jalali(unlockAt)}، شب یلدا، باز می‌شه.</p>
                )}
                {unlocked && item.falId ? (
                  <Button variant="outline" size="xl" className="w-full" loading={busy} onClick={openFal}>
                    <ScrollTextIcon />
                    فالی که برات گرفته
                  </Button>
                ) : unlocked && item.kind === "divan" ? (
                  <p className="rounded-xl bg-muted p-4 text-muted-foreground">این مهمون فالی کنار پیامش نگرفته.</p>
                ) : null}
                {unlocked && item.fileEnc && priv && (
                  fileUrl && fileMeta ? (
                    <>
                      {(fileMeta.mime.startsWith("image/") || isImageName(fileMeta.name)) && (
                        <img src={fileUrl} alt={fileMeta.name} className="max-h-80 w-full rounded-xl border object-contain" />
                      )}
                      <a href={fileUrl} download={fileMeta.name} className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-[15px] font-bold text-gold transition hover:bg-muted">
                        <PaperclipIcon className="size-5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{fileMeta.name}</span>
                        <span className="shrink-0 font-normal text-muted-foreground">{humanSize(fileMeta.size)}</span>
                      </a>
                    </>
                  ) : (
                    <Button variant="outline" size="xl" className="w-full" loading={fileBusy} onClick={() => onLoadFile?.(item)}>
                      <PaperclipIcon />
                      باز کردن عکس ضمیمه
                    </Button>
                  )
                )}
                {unlocked && !item.fileEnc && item.fileName && item.fileSize != null && (
                  <>
                    {isImageName(item.fileName) && (
                      <img src={"/api/item/" + item.id + "/file"} alt={item.fileName} className="max-h-80 w-full rounded-xl border object-contain" />
                    )}
                    <a href={"/api/item/" + item.id + "/file"} className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-[15px] font-bold text-gold transition hover:bg-muted">
                      <PaperclipIcon className="size-5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{item.fileName}</span>
                      <span className="shrink-0 font-normal text-muted-foreground">{humanSize(item.fileSize)}</span>
                    </a>
                  </>
                )}
                {unlocked && priv && (
                  <div className="space-y-2 border-t pt-4">
                    <p className="text-sm font-bold">خروجی گرفتن از این پیام</p>
                    <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                      <Button variant="outline" size="xl" loading={exportBusy === "image:" + item.id} disabled={!!exportBusy && exportBusy !== "image:" + item.id} onClick={() => onExportImage?.(item)}>
                        <ImageDownIcon />
                        عکس پیام
                      </Button>
                      <Button variant="outline" size="xl" disabled={!!exportBusy} onClick={() => onExportLink?.(item)}>
                        <LinkIcon />
                        لینک پیام
                      </Button>
                    </div>
                    {item.audioEnc && (
                      <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                        <Button variant="outline" size="xl" loading={exportBusy === "voice:" + item.id} disabled={!!exportBusy && exportBusy !== "voice:" + item.id} onClick={() => onExportVoice?.(item)}>
                          <ClapperboardIcon />
                          {exportBusy === "voice:" + item.id ? fa(Math.round((exportProgress ?? 0) * 100)) + "٪" : "ویدیوی صدا"}
                        </Button>
                        <Button variant="outline" size="xl" loading={exportBusy === "audio:" + item.id} disabled={!!exportBusy && exportBusy !== "audio:" + item.id} onClick={() => onDownloadAudio?.(item)}>
                          <DownloadIcon />
                          دانلود صدا
                        </Button>
                      </div>
                    )}
                    <p className="text-xs leading-5 text-muted-foreground">عکس و ویدیو روی همین دستگاه ساخته می‌شن. لینک پیام، خود پیام رو توی لینک داره؛ هرکی لینک رو داشته باشه می‌تونه بخونتش.</p>
                  </div>
                )}
                {onDelete && (
                  deleteOpen ? (
                    <div className="space-y-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-3">
                      <p className="text-center text-[15px] leading-7">این چیدنی با پیامش برای همیشه از سفره‌ات پاک می‌شه و برنمی‌گرده. مطمئنی؟</p>
                      <div className="flex gap-2">
                        <Button variant="outline" size="xl" className="flex-1" onClick={() => setDeleteOpen(false)}>
                          نه، نگهش دار
                        </Button>
                        <Button
                          variant="destructive"
                          size="xl"
                          className="flex-1"
                          loading={deleteBusy}
                          onClick={async () => {
                            setDeleteBusy(true)
                            const ok = await onDelete(item)
                            setDeleteBusy(false)
                            if (ok) setDeleteOpen(false)
                          }}
                        >
                          آره، حذف کن
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button variant="ghost" size="xl" className="w-full text-destructive-foreground" onClick={() => setDeleteOpen(true)}>
                      <Trash2Icon />
                      حذف این چیدنی
                    </Button>
                  )
                )}
              </DrawerPanel>
            </>
          )}
        </DrawerPopup>
      </Drawer>
      <FalDrawer ghazal={fal} open={falOpen} onOpenChange={setFalOpen} note={item ? "از طرف " + item.guest : undefined} />
    </>
  )
}


function OwnerVideo({ id, priv, meta, english }: { id: string; priv: CryptoKey; meta: VideoEnc; english: boolean }) {
  const [busy, setBusy] = useState(false)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [url, setUrl] = useState("")
  const t = (fa: string, en: string) => english ? en : fa

  useEffect(() => {
    if (!blob) return
    const src = URL.createObjectURL(blob)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [blob])

  async function play() {
    setBusy(true)
    try {
      const res = await fetch("/api/item/" + id + "/video")
      if (!res.ok) throw new Error()
      const bytes = await openVideoBytes(priv, meta, new Uint8Array(await res.arrayBuffer()))
      setBlob(new Blob([bytes], { type: meta.mime }))
    } catch {
      toastManager.add({ title: t("ویدیو باز نشد، دوباره امتحان کن.", "Could not open the video. Try again."), type: "error" })
    } finally {
      setBusy(false)
    }
  }

  return url ? <VideoPlayer src={url} fa={!english} autoPlay /> : (
    <Button variant="outline" size="xl" className="w-full" loading={busy} onClick={play}>
      <PlayIcon />{t("پخش پیام ویدیویی", "Play video message")}
    </Button>
  )
}

// PDF of all letters, built entirely in this browser from the
// already-decrypted messages; a file password is optional.
function ExportLettersPdf({ sofrehName, items, fileMetas, falMap, onNeedFal, onLoadMedia }: { sofrehName: string; items: OwnerItem[]; fileMetas: Record<string, FileMeta>; falMap: Record<number, Ghazal>; onNeedFal: (id: number) => Promise<Ghazal | null>; onLoadMedia: (it: OwnerItem) => Promise<PdfMedia> }) {
  const [open, setOpen] = useState(false)
  const [pdfTheme, setPdfTheme] = useState<"dark" | "cream" | "white">("dark")
  // Media inclusion is the owner's call at export time; default on
  // (that is what was asked for), with the size cost stated plainly.
  const [withMedia, setWithMedia] = useState(true)
  const mediaCount = items.filter((it) => it.audioEnc || isVideoEnc(it.videoEnc) || it.fileEnc || it.fileName).length
  const [withPassword, setWithPassword] = useState(false)
  const [pw, setPw] = useState("")
  const [pw2, setPw2] = useState("")
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [readyUrl, setReadyUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function close(next: boolean) {
    if (busy) return
    if (!next && readyUrl) URL.revokeObjectURL(readyUrl)
    if (!next) setReadyUrl(null)
    setOpen(next)
  }

  function download(url: string) {
    const a = document.createElement("a")
    a.href = url
    a.download = "namehaye-sofreh.pdf"
    a.click()
  }

  async function run() {
    if (withPassword && pw.length < 4) return setError("رمز PDF حداقل ۴ حرف باشه.")
    if (withPassword && pw !== pw2) return setError("دو تا رمز یکی نیستن.")
    setBusy(true)
    setProgress(0)
    setError(null)
    try {
      const { exportLettersPdf } = await import("@/lib/letters-pdf")
      // Progress: fal + media fetching/decrypting is the first half,
      // page painting/encoding the second (all of it when no media).
      const prepSteps = items.length
      let prepDone = 0
      const prep = () => setProgress(Math.round((++prepDone / Math.max(prepSteps, 1)) * (withMedia && mediaCount ? 50 : 20)))
      // Bring in each letter's fal (deduped by id); a fal that fails
      // to load is skipped, the letter itself still exports.
      const falIds = [...new Set(items.map((it) => it.falId).filter((v): v is number => !!v))]
      const fals = new Map<number, Ghazal>()
      let skippedFals = 0
      for (const id of falIds) {
        const ghazal = falMap[id] ?? (await onNeedFal(id))
        if (ghazal) fals.set(id, ghazal)
        else skippedFals++
      }
      // Media, when the owner asked for it: decrypted here, photo
      // painted into the page, voice/video/file embedded in the PDF.
      const media = new Map<string, PdfMedia>()
      let skippedMedia = 0
      for (const it of items) {
        if (withMedia && (it.audioEnc || isVideoEnc(it.videoEnc) || it.fileEnc || it.fileName)) {
          const loaded = await onLoadMedia(it).catch(() => null)
          if (loaded) {
            media.set(it.id, loaded)
            skippedMedia += loaded.failed
          } else skippedMedia++
        }
        prep()
      }
      const letters = items.map((it) => {
        const loaded = media.get(it.id)
        const voice = loaded?.files.find((f) => f.desc.startsWith("پیام صوتی"))
        const video = loaded?.files.find((f) => f.desc.startsWith("پیام ویدیویی"))
        const otherFiles = loaded?.files.filter((f) => f !== voice && f !== video) ?? []
        return {
          guest: it.guest,
          kind: ITEMS[it.kind],
          text: it.message && it.message !== "این پیام هنوز باز نشده." ? it.message : "",
          fal: it.falId ? (fals.get(it.falId) ?? null) : null,
          photo: loaded?.photo ?? null,
          attachments: loaded?.files ?? [],
          notes: [
            ...(it.audioEnc ? [voice ? { text: "پیام صوتی ضمیمهٔ همین PDF است؛ روش بزن، اگه باز نشد از بخش ضمیمه‌های PDF بازش کن", attachment: voice.name } : "پیام صوتی داره"] : []),
            ...(isVideoEnc(it.videoEnc) ? [video ? { text: "پیام ویدیویی ضمیمهٔ همین PDF است؛ روش بزن، اگه باز نشد از بخش ضمیمه‌های PDF بازش کن", attachment: video.name } : "پیام ویدیویی داره"] : []),
            ...otherFiles.map((f) => ({ text: `فایل «${f.name}» ضمیمهٔ همین PDF است؛ روش بزن، اگه باز نشد از بخش ضمیمه‌های PDF بازش کن`, attachment: f.name })),
            ...(!loaded?.photo && !otherFiles.length && (fileMetas[it.id] || it.fileName) ? ["عکس یا فایل داره"] : []),
          ],
        }
      })
      const base = withMedia && mediaCount ? 50 : 20
      const blob = await exportLettersPdf(sofrehName, letters, withPassword ? pw : null, (done, total) =>
        setProgress(base + Math.round((done / total) * (100 - base))),
      pdfTheme)
      const url = URL.createObjectURL(blob)
      setReadyUrl(url)
      // Try to start the download right away, but keep the dialog
      // open with a download button: after a long build some mobile
      // browsers ignore a programmatic download, and then this tap
      // is what actually saves the file.
      download(url)
      setPw("")
      setPw2("")
      const skipped = [
        ...(skippedFals ? [`فال ${skippedFals.toLocaleString("fa-IR")} نامه نیومد`] : []),
        ...(skippedMedia ? [`${skippedMedia.toLocaleString("fa-IR")} مدیا باز نشد و نیومد`] : []),
      ]
      toastManager.add({ title: skipped.length ? `PDF ساخته شد؛ ${skipped.join(" و ")}.` : "PDF نامه‌ها ساخته شد.", type: "success" })
    } catch (err) {
      console.error("letters pdf export failed", err)
      setError("PDF ساخته نشد، دوباره امتحان کن.")
    }
    setBusy(false)
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <FileDownIcon />
        خروجی PDF نامه‌ها
      </Button>
      <Dialog open={open} onOpenChange={close}>
        <DialogPopup className="max-w-sm">
          <DialogHeader>
            <DialogTitle>خروجی PDF نامه‌ها</DialogTitle>
            <DialogDescription>
              همهٔ نامه‌ها با قالب و لوگوی سایت توی یه PDF میان. فایل همین‌جا توی مرورگرت ساخته می‌شه؛ اگه خواستی می‌تونی روش رمز هم بذاری.
            </DialogDescription>
          </DialogHeader>
          <DialogPanel className="space-y-4">
            {readyUrl ? (
              <>
                <p className="text-sm">PDF ساخته شد و دانلودش شروع شد. اگه دانلود نشد، این دکمه رو بزن:</p>
                <Button size="xl" className="w-full" onClick={() => download(readyUrl)}>
                  <FileDownIcon />
                  دانلود PDF
                </Button>
                <Button variant="outline" size="xl" className="w-full" onClick={() => close(false)}>بستن</Button>
              </>
            ) : (
              <>
            <div className="space-y-2">
              <p className="text-sm font-medium">تم PDF</p>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="تم PDF">
                {([
                  { key: "dark", label: "تیرهٔ سایت", bg: "#171008", ink: "#f6eddd" },
                  { key: "cream", label: "کرمی روشن", bg: "#f3e5c8", ink: "#33241a" },
                  { key: "white", label: "سفید ساده", bg: "#ffffff", ink: "#2b2118" },
                ] as const).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    role="radio"
                    aria-checked={pdfTheme === t.key}
                    disabled={busy}
                    onClick={() => setPdfTheme(t.key)}
                    className={"rounded-xl border p-2 text-center transition disabled:opacity-50 " + (pdfTheme === t.key ? "border-[#e7b45a] ring-2 ring-[#e7b45a]/40" : "hover:border-foreground/30")}
                  >
                    <span className="mx-auto block h-14 w-10 rounded-[4px] border border-[#e7b45a]/50 p-1" style={{ background: t.bg }}>
                      <span className="block h-1 rounded-full bg-[#e7b45a]" />
                      <span className="mt-1.5 block h-1 w-3/4 rounded-full opacity-70" style={{ background: t.ink }} />
                      <span className="mt-1 block h-1 w-1/2 rounded-full opacity-50" style={{ background: t.ink }} />
                    </span>
                    <span className="mt-1.5 block text-xs font-bold">{t.label}</span>
                  </button>
                ))}
              </div>
            </div>
            {mediaCount > 0 && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={withMedia}
                disabled={busy}
                onChange={(e) => { setWithMedia(e.target.checked); setError(null) }}
                className="mt-0.5 size-5 shrink-0 accent-[#e7b45a]"
              />
              <span>
                عکس، صدا و ویدیوی پیام‌ها هم توی PDF باشه
                <span className="mt-1 block text-xs leading-5 font-normal text-muted-foreground">
                  عکس تو صفحهٔ نامه میاد و صدا و ویدیو ضمیمهٔ خود PDF می‌شن؛ حجم فایل بیشتر می‌شه. برای باز کردن ضمیمه‌ها PDF رو با Acrobat یا فایرفاکس باز کن؛ کروم ضمیمه‌ها رو نشون نمی‌ده.
                </span>
              </span>
            </label>
            )}
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={withPassword}
                disabled={busy}
                onChange={(e) => { setWithPassword(e.target.checked); setError(null) }}
                className="size-5 shrink-0 accent-[#e7b45a]"
              />
              <span>روی PDF رمز بذار</span>
            </label>
            {withPassword && (<>
            <div className="space-y-2">
              <Label htmlFor="pdf-password">رمز فایل PDF</Label>
              <Input id="pdf-password" type="password" autoComplete="new-password" value={pw} disabled={busy} onChange={(e) => setPw(e.target.value)} className="h-11 text-base" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pdf-password-2">تکرار رمز</Label>
              <Input id="pdf-password-2" type="password" autoComplete="new-password" value={pw2} disabled={busy} onChange={(e) => setPw2(e.target.value)} className="h-11 text-base" aria-invalid={!!error} />
            </div>
            </>)}
            {error && <p role="alert" className="text-sm text-destructive-foreground">{error}</p>}
            <div className="flex gap-2">
              <Button variant="outline" size="xl" className="flex-1" disabled={busy} onClick={() => close(false)}>بی‌خیال</Button>
              <Button size="xl" className="flex-1" loading={busy} disabled={withPassword && (!pw || !pw2)} onClick={run}>
                {busy ? `در حال ساختن… ${progress.toLocaleString("fa-IR")}٪` : "ساختن PDF"}
              </Button>
            </div>
              </>
            )}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  )
}
