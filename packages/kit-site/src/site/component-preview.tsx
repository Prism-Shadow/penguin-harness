import * as React from "react"
import { Button, cn, DirectionProvider, KitProvider, Toaster } from "@prismshadow/penguin-kit"

import { CodeView } from "./code"
import { htmlLang, usePrefs } from "./prefs"
import { loadExample, loadExampleSource } from "./registry"
import { strings } from "./strings"

function useExample(name: string) {
  const [state, setState] = React.useState<{ Comp: React.ComponentType | null; source: string | null } | null>(
    null
  )
  React.useEffect(() => {
    let live = true
    Promise.all([loadExample(name), loadExampleSource(name)]).then(([Comp, source]) => {
      if (live) setState({ Comp, source })
    })
    return () => {
      live = false
    }
  }, [name])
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

/** Renders one demo alone, used by the preview box and by the bare `/view/:name` route. */
export function ExampleView({ name }: { name: string }) {
  const { lang } = usePrefs()
  const example = useExample(name)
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
      <Comp />
    </DemoBoundary>
  )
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

function BlockFrame({ name }: { name: string }) {
  const { mode, lang, worst } = usePrefs()
  const t = strings[lang]
  // The demo inside speaks English, like every component page's content (see ComponentPreview).
  const q = new URLSearchParams({ mode, lang: "en", ...(worst ? { worst: "1" } : {}) })
  return (
    <iframe
      src={`${import.meta.env.BASE_URL.replace(/\/$/, "")}/view/${name}?${q}`}
      title={`${t.preview}: ${name}`}
      className="block h-[36rem] w-full"
      data-block-frame={name}
    />
  )
}

export function ComponentPreview({
  name,
  className,
  previewClassName,
  align = "center",
  type,
  direction,
  hideCode,
}: {
  name: string
  className?: string
  previewClassName?: string
  align?: "center" | "start" | "end"
  /** `block` renders the demo in an iframe; implied for demos that need the whole viewport. */
  type?: "block"
  /** Renders the stage in this direction: sets `dir` on it and wraps it in a `DirectionProvider`. */
  direction?: "ltr" | "rtl"
  hideCode?: boolean
  description?: string
}) {
  const { lang } = usePrefs()
  const t = strings[lang]
  const example = useExample(name)
  const block = type === "block" || isBlockExample(name)

  // Component pages are English (the zh site says so), and so is the copy of every demo. The stage
  // is marked lang="en" and its kit strings (Close, Loading, sr-only labels) are English too, so a
  // screen reader reads a demo in one voice; the Preview / Code tabs stay in the site language.
  const stage = block ? (
    <div lang="en" className="kit-preview-stage overflow-hidden">
      <BlockFrame name={name} />
    </div>
  ) : (
    <div
      lang="en"
      dir={direction}
      className={cn(
        "kit-preview-stage flex min-h-[22rem] w-full justify-center p-6 sm:p-10",
        align === "start" ? "items-start" : align === "end" ? "items-end" : "items-center",
        previewClassName
      )}
    >
      <KitProvider locale="en">
        {direction ? (
          <DirectionProvider direction={direction}>
            <ExampleView name={name} />
          </DirectionProvider>
        ) : (
          <ExampleView name={name} />
        )}
      </KitProvider>
    </div>
  )

  // hideCode shows the demo alone, without the Preview / Code tabs (as on ui.shadcn.com).
  if (hideCode) {
    return (
      <div className={cn("kit-preview my-6", className)} data-preview={name}>
        {stage}
      </div>
    )
  }

  // ui.shadcn.com's preview: the demo on top and its source attached underneath, cut to a few lines
  // behind a "View Code" button until it is opened. The controls follow the site language; the
  // stage (demo copy and its kit strings) and the source are English.
  return (
    <div lang={htmlLang(lang)} className={cn("kit-preview my-6", className)} data-preview={name}>
      <div className="kit-preview-frame">
        {stage}
        <PreviewCode source={example?.source ?? null} />
      </div>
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
        className={cn(!open && "max-h-32 overflow-hidden [mask-image:linear-gradient(to_bottom,black,transparent)]")}
      >
        <CodeView code={open ? source : peekSource(source)} />
      </div>
      {open ? null : (
        <div className="absolute inset-0 flex items-center justify-center">
          <Button
            variant="outline"
            size="sm"
            lang={htmlLang(lang)}
            aria-expanded={false}
            aria-controls={id}
            onClick={() => {
              opened.current = true
              setOpen(true)
            }}
            className="bg-background"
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
