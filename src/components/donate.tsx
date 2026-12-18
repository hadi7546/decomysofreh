"use client"

import { AlertTriangleIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import { useDesktop } from "@/lib/desktop"

export const DONATE_URL = "https://daramet.com/decomysofreh"

const TITLE = "دونیت به سایت"
const BODY = (
  <>
    صفحه‌ای که بهش منتقل می‌شید صفحه دونیت به سایته،{" "}
    <strong className="font-bold text-gold">یعنی هزینه‌ای که پرداخت می‌کنید برای صاحب سفره نیست، برای خود سایته.</strong>{" "}
    این پول خرج نگه‌داشتن سرور و خود سایت می‌شه. حواستون به این موضوع باشه لطفا. نامه شما باید توی سفره نوشته بشه نه توی صفحه دونیت.
  </>
)

// Every general donate entry point goes through here: tapping it first
// explains where the money goes (dialog on desktop, bottom sheet on
// mobile), and only the confirm button leaves for Daramet.
export function DonateButton({ className, children }: { className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const desktop = useDesktop()

  const header = (
    <>
      <span className="mb-1 grid size-14 place-items-center rounded-full bg-gold/15 text-gold">
        <AlertTriangleIcon className="size-7" />
      </span>
    </>
  )
  const footer = (
    <>
      <Button
        size="xl"
        className="w-full"
        render={<a href={DONATE_URL} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} />}
      >
        ادامه و دونیت تو دارمت
      </Button>
      <Button size="xl" variant="outline" className="w-full" onClick={() => setOpen(false)}>
        بیخیال
      </Button>
    </>
  )

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {desktop ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogPopup className="max-w-md">
            <DialogHeader className="items-center text-center">
              {header}
              <DialogTitle className="text-xl">{TITLE}</DialogTitle>
              <DialogDescription className="text-[15px] font-normal leading-7 text-foreground">{BODY}</DialogDescription>
            </DialogHeader>
            <DialogFooter className="flex-col gap-2 sm:flex-col">{footer}</DialogFooter>
          </DialogPopup>
        </Dialog>
      ) : (
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerPopup showBar className="mx-auto max-w-md">
            <DrawerHeader className="items-center text-center">
              {header}
              <DrawerTitle className="text-xl">{TITLE}</DrawerTitle>
              <DrawerDescription className="text-[15px] font-normal leading-7 text-foreground">{BODY}</DrawerDescription>
            </DrawerHeader>
            <DrawerFooter className="flex-col gap-2 sm:flex-col">{footer}</DrawerFooter>
          </DrawerPopup>
        </Drawer>
      )}
    </>
  )
}
