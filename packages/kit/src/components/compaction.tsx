"use client"

import * as React from "react"
import { FoldVerticalIcon } from "lucide-react"
import { fill } from "../lib/duration"
import { formatTokenCount } from "../lib/format"
import { useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"

import { useKitStrings } from "./kit-provider"
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTitle,
} from "./trace"

type CompactionStatus = "running" | "done" | "error"

type CompactionContextValue = {
  status: CompactionStatus
  errorText: string | undefined
  before: number | undefined
  after: number | undefined
  format: (n: number) => string
}

const CompactionContext = React.createContext<CompactionContextValue | null>(null)

function useCompaction() {
  const context = React.useContext(CompactionContext)
  if (!context) throw new Error("Compaction parts must be used within a Compaction.")
  return context
}

/**
 * The line a compaction leaves in the transcript: the context was replaced by a summary, from
 * `before` to `after` tokens. It expands to what happened to each part of the context
 * (`CompactionGroup`: pinned, kept, summarized, dropped), so the person can tell what the agent
 * no longer sees. Closed by default; the line itself is the notice. With no `CompactionContent`
 * inside (while it runs, or when it failed) the line is plain text: no chevron, nothing to open.
 */
function Compaction({
  status = "done",
  errorText,
  before,
  after,
  className,
  ...props
}: React.ComponentProps<typeof TraceCollapsible> & {
  status?: CompactionStatus
  /** Why it failed, shown on the line after the title when `status` is `error`. */
  errorText?: string
  /** Tokens in the context before the compaction. */
  before?: number
  /** Tokens after it, once known. */
  after?: number
}) {
  // Token counts read as 182K in both languages, as model limits are written (200K context);
  // Chinese compact notation would mix 1200 and 6.1万 in one list.
  const format = formatTokenCount
  const value = React.useMemo(
    () => ({ status, errorText, before, after, format }),
    [status, errorText, before, after, format]
  )
  return (
    <CompactionContext.Provider value={value}>
      <TraceCollapsible
        data-slot="compaction"
        data-status={status}
        className={cn("pk-compaction", className)}
        {...props}
      />
    </CompactionContext.Provider>
  )
}

/**
 * Why a compaction failed: beside the title while both fit, else on the lines under it (up to
 * three, the full text as its title past that). The title is never cut for it.
 */
function CompactionError({ children }: { children: string }) {
  const ref = useOverflowTitle<HTMLSpanElement>({ lines: true })
  return (
    <span ref={ref} data-slot="compaction-error" className="pk-compaction-error min-w-0">
      {children}
    </span>
  )
}

/**
 * The line: "Compacting the context" while it runs, "Compacted the context" with `182K → 24K`
 * at the row's end after, "Couldn't compact the context" and the reason (`errorText` on the
 * root) when it failed: the reason follows the title on its line while both fit, and otherwise
 * wraps under it, so neither is cut. Children replace the title.
 */
function CompactionTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleTrigger>) {
  const t = useKitStrings()
  const { status, errorText, before, after, format } = useCompaction()
  const title = status === "running" ? t.compacting : status === "error" ? t.compactionFailed : t.compacted
  const done = status === "done" && before !== undefined && after !== undefined
  const figures = done ? fill(t.compactionFigures, { before: format(before), after: format(after) }) : undefined
  // Below sm the unit goes, so the two numbers fit beside the title on a phone.
  const shortFigures = done ? `${format(before)} → ${format(after)}` : undefined
  return (
    <TraceCollapsibleTrigger
      data-slot="compaction-trigger"
      className={cn("pk-compaction-trigger", className)}
      {...props}
    >
      <TraceLine status={status === "running" ? "running" : status === "error" ? "error" : undefined}>
        <TraceIcon>
          <FoldVerticalIcon />
        </TraceIcon>
        {status === "error" && errorText ? (
          <span data-slot="compaction-text" className="pk-compaction-text flex min-w-0 flex-1 flex-wrap">
            <TraceTitle>{children ?? title}</TraceTitle>
            <CompactionError>{errorText}</CompactionError>
          </span>
        ) : (
          <TraceTitle>{children ?? title}</TraceTitle>
        )}
        {figures && (
          <TraceMeta data-slot="compaction-figures" title={figures}>
            <span className="max-sm:hidden">{figures}</span>
            <span className="sm:hidden">{shortFigures}</span>
          </TraceMeta>
        )}
      </TraceLine>
    </TraceCollapsibleTrigger>
  )
}

/** The expanded body: one `CompactionGroup` per fate, in the order pinned, kept, summarized, dropped. */
function CompactionContent({
  className,
  ...props
}: React.ComponentProps<typeof TraceCollapsibleContent>) {
  return (
    <TraceCollapsibleContent
      data-slot="compaction-content"
      className={cn("pk-compaction-content flex flex-col", className)}
      {...props}
    />
  )
}

type CompactionKind = "pinned" | "kept" | "summarized" | "dropped"

/**
 * What happened to one part of the context. `kind` gives the heading (Pinned, Kept, Summarized,
 * Dropped) unless `title` replaces it; the children are `CompactionItem`s.
 */
function CompactionGroup({
  kind,
  title,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"section">, "title"> & {
  kind: CompactionKind
  title?: React.ReactNode
}) {
  const t = useKitStrings()
  const id = React.useId()
  const heading = {
    pinned: t.compactionPinned,
    kept: t.compactionKept,
    summarized: t.compactionSummarized,
    dropped: t.compactionDropped,
  }[kind]
  return (
    <section
      data-slot="compaction-group"
      data-kind={kind}
      aria-labelledby={id}
      className={cn("pk-compaction-group flex flex-col", className)}
      {...props}
    >
      <div id={id} data-slot="compaction-group-title" className="pk-compaction-group-title">
        {title ?? heading}
      </div>
      <ul data-slot="compaction-group-items" className="pk-compaction-group-items flex flex-col">
        {children}
      </ul>
    </section>
  )
}

/**
 * One part of the context: a file, a tool result, an instruction. `value` is its size in tokens,
 * shown at the end.
 */
function CompactionItem({
  value,
  className,
  children,
  ...props
}: React.ComponentProps<"li"> & { value?: number }) {
  const { format } = useCompaction()
  return (
    <li
      data-slot="compaction-item"
      className={cn("pk-compaction-item flex min-w-0 items-baseline justify-between", className)}
      {...props}
    >
      <span className="min-w-0 wrap-break-word">{children}</span>
      {value !== undefined && <span className="pk-compaction-item-value shrink-0">{format(value)}</span>}
    </li>
  )
}

export {
  Compaction,
  CompactionTrigger,
  CompactionContent,
  CompactionGroup,
  CompactionItem,
  useCompaction,
  type CompactionStatus,
  type CompactionKind,
}
