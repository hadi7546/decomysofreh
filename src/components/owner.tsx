"use client"

import { LogOutIcon, PaperclipIcon, PlayIcon, SettingsIcon, Trash2Icon } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { AdminSofrehPanel } from "@/components/admin-sofreh-panel"
import { ItemArt } from "@/components/art/items"
import { InstallSofreh } from "@/components/install-sofreh"
import { HeaderBrand } from "@/components/header-brand"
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
import { ITEMS, humanSize, type ThemeVars } from "@/lib/catalog"
import { open as openSealed, openBytes, openFileBytes, openFileMeta, type FileMeta } from "@/lib/e2e"
import { clearMySofrehIf, saveMySofrehRecord } from "@/lib/my-sofreh"
import { forgetKey, loadKey, ownerAuthKey, unlockWithPassword } from "@/lib/owner-key"
import { useDesktop } from "@/lib/desktop"
import { ItemDrawer } from "./owner/item-drawer"
import { Countdown, Login, Restore, UnlockKey } from "./owner/owner-access"
import { DesignEditor, HideNamesToggle, RenameSofreh, UsernameClaim, UsernameShareToggle } from "./owner/owner-settings"
import type { OwnerData, OwnerItem } from "./owner/types"

export function Owner({ id, name, themeVars, deletedAt, restoreUntil }: { id: string; name: string; themeVars?: ThemeVars; deletedAt?: number; restoreUntil?: number }) {
  const [data, setData] = useState<OwnerData | "login" | null>(null)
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

  async function playAudio(it: OwnerItem) {
    if (!key || !it.audioEnc || audioUrls[it.id]) return
    setAudioBusy(it.id)
    const res = await fetch("/api/item/" + it.id + "/audio").catch(() => null)
    if (!res?.ok) {
      setAudioBusy(null)
      return toastManager.add({ title: "صدا باز نشد، دوباره امتحان کن.", type: "error" })
    }
    try {
      const bytes = new Uint8Array(await res.arrayBuffer())
      const plainBytes = await openBytes(key, it.audioEnc, bytes)
      const url = URL.createObjectURL(new Blob([plainBytes], { type: it.audioEnc.mime }))
      setAudioUrls((m) => ({ ...m, [it.id]: url }))
    } catch {
      toastManager.add({ title: "صدا باز نشد، دوباره امتحان کن.", type: "error" })
    }
    setAudioBusy(null)
  }

  async function loadFile(it: OwnerItem) {
    if (!key || !it.fileEnc || fileUrls[it.id] || fileBusy === it.id) return
    setFileBusy(it.id)
    const res = await fetch("/api/item/" + it.id + "/file").catch(() => null)
    if (!res?.ok) {
      setFileBusy(null)
      return toastManager.add({ title: "عکس باز نشد، دوباره امتحان کن.", type: "error" })
    }
    try {
      const bytes = new Uint8Array(await res.arrayBuffer())
      const plainBytes = await openFileBytes(key, it.fileEnc, bytes)
      const meta = fileMetas[it.id]
      const url = URL.createObjectURL(new Blob([plainBytes], { type: meta?.mime || "application/octet-stream" }))
      setFileUrls((m) => ({ ...m, [it.id]: url }))
    } catch {
      toastManager.add({ title: "عکس باز نشد، دوباره امتحان کن.", type: "error" })
    }
    setFileBusy(null)
  }

  const load = useCallback(async () => {
    const res = await fetch("/api/sofreh/" + id + "/owner", { cache: "no-store" }).catch(() => null)
    if (res?.status === 401) return setData("login")
    if (!res?.ok) return toastManager.add({ title: "اینترنت قطع شد، صفحه رو دوباره باز کن.", type: "error" })
    const d = (await res.json()) as OwnerData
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
  // Username is the user's, stored on the first page; a continuation page
  // opening must not prompt for it again.
  const username = sofreh.username ?? pages.find((p) => p.sofreh.username)?.sofreh.username ?? null
  const needsKey = unlocked && key === null && items.some((it) => it.enc || it.fileEnc)
  const shareUrl = location.origin + "/s/" + sofreh.id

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
            <HeaderBrand linked={false} />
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
        <HeaderBrand />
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
        <p className="text-sm text-muted-foreground">لینک سفره برای دوستات:</p>
        <LinkBox url={shareUrl} label="کپی لینک سفره" />
        {username && (sofreh.usernameShare ?? true) && (
          <>
            <p className="pt-1 text-sm text-muted-foreground">لینک با نام کاربری:</p>
            <LinkBox url={location.origin + "/@" + username} label="کپی لینک نام کاربری" />
          </>
        )}
        <ShareButton name={sofreh.name} url={shareUrl} card={{ design: sofreh.design, imageSrc: imageSrc(sofreh), items: pages[0]?.items ?? [], count: items.length }} className="w-full" />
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

      <ItemDrawer item={open} unlocked={unlocked} unlockAt={unlockAt} priv={key ?? null} audioUrl={open ? audioUrls[open.id] : undefined} audioBusy={open ? audioBusy === open.id : false} onPlay={playAudio} fileMeta={open ? fileMetas[open.id] : undefined} fileUrl={open ? fileUrls[open.id] : undefined} fileBusy={open ? fileBusy === open.id : false} onLoadFile={loadFile} onClose={() => setOpen(null)} />
      <AdminSofrehPanel id={id} />
    </main>
    </ThemeVarsProvider>
  )
}
