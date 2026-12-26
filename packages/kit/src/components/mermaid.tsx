"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { holdBelow, useNearViewport, useScrollFocusable } from "../lib/scroll"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { CodeBlock, CodeBlockContent, CodeBlockHeader, CodeBlockTitle } from "./code-block"
import { Skeleton } from "./skeleton"

/**
 * Mermaid's look, from the kit's tokens: nodes on the card surface with an ink edge, edges and
 * arrowheads in muted ink, notes in a muted fill. The SVG sits in the page, so these variables
 * follow the color mode and the theme without a second render.
 */
const THEME_CSS = [
  ".titleText, .flowchartTitleText, .statediagramTitleText, .classTitleText, .pieTitleText, .sectionTitle, .legend text, .tick text, .taskTextOutsideRight, .taskTextOutsideLeft { fill: var(--foreground); }",
  ".grid .tick { stroke: var(--border); }",
  ".today { stroke: var(--destructive); }",
  ".node rect, .node circle, .node ellipse, .node polygon, .node path, .entityBox, g.classGroup rect, g.stateGroup rect { fill: var(--card); stroke: var(--input); }",
  ".cluster rect, .statediagram-cluster rect { fill: var(--muted); stroke: var(--border); }",
  ".statediagram-cluster .inner { fill: var(--card); }",
  ".divider, .statediagram-state .divider, g.classGroup line { stroke: var(--input); }",
  ".nodeLabel, .label, .label text, .label span, .cluster-label text, .cluster-label span, .cluster text, .cluster span, g.classGroup text, g.stateGroup text, .stateLabel text, .state-title { color: var(--foreground); fill: var(--foreground); }",
  ".node circle.state-start, .node .fork-join, .node circle.state-end { fill: var(--foreground); stroke: var(--foreground); }",
  ".end-state-inner { fill: var(--foreground); stroke: var(--card); }",
  ".edgePath .path, .flowchart-link, .relation, .transition, .relationshipLine { stroke: var(--muted-foreground); }",
  ".arrowheadPath { fill: var(--muted-foreground); }",
  ".marker { fill: var(--muted-foreground); stroke: var(--muted-foreground) !important; }",
  ".edgeLabel, .edgeLabel p, .edgeLabel span, .labelBkg { background-color: var(--card); color: var(--foreground); }",
  ".edgeLabel rect, .edgeLabel .label rect, .relationshipLabelBox { fill: var(--card); }",
  ".edgeLabel .label text, .edgeLabel text { fill: var(--foreground); }",
  ".actor { fill: var(--card); stroke: var(--input); }",
  "text.actor, text.actor tspan, .actor-man text { fill: var(--foreground); }",
  ".actor-line { stroke: var(--input); }",
  ".actor-man line, .actor-man circle { fill: var(--card); stroke: var(--muted-foreground); }",
  ".messageLine0, .messageLine1 { stroke: var(--muted-foreground); }",
  ".messageText { fill: var(--foreground); }",
  'marker[id$="arrowhead"] path, marker[id$="crosshead"] path, marker[id$="filled-head"] path { fill: var(--muted-foreground); stroke: var(--muted-foreground); }',
  '[id$="sequencenumber"] { fill: var(--muted-foreground); }',
  // One arrowhead in every diagram type: the flowchart's filled triangle, 8 long and 8 wide with its
  // tip on the line's end. The state diagram's barbed head and the sequence diagram's larger one are
  // redrawn to it (the CSS d property; a browser without it keeps Mermaid's own shapes).
  'marker[id$="barbEnd"] path { d: path("M 11 3 L 19 7 L 11 11 Z"); fill: var(--muted-foreground); stroke: var(--muted-foreground); stroke-width: 0.8; }',
  'marker[id$="-arrowhead"] path { d: path("M 2 1 L 10 5 L 2 9 Z"); stroke-width: 0.8; }',
  // One node corner in every diagram type (flowchart 0, sequence 3 and state 5 by default).
  ".node rect, g.stateGroup rect, .statediagram-state rect.basic, rect.actor { rx: var(--radius-sm, 6px); ry: var(--radius-sm, 6px); }",
  ".sequenceNumber { fill: var(--card); }",
  ".labelBox { fill: var(--muted); stroke: var(--input); }",
  ".labelText, .labelText tspan, .loopText, .loopText tspan { fill: var(--foreground); }",
  ".loopLine { stroke: var(--input); fill: var(--input); }",
  ".activation0, .activation1, .activation2 { fill: var(--muted); stroke: var(--input); }",
  ".note, .state-note, .statediagram-note rect { fill: var(--muted); stroke: var(--border); }",
  ".noteText, .noteText tspan, .state-note text, .statediagram-note text, .statediagram-note .nodeLabel { fill: var(--foreground); color: var(--foreground); }",
  ".pieCircle { stroke: var(--card); }",
  ".pieOuterCircle { stroke: var(--border); }",
  ".slice { fill: var(--card-foreground); }",
].join("\n")

type MermaidApi = (typeof import("mermaid"))["default"]

/** The label size every diagram type is drawn with, in px. */
const LABEL_SIZE = 14

let loading: Promise<MermaidApi> | undefined

/** Mermaid, imported and configured on first use; a failed import is retried next time. */
function loadMermaid() {
  loading ??= import("mermaid").then(
    ({ default: mermaid }) => {
      mermaid.initialize({
        startOnLoad: false,
        // Mermaid passes its SVG through DOMPurify and ignores click directives.
        securityLevel: "strict",
        theme: "base",
        suppressErrorRendering: true,
        fontFamily: "var(--font-sans)",
        // Labels are the UI text size in every diagram type (Mermaid's own default is 16px).
        fontSize: LABEL_SIZE,
        // Mermaid's spacing is sized for its 16px labels: nodes sit closer to suit 14px, but a
        // rank keeps room for an edge label with at least 12px of its edge showing at either end.
        flowchart: { nodeSpacing: 32, rankSpacing: 48, padding: 10, diagramPadding: 1 },
        state: { nodeSpacing: 32, rankSpacing: 48, padding: 6 },
        sequence: {
          actorFontSize: LABEL_SIZE,
          messageFontSize: LABEL_SIZE,
          noteFontSize: LABEL_SIZE,
          width: 120,
          height: 44,
          actorMargin: 32,
          messageMargin: 30,
          diagramMarginX: 8,
          diagramMarginY: 8,
        },
        themeVariables: {
          fontFamily: "var(--font-sans)",
          fontSize: `${LABEL_SIZE}px`,
          pie1: "var(--kind-1)",
          pie2: "var(--kind-2)",
          pie3: "var(--kind-3)",
          pie4: "var(--kind-4)",
          pie5: "var(--kind-5)",
          pie6: "var(--kind-6)",
          pie7: "var(--kind-7)",
          pie8: "var(--muted-foreground)",
        },
        themeCSS: THEME_CSS,
      })
      return mermaid
    },
    (error: unknown) => {
      loading = undefined
      throw error
    }
  )
  return loading
}

let renders = 0
// Mermaid renders through shared scratch elements, so renders run one at a time.
let queue: Promise<unknown> = Promise.resolve()
const MERMAID_CACHE_LIMIT = 128
/** What a source draws: its SVG, or Mermaid's message for one that does not parse. */
type Drawing = { svg: string } | { error: string }
const mermaidCache = new Map<string, Drawing>()

function getCachedMermaid(source: string): Drawing | undefined {
  const hit = mermaidCache.get(source)
  if (hit !== undefined) {
    mermaidCache.delete(source)
    mermaidCache.set(source, hit)
  }
  return hit
}

function setCachedMermaid(source: string, drawing: Drawing) {
  if (mermaidCache.size >= MERMAID_CACHE_LIMIT) {
    const oldest = mermaidCache.keys().next().value
    if (oldest !== undefined) mermaidCache.delete(oldest)
  }
  mermaidCache.set(source, drawing)
}

/**
 * Where Mermaid lays a diagram out before its SVG is read. By itself it does so at the end of the
 * body, where the diagram makes the page longer than the window for as long as the drawing takes.
 * This box is over the window, as wide as the page, out of the flow and not seen.
 */
function layoutBox() {
  const box = document.createElement("div")
  box.setAttribute("aria-hidden", "true")
  box.style.cssText = "position:fixed;inset:0;overflow:hidden;visibility:hidden;pointer-events:none"
  document.body.append(box)
  return box
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function renderMermaid(source: string): Promise<Drawing> {
  const cached = getCachedMermaid(source)
  if (cached !== undefined) return Promise.resolve(cached)
  const next = queue.then(async () => {
    const hit = getCachedMermaid(source)
    if (hit !== undefined) return hit
    const mermaid = await loadMermaid()
    renders += 1
    const id = `pk-mermaid-${renders}`
    const box = layoutBox()
    const drawing: Drawing = await mermaid
      .render(id, source, box)
      .then(({ svg }) => ({ svg }), (error: unknown) => ({ error: messageOf(error) }))
      .finally(() => box.remove())
    setCachedMermaid(source, drawing)
    return drawing
  })
  queue = next.catch(() => {})
  return next
}

/** How to draw a diagram ahead of its place in the page; null when a `Mermaid` of it stands at once. */
function mermaidAhead(source: string): (() => Promise<unknown>) | null {
  return mermaidCache.has(source.trim()) ? null : () => renderMermaid(source.trim()).catch(() => undefined)
}

function sourceOf(children: React.ReactNode) {
  if (typeof children === "string") return children
  if (Array.isArray(children)) return children.filter((c) => typeof c === "string").join("")
  return ""
}

type DrawState = { source: string } & Drawing

/**
 * A Mermaid diagram from its source. Mermaid loads the first time a diagram mounts. A diagram
 * that does not parse shows its source with Mermaid's message, so nothing the author wrote is lost.
 */
function Mermaid({
  className,
  children,
  ref,
  ...props
}: Omit<React.ComponentProps<"figure">, "children"> & {
  /** The diagram's source. */
  children?: React.ReactNode
}) {
  const t = useKitStrings()
  const source = sourceOf(children).trim()
  const cached = getCachedMermaid(source)
  const [nearRef, near] = useNearViewport<HTMLElement>(cached !== undefined)
  const figureRef = useComposedRefs(nearRef, ref)
  const [drawn, setDrawn] = React.useState<DrawState | undefined>(() =>
    cached !== undefined ? { source, ...cached } : undefined
  )

  // Again each time a page that was drawn hidden is shown: it may have been drawn ahead meanwhile.
  React.useLayoutEffect(() => {
    const ahead = getCachedMermaid(source)
    if (ahead !== undefined) setDrawn((prev) => (prev?.source === source ? prev : { source, ...ahead }))
  }, [source])

  React.useEffect(() => {
    if (cached !== undefined) {
      setDrawn((prev) => (prev?.source === source && "svg" in prev ? prev : { source, ...cached }))
      return
    }
    if (!near) return
    let alive = true
    let raf: number | null = null
    // In place of the placeholder, which has another height.
    const show = (next: DrawState) => {
      if (alive) holdBelow(nearRef.current, () => flushSync(() => setDrawn(next)))
    }
    const start = () => {
      if (!alive) return
      renderMermaid(source).then(
        (drawing) => show({ source, ...drawing }),
        (error: unknown) => show({ source, error: messageOf(error) })
      )
    }
    if (typeof requestAnimationFrame === "function") {
      raf = requestAnimationFrame(start)
    } else {
      start()
    }
    return () => {
      alive = false
      if (raf !== null) cancelAnimationFrame(raf)
    }
  }, [source, near, cached, nearRef])

  const current: Drawing | undefined = cached ?? (drawn?.source === source ? drawn : undefined)
  const svg = current && "svg" in current ? current.svg : undefined
  // Held stable: a new object would make React rebuild the SVG and drop a selection inside it.
  const html = React.useMemo(
    () => (svg !== undefined ? { __html: svg } : undefined),
    [svg]
  )
  const error = current && "error" in current ? current.error : undefined

  return (
    <figure
      ref={figureRef}
      data-slot="mermaid"
      data-state={html ? "ready" : error ? "error" : "loading"}
      aria-label={t.diagram}
      aria-busy={!current || undefined}
      className={cn("pk-mermaid relative min-w-0", className)}
      {...props}
    >
      {html ? (
        <MermaidDiagram html={html} label={t.diagram} />
      ) : error !== undefined ? (
        <CodeBlock variant="destructive" size="sm" data-slot="mermaid-error">
          <CodeBlockHeader>
            {/* Mermaid's first line says where ("Parse error on line 3:"); the rest is in the title. */}
            <CodeBlockTitle title={error || undefined}>
              {error.split("\n")[0]?.replace(/:$/, "") || t.diagramError}
            </CodeBlockTitle>
          </CodeBlockHeader>
          <CodeBlockContent wrap>{source}</CodeBlockContent>
        </CodeBlock>
      ) : (
        <Skeleton
          data-slot="mermaid-skeleton"
          className={cn("pk-mermaid-skeleton h-40 w-full", !near && "animate-none")}
        />
      )}
    </figure>
  )
}

/**
 * Smallest scale a diagram is drawn at to fit its column; below it, the diagram scrolls instead.
 * 12 / 14: a 14px label never drops under 12px, the kit's smallest UI text, so a diagram a little
 * wider than its column still fits and every diagram on a page stays legible.
 */
const MIN_SCALE = 12 / LABEL_SIZE

/**
 * The drawn SVG, at its natural size: Mermaid caps its width at the drawing's own (never
 * upscaled). It shrinks to fit a narrow column, but never below MIN_SCALE, so its labels stay
 * 12–14px: past that it scrolls sideways, and is a tab stop while it does. The well (border, fill,
 * corners) is the outer box and stays whole; only the drawing inside scrolls and fades at its
 * edges.
 */
function MermaidDiagram({ html, label }: { html: { __html: string }; label: string }) {
  const ref = useScrollFocusable<HTMLDivElement>()
  React.useLayoutEffect(() => {
    const scroller = ref.current
    const svg = scroller?.querySelector("svg")
    const width = svg?.viewBox.baseVal?.width
    if (!scroller || !svg || !width) return
    const floor = Math.round(width * MIN_SCALE)
    svg.style.minWidth = `${floor}px`
    scroller.style.setProperty("--mermaid-floor", `${floor}px`)
    // The padding is slack: a drawing whose floor fits the scroller's box but not its padded
    // content box takes some of the padding (data-tight) instead of scrolling a few pixels.
    // Counted with the padding it has when it is not tight: while the padding gives way the content
    // box is wider, and judged by that the two would take turns without end.
    delete scroller.dataset.tight
    let padding = 0
    const applyFit = (boxWidth: number, contentWidth?: number) => {
      if (boxWidth <= 0) return
      if (!("tight" in scroller.dataset)) {
        if (contentWidth !== undefined) padding = boxWidth - contentWidth
        else {
          const style = getComputedStyle(scroller)
          padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0)
        }
      }
      const tight = floor > boxWidth - padding + 0.5 && floor <= boxWidth
      if (tight) {
        if (!("tight" in scroller.dataset)) scroller.dataset.tight = ""
      } else if ("tight" in scroller.dataset) {
        delete scroller.dataset.tight
      }
    }
    if (typeof ResizeObserver === "undefined") {
      if (scroller.getClientRects().length === 0) return
      applyFit(scroller.clientWidth)
      return
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries?.[0]
      const borderW = entry?.borderBoxSize?.[0]?.inlineSize ?? scroller.clientWidth
      const contentW = entry?.contentBoxSize?.[0]?.inlineSize
      applyFit(borderW, contentW)
    })
    observer.observe(scroller, { box: "border-box" })
    return () => observer.disconnect()
  }, [html, ref])
  return (
    <div data-slot="mermaid-diagram" className="pk-mermaid-diagram min-w-0">
      <div
        ref={ref}
        data-slot="mermaid-scroller"
        role="img"
        aria-label={label}
        className="pk-mermaid-scroller min-w-0 scroll-fade-x scrollbar-thin overflow-x-auto [&>svg]:mx-auto [&>svg]:h-auto [&>svg]:max-w-full"
        dangerouslySetInnerHTML={html}
      />
    </div>
  )
}

export { Mermaid, mermaidAhead }
