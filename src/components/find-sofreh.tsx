"use client"

import { useState } from "react"

import { LinkBox } from "@/components/sofreh"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { parseSofrehId } from "@/lib/find"

export function FindSofreh() {
  const [value, setValue] = useState("")
  const [error, setError] = useState(false)

  const id = parseSofrehId(value)
  const ownerUrl = id ? window.location.origin + "/s/" + id + "/owner" : null

  return (
    <form
      className="mt-8"
      onSubmit={(e) => {
        e.preventDefault()
        setError(!id)
      }}
    >
      <Label htmlFor="find-link" className="text-[15px] font-bold">
        لینک سفره‌ت
      </Label>
      <div className="mt-2 flex gap-2">
        <Input
          id="find-link"
          dir="ltr"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://decomysofreh.ir/s/…"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setError(false)
          }}
          aria-invalid={error}
          className="h-12 flex-1 rounded-xl px-3.5 font-mono text-[13px]"
        />
        <Button type="submit" size="xl" className="bg-gold font-bold text-background hover:bg-gold/90">
          پیداش کن
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-[15px] leading-7 text-destructive">
          این لینک رو نفهمیدم. لینک سفره‌ت رو کامل بچسبون.
        </p>
      )}
      {ownerUrl && (
        <div className="mt-6 space-y-3 rounded-xl border border-gold/40 bg-gold/8 p-4">
          <p className="text-[15px] font-bold text-gold">لینک صفحه‌ی خودت اینه:</p>
          <LinkBox url={ownerUrl} label="کپی لینک صفحه‌ی خودت" />
          <a
            href={ownerUrl}
            className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-gold px-5 text-base font-bold text-background shadow transition hover:brightness-110"
          >
            باز کردن
          </a>
          <p className="text-sm leading-7 text-muted-foreground">
            این لینک رو برای خودت نگه دار و به کسی نده؛ با رمزی که موقع ساختن سفره گذاشتی واردش می‌شی.
          </p>
        </div>
      )}
    </form>
  )
}
