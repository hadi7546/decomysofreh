import { useBeginBoardMutation } from "./use-board-sync"
import { MoveCountdown } from "./move-countdown"
import { PencilIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { toastManager } from "@/components/ui/toast"
import { useLang } from "./language"

// «حذف چیدنی‌ام»: the confirm replaces the button in place (in the done
// sheet it takes over the whole sheet), never a separate dialog. Only
// ever rendered for the caller's own item (mineId comes from the
// guest-cookie bootstrap).
export function DeleteMineConfirm({ mineId, onDeleted, onCancel }: { mineId: string; onDeleted: () => void; onCancel: () => void }) {
  const { t, err } = useLang()
  const beginMutation = useBeginBoardMutation()
  const [busy, setBusy] = useState(false)

  async function confirm() {
    const mutation = beginMutation()
    if (!mutation) return
    try {
      setBusy(true)
      const res = await fetch("/api/item/" + mineId, { method: "DELETE", signal: mutation.signal }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (mutation.signal.aborted) return
      if (!res?.ok) return toastManager.add({ title: err(data?.error, "حذف نشد، دوباره امتحان کن.", "It was not deleted. Try again."), type: "error" })
      onDeleted()
      toastManager.add({ title: t("چیدنی‌ت حذف شد. می‌تونی دوباره بچینی.", "Your item was deleted. You can place another one."), type: "success" })
    } catch {
      if (!mutation.signal.aborted) toastManager.add({ title: t("اینترنت قطع شد، دوباره امتحان کن.", "The connection dropped. Try again."), type: "error" })
    } finally {
      mutation.finish()
      if (!mutation.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className="flex gap-2">
      <Button variant="outline" size="xl" className="flex-1" disabled={busy} onClick={onCancel}>
        {t("نه، نگهش دار", "No, keep it")}
      </Button>
      <Button variant="destructive" size="xl" className="flex-1" loading={busy} onClick={confirm}>
        {t("آره، حذف کن", "Yes, delete it")}
      </Button>
    </div>
  )
}

// The guest's own-item actions as one quiet row under the single
// primary button, instead of a stack of full-width buttons: edit,
// move («جابه‌جاش کن», no timer until pressed; the countdown appears
// after), and delete. Delete confirms in a box under the row.
export function QuietMineActions({ mineId, canMove, moveDeadline, moveStarting, canEdit, onMove, onEdit, onDeleted }: { mineId: string; canMove: boolean; moveDeadline: number | null; moveStarting?: boolean; canEdit?: boolean; onMove: () => void; onEdit: () => void; onDeleted: () => void }) {
  const { t, en } = useLang()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const chip = "h-10 flex-1 rounded-xl px-2 text-sm"
  return (
    <div className="w-full">
      <div className="flex gap-2">
        {canEdit && (
          <Button variant="outline" className={chip} onClick={onEdit}>
            <PencilIcon className="size-4" />
            {t("ویرایش نامه‌ام", "Edit my letter")}
          </Button>
        )}
        {canMove && (
          <Button variant="outline" className={chip} loading={moveStarting} onClick={onMove}>
            <MoveCountdown deadline={moveDeadline} en={en} />
          </Button>
        )}
        <Button variant="ghost" className={chip + " text-destructive-foreground"} onClick={() => setDeleteOpen((o) => !o)}>
          <Trash2Icon className="size-4" />
          {t("حذف چیدنی‌ام", "Delete my item")}
        </Button>
      </div>
      {deleteOpen && (
        <div className="mt-2 space-y-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-3">
          <p className="text-center text-[15px] leading-7">{t("چیدنی‌ت با پیامت برای همیشه پاک می‌شه و برنمی‌گرده.", "Your item and its message will be deleted for good.")}</p>
          <DeleteMineConfirm mineId={mineId} onDeleted={onDeleted} onCancel={() => setDeleteOpen(false)} />
        </div>
      )}
    </div>
  )
}

export function DonateButton({ compact = false }: { compact?: boolean }) {
  const { t } = useLang()
  return (
    <Button
      size={compact ? "sm" : "xl"}
      variant="outline"
      className={compact ? "flex h-9 shrink-0 border-gold/50 bg-gold/10 px-3 text-sm text-gold hover:bg-gold/20 hover:text-gold" : "flex h-11 w-full border-gold/50 bg-gold/10 text-gold hover:bg-gold/20 hover:text-gold"}
      render={<a href="https://daramet.com/decomysofreh" target="_blank" rel="noopener noreferrer" />}
    >
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden="true">
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
      </svg>
      {t("دونیت به سایت", "Donate to the site")}
    </Button>
  )
}

export function Actions({ mineId, canMove, moveDeadline, canPlaceMore, canEdit, onMove, onPick, createHref, onDeleted, onEdit }: { mineId: string | null; canMove: boolean; moveDeadline: number | null; canPlaceMore?: boolean; canEdit?: boolean; onMove: () => void; onPick: () => void; createHref: string; onDeleted: () => void; onEdit: () => void }) {
  const { t } = useLang()
  return (
    <div className="flex flex-col gap-2">
      {mineId && !canPlaceMore ? (
        <Button size="xl" className="w-full" render={<Link href={createHref} prefetch={false} />}>
          {t("سفره خودتو بنداز", "Make your own sofreh")}
        </Button>
      ) : (
        <Button data-open-picker="" size="xl" className="w-full" onClick={onPick}>
          {t("یه چیزی بذار روی سفره", "Place something on the sofreh")}
        </Button>
      )}
      {mineId && <QuietMineActions mineId={mineId} canMove={canMove} moveDeadline={moveDeadline} canEdit={canEdit} onMove={onMove} onEdit={onEdit} onDeleted={onDeleted} />}
      {(!mineId || canPlaceMore) && (
        <Button variant="link" className="h-8 text-muted-foreground" render={<Link href={createHref} prefetch={false} />}>
          {t("سفره خودتو بنداز", "Make your own sofreh")}
        </Button>
      )}
    </div>
  )
}
