"use client"

import * as React from "react"
import { BrainIcon } from "lucide-react"
import { fill, formatDuration, useElapsed } from "../lib/duration"
import { usePresence } from "../lib/presence"
import { cn } from "../lib/utils"

import { useKitLocale, useKitStrings } from "./kit-provider"
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTitle,
} from "./trace"

type ReasoningContextValue = {
  isStreaming: boolean
  /** Milliseconds the model thought, once known. */
  duration: number | undefined
  startedAt: number | undefined
}

const ReasoningContext = React.createContext<ReasoningContextValue | null>(null)

function useReasoning() {
  const context = React.useContext(ReasoningContext)
  if (!context) throw new Error("Reasoning parts must be used within a Reasoning.")
  return context
}

/** How long after the thinking ends an auto-opened Reasoning folds itself. */
const AUTO_CLOSE_MS = 1000

/**
 * The model's thinking, as one Trace line that expands to the text. While `isStreaming` it
 * opens itself and its line shimmers with a live clock; a second after the thinking ends it
 * folds back to "Thought for 12s", unless the reader opened or closed it in the meantime.
 */
function Reasoning({
  isStreaming = false,
  duration: durationProp,
  open: openProp,
  defaultOpen,
  onOpenChange,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof TraceCollapsible>, "open" | "onOpenChange" | "defaultOpen"> & {
  isStreaming?: boolean
  /** How long the model thought, in seconds (AI SDK) — measured from `isStreaming` when absent. */
  duration?: number
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [innerOpen, setInnerOpen] = React.useState(defaultOpen ?? isStreaming)
  const open = openProp ?? innerOpen
  const touched = React.useRef(false)
  const [startedAt, setStartedAt] = React.useState<number | undefined>(() =>
    isStreaming ? Date.now() : undefined
  )
  const [measured, setMeasured] = React.useState<number | undefined>(undefined)
  const wasStreaming = React.useRef(isStreaming)

  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) setInnerOpen(next)
      onOpenChange?.(next)
    },
    [openProp, onOpenChange]
  )

  React.useEffect(() => {
    if (isStreaming && !wasStreaming.current) {
      setStartedAt(Date.now())
      setMeasured(undefined)
      touched.current = false
      setOpen(true)
    }
    if (!isStreaming && wasStreaming.current) {
      if (startedAt !== undefined) setMeasured(Date.now() - startedAt)
      wasStreaming.current = false
      if (!touched.current && defaultOpen === undefined) {
        const id = window.setTimeout(() => setOpen(false), AUTO_CLOSE_MS)
        return () => window.clearTimeout(id)
      }
    }
    wasStreaming.current = isStreaming
  }, [isStreaming, startedAt, setOpen, defaultOpen])

  const duration = durationProp !== undefined ? durationProp * 1000 : measured
  const context = React.useMemo(
    () => ({ isStreaming, duration, startedAt }),
    [isStreaming, duration, startedAt]
  )

  return (
    <ReasoningContext.Provider value={context}>
      <TraceCollapsible
        data-slot="reasoning"
        data-streaming={isStreaming || undefined}
        open={open}
        onOpenChange={(next) => {
          touched.current = true
          setOpen(next)
        }}
        className={cn("pk-reasoning", className)}
        {...props}
      >
        {children}
      </TraceCollapsible>
    </ReasoningContext.Provider>
  )
}

/**
 * The line: a brain mark and "Thinking" while it streams, "Thought" after, with the time at the
 * row's end (a live clock, then the total), in the column the durations of the rows around it
 * share. Children replace the title.
 */
function ReasoningTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleTrigger>) {
  const t = useKitStrings()
  const locale = useKitLocale()
  const { isStreaming, duration, startedAt } = useReasoning()
  const elapsed = useElapsed(startedAt, isStreaming)
  const title = isStreaming ? t.thinking : t.thought
  // A live clock counts whole seconds from 0s (never "0ms" before its first tick), then the total.
  // Between the two (the render the thinking ends in, before the total is measured) the clock's
  // last reading stays, so the figure is one element that changes, not one that leaves and comes
  // back; it fades in when it first appears and out if it goes.
  const time =
    elapsed !== undefined && (isStreaming || duration === undefined)
      ? elapsed < 1000 && isStreaming
        ? locale === "zh" ? "0 秒" : "0s"
        : formatDuration(Math.floor(elapsed / 1000) * 1000, locale)
      : duration !== undefined && !isStreaming
        ? formatDuration(duration, locale)
        : undefined
  const lastTime = React.useRef(time)
  if (time !== undefined) lastTime.current = time
  const metaRef = React.useRef<HTMLSpanElement>(null)
  const shown = usePresence(metaRef, time !== undefined)
  return (
    <TraceCollapsibleTrigger
      data-slot="reasoning-trigger"
      className={cn("pk-reasoning-trigger", className)}
      {...props}
    >
      <TraceLine status={isStreaming ? "running" : undefined}>
        <TraceIcon>
          <BrainIcon />
        </TraceIcon>
        {/* The sentence ("Thought for 12s") is the title's tooltip; the row shows the time at its end. */}
        <TraceTitle title={!isStreaming && duration !== undefined ? fill(t.thoughtFor, { duration: formatDuration(duration, locale) }) : undefined}>
          {children ?? title}
        </TraceTitle>
        {shown && (
          <TraceMeta ref={metaRef} data-slot="reasoning-duration">
            {time ?? lastTime.current}
          </TraceMeta>
        )}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

/** The thinking text, kept as written (line breaks included). */
function ReasoningContent({
  className,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleContent>) {
  return (
    <TraceCollapsibleContent
      data-slot="reasoning-content"
      className={cn("pk-reasoning-content whitespace-pre-wrap", className)}
      {...props}
    />
  )
}

export { Reasoning, ReasoningTrigger, ReasoningContent, useReasoning }
