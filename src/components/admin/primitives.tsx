"use client"

import Link from "next/link"
import type { ComponentType, ReactNode } from "react"
import { Inbox, Minus, TrendingDown, TrendingUp } from "lucide-react"

import { ItemArt } from "@/components/art/items"
import { fa } from "@/components/sofreh"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ITEMS } from "@/lib/catalog"
import type { AdminItem } from "@/lib/db"
import { cn } from "@/lib/utils"
import { hourTime, relativeTime, when } from "@/components/admin/common"
import { Sparkline } from "@/components/admin/charts"

export function DeltaChip({ dir, text }: { dir: "up" | "down" | "flat"; text: string }) {
  const Icon = dir === "up" ? TrendingUp : dir === "down" ? TrendingDown : Minus
  return (
    <Badge variant={dir === "up" ? "success" : dir === "down" ? "destructive" : "outline"}>
      <Icon />
      {text}
    </Badge>
  )
}

export function StatCard({
  label,
  value,
  icon: Icon,
  iconClassName,
  delta,
  hint,
  spark,
  sparkColor,
  footer,
}: {
  label: string
  value: string
  icon: ComponentType<{ className?: string }>
  iconClassName?: string
  delta?: { dir: "up" | "down" | "flat"; text: string }
  hint?: string
  spark?: number[]
  sparkColor?: string
  footer?: ReactNode
}) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium text-muted-foreground">{label}</p>
            <p className="mt-1.5 text-[28px] leading-8 font-extrabold tracking-tight tabular-nums">{value}</p>
          </div>
          <span className={cn("grid size-10 shrink-0 place-items-center rounded-lg border border-gold/25 bg-gold/10 text-gold", iconClassName)}>
            <Icon className="size-5" />
          </span>
        </div>
        <div className="mt-3 flex min-h-6 flex-wrap items-center gap-2">
          {delta && <DeltaChip {...delta} />}
          {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
        </div>
        {spark && spark.length > 1 && (
          <div className="-mx-1 mt-2">
            <Sparkline values={spark} color={sparkColor} />
          </div>
        )}
        {footer}
      </CardContent>
    </Card>
  )
}

export function SectionCard({
  title,
  description,
  action,
  className,
  contentClassName,
  children,
}: {
  title: string
  description?: string
  action?: ReactNode
  className?: string
  contentClassName?: string
  children: ReactNode
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        {action}
      </CardHeader>
      <CardContent className={contentClassName}>{children}</CardContent>
    </Card>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center">
      <span className="grid size-11 place-items-center rounded-full bg-muted text-muted-foreground">
        <Inbox className="size-5" />
      </span>
      <p className="text-sm font-medium">{title}</p>
      {hint && <p className="max-w-sm text-xs leading-5 text-muted-foreground">{hint}</p>}
    </div>
  )
}

// One row of the recent-items feed, shared by summary and activity.
export function ItemFeedRow({ item, time = "relative" }: { item: AdminItem; time?: "relative" | "exact" | "hour" }) {
  return (
    <Link href={"/s/" + item.sofrehId} prefetch={false} className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted/40">
        <ItemArt kind={item.kind} className="w-7" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm">
          <span className="font-medium">{item.guest}</span>
          <span className="text-muted-foreground"> · {ITEMS[item.kind]}</span>
        </span>
        <span className="block truncate text-xs text-muted-foreground">سفره‌ی {item.sofreh}</span>
      </span>
      <span className="shrink-0 text-[11px] whitespace-nowrap text-muted-foreground tabular-nums" title={when(item.created_at)}>
        {time === "relative" ? relativeTime(item.created_at) : time === "hour" ? hourTime(item.created_at) : when(item.created_at)}
      </span>
    </Link>
  )
}

export function RankBadge({ rank }: { rank: number }) {
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full border text-[13px] font-extrabold tabular-nums",
        rank === 1 ? "border-gold/50 bg-gold/15 text-gold" : "bg-muted/50 text-muted-foreground",
      )}
    >
      {fa(rank)}
    </span>
  )
}

export function ProgressBar({ value, max, className }: { value: number; max: number; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(2, (value / max) * 100)) : 0
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)} dir="ltr">
      <div className="h-full rounded-full bg-gold/80 transition-[width] duration-500" style={{ width: pct + "%" }} />
    </div>
  )
}
