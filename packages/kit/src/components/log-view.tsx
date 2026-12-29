"use client"

import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { ArrowDownIcon } from "lucide-react"
import { loadHighlighter } from "../lib/highlighter"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { pathTitleRow, usePathTitle } from "../lib/path-title"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"
import { CopyButton } from "./copy-button"
import { Fold, FoldContent, FoldTrigger } from "./fold"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"
import { part } from "../lib/part"

/** A command's output, a job's log or a terminal transcript: a surface with an optional header. */
const LogView = part("div", "pk-log-view", "group/log-view relative flex w-full min-w-0 flex-col overflow-hidden")

const LogViewHeader = part("div", "pk-log-view-header", "flex min-w-0 shrink-0 items-center")

function LogViewTitle({ className, ref, children, ...props }: React.ComponentProps<"div">) {
  const path = usePathTitle(children)
  const titleRef = useOverflowTitle<HTMLDivElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="log-view-title"
      className={cn("pk-log-view-title min-w-0 truncate", path.path && pathTitleRow, className)}
      {...props}
    >
      {path.children}
    </div>
  )
}

const LogViewActions = part("div", "pk-log-view-actions", "ms-auto flex shrink-0 items-center")

type Token = { content: string; color?: string; fontStyle?: number }
type Ansi = { tokenize: (code: string) => Token[][] }

// eslint-disable-next-line no-control-regex
const ESCAPE = /\x1b\[/

/** The ANSI tokenizer, loaded once some line carries an escape code. */
function useAnsi(lines: readonly string[]) {
  const [ansi, setAnsi] = React.useState<Ansi | null>(null)
  const needed = !ansi && lines.some((line) => ESCAPE.test(line))
  React.useEffect(() => {
    if (!needed) return
    let alive = true
    loadHighlighter("ansi")
      .then((highlighter) => alive && highlighter && setAnsi(highlighter))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [needed])
  return ansi
}

const LogLine = React.memo(function LogLine({ text, ansi }: { text: string; ansi: Ansi | null }) {
  if (text === "") return "\n"
  if (!ESCAPE.test(text)) return text
  // eslint-disable-next-line no-control-regex
  if (!ansi) return text.replace(/\x1b\[[0-9;]*m/g, "")
  const tokens = ansi.tokenize(text)[0] ?? []
  return tokens.map((token, index) => (
    <span
      key={index}
      style={{
        // The default colour stays the log's own ink, so plain and coloured lines match.
        color: token.color === "var(--code-foreground)" ? undefined : token.color,
        fontWeight: token.fontStyle && token.fontStyle & 2 ? 600 : undefined,
      }}
    >
      {token.content}
    </span>
  ))
})

/**
 * The lines. Only the lines in view are in the DOM, so a log of a hundred thousand lines scrolls
 * like a short one. While the reader is at the bottom it follows new lines; scrolled up, it stays
 * put and offers Jump to latest. ANSI colours are drawn when the lines carry escape codes.
 */
function LogViewContent({
  className,
  lines,
  wrap = false,
  lineNumbers = false,
  startLine = 1,
  highlightLast = false,
  "aria-label": ariaLabel,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  /** The output, one string per line. */
  lines: readonly string[]
  /** Wrap long lines instead of scrolling sideways. */
  wrap?: boolean
  /** Number each line. */
  lineNumbers?: boolean
  /** The number of the first line, for a log that was trimmed at the top. */
  startLine?: number
  /** Show the last line in the body ink: the step a running job is on. */
  highlightLast?: boolean
}) {
  const t = useKitStrings()
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const ansi = useAnsi(lines)
  const [following, setFollowing] = React.useState(true)
  const followingRef = React.useRef(true)

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 20,
    overscan: 12,
    // Wrapped lines differ in height, so each is measured; unwrapped lines are one line each.
    measureElement: wrap ? (el) => el.getBoundingClientRect().height : undefined,
  })

  // Follow the end while the reader is there.
  React.useLayoutEffect(() => {
    if (followingRef.current && lines.length > 0) {
      virtualizer.scrollToIndex(lines.length - 1, { align: "end" })
    }
  }, [lines.length, virtualizer])

  const onScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 8
    if (atEnd !== followingRef.current) {
      followingRef.current = atEnd
      setFollowing(atEnd)
    }
  }

  const jump = () => {
    followingRef.current = true
    setFollowing(true)
    virtualizer.scrollToIndex(lines.length - 1, { align: "end" })
    scrollRef.current?.focus({ preventScroll: true })
  }

  const items = virtualizer.getVirtualItems()
  const digits = String(startLine + lines.length - 1).length

  return (
    <div data-slot="log-view-content" className="pk-log-view-content-frame relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        role="log"
        aria-label={ariaLabel}
        tabIndex={0}
        dir="ltr"
        data-wrap={wrap || undefined}
        data-numbered={lineNumbers || undefined}
        onScroll={onScroll}
        className={cn(
          "pk-log-view-content max-h-72 min-h-0 min-w-0 scrollbar-thin overflow-auto text-start font-mono outline-none",
          className
        )}
        style={{ ["--log-view-digits" as string]: `${digits}ch` }}
        {...props}
      >
        <div
          className={cn("relative w-full", !wrap && "min-w-max")}
          style={{ height: virtualizer.getTotalSize() }}
        >
          {items.map((item) => (
            <div
              key={item.key}
              ref={wrap ? virtualizer.measureElement : undefined}
              data-index={item.index}
              data-slot="log-view-line"
              data-last={highlightLast && item.index === lines.length - 1 ? "" : undefined}
              className="pk-log-view-line absolute start-0 top-0 flex w-full"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              {lineNumbers && (
                <span aria-hidden data-slot="log-view-line-number" className="pk-log-view-line-number shrink-0 select-none">
                  {startLine + item.index}
                </span>
              )}
              <span data-slot="log-view-line-content" className="pk-log-view-line-content min-w-0">
                <LogLine text={lines[item.index]!} ansi={ansi} />
              </span>
            </div>
          ))}
        </div>
      </div>
      {/* Kept mounted so it can fade and slide in and out, as MessageScroller's button does. */}
      {lines.length > 0 && (
        <Button
          data-slot="log-view-jump"
          data-active={!following}
          inert={following}
          aria-hidden={following || undefined}
          variant="outline"
          size="xs"
          className="pk-log-view-jump absolute end-3 bottom-3"
          onClick={jump}
        >
          <ArrowDownIcon />
          {t.jumpToLatest}
        </Button>
      )}
    </div>
  )
}

/**
 * A log behind a toggle, for a step list or an error that already says what matters. The button
 * that copies the whole log stands beside the toggle while it is open. The lines stay in the page
 * while folded, so find-in-page and a test can read them.
 */
function LogFold({
  children,
  lines,
  running = false,
  copyLabel,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  "aria-label": ariaLabel,
  ...props
}: Omit<React.ComponentProps<typeof Fold>, "children" | "className"> & {
  /** The toggle's words: "Show log". */
  children: React.ReactNode
  /** The output, one string per line. */
  lines: readonly string[]
  /** The job still writes: its last line stands out. */
  running?: boolean
  /** What the copy button is called. Default "Copy". */
  copyLabel?: string
  className?: string
}) {
  const t = useKitStrings()
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const label = copyLabel ?? t.copy
  return (
    <Fold
      data-slot="log-fold"
      open={open}
      onOpenChange={(next, details) => {
        setOpenState(next)
        onOpenChange?.(next, details)
      }}
      className={cn("flex min-w-0 flex-col", className)}
      {...props}
    >
      <div className="flex min-h-8 items-center justify-between gap-2">
        <FoldTrigger>{children}</FoldTrigger>
        {open && (
          <Tooltip>
            <TooltipTrigger render={<CopyButton value={() => lines.join("\n")} aria-label={label} />} />
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <FoldContent keepMounted>
        <LogView className="mt-2">
          <LogViewContent lines={lines} highlightLast={running} aria-label={ariaLabel} className="max-h-60" />
        </LogView>
      </FoldContent>
    </Fold>
  )
}

export { LogView, LogViewHeader, LogViewTitle, LogViewActions, LogViewContent, LogFold }
