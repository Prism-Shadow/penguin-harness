"use client"

import * as React from "react"
import { fill } from "../lib/duration"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { useKitLocale, useKitStrings } from "./kit-provider"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { Progress } from "./progress"

/** The share past which the reading turns to the warning tone. */
const CONTEXT_USAGE_WARNING = 0.8
/** The share past which it turns destructive. */
const CONTEXT_USAGE_DANGER = 0.95

type ContextUsageTone = "default" | "warning" | "destructive"

/** The tone for a share of the context, 0–1. */
function contextUsageTone(ratio: number): ContextUsageTone {
  if (!(ratio > CONTEXT_USAGE_WARNING)) return "default"
  return ratio > CONTEXT_USAGE_DANGER ? "destructive" : "warning"
}

type ContextUsageContextValue = {
  used: number | undefined
  max: number
  ratio: number
  tone: ContextUsageTone
  format: (n: number) => string
}

const ContextUsageContext = React.createContext<ContextUsageContextValue | null>(null)

function useContextUsage() {
  const context = React.useContext(ContextUsageContext)
  if (!context) throw new Error("ContextUsage parts must be used within a ContextUsage.")
  return context
}

/**
 * How full the model's context window is. `used` undefined means nothing has been measured since
 * the context was replaced (after a compaction): an empty track, never a measured zero.
 */
function ContextUsage({
  used,
  max,
  children,
  ...props
}: React.ComponentProps<typeof Popover> & { used: number | undefined; max: number }) {
  const locale = useKitLocale()
  const ratio = used === undefined || !(max > 0) ? 0 : Math.min(1, Math.max(0, used / max))
  const format = React.useCallback(
    (n: number) =>
      new Intl.NumberFormat(locale === "zh" ? "zh-CN" : "en", {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(n),
    [locale]
  )
  const value = React.useMemo(
    () => ({ used, max, ratio, tone: used === undefined ? ("default" as const) : contextUsageTone(ratio), format }),
    [used, max, ratio, format]
  )
  return (
    <ContextUsageContext.Provider value={value}>
      <Popover {...props}>{children}</Popover>
    </ContextUsageContext.Provider>
  )
}

/**
 * The reading as one arc, 16px, in the muted ink until 80%, then warning, then destructive past
 * 95%: the warning is the ring's colour, never a number beside it. Decorative; the trigger
 * carries the name.
 */
function ContextUsageRing({ className, ...props }: React.ComponentProps<"svg">) {
  const { ratio, tone, used } = useContextUsage()
  const r = 6
  const c = 2 * Math.PI * r
  return (
    <svg
      data-slot="context-usage-ring"
      data-tone={tone}
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={cn("pk-context-usage-ring -rotate-90", className)}
      {...props}
    >
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2" className="pk-context-usage-ring-track" />
      {used !== undefined && ratio > 0 && (
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={`${Math.max(ratio * c, 0.5)} ${c}`}
          className="pk-context-usage-ring-value"
        />
      )}
    </svg>
  )
}

/** The toolbar square that opens the breakdown, on click and on hover. */
function ContextUsageTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof PopoverTrigger>) {
  const t = useKitStrings()
  const { ratio, used, max, format, tone } = useContextUsage()
  const percent = used === undefined ? "–" : `${Math.round(ratio * 100)}%`
  const label = fill(t.contextUsage, {
    percent,
    used: used === undefined ? "–" : format(used),
    max: format(max),
  })
  return (
    <PopoverTrigger
      data-slot="context-usage-trigger"
      data-tone={tone}
      openOnHover
      delay={300}
      aria-label={label}
      render={<Button variant="ghost" size="sm" />}
      className={cn("pk-context-usage-trigger", className)}
      {...props}
    >
      <ContextUsageRing />
      {children ?? <span className="pk-context-usage-trigger-percent">{percent}</span>}
    </PopoverTrigger>
  )
}

function ContextUsageContent({
  className,
  side = "top",
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  return (
    <PopoverContent
      data-slot="context-usage-content"
      side={side}
      className={cn("pk-context-usage-content w-64 p-0", className)}
      {...props}
    />
  )
}

/** The headline: the share and the figures, over a bar of the same reading. */
function ContextUsageHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  const { ratio, used, max, format, tone } = useContextUsage()
  return (
    <div
      data-slot="context-usage-header"
      className={cn("pk-context-usage-header flex flex-col", className)}
      {...props}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="pk-context-usage-percent">{used === undefined ? "–" : `${Math.round(ratio * 100)}%`}</span>
        <span className="pk-context-usage-figures">
          {used === undefined ? "–" : format(used)} / {format(max)}
        </span>
      </div>
      <Progress
        value={used === undefined ? 0 : ratio * 100}
        data-tone={tone}
        aria-hidden="true"
        className="pk-context-usage-progress"
      />
      {children}
    </div>
  )
}

function ContextUsageBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="context-usage-body"
      className={cn("pk-context-usage-body flex flex-col", className)}
      {...props}
    />
  )
}

/** One line of the breakdown: what it is (children) and how many tokens (`value`). */
function ContextUsageItem({
  className,
  children,
  value,
  ...props
}: React.ComponentProps<"div"> & { value: number }) {
  const { format } = useContextUsage()
  return (
    <div
      data-slot="context-usage-item"
      className={cn("pk-context-usage-item flex items-center justify-between gap-3", className)}
      {...props}
    >
      <span className="min-w-0 truncate">{children}</span>
      <span className="pk-context-usage-item-value shrink-0">{format(value)}</span>
    </div>
  )
}

function ContextUsageFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="context-usage-footer"
      className={cn("pk-context-usage-footer flex items-center justify-between gap-3", className)}
      {...props}
    />
  )
}

export {
  ContextUsage,
  ContextUsageTrigger,
  ContextUsageRing,
  ContextUsageContent,
  ContextUsageHeader,
  ContextUsageBody,
  ContextUsageItem,
  ContextUsageFooter,
  contextUsageTone,
  useContextUsage,
  CONTEXT_USAGE_WARNING,
  CONTEXT_USAGE_DANGER,
  type ContextUsageTone,
}
