import { FalView } from "@/components/fal"
import { Button } from "@/components/ui/button"
import { Drawer, DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer"
import type { Ghazal } from "@/lib/types"
import { useLang } from "./language"

export function FalDrawer({ ghazal, open, onOpenChange, note, animate }: { ghazal: Ghazal | null; open: boolean; onOpenChange: (o: boolean) => void; note?: string; animate?: boolean }) {
  const { en, t } = useLang()
  return (
    <Drawer open={open && !!ghazal} onOpenChange={onOpenChange}>
      <DrawerPopup showBar className="mx-auto max-h-[88dvh] max-w-md lg:max-w-3xl">
        <DrawerHeader className="text-center">
          <DrawerTitle className="text-xl">{t("فال حافظ", "Hafez fal")}</DrawerTitle>
          {note && <DrawerDescription>{note}</DrawerDescription>}
        </DrawerHeader>
        <DrawerPanel>{ghazal && <FalView key={ghazal.id + String(open)} ghazal={ghazal} animate={animate} en={en} />}</DrawerPanel>
        <DrawerFooter>
          <DrawerClose render={<Button size="xl" variant="secondary" className="w-full" />}>{t("باشه", "OK")}</DrawerClose>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  )
}
