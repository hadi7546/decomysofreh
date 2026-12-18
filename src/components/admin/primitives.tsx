"use client"

import Link from "next/link"
import type { ComponentType, ReactNode } from "react"
import { Inbox, Minus, TrendingDown, TrendingUp } from "lucide-react"

import { ItemArt } from "./item-art"
import { fa } from "@/lib/format"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ITEMS } from "@/lib/catalog"
import type { AdminItem } from "@/lib/types"
import { cn } from "@/lib/utils"
import { hourTime, relativeTime, when } from "@/components/admin/common"
import { Sparkline } from "@/components/admin/charts"

export function DeltaChip({ dir, text }: { dir: "up" | "down" | "flat"; text: string }) {
  const Icon = dir === "up" ? TrendingUp : dir === "down" ? TrendingDown : Minus
  return (
    <Badge variant={dir === "up" ? "success" : dir === "down" ? "destructive" : "outline"} className="max-w-full shrink whitespace-normal text-center leading-4">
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
  tone = 1,
}: {
  label: string
  value: string
  icon: ComponentType<{ className?: string }>
  iconClassName?: string
  delta?: { dir: "up" | "down" | "flat"; text: string }
  hint?: string
  spark?: number[]
  sparkColor?: string
  tone?: number
}) {
  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="@container p-3.5 sm:p-5">
        <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
          <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-current/10 sm:size-9" style={{ color: `var(--chart-${tone})` }}>
            <Icon className={cn("size-[18px]", iconClassName)} />
          </span>
          {label}
        </div>
        <div className="my-2 flex items-center justify-between gap-2">
          <p className="shrink-0 text-[clamp(20px,16cqw,30px)] leading-9 font-extrabold whitespace-nowrap tabular-nums">{value}</p>
          {spark && spark.length > 1 && <Sparkline values={spark} color={sparkColor} className="hidden min-w-0 max-w-[38%] @[175px]:block" />}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-5 text-muted-foreground">
          {hint}
          {delta && <span className={cn("text-[11px] font-semibold", delta.dir === "up" ? "text-(--chart-2)" : delta.dir === "down" && "text-destructive")}>{delta.text}</span>}
        </div>
      </div>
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
    <Card className={cn("min-w-0", className)}>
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
    <Link href={"/s/" + item.sofrehId} prefetch={false} className="flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/50">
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
      <span className="min-w-0 shrink text-end text-[11px] text-muted-foreground tabular-nums" title={when(item.created_at)}>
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
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  return (
    <div className={cn("h-1.5 overflow-hidden rounded-full bg-muted", className)} dir="ltr">
      <div className="h-full rounded-full bg-(--chart-2) transition-[width] duration-500" style={{ width: pct + "%" }} />
    </div>
  )
}
