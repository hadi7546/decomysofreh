import { FileDownIcon } from "lucide-react"
import { useLayoutEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { toastManager } from "@/components/ui/toast"
import { ITEMS } from "@/lib/catalog"
import { isVideoEnc, type FileMeta } from "@/lib/e2e"
import type { Ghazal } from "@/lib/types"

import type { OwnerItem, PdfMedia } from "./types"

// PDF of all letters, built entirely in this browser from the
// already-decrypted messages; a file password is optional.
export function ExportLettersPdf({ sofrehName, items, fileMetas, falMap, onNeedFal, onLoadMedia }: { sofrehName: string; items: OwnerItem[]; fileMetas: Record<string, FileMeta>; falMap: Record<number, Ghazal>; onNeedFal: (id: number) => Promise<Ghazal | null>; onLoadMedia: (it: OwnerItem) => Promise<PdfMedia> }) {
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
  const downloadUrl = useRef<string | null>(null)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current)
    }
  }, [])
  const [error, setError] = useState<string | null>(null)

  function close(next: boolean) {
    if (busy) return
    if (!next && downloadUrl.current) {
      URL.revokeObjectURL(downloadUrl.current)
      downloadUrl.current = null
      setReadyUrl(null)
    }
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
        if (!mounted.current) return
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
          if (!mounted.current) return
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
      if (!mounted.current) return
      const url = URL.createObjectURL(blob)
      downloadUrl.current = url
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
      if (!mounted.current) return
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
