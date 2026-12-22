"use client"

import * as React from "react"
import { fill } from "../lib/duration"
import { formatTokenCount } from "../lib/format"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { useKitStrings, type KitStrings } from "./kit-provider"
import { Popover, PopoverContent, PopoverTrigger } from "./popover"
import { Progress } from "./progress"

/** The share past which the reading turns to the warning tone. */
const CONTEXT_WARNING = 0.8
/** The share past which it turns destructive. */
const CONTEXT_DANGER = 0.95

type ContextTone = "default" | "warning" | "destructive"

/** The tone for a share of the context, 0–1. */
function contextTone(ratio: number): ContextTone {
  if (!(ratio > CONTEXT_WARNING)) return "default"
  return ratio > CONTEXT_DANGER ? "destructive" : "warning"
}

/**
 * The fields of the AI SDK's `LanguageModelUsage` the usage rows read, so
 * `usage={message.metadata.usage}` passes straight through.
 */
type ContextTokenUsage = {
  inputTokens?: number
  outputTokens?: number
  reasoningTokens?: number
  cachedInputTokens?: number
  totalTokens?: number
}

type ContextValue = {
  usedTokens: number | undefined
  maxTokens: number
  usage: ContextTokenUsage | undefined
  modelId: string | undefined
  ratio: number
  tone: ContextTone
  format: (n: number) => string
}

const ContextContext = React.createContext<ContextValue | null>(null)

/** The reading, for a part of your own: the figures, the share, its tone and the number format. */
function useContextValue() {
  const context = React.useContext(ContextContext)
  if (!context) throw new Error("Context parts must be used within a Context.")
  return context
}

/**
 * How full the model's context window is, as in AI SDK Elements: `usedTokens` of `maxTokens`,
 * with the AI SDK's `usage` for the breakdown rows. `usedTokens` undefined means nothing has been
 * measured since the context was replaced (after a compaction): an empty track, never a measured
 * zero. A Popover underneath (AI SDK Elements: HoverCard), so a click opens it as well as hover.
 */
function Context({
  usedTokens,
  maxTokens,
  usage,
  modelId,
  children,
  ...props
}: React.ComponentProps<typeof Popover> & {
  usedTokens: number | undefined
  maxTokens: number
  usage?: ContextTokenUsage
  /** Kept for AI SDK Elements parity; the kit computes no cost from it. */
  modelId?: string
}) {
  const ratio =
    usedTokens === undefined || !(maxTokens > 0) ? 0 : Math.min(1, Math.max(0, usedTokens / maxTokens))
  // One convention in both languages (182K, 1.8K, 1M), as Compaction writes the same quantity.
  const format = formatTokenCount
  const value = React.useMemo(
    () => ({
      usedTokens,
      maxTokens,
      usage,
      modelId,
      ratio,
      tone: usedTokens === undefined ? ("default" as const) : contextTone(ratio),
      format,
    }),
    [usedTokens, maxTokens, usage, modelId, ratio, format]
  )
  return (
    <ContextContext.Provider value={value}>
      <Popover {...props}>{children}</Popover>
    </ContextContext.Provider>
  )
}

/**
 * The reading as one arc, 16px, in the muted ink until 80%, then warning, then destructive past
 * 95%: the warning is the ring's colour, never a number beside it. Decorative; the trigger
 * carries the name.
 */
function ContextRing({ className, ...props }: React.ComponentProps<"svg">) {
  const { ratio, tone, usedTokens } = useContextValue()
  const r = 6
  const c = 2 * Math.PI * r
  return (
    <svg
      data-slot="context-ring"
      data-tone={tone}
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={cn("pk-context-ring -rotate-90", className)}
      {...props}
    >
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2" className="pk-context-ring-track" />
      {usedTokens !== undefined && ratio > 0 && (
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={`${Math.max(ratio * c, 0.5)} ${c}`}
          className="pk-context-ring-value"
        />
      )}
    </svg>
  )
}

/**
 * The button that opens the breakdown, on click and on hover: the ring and the share. `label` says
 * what the share is of, where there is room for the word.
 */
function ContextTrigger({
  className,
  label: word,
  children,
  ...props
}: React.ComponentProps<typeof PopoverTrigger> & { label?: React.ReactNode }) {
  const t = useKitStrings()
  const { ratio, usedTokens, maxTokens, format, tone } = useContextValue()
  const percent = usedTokens === undefined ? "–" : `${Math.round(ratio * 100)}%`
  const label = fill(t.contextUsage, {
    percent,
    used: usedTokens === undefined ? "–" : format(usedTokens),
    max: format(maxTokens),
  })
  return (
    <PopoverTrigger
      data-slot="context-trigger"
      data-tone={tone}
      openOnHover
      delay={300}
      aria-label={label}
      render={<Button variant="ghost" size="sm" />}
      className={cn("pk-context-trigger", className)}
      {...props}
    >
      <ContextRing />
      {word}
      {children ?? <span data-slot="context-percent" className="pk-context-trigger-percent">{percent}</span>}
    </PopoverTrigger>
  )
}

/** The popup. Its accessible name is "Context window" unless you give it one. */
function ContextContent({
  className,
  side = "top",
  ...props
}: React.ComponentProps<typeof PopoverContent>) {
  const t = useKitStrings()
  return (
    <PopoverContent
      data-slot="context-content"
      aria-label={props["aria-labelledby"] ? undefined : t.contextWindow}
      side={side}
      className={cn("pk-context-content w-64 p-0", className)}
      {...props}
    />
  )
}

/** The headline: the share and the figures, over a bar of the same reading. Children replace it. */
function ContextContentHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  const { ratio, usedTokens, maxTokens, format, tone } = useContextValue()
  return (
    <div
      data-slot="context-content-header"
      className={cn("pk-context-content-header flex flex-col", className)}
      {...props}
    >
      {children ?? (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <span className="pk-context-percent">
              {usedTokens === undefined ? "–" : `${Math.round(ratio * 100)}%`}
            </span>
            <span className="pk-context-figures">
              {usedTokens === undefined ? "–" : format(usedTokens)} / {format(maxTokens)}
            </span>
          </div>
          <Progress
            value={usedTokens === undefined ? 0 : ratio * 100}
            data-tone={tone}
            aria-hidden="true"
            className="pk-context-progress"
          />
        </>
      )}
    </div>
  )
}

/** The breakdown: the usage rows, or `ContextItem`s of your own. */
function ContextContentBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="context-content-body"
      className={cn("pk-context-content-body flex flex-col", className)}
      {...props}
    />
  )
}

/**
 * A closing row: the session's cost, a link to compact. The kit computes no cost (AI SDK
 * Elements reads it from `modelId` with tokenlens), so pass what to show as children.
 */
function ContextContentFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="context-content-footer"
      className={cn("pk-context-content-footer flex items-center justify-between gap-3", className)}
      {...props}
    />
  )
}

/** One line of the breakdown: what it is (children) and how many tokens (`value`). */
function ContextItem({
  className,
  children,
  value,
  ...props
}: React.ComponentProps<"div"> & { value: number }) {
  const { format } = useContextValue()
  return (
    <div
      data-slot="context-item"
      className={cn("pk-context-item flex items-center justify-between gap-3", className)}
      {...props}
    >
      <span className="min-w-0 truncate">{children}</span>
      <span className="pk-context-item-value shrink-0">{format(value)}</span>
    </div>
  )
}

type ContextUsageRowProps = React.ComponentProps<"div">

function ContextUsageRow({
  field,
  label,
  slot,
  children,
  ...props
}: ContextUsageRowProps & {
  field: keyof ContextTokenUsage
  label: keyof Pick<KitStrings, "contextInput" | "contextOutput" | "contextReasoning" | "contextCache">
  slot: string
}) {
  const t = useKitStrings()
  const { usage } = useContextValue()
  if (children !== undefined) return <>{children}</>
  const tokens = usage?.[field] ?? 0
  if (!tokens) return null
  return (
    <ContextItem data-slot={slot} value={tokens} {...props}>
      {t[label]}
    </ContextItem>
  )
}

/** `usage.inputTokens`, labelled Input. Nothing when there are none; children replace the row. */
function ContextInputUsage(props: ContextUsageRowProps) {
  return <ContextUsageRow field="inputTokens" label="contextInput" slot="context-input-usage" {...props} />
}

/** `usage.outputTokens`, labelled Output. */
function ContextOutputUsage(props: ContextUsageRowProps) {
  return <ContextUsageRow field="outputTokens" label="contextOutput" slot="context-output-usage" {...props} />
}

/** `usage.reasoningTokens`, labelled Reasoning. */
function ContextReasoningUsage(props: ContextUsageRowProps) {
  return <ContextUsageRow field="reasoningTokens" label="contextReasoning" slot="context-reasoning-usage" {...props} />
}

/** `usage.cachedInputTokens`, labelled Cache. */
function ContextCacheUsage(props: ContextUsageRowProps) {
  return <ContextUsageRow field="cachedInputTokens" label="contextCache" slot="context-cache-usage" {...props} />
}

export {
  Context,
  ContextTrigger,
  ContextRing,
  ContextContent,
  ContextContentHeader,
  ContextContentBody,
  ContextContentFooter,
  ContextItem,
  ContextInputUsage,
  ContextOutputUsage,
  ContextReasoningUsage,
  ContextCacheUsage,
  contextTone,
  useContextValue,
  CONTEXT_WARNING,
  CONTEXT_DANGER,
  type ContextTone,
  type ContextTokenUsage,
}
