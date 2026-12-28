import { PaperclipIcon, PlayIcon, ScrollTextIcon } from "lucide-react"
import { useState } from "react"
import { ItemArt } from "@/components/art/items"
import { FalDrawer } from "@/components/guest"
import { jalali } from "@/components/landing"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { toastManager } from "@/components/ui/toast"
import { ITEMS, humanSize } from "@/lib/catalog"
import { type FileMeta } from "@/lib/e2e"
import type { Ghazal } from "@/lib/types"
import type { OwnerItem } from "./types"

const isImageName = (n: string) => /\.(jpe?g|png|gif|webp|avif|bmp|ico)$/i.test(n)

export function ItemDrawer({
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
