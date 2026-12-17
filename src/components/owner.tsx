"use client"

import { AtSignIcon, ClapperboardIcon, DownloadIcon, EyeOffIcon, HeartIcon, ImageDownIcon, ImageUpIcon, LinkIcon, LogOutIcon, PaperclipIcon, PencilIcon, PlayIcon, ScrollTextIcon, SettingsIcon, Share2Icon, Trash2Icon, XIcon } from "lucide-react"
import Link from "next/link"
import { useCallback, useEffect, useState } from "react"

import { AdminSofrehPanel } from "@/components/admin-sofreh-panel"
import { ItemArt } from "@/components/art/items"
import { FalDrawer } from "@/components/guest"
import { InstallSofreh } from "@/components/install-sofreh"
import { Logo } from "@/components/logo"
import { jalali } from "@/components/landing"
import { ShareButton } from "@/components/share"
import { Board, fa, imageSrc, LinkBox, Placed, ThemeBackdrop } from "@/components/sofreh"
import { ThemeVarsProvider } from "@/components/theme-context"
import { Button } from "@/components/ui/button"
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { toastManager } from "@/components/ui/toast"
import { CARPETS, designImage, ITEMS, humanSize, type CarpetKey, type PublicItem, type Sofreh, type ThemeVars } from "@/lib/catalog"
import { open as openSealed, openBytes, openFileBytes, openFileMeta, type AudioEnc, type FileEnc, type FileMeta, type Sealed } from "@/lib/e2e"
import type { Ghazal } from "@/lib/types"
import { clearMySofrehIf, saveMySofrehRecord } from "@/lib/my-sofreh"
import { forgetKey, loadKey, ownerAuthKey, ownerLogin, unlockWithPassword } from "@/lib/owner-key"
import { useDesktop } from "@/lib/desktop"
import { canRecordVideo, canShareFile, downloadFile, messageLink, renderMessageImage, renderSofrehVideo, renderVoiceVideo, shareFile, shareOrDownload, shareTextLink } from "@/lib/owner-export"
import { cn } from "@/lib/utils"

type OwnerItem = PublicItem & { message?: string; enc?: Sealed | null; falId?: number | null; audioEnc?: AudioEnc | null; fileEnc?: FileEnc | null }

// An attached picture is previewed inline; anything else stays a download.
const isImageName = (n: string) => /\.(jpe?g|png|gif|webp|avif|bmp|ico)$/i.test(n)
type Data = { sofreh: Sofreh; unlockAt: number; unlocked: boolean; pages: { sofreh: Sofreh; items: OwnerItem[] }[]; keys: { kdfSalt: string; wrappedKey: string } }

const ONBOARDING_SLIDES = [
  { icon: null, title: "یلدات مبارک", text: "سفره‌ت باز شد. ممنون که سفره‌ت رو به ما سپردی و این شب رو با ما شریک شدی؛ حالا نوبت خوندن حرف‌هاییه که برات چیدن." },
  { icon: PlayIcon, title: "خواندن پیام‌ها", text: "با دکمه‌ی «خواندن پیام‌ها» از اولین پیام شروع کن و با اسکرول، یکی‌یکی همه رو بخون؛ نامه، عکس، پیام صوتی و فال حافظ هر مهمون همون‌جا کناره‌ست." },
  { icon: ImageDownIcon, title: "عکس و لینک پیام", text: "روی هر پیام که بزنی می‌تونی ازش عکس بگیری یا لینکش رو برای بقیه بفرستی. هرکی لینک رو داشته باشه همون پیام رو می‌بینه، پس با خیال راحت فقط برای آدمش بفرست." },
  { icon: ScrollTextIcon, title: "ویدیوی پیام صوتی", text: "پیام‌های صوتی رو می‌تونی به ویدیو تبدیل کنی؛ صدای مهمونت با متن نامه و موج صدا، آماده‌ی اشتراک گذاشتن." },
  { icon: ClapperboardIcon, title: "ویدیوی چیده شدن سفره", text: "از کل سفره هم ویدیو بگیر؛ چیدنی‌ها یکی‌یکی با اسم مهمون‌ها ظاهر می‌شن. اول خودت ویدیو رو می‌بینی، بعد دانلود یا اشتراکش می‌کنی. همه‌ی خروجی‌ها روی همین دستگاه خودت ساخته می‌شن و جایی آپلود نمی‌شن." },
  { icon: HeartIcon, title: "سفره‌ت پیش توئه", text: "لینک سفره از این به بعد تو «تنظیمات سفره»ست تا صفحه‌ت خلوت بمونه. یلدای گرمی داشته باشی؛ برو سراغ پیام‌ها." },
]

function Onboarding({ name, slide, setSlide, onDone }: { name: string; slide: number; setSlide: (n: number) => void; onDone: () => void }) {
  const last = slide === ONBOARDING_SLIDES.length - 1
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0d0a08] text-[#f6eddd]" role="dialog" aria-label="خوش‌آمد شب یلدا">
      <div className="flex items-center justify-between px-6 pt-6">
        <span className="inline-flex items-center gap-1.5 text-[15px] font-bold text-gold"><Logo className="size-6" />سفره‌مو بچین</span>
        <button type="button" onClick={onDone} className="text-sm text-[#f6eddd]/70">رد کن</button>
      </div>
      <div
        className="flex flex-1 snap-x snap-mandatory overflow-x-auto"
        onScroll={(e) => setSlide(Math.round(Math.abs(e.currentTarget.scrollLeft) / e.currentTarget.clientWidth))}
      >
        {ONBOARDING_SLIDES.map((s, i) => (
          <section key={s.title} className="flex w-full shrink-0 snap-center flex-col items-center justify-center px-10 py-8 text-center">
            {s.icon ? <s.icon className="size-16 text-gold" strokeWidth={1.25} /> : <Logo className="size-36 shrink-0" />}
            <h2 className={(s.icon ? "mt-10" : "mt-12") + " text-3xl font-extrabold"}>{i === 0 ? s.title + "، " + name : s.title}</h2>
            <p className="mt-5 max-w-md text-[17px] leading-9 text-[#f6eddd]/80">{s.text}</p>
          </section>
        ))}
      </div>
      <div className="flex flex-col items-center gap-5 px-6 pb-10">
        <div className="flex gap-2">
          {ONBOARDING_SLIDES.map((s, i) => (
            <span key={s.title} className={"size-2 rounded-full " + (i === slide ? "bg-gold" : "bg-white/25")} />
          ))}
        </div>
        <Button size="xl" className="w-full max-w-md" onClick={(e) => {
          if (last) return onDone()
          const scroller = e.currentTarget.closest("[role=dialog]")?.querySelector(".overflow-x-auto")
          scroller?.scrollBy({ left: -scroller.clientWidth, behavior: "smooth" })
        }}>
          {last ? "شروع کنیم" : "بعدی"}
        </Button>
      </div>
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
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [exportBusy, setExportBusy] = useState<string | null>(null)
  const [exportProgress, setExportProgress] = useState(0)
  // Rendered sofreh video waits here for the owner to preview it in a
  // bottom sheet first; download/share happen only from that sheet.
  const [sofrehVideo, setSofrehVideo] = useState<{ file: File; url: string } | null>(null)
  const [reelsOpen, setReelsOpen] = useState(false)
  // Hafez ghazals for divan items, fetched once per fal id for reels/exports
  const [falMap, setFalMap] = useState<Record<number, Ghazal>>({})
  const [onboardingOpen, setOnboardingOpen] = useState(false)
  const [onboardingSlide, setOnboardingSlide] = useState(0)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deletePassword, setDeletePassword] = useState("")
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // Settings open as a real dialog on desktop and a bottom sheet on phones.
  const desktop = useDesktop()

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
    Promise.all(data.pages.flatMap((p) => p.items).filter((it) => it.enc).map(async (it) => [it.id, await openSealed(key, it.enc!).catch(() => "این پیام باز نشد.")] as const)).then((pairs) =>
      setPlain(Object.fromEntries(pairs)),
    )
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
    const res = await fetch("/api/fal?id=" + it.falId).catch(() => null)
    if (!res?.ok) return null
    const ghazal = (await res.json().catch(() => null)) as Ghazal | null
    if (ghazal) setFalMap((m) => ({ ...m, [ghazal.id]: ghazal }))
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
  const pages = data.pages.map((p) => ({ sofreh: p.sofreh, items: p.items.map((it) => (it.enc ? { ...it, message: plain[it.id] ?? "این پیام هنوز باز نشده." } : it)) }))
  const items = pages.flatMap((p) => p.items)
  // Username is the user's, stored on the first page; a continuation page
  // opening must not prompt for it again.
  const username = sofreh.username ?? pages.find((p) => p.sofreh.username)?.sofreh.username ?? null
  const needsKey = unlocked && key === null && items.some((it) => it.enc || it.fileEnc)
  const shareUrl = location.origin + "/s/" + sofreh.id

  // Exports after unlock, all rendered on this device from the already
  // decrypted letters: picture, link, voice video, sofreh video.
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
    await shareOrDownload(file, "پیام " + it.guest)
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

  async function exportSofrehVideo() {
    if (exportBusy) return
    if (!canRecordVideo()) return toastManager.add({ title: "این مرورگر ویدیو ساختن رو پشتیبانی نمی‌کنه.", type: "error" })
    setExportBusy("sofreh")
    setExportProgress(0)
    const file = await renderSofrehVideo(
      sofreh.name,
      pages.map((pg) => ({ design: pg.sofreh.design, imageSrc: imageSrc(pg.sofreh), items: pg.items })),
      setExportProgress,
    )
    setExportBusy(null)
    if (!file) return toastManager.add({ title: "ویدیوی سفره ساخته نشد، دوباره امتحان کن.", type: "error" })
    // Preview first: the bottom sheet shows the video, and only there
    // can the owner download or share it.
    setSofrehVideo((prev) => {
      if (prev) URL.revokeObjectURL(prev.url)
      return { file, url: URL.createObjectURL(file) }
    })
  }

  function closeSofrehVideo() {
    setSofrehVideo((prev) => {
      if (prev) URL.revokeObjectURL(prev.url)
      return null
    })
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

  const shareLinks = (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">لینک سفره برای دوستات:</p>
      <LinkBox url={shareUrl} label="کپی لینک سفره" />
      {username && (sofreh.usernameShare ?? true) && (
        <>
          <p className="pt-1 text-sm text-muted-foreground">لینک با نام کاربری:</p>
          <LinkBox url={location.origin + "/@" + username} label="کپی لینک نام کاربری" />
        </>
      )}
      <ShareButton name={sofreh.name} url={shareUrl} card={{ design: sofreh.design, imageSrc: imageSrc(sofreh), items: pages[0]?.items ?? [], count: items.length }} className="w-full" />
    </div>
  )

  const settingsFields = (
    <>
      {unlocked && <div className="mb-5 border-b pb-5">{shareLinks}</div>}
      <div className="grid gap-3 lg:grid-cols-2">
        <RenameSofreh id={id} initial={sofreh.name} onRenamed={(name) => {
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, name }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, name } })) } : d))
          saveMySofrehRecord({ ...sofreh, name })
        }} />
        <HideNamesToggle id={id} initial={sofreh.hideNames} onChanged={(hideNames) => {
          setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, hideNames } } : d))
        }} />
        {username && (
          <UsernameShareToggle id={id} username={username} initial={sofreh.usernameShare ?? true} onChanged={(usernameShare) => {
            setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, usernameShare }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, usernameShare } })) } : d))
          }} />
        )}
        <div className="lg:col-span-2">
          <DesignEditor id={id} initial={sofreh.design} onChanged={(design, image) => {
            setData((d) => (typeof d === "object" && d ? { ...d, sofreh: { ...d.sofreh, design, image }, pages: d.pages.map((p) => ({ ...p, sofreh: { ...p.sofreh, design, image } })) } : d))
          }} />
        </div>
      </div>
      <div className="mt-5 border-t pt-4">
        <Button variant="destructive" size="xl" className="w-full" onClick={() => { setSettingsOpen(false); setDeletePassword(""); setDeleteError(null); setDeleteOpen(true) }}>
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
      <div className="flex flex-col lg:mt-4 lg:grid lg:grid-cols-[minmax(0,auto)_24rem] lg:justify-center lg:items-start lg:gap-12">
      <section className="contents lg:order-1 lg:block lg:min-w-0">
      <h1 className="mt-4 text-2xl leading-[1.6] font-extrabold lg:mt-0 lg:text-3xl">سفره‌ی یلدای {sofreh.name}</h1>
      {unlocked && items.length > 0 && <p className="mt-1 text-[15px] text-muted-foreground">یلدات مبارک. پیام‌ها پایین سفره‌ان، روی هر کدوم بزن تا کاملش رو بخونی.</p>}
      <div className="order-3 mt-6 space-y-10">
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
      {pages.length > 1 && <p className="order-3 mt-4 text-center text-sm text-muted-foreground">صفحه‌های قبلی، پایین‌تر همین صفحه‌ان.</p>}

      </section>

      <aside className="contents lg:sticky lg:top-8 lg:order-2 lg:block">
      <div className="order-2 mt-6 space-y-2 lg:mt-0">
        {/* Yalda night: share links move into settings so reading
            the messages stays front and centre. */}
        {!unlocked && shareLinks}
        {unlocked && items.length > 0 && (
          <div className="space-y-1.5">
            <Button size="xl" className="w-full" onClick={() => setReelsOpen(true)}>
              <PlayIcon />
              خواندن پیام‌ها
            </Button>
            <Button variant="outline" size="xl" className="w-full" loading={exportBusy === "sofreh"} disabled={!!exportBusy && exportBusy !== "sofreh"} onClick={exportSofrehVideo}>
              <ClapperboardIcon />
              {exportBusy === "sofreh" ? "دارم ویدیو رو می‌سازم… " + fa(Math.round(exportProgress * 100)) + "٪" : "ویدیوی چیده شدن سفره"}
            </Button>
            <p className="text-center text-xs text-muted-foreground">ویدیو روی همین دستگاه ساخته می‌شه.</p>
          </div>
        )}
        <InstallSofreh />
        <Button variant="outline" size="xl" className="w-full" onClick={() => setSettingsOpen(true)}>
          <SettingsIcon />
          تنظیمات سفره
        </Button>
      </div>
      {/* desktop: a real dialog; phones: the bottom sheet */}
      {desktop ? (
        <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
          <DialogPopup className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="text-xl">تنظیمات سفره</DialogTitle>
              <DialogDescription>اسم سفره، طرح، اسم مهمون‌ها و نام کاربری‌ش رو همین‌جا عوض کن.</DialogDescription>
            </DialogHeader>
            <DialogPanel>{settingsFields}</DialogPanel>
          </DialogPopup>
        </Dialog>
      ) : (
        <Drawer open={settingsOpen} onOpenChange={setSettingsOpen}>
          <DrawerPopup showBar className="mx-auto max-w-md">
            <DrawerHeader>
              <DrawerTitle>تنظیمات سفره</DrawerTitle>
            </DrawerHeader>
            <DrawerPanel className="space-y-2 overflow-y-auto pb-6">{settingsFields}</DrawerPanel>
          </DrawerPopup>
        </Drawer>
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

      {unlocked ? null : <div className="order-2"><Countdown unlockAt={unlockAt} count={items.length} /></div>}
      {needsKey && (
        <div className="order-2">
          <UnlockKey onPassword={async (pw) => {
            const k = await unlockWithPassword(id, pw, data.keys.wrappedKey).catch(() => null)
            if (k) setKey(k)
            return !!k
          }} />
        </div>
      )}

      <section className="order-4 mt-8 space-y-3 lg:mt-6">
        <h2 className="text-lg font-bold">{unlocked ? "پیام‌ها" : "این سفره رو برات چیدن"}</h2>
        {items.length === 0 && <p className="text-muted-foreground">هنوز کسی چیزی نچیده. لینک سفره رو بفرست.</p>}
        {/* own scroll box: a long guest list must not stretch the page */}
        <ScrollArea className="max-h-[26rem]">
        <ul className="space-y-2 pe-3">
          {items.map((it) => (
            <li key={it.id}>
              <button type="button" onClick={() => setOpen(it)} className="flex w-full items-start gap-3 rounded-xl border bg-card p-3 text-start transition hover:bg-muted">
                <ItemArt kind={it.kind} className="item-shadow w-11 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">
                    {it.guest}
                  </span>
                  <span className="line-clamp-2 text-sm leading-6 text-muted-foreground">{unlocked ? it.message : ITEMS[it.kind]}</span>
                  {unlocked && (fileMetas[it.id] || (it.fileName && it.fileSize != null)) && (
                    <span className="mt-1 flex items-center gap-1 text-sm font-bold text-gold">
                      <PaperclipIcon className="size-4 shrink-0" />
                      <span className="truncate">
                        {fileMetas[it.id] ? fileMetas[it.id].name + " · " + humanSize(fileMetas[it.id].size) : it.fileName + " · " + humanSize(it.fileSize!)}
                      </span>
                    </span>
                  )}
                  {unlocked && it.audioEnc && (
                    <span className="mt-1 flex items-center gap-1 text-sm font-bold text-gold">
                      <PlayIcon className="size-4 shrink-0" />
                      پیام صوتی
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
        </ScrollArea>
      </section>

      </aside>
      </div>

      {onboardingOpen && unlocked && !needsKey && (
        <Onboarding
          name={sofreh.name}
          slide={onboardingSlide}
          setSlide={setOnboardingSlide}
          onDone={() => { localStorage.setItem("yalda-onboarding-v1", "1"); setOnboardingOpen(false) }}
        />
      )}

      {reelsOpen && unlocked && (
        <div className="fixed inset-0 z-50 snap-y snap-mandatory overflow-y-auto bg-[#0d0a08] text-[#f6eddd]" role="dialog" aria-label="خواندن پیام‌ها">
          <button type="button" aria-label="بستن" onClick={() => setReelsOpen(false)} className="fixed top-5 end-5 z-10 flex size-11 items-center justify-center rounded-full bg-white/10 backdrop-blur"><XIcon className="size-6" /></button>
          {items.map((it, i) => (
            <section key={it.id} className="relative flex h-dvh snap-start snap-always flex-col items-center overflow-hidden px-8 pt-16 pb-10 text-center">
              {/* No carpet backdrop: its border reads as a frame. Plain
                  ground, spacing around item and letter, and most of the
                  screen left to the letter itself so long ones scroll well. */}
              <div className="relative flex min-h-0 w-full max-w-md flex-1 flex-col items-center">
                <p className="text-sm font-bold text-[#e7b45a]">{fa(i + 1)} از {fa(items.length)}</p>
                <ItemArt kind={it.kind} className={"item-shadow shrink-0 " + (hasPhoto(it) ? "mt-4 h-16 w-16 object-contain sm:h-20 sm:w-20" : "mt-5 h-24 w-24 object-contain sm:h-28 sm:w-28")} />
                <h3 className="mt-5 text-[28px] font-extrabold">{it.guest}</h3>
                <p className="mt-1.5 text-sm text-[#cfbea6]">{ITEMS[it.kind]} برای سفره‌ی {sofreh.name}</p>
                {hasPhoto(it) && (it.fileEnc ? fileUrls[it.id] : "/api/item/" + it.id + "/file") && (
                  // Attached photo with room around it; no frame/border.
                  <img src={it.fileEnc ? fileUrls[it.id] : "/api/item/" + it.id + "/file"} alt={"عکس " + it.guest} className="mt-5 max-h-[23dvh] w-full shrink-0 rounded-3xl object-contain" />
                )}
                {hasPhoto(it) && it.fileEnc && !fileUrls[it.id] && <p className="mt-5 shrink-0 text-sm text-[#cfbea6]">دارم عکس رو باز می‌کنم…</p>}
                <div className="mt-6 min-h-0 w-full flex-1 overflow-y-auto px-1">
                  <p className="text-[18px] leading-9 whitespace-pre-wrap">{it.message}</p>
                  {it.falId && (
                    falMap[it.falId] ? (
                      <div className="mt-12 pb-4">
                        <p className="text-xl font-extrabold text-[#e7b45a]">فال حافظ</p>
                        <p className="mt-2 text-sm text-[#cfbea6]">{falMap[it.falId].title}، از گنجور</p>
                        <div className="mt-8 space-y-6">
                          {falMap[it.falId].couplets.map(([a, b], ci) => (
                            <p key={ci} className="text-[17px] leading-9">
                              {a}
                              <br />
                              {b}
                            </p>
                          ))}
                        </div>
                        {falMap[it.falId].summary && <p className="mt-10 text-[15px] leading-8 text-[#cfbea6]">{falMap[it.falId].summary}</p>}
                      </div>
                    ) : (
                      <p className="mt-12 pb-4 text-sm text-[#cfbea6]">دارم فال حافظ رو باز می‌کنم…</p>
                    )
                  )}
                </div>
                {it.audioEnc && (audioUrls[it.id] ? (
                  <audio className="mt-5 w-full shrink-0" controls autoPlay={false} src={audioUrls[it.id]} />
                ) : (
                  <Button size="xl" className="mt-5 w-full shrink-0" loading={audioBusy === it.id} onClick={() => playAudio(it)}><PlayIcon /> پخش پیام صوتی</Button>
                ))}
                <p className="mt-5 shrink-0 text-xs text-[#cfbea6]">اسکرول کن تا پیام بعدی</p>
              </div>
            </section>
          ))}
        </div>
      )}
      {/* Sofreh video preview: watch it here first, then download/share. */}
      <Drawer open={!!sofrehVideo} onOpenChange={(o) => { if (!o) closeSofrehVideo() }}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          <DrawerHeader>
            <DrawerTitle>ویدیوی چیده شدن سفره</DrawerTitle>
            <DrawerDescription>اول ببینش؛ اگه خوبه دانلود یا اشتراکش کن.</DrawerDescription>
          </DrawerHeader>
          <DrawerPanel className="space-y-3 pb-6">
            {sofrehVideo && (
              <>
                <video
                  key={sofrehVideo.url}
                  src={sofrehVideo.url}
                  controls
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="mx-auto max-h-[55dvh] w-auto max-w-full rounded-3xl bg-black"
                />
                <div className="flex gap-2">
                  <Button size="xl" className="flex-1" onClick={() => downloadFile(sofrehVideo.file)}>
                    <DownloadIcon />
                    دانلود ویدیو
                  </Button>
                  {canShareFile(sofrehVideo.file) && (
                    <Button
                      variant="outline"
                      size="xl"
                      className="flex-1"
                      onClick={async () => {
                        const r = await shareFile(sofrehVideo.file, "سفره‌ی یلدای " + sofreh.name)
                        if (r === "unsupported") toastManager.add({ title: "اشتراک‌گذاری نشد، دانلودش کن.", type: "error" })
                      }}
                    >
                      <Share2Icon />
                      اشتراک‌گذاری
                    </Button>
                  )}
                </div>
                <Button variant="outline" size="xl" className="w-full" onClick={closeSofrehVideo}>
                  بستن
                </Button>
              </>
            )}
          </DrawerPanel>
        </DrawerPopup>
      </Drawer>
      <ItemDrawer item={open} unlocked={unlocked} unlockAt={unlockAt} priv={key ?? null} audioUrl={open ? audioUrls[open.id] : undefined} audioBusy={open ? audioBusy === open.id : false} onPlay={playAudio} fileMeta={open ? fileMetas[open.id] : undefined} fileUrl={open ? fileUrls[open.id] : undefined} fileBusy={open ? fileBusy === open.id : false} onLoadFile={loadFile} exportBusy={exportBusy} exportProgress={exportProgress} onExportImage={exportMessageImage} onExportLink={exportMessageLink} onExportVoice={exportVoiceVideo} onClose={() => setOpen(null)} />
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
    <form onSubmit={submit} className="flex items-center gap-3.5 rounded-2xl border bg-card p-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl border bg-muted/40 text-muted-foreground">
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
      <Button type="submit" size="lg" loading={busy} disabled={!name.trim() || name.trim() === initial}>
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

function UsernameShareToggle({ id, username, initial, onChanged }: { id: string; username: string; initial: boolean; onChanged: (on: boolean) => void }) {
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
        <p className="text-sm font-bold">اشتراک با نام کاربری</p>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          {on ? <>هرکی لینک <span dir="ltr" className="font-mono">decomysofreh.ir/@{username}</span> رو باز کنه به سفره‌ت می‌رسه.</> : "لینک نام کاربری خاموشه و به سفره‌ت نمی‌رسه."}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="اشتراک با نام کاربری"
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
        {count ? fa(count) + " پیام منتظرته." : "هنوز پیامی نیومده."} پیام‌ها از غروب {jalali(unlockAt)}، شب یلدا، باز می‌شن.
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
  onClose,
}: {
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
  onClose: () => void
}) {
  const [fal, setFal] = useState<Ghazal | null>(null)
  const [falOpen, setFalOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function openFal() {
    if (fal?.id !== item?.falId) {
      setBusy(true)
      const res = await fetch("/api/fal?id=" + item?.falId).catch(() => null)
      setBusy(false)
      if (!res?.ok) return toastManager.add({ title: "الان به دیوان حافظ دسترسی نداریم، کمی بعد امتحان کن.", type: "error" })
      setFal(await res.json())
    }
    setFalOpen(true)
  }

  return (
    <>
      <Drawer open={!!item} onOpenChange={(o) => !o && onClose()}>
        <DrawerPopup showBar className="mx-auto max-w-md">
          {item && (
            <>
              <DrawerHeader className="flex-row items-center gap-3">
                <ItemArt kind={item.kind} className="item-shadow w-14 shrink-0" />
                <div>
                  <DrawerTitle className="text-xl">{item.guest}</DrawerTitle>
                  <DrawerDescription>{ITEMS[item.kind]}</DrawerDescription>
                </div>
              </DrawerHeader>
              <DrawerPanel className="space-y-4">
                {unlocked ? (
                  <p className="text-[17px] leading-8 whitespace-pre-wrap">{item.message}</p>
                ) : (
                  <p className="rounded-xl bg-muted p-4 text-muted-foreground">پیامش از غروب {jalali(unlockAt)}، شب یلدا، باز می‌شه.</p>
                )}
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
                {unlocked && item.audioEnc && priv && (
                  audioUrl ? (
                    <audio controls autoPlay src={audioUrl} className="w-full" />
                  ) : (
                    <Button variant="outline" size="xl" className="w-full" loading={audioBusy} onClick={() => onPlay?.(item)}>
                      <PlayIcon />
                      پخش صدا
                    </Button>
                  )
                )}
                {unlocked && priv && (
                  <div className="space-y-2 border-t pt-4">
                    <p className="text-sm font-bold">خروجی گرفتن از این پیام</p>
                    <div className="grid grid-cols-2 gap-2">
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
                      <Button variant="outline" size="xl" className="w-full" loading={exportBusy === "voice:" + item.id} disabled={!!exportBusy && exportBusy !== "voice:" + item.id} onClick={() => onExportVoice?.(item)}>
                        <ClapperboardIcon />
                        {exportBusy === "voice:" + item.id ? "دارم ویدیو رو می‌سازم… " + fa(Math.round((exportProgress ?? 0) * 100)) + "٪" : "ویدیوی پیام صوتی"}
                      </Button>
                    )}
                    <p className="text-xs leading-5 text-muted-foreground">عکس و ویدیو روی همین دستگاه ساخته می‌شن. لینک پیام، خود پیام رو توی لینک داره؛ هرکی لینک رو داشته باشه می‌تونه بخونتش.</p>
                  </div>
                )}
                {unlocked && item.falId ? (
                  <Button variant="outline" size="xl" className="w-full" loading={busy} onClick={openFal}>
                    <ScrollTextIcon />
                    فالی که برات گرفته
                  </Button>
                ) : null}
              </DrawerPanel>
            </>
          )}
        </DrawerPopup>
      </Drawer>
      <FalDrawer ghazal={fal} open={falOpen} onOpenChange={setFalOpen} note={item ? "از طرف " + item.guest : undefined} />
    </>
  )
}
