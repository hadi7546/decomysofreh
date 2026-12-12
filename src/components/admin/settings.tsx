"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { Button } from "@/components/ui/button"

export function SettingsPage({ fileUploadEnabled, audioEnabled }: { fileUploadEnabled: boolean; audioEnabled: boolean }) {
  const router = useRouter()
  const [, startRefresh] = useTransition()
  const [fileUpload, setFileUpload] = useState(fileUploadEnabled)
  const [busyFile, setBusyFile] = useState(false)
  const [audio, setAudio] = useState(audioEnabled)
  const [busyAudio, setBusyAudio] = useState(false)

  const refresh = () => startRefresh(() => router.refresh())

  async function toggleFileUpload() {
    setBusyFile(true)
    const res = await fetch("/api/admin/file-upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !fileUpload }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyFile(false)
    if (!res?.ok || !data?.ok) return
    setFileUpload(data.enabled)
    refresh()
  }

  async function toggleAudio() {
    setBusyAudio(true)
    const res = await fetch("/api/admin/audio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !audio }) }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusyAudio(false)
    if (!res?.ok || !data?.ok) return
    setAudio(data.enabled)
    refresh()
  }

  return (
    <div>
      <h1 className="mb-4 text-xl font-bold">تنظیمات</h1>
      <div className="divide-y rounded-2xl border bg-card">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">ضمیمه کردن فایل روی سفره</p>
            <p className="text-xs text-muted-foreground">مهمون‌ها موقع چیدن، روی سفره‌ی خودت فایل ضمیمه کنن.</p>
          </div>
          <Button variant={fileUpload ? "secondary" : "outline"} size="sm" loading={busyFile} onClick={toggleFileUpload}>
            {fileUpload ? "فعال" : "غیرفعال"}
          </Button>
        </div>
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">ضبط پیام صوتی روی سفره</p>
            <p className="text-xs text-muted-foreground">مهمون‌ها موقع چیدن، کنار هدیه‌شون یه پیام صوتی بذارن.</p>
          </div>
          <Button variant={audio ? "secondary" : "outline"} size="sm" loading={busyAudio} onClick={toggleAudio}>
            {audio ? "فعال" : "غیرفعال"}
          </Button>
        </div>
      </div>
    </div>
  )
}
