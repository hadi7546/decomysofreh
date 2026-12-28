import { MoveCountdown } from "./move-countdown"
import { useBeginBoardMutation } from "./use-board-sync"
import { useGuestLanguage } from "../guest-language"
import { PencilIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { toastManager } from "@/components/ui/toast"

export function DeleteMineConfirm({ mineId, onDeleted, onCancel }: { mineId: string; onDeleted: () => void; onCancel: () => void }) {
  const { t, en } = useGuestLanguage()
  const beginBoardMutation = useBeginBoardMutation()
  const [busy, setBusy] = useState(false)

  async function confirm() {
    const mutation = beginBoardMutation()
    if (!mutation) return
    try {
      setBusy(true)
      const res = await fetch("/api/item/" + mineId, { method: "DELETE", signal: mutation.signal }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (mutation.signal.aborted) return
      if (!res?.ok) return toastManager.add({ title: (en && data?.error ? "Something went wrong. Please try again." : data?.error) ?? t("حذف نشد، دوباره امتحان کن."), type: "error" })
      onDeleted()
      toastManager.add({ title: t("چیدنی‌ت حذف شد. می‌تونی دوباره بچینی."), type: "success" })
    } catch {
      if (!mutation.signal.aborted) toastManager.add({ title: t("اینترنت قطع شد، دوباره امتحان کن."), type: "error" })
    } finally {
      mutation.finish()
      if (!mutation.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className="flex gap-2">
      <Button variant="outline" size="xl" className="flex-1" onClick={onCancel}>
        {t("نه، نگهش دار")}
      </Button>
      <Button variant="destructive" size="xl" className="flex-1" loading={busy} onClick={confirm}>
        {t("آره، حذف کن")}
      </Button>
    </div>
  )
}

export function DeleteMineButton({ mineId, onDeleted }: { mineId: string; onDeleted: () => void }) {
  const { t } = useGuestLanguage()
  const [open, setOpen] = useState(false)
  if (open)
    return (
      <div className="space-y-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-3">
        <p className="text-center text-[15px] leading-7">{t("چیدنی‌ت با پیامت برای همیشه پاک می‌شه و برنمی‌گرده.")}</p>
        <DeleteMineConfirm mineId={mineId} onDeleted={onDeleted} onCancel={() => setOpen(false)} />
      </div>
    )
  return (
    <Button size="xl" variant="ghost" className="w-full text-destructive-foreground" onClick={() => setOpen(true)}>
      <Trash2Icon />
      {t("حذف چیدنی‌ام")}
    </Button>
  )
}

export function MoveOffer({ moveDeadline, onMove }: { moveDeadline: number | null; onMove: () => void }) {
  return (
    <Button size="xl" variant="outline" className="w-full" onClick={onMove}>
      <MoveCountdown deadline={moveDeadline} />
    </Button>
  )
}

export function DonateButton({ compact = false }: { compact?: boolean }) {
  const { t } = useGuestLanguage()
  return (
    <Button
      size={compact ? "sm" : "xl"}
      variant="outline"
      className={compact ? "flex h-9 shrink-0 border-gold/50 bg-gold/10 px-2 text-sm text-gold hover:bg-gold/20 hover:text-gold min-[390px]:px-3 max-[360px]:[&_svg]:hidden" : "flex h-11 w-full border-gold/50 bg-gold/10 text-gold hover:bg-gold/20 hover:text-gold"}
      render={<a href="https://daramet.com/decomysofreh" target="_blank" rel="noopener noreferrer" />}
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden="true">
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
      </svg>
      {t("دونیت به سایت")}
    </Button>
  )
}

export function Actions({ mineId, canMove, moveDeadline, canPlaceMore, canEdit, onMove, onPick, createHref, onDeleted, onEdit }: { mineId: string | null; canMove: boolean; moveDeadline: number | null; canPlaceMore?: boolean; canEdit?: boolean; onMove: () => void; onPick: () => void; createHref: string; onDeleted: () => void; onEdit: () => void }) {
  const { t } = useGuestLanguage()
  return (
    <div className="flex flex-col gap-2">
      {mineId && !canPlaceMore ? (
        canMove ? (
          <MoveOffer moveDeadline={moveDeadline} onMove={onMove} />
        ) : (
          <p className="py-2 text-center text-[15px] text-muted-foreground">{t("تو قبلا به چیدن این سفره کمک کردی! سفره‌های دیگه‌ای رو پیدا کن.")}</p>
        )
      ) : (
        <>
          {mineId && canMove && <MoveOffer moveDeadline={moveDeadline} onMove={onMove} />}
          <Button size="xl" className="w-full" data-open-picker="" onClick={onPick}>
            {t("یه چیزی بذار روی سفره")}
          </Button>
        </>
      )}
      {mineId && canEdit && (
        <Button size="xl" variant="outline" className="w-full" onClick={onEdit}>
          <PencilIcon />
          {t("ویرایش نامه‌ام")}
        </Button>
      )}
      {mineId && <DeleteMineButton mineId={mineId} onDeleted={onDeleted} />}
      <Button variant="link" className="text-muted-foreground" render={<Link href={createHref} />}>
        {t("سفره خودتو بنداز")}
      </Button>
    </div>
  )
}
