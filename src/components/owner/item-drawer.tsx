import { ClapperboardIcon, DownloadIcon, ImageDownIcon, LinkIcon, PaperclipIcon, PlayIcon, ScrollTextIcon, Trash2Icon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

import { ItemArt } from "@/components/art/items"
import { FalDrawer } from "@/components/guest"
import { jalali } from "@/components/landing"
import { fa } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { toastManager } from "@/components/ui/toast"
import { VideoPlayer } from "@/components/video-message"
import { VoicePlayer } from "@/components/voice-player"
import { humanSize, ITEMS } from "@/lib/catalog"
import { isVideoEnc, type FileMeta } from "@/lib/e2e"
import type { Ghazal } from "@/lib/types"

import { isImageName, type OwnerItem } from "./types"

export function ItemDrawer({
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
  onLoadVideo,
  onNeedFal,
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
  onLoadVideo: (it: OwnerItem) => Promise<Blob | null>
  onNeedFal: (id: number) => Promise<Ghazal | null>
  onDelete?: (it: OwnerItem) => Promise<boolean>
  onClose: () => void
}) {
  const [fal, setFal] = useState<Ghazal | null>(null)
  const [falOpen, setFalOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const selectedItem = useRef(item?.id)
  useLayoutEffect(() => {
    selectedItem.current = item?.id
    setDeleteOpen(false)
    setFalOpen(false)
    setBusy(false)
    return () => { selectedItem.current = undefined }
  }, [item?.id])

  async function openFal() {
    if (fal?.id !== item?.falId) {
      setBusy(true)
      const ghazal = item?.falId ? await onNeedFal(item.falId) : null
      if (selectedItem.current !== item?.id) return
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
                {unlocked && priv && isVideoEnc(item.videoEnc) && <OwnerVideo key={JSON.stringify([item.id, item.videoEnc])} english={english} load={() => onLoadVideo(item)} />}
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


export function OwnerVideo({ load, english }: { load: () => Promise<Blob | null>; english: boolean }) {
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const [blob, setBlob] = useState<Blob | null>(null)
  const [url, setUrl] = useState("")
  const t = (fa: string, en: string) => english ? en : fa

  useEffect(() => {
    if (!blob) return
    const src = URL.createObjectURL(blob)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [blob])

  useEffect(() => () => request.current?.abort(), [])

  async function play() {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    const result = await load()
    if (controller.signal.aborted) return
    request.current = null
    setBusy(false)
    if (result) setBlob(result)
    else toastManager.add({ title: t("ویدیو باز نشد، دوباره امتحان کن.", "Could not open the video. Try again."), type: "error" })
  }

  return url ? <VideoPlayer src={url} fa={!english} autoPlay /> : (
    <Button variant="outline" size="xl" className="w-full" loading={busy} onClick={play}>
      <PlayIcon />{t("پخش پیام ویدیویی", "Play video message")}
    </Button>
  )
}
