"use client"

import * as React from "react"
import { loadHighlighter } from "../lib/highlighter"
import { diffTexts, parsePatch, splitRows, type DiffLine, type DiffModel } from "../lib/diff"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { useScrollFocusable } from "../lib/scroll"
import { pathTitleRow, usePathTitle } from "../lib/path-title"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"
import { part } from "../lib/part"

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
  exact = false,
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
  /** Unchanged lines kept around each change; `Infinity` folds none. */
  context?: number
  /**
   * For a change a person has to approve. Every line end counts: a carriage return stays in its
   * line, and a final newline that only one text has is a line of its own. Every character keeps
   * its own shape and width, and a wrapped line breaks wherever the edge falls.
   */
  exact?: boolean
}) {
  const value = React.useMemo<DiffContextValue>(() => {
    const model =
      patch !== undefined ? parsePatch(patch) : diffTexts(before ?? "", after ?? "", context, exact)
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
  }, [before, after, patch, language, context, exact])

  return (
    <DiffContext.Provider value={value}>
      <div
        data-slot="diff"
        data-exact={exact || undefined}
        className={cn("pk-diff group/diff relative flex w-full min-w-0 flex-col overflow-hidden", className)}
        {...props}
      />
    </DiffContext.Provider>
  )
}

const DiffHeader = part("div", "pk-diff-header", "flex min-w-0 shrink-0 items-center")

/** The file's path or a label. It truncates, with the full text as a title. */
function DiffTitle({ className, ref, children, ...props }: React.ComponentProps<"div">) {
  const path = usePathTitle(children)
  const titleRef = useOverflowTitle<HTMLDivElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="diff-title"
      className={cn("pk-diff-title min-w-0 truncate [&_svg]:pointer-events-none [&_svg]:inline-block [&_svg]:align-middle", path.path && pathTitleRow, className)}
      {...props}
    >
      {path.children}
    </div>
  )
}

/** A line under the diff: how much of it is out of sight, and the button that opens it. */
const DiffFooter = part(
  "div",
  "pk-diff-footer",
  "flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-1.5 text-xs text-foreground"
)

const DiffActions = part("div", "pk-diff-actions", "ms-auto flex shrink-0 items-center")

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

/**
 * Draws the characters `from` to `to` of a line. A line comes in pieces, cut where a changed word or
 * a colour begins; `line` is whole, for what a character looks like may depend on where it stands.
 */
type DrawDiffText = (line: string, from: number, to: number) => React.ReactNode

/** A line's text as highlighted pieces, with its changed words in `mark`s. */
function renderText(line: DiffLine, tokens: Token[] | undefined, draw?: DrawDiffText) {
  const pieces: Token[] = tokens?.length ? tokens : [{ content: line.text }]
  if (line.text === "") return "\n"
  if (draw && line.words.length === 0 && !tokens?.length) return draw(line.text, 0, line.text.length)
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
          {draw ? draw(line.text, from, to) : text}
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

const useIsomorphicLayoutEffect = typeof window === "undefined" ? React.useEffect : React.useLayoutEffect

/**
 * Whether a split view would not fit its box: each side needs at least 14rem plus its gutters. It
 * measures the split layout while it shows, and keeps the width that layout needed, so the view
 * goes back to split once the box is that wide again.
 */
function useSplitFits(ref: React.RefObject<HTMLDivElement | null>, split: boolean) {
  const [narrow, setNarrow] = React.useState(false)
  const need = React.useRef(0)
  const narrowRef = React.useRef(narrow)
  narrowRef.current = narrow
  useIsomorphicLayoutEffect(() => {
    const el = ref.current
    if (!el || !split) return
    const check = () => {
      if (!narrowRef.current) {
        if (el.scrollWidth > el.clientWidth + 1) {
          need.current = el.scrollWidth
          setNarrow(true)
        }
      } else if (el.clientWidth >= need.current) setNarrow(false)
    }
    check()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, split, narrow])
  return split && !narrow
}

/**
 * The lines. `view="unified"` interleaves removed and added lines in one column; `view="split"`
 * puts the old file on the left and the new on the right, and wraps long lines so both fit. Each side
 * keeps at least 14rem: in a box too narrow for two such columns (a phone, a narrow dock) a split
 * view shows as unified, wrapped, and `data-view` says which one shows.
 */
function DiffContent({
  className,
  view = "unified",
  wrap = false,
  rows: rowsInSight,
  renderText: draw,
  style,
  ref,
  ...props
}: React.ComponentProps<"div"> & {
  view?: "unified" | "split"
  /** How many lines are in sight; the rest scrolls. Say what is left in a `DiffFooter`. */
  rows?: number
  /** Draws a line's characters in your own way, marks for those nobody would see, say. */
  renderText?: DrawDiffText
  /** Wrap long lines instead of scrolling sideways. The split view always wraps. */
  wrap?: boolean
}) {
  const t = useKitStrings()
  const { model, language, totals } = useDiff()
  const tokens = useSideTokens(model, language)
  const scrollRef = useScrollFocusable<HTMLDivElement>()
  const composedRef = useComposedRefs(scrollRef, ref)
  const wraps = wrap || view === "split"
  const split = useSplitFits(scrollRef, view === "split")

  const lineTokens = (line: DiffLine) =>
    tokens ? (line.kind === "del" ? tokens.old : tokens.new)[line.at] : undefined

  const code = (line: DiffLine) => (
    <span data-slot="diff-code" className="pk-diff-code min-w-0 group-data-exact/diff:break-all group-data-exact/diff:whitespace-break-spaces group-data-exact/diff:[font-variant-ligatures:none]">
      {renderText(line, lineTokens(line), draw)}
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
    if (split) {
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
      ref={composedRef}
      data-slot="diff-content"
      data-view={split ? "split" : "unified"}
      data-wrap={wraps || undefined}
      dir="ltr"
      className={cn(
        "pk-diff-content min-h-0 min-w-0 scroll-fade-x scrollbar-thin overflow-auto text-start font-mono",
        className
      )}
      style={rowsInSight === undefined ? style : { maxHeight: `calc(${rowsInSight} * 1lh + 0.375rem)`, ...style }}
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
            split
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

export { Diff, DiffHeader, DiffTitle, DiffActions, DiffStat, DiffContent, DiffFooter, type DrawDiffText }
