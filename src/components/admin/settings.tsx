"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"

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

  const rows = [
    {
      id: "file-upload",
      title: "ضمیمه کردن فایل روی سفره",
      description: "مهمون‌ها موقع چیدن، روی سفره‌ی خودت فایل ضمیمه کنن.",
      checked: fileUpload,
      busy: busyFile,
      onToggle: toggleFileUpload,
    },
    {
      id: "audio",
      title: "ضبط پیام صوتی روی سفره",
      description: "مهمون‌ها موقع چیدن، کنار هدیه‌شون یه پیام صوتی بذارن.",
      checked: audio,
      busy: busyAudio,
      onToggle: toggleAudio,
    },
  ]

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {rows.map((row) => (
        <Card key={row.id}>
          <CardHeader>
            <CardTitle>{row.title}</CardTitle>
            <CardDescription>{row.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
              <div className="space-y-0.5">
                <label htmlFor={row.id} className="text-sm font-medium">
                  {row.checked ? "فعال" : "غیرفعال"}
                </label>
                <p className="text-sm text-muted-foreground">{row.busy ? "در حال ذخیره…" : "تغییر بلافاصله اعمال می‌شود."}</p>
              </div>
              <div className="flex items-center gap-3">
                <Badge variant={row.checked ? "default" : "secondary"}>{row.checked ? "فعال" : "غیرفعال"}</Badge>
                <Switch
                  id={row.id}
                  checked={row.checked}
                  disabled={row.busy}
                  onCheckedChange={() => row.onToggle()}
                  aria-label={row.title}
                />
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
