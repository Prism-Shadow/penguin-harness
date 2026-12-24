import * as React from "react"
import { Button, cn, DirectionProvider, Toaster } from "@prismshadow/penguin-kit"

import { CodeView } from "./code"
import { htmlLang, type Lang, usePrefs } from "./prefs"
import { loadExample, loadExampleSource } from "./registry"
import { strings } from "./strings"

function useExample(name: string, lang: Lang) {
  const [state, setState] = React.useState<{ Comp: React.ComponentType | null; source: string | null } | null>(
    null
  )
  React.useEffect(() => {
    let live = true
    Promise.all([loadExample(name, lang), loadExampleSource(name)]).then(([Comp, source]) => {
      if (live) setState({ Comp, source })
    })
    return () => {
      live = false
    }
  }, [name, lang])
  return state
}

class DemoBoundary extends React.Component<{ name: string; children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <p className="text-destructive text-sm" data-demo-error={this.props.name}>
          {this.props.name}: {this.state.error.message}
        </p>
      )
    }
    return this.props.children
  }
}

/**
 * Renders one demo alone, used by the preview box and by the bare `/view/:name` route. Its copy is
 * in the site language (registry.ts `loadExample`).
 */
export function ExampleView({ name }: { name: string }) {
  const { lang } = usePrefs()
  const example = useExample(name, lang)
  if (!example) return null
  const { Comp } = example
  if (!Comp) {
    return (
      <p className="text-muted-foreground text-sm" data-demo-missing={name}>
        {strings[lang].pendingDemo}
      </p>
    )
  }
  return (
    <DemoBoundary name={name}>
      {/* A demo's placeholder link (`href="#"`) and its form's submit stay on the page: following
          either would reload or jump the docs page, which no demo means to do. `display: contents`
          keeps the wrapper out of the layout. */}
      <div className="contents" onClickCapture={stayOnPage} onSubmitCapture={(e) => e.preventDefault()}>
        <Comp />
      </div>
    </DemoBoundary>
  )
}

function stayOnPage(event: React.MouseEvent) {
  const link = (event.target as Element).closest?.("a[href]")
  if (link?.getAttribute("href") === "#") event.preventDefault()
}

/**
 * Demos that lay themselves out against the viewport (a `fixed` sidebar, an app shell with its own
 * `<main>`) cannot share the page with the docs. Like ui.shadcn.com's block previews, they render in
 * an iframe of the bare `/view/<name>` route, which gives them a viewport of their own.
 */
export function isBlockExample(name: string) {
  return name.startsWith("sidebar-") || blockPrefixes.some((p) => name.startsWith(p))
}

// app shell build-out: whole-window demos.
const blockPrefixes = ["app-shell-"]

/**
 * A sidebar lays out against its own viewport, and the docs column (638px at 1024 and 1440) is under
 * the kit's 768px mobile breakpoint, so it would show only its phone sheet. Between a phone and that
 * breakpoint, a sidebar-* frame renders at the breakpoint, at real size, and the stage scrolls
 * sideways (with a fade at the cut edge). The app-shell-* blocks follow the same rule, so the sheet and
 * the desktop sidebar (both from md) show. It is not scaled to fit: 638/768 would paint a 14px label
 * at 11.6px, and no UI text in a preview goes under 12px. The sidebar is at the frame's start, so it
 * is whole; the inset's end is what scrolls. On a phone the stage is the phone layout.
 */
const BLOCK_DESKTOP_WIDTH = 768
const BLOCK_PHONE_MAX = 560

function BlockFrame({ name, className }: { name: string; className?: string }) {
  const { mode, lang, worst } = usePrefs()
  const t = strings[lang]
  const ref = React.useRef<HTMLDivElement>(null)
  const [size, setSize] = React.useState<{ width: number; height: number } | null>(null)
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    )
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const width = size?.width ?? 0
  const wide = isBlockExample(name) && width > BLOCK_PHONE_MAX && width < BLOCK_DESKTOP_WIDTH
  // The demo inside speaks the site language, like every other demo (see ComponentPreview).
  const q = new URLSearchParams({ mode, lang, ...(worst ? { worst: "1" } : {}) })
  return (
    <div
      ref={ref}
      className={cn("relative h-[36rem] w-full", wide ? "scroll-fade-e overflow-x-auto overflow-y-hidden" : "overflow-hidden", className)}
      data-block-stage={wide ? "scroll" : undefined}
    >
      {size && (
        <iframe
          src={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/view/${name}?${q}`}
          title={`${t.preview}: ${name}`}
          className={cn("start-0 top-0 block", wide ? "relative" : "absolute")}
          style={{ width: wide ? BLOCK_DESKTOP_WIDTH : width, height: size.height }}
          data-block-frame={name}
        />
      )}
    </div>
  )
}

/**
 * A small window for a demo that is a piece of one (a dock, a title bar, a conversation). The site
 * draws it, so the demo's code holds only the parts that people copy. The demo is laid out in a
 * column and fills it; what it pins to the window with `fixed` is pinned to this frame.
 */
const frames = {
  window: "h-96 max-w-3xl",
  phone: "h-140 max-w-sm",
  /** As high as the demo: one bar and what stands under it. */
  strip: "max-w-3xl",
}

export function ComponentPreview({
  name,
  className,
  previewClassName,
  frame,
  width,
  align = "center",
  type,
  direction,
  hideCode,
  compact,
  caption,
  frameClassName,
}: {
  name: string
  className?: string
  previewClassName?: string
  /** Draws a small window round the demo. */
  frame?: keyof typeof frames
  /** Holds a demo that fills its place, such as a field, to a readable width. */
  width?: "xs" | "sm"
  align?: "center" | "start" | "end"
  /** `block` renders the demo in an iframe; implied for demos that need the whole viewport. */
  type?: "block"
  /** The iframe's height for a `block` demo that needs less than the whole-window 36rem. */
  frameClassName?: string
  /** Renders the stage in this direction: sets `dir` on it and wraps it in a `DirectionProvider`. */
  direction?: "ltr" | "rtl"
  /** Shows the demo alone: no source peek and no View Code under the stage. */
  hideCode?: boolean
  /** The stage hugs its demo (32px padding, no minimum height): the Design pages' examples. */
  compact?: boolean
  /** One muted line under the stage saying what the example shows. */
  caption?: React.ReactNode
  description?: string
}) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const example = useExample(name, lang)
  const block = type === "block" || isBlockExample(name)

  // A demo speaks the site language: its copy (registry.ts `loadExample`) and its kit strings (Close,
  // Loading, sr-only labels) alike, and the stage says so in `lang`, so a screen reader reads a demo
  // in one voice. Component names and the source under View Code stay English.
  const demo = frame ? (
    <div className={cn("kit-preview-window", frames[frame])} data-preview-window={frame}>
      <ExampleView name={name} />
    </div>
  ) : width ? (
    <div className={cn("w-full", width === "xs" ? "max-w-xs" : "max-w-sm")}>
      <ExampleView name={name} />
    </div>
  ) : (
    <ExampleView name={name} />
  )
  const stage = block ? (
    <div lang={htmlLang(lang)} className="kit-preview-stage overflow-hidden">
      <BlockFrame name={name} className={frameClassName} />
    </div>
  ) : (
    <div
      lang={htmlLang(lang)}
      dir={direction}
      className={cn(
        "kit-preview-stage flex w-full justify-center",
        compact ? "p-6 sm:p-8" : "min-h-72 p-6 sm:p-10",
        align === "start" ? "items-start" : align === "end" ? "items-end" : "items-center",
        previewClassName
      )}
    >
      {direction ? (
        <DirectionProvider direction={direction}>{demo}</DirectionProvider>
      ) : (
        demo
      )}
    </div>
  )

  // hideCode shows the demo alone, without the Preview / Code tabs (as on ui.shadcn.com).
  if (hideCode) {
    return (
      <figure className={cn("kit-preview my-6", className)} data-preview={name}>
        {stage}
        {caption ? <figcaption className="text-muted-foreground mt-3 text-sm text-pretty">{caption}</figcaption> : null}
      </figure>
    )
  }

  // ui.shadcn.com's preview: the demo on top and its source attached underneath, cut to a few lines
  // behind a "View Code" button until it is opened. The demo and the controls follow the site
  // language; the source is English.
  return (
    <div lang={htmlLang(lang)} className={cn("kit-preview my-6", className)} data-preview={name}>
      <div className="kit-preview-frame">
        {stage}
        <PreviewCode source={example?.source ?? null} />
      </div>
      {caption ? <p className="text-muted-foreground mt-3 text-sm text-pretty">{caption}</p> : null}
    </div>
  )
}

/**
 * The collapsed peek starts at the component's own imports, as ui.shadcn.com's does: a leading
 * `"use client"` and the `import * as React` line are boilerplate, so they are left out of the peek.
 * The opened code is the whole file.
 */
export function peekSource(source: string) {
  const lines = source.split("\n")
  let i = 0
  const boilerplate = /^\s*(?:["']use client["'];?|import \* as React from ["']react["'];?)\s*$/
  while (i < lines.length && (boilerplate.test(lines[i]) || !lines[i].trim())) i++
  return lines.slice(i).join("\n")
}

function PreviewCode({ source }: { source: string | null }) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  const region = React.useRef<HTMLDivElement>(null)
  // Opening removes the View Code button, so focus moves to the code it revealed (not <body>).
  const opened = React.useRef(false)
  React.useEffect(() => {
    if (open && opened.current) region.current?.querySelector<HTMLElement>("pre")?.focus({ preventScroll: true })
  }, [open])
  if (!source) return null
  return (
    <div className="kit-preview-code" data-open={open || undefined} lang="en">
      <div
        ref={region}
        id={id}
        inert={!open}
        className={cn(!open && "max-h-[5.75rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black,transparent)]")}
      >
        <CodeView code={open ? source : peekSource(source)} />
      </div>
      {open ? null : (
        <div className="absolute inset-0 flex items-center justify-center">
          <Button
            variant="outline"
            lang={htmlLang(lang)}
            aria-expanded={false}
            aria-controls={id}
            onClick={() => {
              opened.current = true
              setOpen(true)
            }}
            className="bg-background px-3"
          >
            {t.viewCode}
          </Button>
        </div>
      )}
    </div>
  )
}

export function SiteToaster() {
  return <Toaster />
}
