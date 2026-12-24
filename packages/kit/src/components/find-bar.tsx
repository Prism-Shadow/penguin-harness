"use client"

import * as React from "react"
import { ArrowDownIcon, ArrowUpIcon, CaseSensitiveIcon, SearchIcon, XIcon } from "lucide-react"
import { backInPlace, beforeField, standOf, type Stand } from "../lib/return-focus"
import { part } from "../lib/part"
import { cn } from "../lib/utils"
import { Button } from "./button"
import { useKitStrings } from "./kit-provider"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "./input-group"

/* ------------------------------------------------------------------------------------------------
 * useFind: find in an element's rendered text.
 *
 * The unit of a search is a block (the nearest p, li, td, pre, heading…), whose text nodes are
 * joined, so a query matches across inline markup (`say **hello** now`) but never across
 * paragraphs. Hits are painted with the CSS Custom Highlight API (`::highlight(pk-find)`), so
 * nothing in the DOM changes and a component re-rendering under an open search (a reply still
 * streaming, a code block colouring itself) is never fought. Where the API is missing the search
 * still counts and scrolls; it just does not paint.
 * --------------------------------------------------------------------------------------------- */

const SKIP = "script, style, noscript, svg, textarea, input, select, .katex-mathml, [data-find-skip]"
const BLOCK =
  "p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dd, dt, figcaption, summary, label, button, div, section, article, header, footer, aside, tr"

interface Span {
  node: Text
  start: number
  end: number
}

function indexHits(root: HTMLElement, query: string, matchCase: boolean): Range[] {
  if (query === "") return []
  const blocks = new Map<Element, { text: string; spans: Span[] }>()
  const order: Element[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent || parent.closest(SKIP)) return NodeFilter.FILTER_REJECT
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const block = node.parentElement!.closest(BLOCK) ?? root
    let entry = blocks.get(block)
    if (!entry) {
      entry = { text: "", spans: [] }
      blocks.set(block, entry)
      order.push(block)
    }
    const start = entry.text.length
    entry.text += node.nodeValue!
    entry.spans.push({ node, start, end: entry.text.length })
  }
  const needle = matchCase ? query : query.toLocaleLowerCase()
  const ranges: Range[] = []
  for (const block of order) {
    const { text, spans } = blocks.get(block)!
    const hay = matchCase ? text : text.toLocaleLowerCase()
    for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) {
      const end = at + needle.length
      const first = spans.find((s) => at >= s.start && at < s.end)
      const last = spans.find((s) => end > s.start && end <= s.end)
      if (!first || !last) continue
      const range = document.createRange()
      range.setStart(first.node, at - first.start)
      range.setEnd(last.node, end - last.start)
      ranges.push(range)
    }
  }
  return ranges
}

type Highlights = { set(name: string, value: unknown): void; get(name: string): { add(r: Range): void; delete(r: Range): boolean } | undefined; delete(name: string): void }

function highlights(): Highlights | undefined {
  const css = (globalThis as { CSS?: { highlights?: Highlights } }).CSS
  return css?.highlights
}

function makeHighlight(ranges: Range[]) {
  const Ctor = (globalThis as { Highlight?: new (...r: Range[]) => unknown }).Highlight
  return Ctor ? new Ctor(...ranges) : undefined
}

let reachChecked = false
/**
 * Before the first paint: the styles colour the styled root's highlights, and an engine that does
 * not hand them down (css-pseudo's highlight inheritance) would paint nothing on `text`, the
 * element of a hit. There the same colours go on every element. Asking for a name nobody styles
 * tells an answer from no answer.
 */
function reachEveryElement(text: Element) {
  if (reachChecked || !("adoptedStyleSheets" in document)) return
  reachChecked = true
  const wash = (name: string) => getComputedStyle(text, `::highlight(${name})`).backgroundColor
  if (wash("pk-find") !== wash("pk-find-unstyled")) return
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(
    `::highlight(pk-find) { background-color: var(--find-hit); color: inherit; }
     ::highlight(pk-find-current) { background-color: var(--find-current); color: inherit; }`
  )
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
}

/** Scrolls the hit into the middle of its nearest scroll box, without moving anything around it. */
function reveal(range: Range) {
  const element = range.startContainer.parentElement
  if (!element) return
  const box = range.getBoundingClientRect()
  let scroller: HTMLElement | null = element.parentElement
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY)))
    scroller = scroller.parentElement
  if (!scroller) {
    element.scrollIntoView({ block: "center", inline: "nearest" })
    return
  }
  const frame = scroller.getBoundingClientRect()
  if (box.top < frame.top || box.bottom > frame.bottom)
    scroller.scrollTop += box.top - frame.top - frame.height / 2 + box.height / 2
  if (box.left < frame.left || box.right > frame.right)
    scroller.scrollLeft += box.left - frame.left - frame.width / 3
}

/**
 * Find in the rendered text of `root`. Returns the state the FindBar parts read: spread it on
 * `<FindBar {...find}>`. Re-indexes when the text under it changes, keeping the current hit.
 */
function useFind(root: React.RefObject<HTMLElement | null>, { open = true }: { open?: boolean } = {}) {
  const [query, setQuery] = React.useState("")
  const [matchCase, setMatchCase] = React.useState(false)
  const [hits, setHits] = React.useState<Range[]>([])
  const [index, setIndex] = React.useState(-1)
  const [generation, setGeneration] = React.useState(0)
  const keep = React.useRef(false)
  const indexRef = React.useRef(index)
  indexRef.current = index

  // Index on a new query; keep the hit after the text changed under it.
  React.useEffect(() => {
    const el = root.current
    const next = open && el ? indexHits(el, query, matchCase) : []
    const at = next.length === 0 ? -1 : keep.current ? Math.min(Math.max(indexRef.current, 0), next.length - 1) : 0
    const revealIt = !keep.current
    keep.current = false
    setHits(next)
    setIndex(at)
    if (revealIt && at >= 0) reveal(next[at]!)
  }, [root, query, matchCase, generation, open])

  // Paint.
  React.useEffect(() => {
    const registry = highlights()
    if (!registry || !open) return
    const text = hits[0]?.startContainer.parentElement
    if (text) reachEveryElement(text)
    const all = makeHighlight(hits)
    const current = makeHighlight(index >= 0 ? [hits[index]!] : [])
    if (all) registry.set("pk-find", all)
    if (current) registry.set("pk-find-current", current)
    return () => {
      registry.delete("pk-find")
      registry.delete("pk-find-current")
    }
  }, [hits, index, open])

  // The text changing under an open search re-indexes once it settles.
  React.useEffect(() => {
    const el = root.current
    if (!el || !open || query === "" || typeof MutationObserver === "undefined") return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new MutationObserver(() => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        keep.current = true
        setGeneration((g) => g + 1)
      }, 200)
    })
    observer.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      clearTimeout(timer)
    }
  }, [root, open, query])

  const step = React.useCallback(
    (delta: 1 | -1) => {
      if (hits.length === 0) return
      const next = (index + delta + hits.length) % hits.length
      setIndex(next)
      reveal(hits[next]!)
    },
    [hits, index]
  )

  return {
    query,
    onQueryChange: setQuery,
    matchCase,
    onMatchCaseChange: setMatchCase,
    index,
    count: hits.length,
    onNext: React.useCallback(() => step(1), [step]),
    onPrevious: React.useCallback(() => step(-1), [step]),
  }
}

/* ------------------------------------------------------------------------------------------------
 * FindBar: the control row.
 * --------------------------------------------------------------------------------------------- */

interface FindBarState {
  query: string
  onQueryChange?: (query: string) => void
  /** The current hit, from 0; -1 for none. */
  index: number
  count: number
  /** The count is not final yet: "No results" waits for it. */
  searching?: boolean
  onNext?: () => void
  onPrevious?: () => void
  onClose?: () => void
  matchCase?: boolean
  onMatchCaseChange?: (matchCase: boolean) => void
}

const FindBarContext = React.createContext<FindBarState>({ query: "", index: -1, count: 0 })

/**
 * A find row: the query, a "3/12" counter, previous and next, match case, close. The state comes
 * from `useFind` (find in an element's text) or from your own search, through the same props.
 */
function FindBar({
  className,
  query,
  onQueryChange,
  index,
  count,
  searching,
  onNext,
  onPrevious,
  onClose,
  matchCase,
  onMatchCaseChange,
  onKeyDown,
  onFocus,
  finalFocus,
  ...props
}: Omit<React.ComponentProps<typeof InputGroup>, keyof FindBarState> &
  FindBarState & {
    /**
     * Where focus goes once `onClose` has closed the bar, if it was inside. By default, the element
     * that had focus before the bar did, if it is still on the page.
     */
    finalFocus?: React.RefObject<HTMLElement | null>
  }) {
  const t = useKitStrings()
  const before = React.useRef<Stand | null>(null)
  // Opened in the place of its button: that has left by the time the query box has the focus.
  React.useInsertionEffect(() => {
    before.current = beforeField()
  }, [])
  const close = React.useMemo(
    () =>
      onClose &&
      (() => {
        const root = document.activeElement?.closest("[data-slot=find-bar]")
        onClose()
        if (!root) return
        // Once the bar is gone, focus returns instead of falling to the page.
        requestAnimationFrame(() => backInPlace(standOf(finalFocus?.current) ?? before.current))
      }),
    [onClose, finalFocus]
  )
  const value = React.useMemo(
    () => ({ query, onQueryChange, index, count, searching, onNext, onPrevious, onClose: close, matchCase, onMatchCaseChange }),
    [query, onQueryChange, index, count, searching, onNext, onPrevious, close, matchCase, onMatchCaseChange]
  )
  return (
    <FindBarContext.Provider value={value}>
      <InputGroup
        role="search"
        aria-label={t.find}
        data-slot="find-bar"
        data-find-skip
        className={cn(
          "pk-find-bar [[data-slot=find-bar-row]>&]:min-w-0 [[data-slot=find-bar-row]>&]:grow [[data-slot=find-bar-row]>&]:basis-56 @max-sm/find-row:h-auto @max-sm/find-row:flex-wrap pointer-coarse:@max-md/find-row:h-auto pointer-coarse:@max-md/find-row:flex-wrap",
          className
        )}
        onFocus={(event) => {
          onFocus?.(event)
          const from = event.relatedTarget as HTMLElement | null
          if (from && !event.currentTarget.contains(from)) before.current = standOf(from)
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented || event.nativeEvent.isComposing) return
          // Escape closes the find and goes no further: a dialog around it stays open.
          if (event.key === "Escape" && close) {
            event.preventDefault()
            event.stopPropagation()
            close()
          }
        }}
        {...props}
      />
    </FindBarContext.Provider>
  )
}

/**
 * A line for a find bar with more controls than it has room for on a narrow page. Shorter, the
 * controls marked `fit="row"` leave it and the ones marked `fit="menu"` come (a menu with the same
 * commands); shorter still, the bar's controls go on a line of their own under the query. A
 * finger's larger buttons take each step sooner. A `FindBarExtra` beside the bar keeps its words
 * while the line is long.
 */
const FindBarRow = part("div", "pk-find-bar-row", "@container/find-row flex w-full flex-wrap items-center gap-1")

type Fit = "row" | "menu"
const FIT: Record<Fit, string> = {
  row: "@max-xs/find-row:hidden @min-sm/find-row:@max-lg/find-row:hidden pointer-coarse:@min-md/find-row:@max-xl/find-row:hidden",
  menu: "hidden @max-xs/find-row:inline-flex @min-sm/find-row:@max-lg/find-row:inline-flex pointer-coarse:@min-md/find-row:@max-xl/find-row:inline-flex",
}

/** The query box. Enter and ↓ go to the next hit, Shift+Enter and ↑ to the previous. */
function FindBarInput({ className, onKeyDown, ...props }: React.ComponentProps<typeof InputGroupInput>) {
  const t = useKitStrings()
  const { query, onQueryChange, onNext, onPrevious } = React.useContext(FindBarContext)
  return (
    <>
      <InputGroupAddon>
        <SearchIcon />
      </InputGroupAddon>
      <InputGroupInput
        data-slot="find-bar-input"
        type="text"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        placeholder={t.find}
        aria-label={t.find}
        value={query}
        onChange={(event) => onQueryChange?.(event.target.value)}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented || event.nativeEvent.isComposing) return
          if (event.key === "Enter" || event.key === "F3") {
            event.preventDefault()
            if (event.shiftKey) onPrevious?.()
            else onNext?.()
          } else if (event.key === "ArrowDown") {
            event.preventDefault()
            onNext?.()
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            onPrevious?.()
          }
        }}
        className={cn("pk-find-bar-input placeholder-shown:text-ellipsis", className)}
        {...props}
      />
    </>
  )
}

/** The trailing controls: counter, match case, previous, next, close. Pass children to choose your own. */
function FindBarControls({ className, children, ...props }: React.ComponentProps<typeof InputGroupAddon>) {
  const { onMatchCaseChange, onClose } = React.useContext(FindBarContext)
  return (
    <InputGroupAddon
      align="inline-end"
      data-slot="find-bar-controls"
      className={cn(
        "pk-find-bar-controls @max-sm/find-row:w-full @max-sm/find-row:justify-end @max-sm/find-row:pb-1 pointer-coarse:@max-md/find-row:w-full pointer-coarse:@max-md/find-row:justify-end pointer-coarse:@max-sm/find-row:pb-0",
        className
      )}
      {...props}
    >
      {children ?? (
        <>
          <FindBarCount />
          {onMatchCaseChange && <FindBarMatchCase />}
          <FindBarPrevious />
          <FindBarNext />
          {onClose && <FindBarClose />}
        </>
      )}
    </InputGroupAddon>
  )
}

/** "3/12", "No results", or nothing while the query is empty or `searching` has found nothing yet. A live region. */
function FindBarCount({ className, ...props }: React.ComponentProps<"span">) {
  const t = useKitStrings()
  const { query, index, count, searching } = React.useContext(FindBarContext)
  const none = count === 0 && !searching
  const label =
    query === "" ? "" : count === 0 ? (none ? t.noResults : "") : t.matchCount.replace("{index}", String(index + 1)).replace("{count}", String(count))
  return (
    <InputGroupText
      data-slot="find-bar-count"
      data-idle={query === "" ? "" : undefined}
      data-empty={query !== "" && none ? "" : undefined}
      className={cn("pk-find-bar-count", className)}
      {...props}
    >
      <span aria-hidden>{count > 0 && query !== "" ? `${index + 1}/${count}` : label}</span>
      <span role="status" className="sr-only">
        {label}
      </span>
    </InputGroupText>
  )
}

// A press keeps the caret in the box, so Enter goes on stepping after a click.
const keepFocus = (event: React.MouseEvent) => event.preventDefault()

function FindBarPrevious(props: React.ComponentProps<typeof InputGroupButton>) {
  const t = useKitStrings()
  const { count, onPrevious } = React.useContext(FindBarContext)
  return (
    <InputGroupButton
      data-slot="find-bar-previous"
      size="icon-xs"
      aria-label={t.previousMatch}
      disabled={count === 0}
      onMouseDown={keepFocus}
      onClick={() => onPrevious?.()}
      {...props}
    >
      <ArrowUpIcon />
    </InputGroupButton>
  )
}

function FindBarNext(props: React.ComponentProps<typeof InputGroupButton>) {
  const t = useKitStrings()
  const { count, onNext } = React.useContext(FindBarContext)
  return (
    <InputGroupButton
      data-slot="find-bar-next"
      size="icon-xs"
      aria-label={t.nextMatch}
      disabled={count === 0}
      onMouseDown={keepFocus}
      onClick={() => onNext?.()}
      {...props}
    >
      <ArrowDownIcon />
    </InputGroupButton>
  )
}

/**
 * A control of your own among the bar's: an icon named by its `aria-label`. `active` fills it, for a
 * menu or a switch that is on; a press leaves the caret in the query. `fit` is for a `FindBarRow`.
 */
function FindBarAction({
  active,
  fit,
  className,
  ...props
}: React.ComponentProps<typeof InputGroupButton> & { active?: boolean; fit?: Fit }) {
  return (
    <InputGroupButton
      data-slot="find-bar-action"
      size="icon-xs"
      data-active={active || undefined}
      onMouseDown={keepFocus}
      className={cn("pk-find-bar-toggle", fit && FIT[fit], className)}
      {...props}
    />
  )
}

/** A command beside the bar in a `FindBarRow`: an icon, and on a long line its words (`children`), which name it either way. */
function FindBarExtra({ icon, children, className, ...props }: React.ComponentProps<typeof Button> & { icon: React.ReactNode }) {
  return (
    <Button
      data-slot="find-bar-extra"
      variant="ghost"
      size="sm"
      onMouseDown={keepFocus}
      className={cn("ms-auto pointer-coarse:min-h-10 pointer-coarse:min-w-10", FIT.row, className)}
      {...props}
    >
      {icon}
      <span className="sr-only @min-2xl/find-row:not-sr-only pointer-coarse:@max-3xl/find-row:sr-only">{children}</span>
    </Button>
  )
}

function FindBarMatchCase(props: React.ComponentProps<typeof FindBarAction>) {
  const t = useKitStrings()
  const { matchCase = false, onMatchCaseChange } = React.useContext(FindBarContext)
  return (
    <FindBarAction
      data-slot="find-bar-match-case"
      aria-label={t.matchCase}
      aria-pressed={matchCase}
      onClick={() => onMatchCaseChange?.(!matchCase)}
      {...props}
    >
      <CaseSensitiveIcon />
    </FindBarAction>
  )
}

function FindBarClose(props: React.ComponentProps<typeof InputGroupButton>) {
  const t = useKitStrings()
  const { onClose } = React.useContext(FindBarContext)
  return (
    <InputGroupButton
      data-slot="find-bar-close"
      size="icon-xs"
      aria-label={t.closeFind}
      onClick={() => onClose?.()}
      {...props}
    >
      <XIcon />
    </InputGroupButton>
  )
}

export {
  FindBar,
  FindBarInput,
  FindBarControls,
  FindBarCount,
  FindBarPrevious,
  FindBarNext,
  FindBarMatchCase,
  FindBarClose,
  FindBarRow,
  FindBarAction,
  FindBarExtra,
  useFind,
}
