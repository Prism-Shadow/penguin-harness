"use client"

import * as React from "react"
import { loadHighlighter } from "../lib/highlighter"
import { diffTexts, parsePatch, splitRows, type DiffLine, type DiffModel } from "../lib/diff"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { useScrollFocusable } from "../lib/scroll"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

type Token = { content: string; color?: string; fontStyle?: number }

interface DiffContextValue {
  model: DiffModel
  language?: string
  /** Lines in the whole old and new text, when the diff was computed from texts. */
  totals?: { old: number; new: number }
  added: number
  removed: number
}

const DiffContext = React.createContext<DiffContextValue | null>(null)

function useDiff() {
  const context = React.useContext(DiffContext)
  if (!context) throw new Error("Diff parts must be used inside <Diff>.")
  return context
}

/**
 * The difference between two versions of a file, or a unified patch, with syntax highlighting and
 * the changed words of each edited line marked. Pass `before` and `after`, or `patch`.
 */
function Diff({
  className,
  before,
  after,
  patch,
  language,
  context = 3,
  ...props
}: React.ComponentProps<"div"> & {
  /** The old text. */
  before?: string
  /** The new text. */
  after?: string
  /** A unified patch (`git diff` output), read as given, instead of `before` and `after`. */
  patch?: string
  /** A language from the highlighter's list (`ts`, `css`, `json`…). Plain text without one. */
  language?: string
  /** Unchanged lines kept around each change. */
  context?: number
}) {
  const value = React.useMemo<DiffContextValue>(() => {
    const model =
      patch !== undefined ? parsePatch(patch) : diffTexts(before ?? "", after ?? "", context)
    let added = 0
    let removed = 0
    for (const hunk of model.hunks)
      for (const line of hunk.lines) {
        if (line.kind === "add") added++
        else if (line.kind === "del") removed++
      }
    const count = (text: string) => (text === "" ? 0 : text.replace(/\n$/, "").split("\n").length)
    return {
      model,
      language,
      totals: patch === undefined ? { old: count(before ?? ""), new: count(after ?? "") } : undefined,
      added,
      removed,
    }
  }, [before, after, patch, language, context])

  return (
    <DiffContext.Provider value={value}>
      <div
        data-slot="diff"
        className={cn("pk-diff group/diff relative flex w-full min-w-0 flex-col overflow-hidden", className)}
        {...props}
      />
    </DiffContext.Provider>
  )
}

function DiffHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="diff-header"
      className={cn("pk-diff-header flex min-w-0 shrink-0 items-center", className)}
      {...props}
    />
  )
}

/** The file's path or a label. It truncates, with the full text as a title. */
function DiffTitle({ className, ref, ...props }: React.ComponentProps<"div">) {
  const titleRef = useOverflowTitle<HTMLDivElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="diff-title"
      className={cn(
        "pk-diff-title min-w-0 truncate [&_svg]:pointer-events-none [&_svg]:inline-block [&_svg]:align-middle",
        className
      )}
      {...props}
    />
  )
}

function DiffActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="diff-actions"
      className={cn("pk-diff-actions ms-auto flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

/** Lines added and removed: `+12 −3`. Inside `Diff` it counts its diff; outside, pass the counts. */
function DiffStat({
  className,
  added,
  removed,
  ...props
}: React.ComponentProps<"span"> & { added?: number; removed?: number }) {
  const t = useKitStrings()
  const context = React.useContext(DiffContext)
  const plus = added ?? context?.added ?? 0
  const minus = removed ?? context?.removed ?? 0
  return (
    <span
      data-slot="diff-stat"
      role="img"
      aria-label={t.diffStat.replace("{added}", String(plus)).replace("{removed}", String(minus))}
      className={cn("pk-diff-stat inline-flex shrink-0 items-center whitespace-nowrap", className)}
      {...props}
    >
      <span data-slot="diff-stat-added" className="pk-diff-stat-added">
        +{plus}
      </span>
      <span data-slot="diff-stat-removed" className="pk-diff-stat-removed">
        −{minus}
      </span>
    </span>
  )
}

/** Each side's highlighted tokens, line by line; null until the grammar loads (or for plain text). */
function useSideTokens(model: DiffModel, language: string | undefined) {
  const [tokens, setTokens] = React.useState<{
    model: DiffModel
    old: Token[][]
    new: Token[][]
  } | null>(null)

  React.useEffect(() => {
    if (!language) return
    let alive = true
    loadHighlighter(language)
      .then((highlighter) => {
        if (!alive || !highlighter) return
        setTokens({
          model,
          old: highlighter.tokenize(model.oldSide.join("\n")),
          new: highlighter.tokenize(model.newSide.join("\n")),
        })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [model, language])

  return tokens?.model === model ? tokens : null
}

/** A line's text as highlighted pieces, with its changed words in `mark`s. */
function renderText(line: DiffLine, tokens: Token[] | undefined) {
  const pieces: Token[] = tokens?.length ? tokens : [{ content: line.text }]
  if (line.text === "") return "\n"
  const out: React.ReactNode[] = []
  let at = 0
  let key = 0
  const style = (token: Token) =>
    token.color || token.fontStyle
      ? {
          color: token.color,
          fontWeight: token.fontStyle && token.fontStyle & 2 ? 600 : undefined,
          fontStyle: token.fontStyle && token.fontStyle & 1 ? "italic" : undefined,
        }
      : undefined
  // One mark per changed range, however many syntax tokens it spans, so a change reads as one run.
  let run: { end: number; children: React.ReactNode[] } | null = null
  const flush = () => {
    if (!run) return
    out.push(
      <mark key={key++} data-slot="diff-word" className="pk-diff-word">
        {run.children}
      </mark>
    )
    run = null
  }
  for (const token of pieces) {
    const start = at
    const end = at + token.content.length
    at = end
    // Cut the token where a changed word begins or ends.
    const cuts = new Set([start, end])
    for (const [a, b] of line.words) {
      if (a > start && a < end) cuts.add(a)
      if (b > start && b < end) cuts.add(b)
    }
    const points = [...cuts].sort((x, y) => x - y)
    for (let i = 0; i < points.length - 1; i++) {
      const from = points[i]!
      const to = points[i + 1]!
      const text = token.content.slice(from - start, to - start)
      const range = line.words.find(([a, b]) => from >= a && to <= b)
      // A changed word is set in the foreground: the syntax colours are only guaranteed 4.5:1 on
      // the code fills, not on the stronger word mark (F1-a11y-005).
      const span = (
        <span key={key++} style={range ? { ...style(token), color: undefined } : style(token)}>
          {text}
        </span>
      )
      if (!range) {
        flush()
        out.push(span)
        continue
      }
      if (run && run.end !== range[1]) flush()
      run ??= { end: range[1], children: [] }
      run.children.push(span)
    }
  }
  flush()
  return out
}

function Gutter({ value }: { value: number | null }) {
  return (
    <span aria-hidden data-slot="diff-line-number" className="pk-diff-line-number select-none">
      {value ?? ""}
    </span>
  )
}

function Sign({ kind }: { kind: DiffLine["kind"] | "empty" }) {
  return (
    <span data-slot="diff-sign" className="pk-diff-sign select-none">
      {kind === "add" ? "+" : kind === "del" ? "−" : ""}
    </span>
  )
}

/**
 * The lines. `view="unified"` interleaves removed and added lines in one column; `view="split"`
 * puts the old file on the left and the new on the right, and wraps long lines so both fit. Each side
 * keeps at least 14rem; in a narrower container the two scroll sideways instead of wrapping every
 * few characters.
 */
function DiffContent({
  className,
  view = "unified",
  wrap = false,
  ...props
}: React.ComponentProps<"div"> & {
  view?: "unified" | "split"
  /** Wrap long lines instead of scrolling sideways. The split view always wraps. */
  wrap?: boolean
}) {
  const t = useKitStrings()
  const { model, language, totals } = useDiff()
  const tokens = useSideTokens(model, language)
  const scrollRef = useScrollFocusable<HTMLDivElement>()
  const wraps = wrap || view === "split"

  const lineTokens = (line: DiffLine) =>
    tokens ? (line.kind === "del" ? tokens.old : tokens.new)[line.at] : undefined

  const code = (line: DiffLine) => (
    <span data-slot="diff-code" className="pk-diff-code min-w-0">
      {renderText(line, lineTokens(line))}
    </span>
  )

  // The unchanged lines a fold stands for: before the first hunk, between hunks and after the last.
  const folds = React.useMemo(() => {
    const out: (number | null)[] = []
    let lastOld = 0
    for (const hunk of model.hunks) {
      const first = hunk.lines.find((l) => l.oldNo !== null)?.oldNo ?? null
      out.push(totals && first !== null ? first - 1 - lastOld : null)
      for (const line of hunk.lines) if (line.oldNo !== null) lastOld = line.oldNo
    }
    out.push(totals ? totals.old - lastOld : null)
    return out
  }, [model, totals])

  const fold = (index: number, header?: string) => {
    const count = folds[index]
    if (count === 0) return null
    if (count === null && !header) return null
    return (
      <div key={`fold-${index}`} data-slot="diff-fold" className="pk-diff-fold col-span-full">
        {count !== null && count !== undefined
          ? t.unchangedLines.replace("{count}", String(count))
          : header}
      </div>
    )
  }

  const rows: React.ReactNode[] = []
  model.hunks.forEach((hunk, h) => {
    const separator = fold(h, h === 0 ? undefined : hunk.header)
    if (separator) rows.push(separator)
    if (view === "split") {
      splitRows(hunk.lines).forEach((row, r) => {
        rows.push(
          <div key={`${h}-${r}`} data-slot="diff-row" className="pk-diff-row col-span-full grid grid-cols-subgrid">
            {(["left", "right"] as const).map((side) => {
              const line = row[side]
              const kind = line ? (line.kind === "context" ? "context" : line.kind) : "empty"
              return (
                <div
                  key={side}
                  data-slot="diff-line"
                  data-kind={kind}
                  data-side={side}
                  className="pk-diff-line col-span-3 grid grid-cols-subgrid"
                >
                  <Gutter value={line ? (side === "left" ? line.oldNo : line.newNo) : null} />
                  <Sign kind={kind} />
                  {line ? code(line) : <span />}
                </div>
              )
            })}
          </div>
        )
      })
    } else {
      hunk.lines.forEach((line, l) => {
        rows.push(
          <div
            key={`${h}-${l}`}
            data-slot="diff-line"
            data-kind={line.kind}
            className="pk-diff-line col-span-full grid grid-cols-subgrid"
          >
            <Gutter value={line.oldNo} />
            <Gutter value={line.newNo} />
            <Sign kind={line.kind} />
            {code(line)}
          </div>
        )
      })
    }
  })
  const tail = model.hunks.length > 0 ? fold(model.hunks.length) : null
  if (tail) rows.push(tail)

  return (
    <div
      ref={scrollRef}
      data-slot="diff-content"
      data-view={view}
      data-wrap={wraps || undefined}
      dir="ltr"
      className={cn(
        "pk-diff-content min-h-0 min-w-0 scroll-fade-x scrollbar-thin overflow-auto text-start font-mono",
        className
      )}
      {...props}
    >
      {model.hunks.length === 0 ? (
        <div data-slot="diff-empty" className="pk-diff-empty font-sans">
          {t.noChanges}
        </div>
      ) : (
        <div
          data-slot="diff-lines"
          className={cn(
            "pk-diff-lines grid",
            view === "split"
              ? "grid-cols-[auto_auto_minmax(14rem,1fr)_auto_auto_minmax(14rem,1fr)]"
              : wraps
                ? "grid-cols-[auto_auto_auto_minmax(0,1fr)]"
                : "min-w-max grid-cols-[auto_auto_auto_1fr]"
          )}
        >
          {rows}
        </div>
      )}
    </div>
  )
}

export { Diff, DiffHeader, DiffTitle, DiffActions, DiffStat, DiffContent }
