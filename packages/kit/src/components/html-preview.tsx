"use client"

import * as React from "react"
import { useHighlightedCode } from "../hooks/use-highlighted-code"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { CodeBlockContent, CodeBlockLine } from "./code-block"
import { ToggleGroup, ToggleGroupItem } from "./toggle-group"

type Mode = "preview" | "source"

const HtmlPreviewContext = React.createContext<{ mode: Mode; setMode: (mode: Mode) => void }>({
  mode: "preview",
  setMode: () => {},
})

/**
 * A web page an agent wrote (an HTML artifact, a report, a demo), run in a sandboxed frame, with
 * its source a toggle away.
 */
function HtmlPreview({
  className,
  value,
  defaultValue = "preview",
  onValueChange,
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue"> & {
  /** The view: the running page or its source. */
  value?: Mode
  defaultValue?: Mode
  onValueChange?: (value: Mode) => void
}) {
  const [own, setOwn] = React.useState<Mode>(defaultValue)
  const mode = value ?? own
  const context = React.useMemo(
    () => ({
      mode,
      setMode: (next: Mode) => {
        if (value === undefined) setOwn(next)
        onValueChange?.(next)
      },
    }),
    [mode, value, onValueChange]
  )
  return (
    <HtmlPreviewContext.Provider value={context}>
      <div
        data-slot="html-preview"
        data-mode={mode}
        className={cn("pk-html-preview group/html-preview relative flex w-full min-w-0 flex-col overflow-hidden", className)}
        {...props}
      />
    </HtmlPreviewContext.Provider>
  )
}

function HtmlPreviewHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="html-preview-header"
      className={cn("pk-html-preview-header flex min-w-0 shrink-0 items-center", className)}
      {...props}
    />
  )
}

function HtmlPreviewTitle({ className, ref, ...props }: React.ComponentProps<"div">) {
  const titleRef = useOverflowTitle<HTMLDivElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="html-preview-title"
      className={cn("pk-html-preview-title min-w-0 truncate", className)}
      {...props}
    />
  )
}

function HtmlPreviewActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="html-preview-actions"
      className={cn("pk-html-preview-actions ms-auto flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

/** Preview and Source, as a two-item ToggleGroup. */
function HtmlPreviewToggle({ className, ...props }: Omit<React.ComponentProps<typeof ToggleGroup>, "value" | "onValueChange">) {
  const t = useKitStrings()
  const { mode, setMode } = React.useContext(HtmlPreviewContext)
  return (
    <ToggleGroup
      data-slot="html-preview-toggle"
      variant="outline"
      size="sm"
      value={[mode]}
      onValueChange={(next: unknown[]) => {
        const picked = next[0] as Mode | undefined
        if (picked) setMode(picked)
      }}
      className={cn("pk-html-preview-toggle", className)}
      {...props}
    >
      <ToggleGroupItem value="preview">{t.preview}</ToggleGroupItem>
      <ToggleGroupItem value="source">{t.source}</ToggleGroupItem>
    </ToggleGroup>
  )
}

/** Reports the page's height to the frame's owner, so the frame can fit it. */
const MEASURE = `<script>(function(){var s=function(){parent.postMessage({pkHtmlPreviewHeight:Math.ceil(document.documentElement.getBoundingClientRect().height)},"*")};new ResizeObserver(s).observe(document.documentElement);addEventListener("load",s);s()})()</script>`

function Source({ html }: { html: string }) {
  const lines = useHighlightedCode(html, "html")
  return (
    <CodeBlockContent data-slot="html-preview-source" className="pk-html-preview-source">
      {lines.map((line, index) => (
        <CodeBlockLine key={index}>{line}</CodeBlockLine>
      ))}
    </CodeBlockContent>
  )
}

/**
 * The page or its source. The frame is sandboxed with `allow-scripts` only: the page runs, but in
 * an opaque origin, with no access to the app, its cookies or its storage, no forms, no popups and
 * no top-level navigation. The frame grows to fit the page.
 */
function HtmlPreviewContent({
  className,
  children,
  streaming = false,
  sandbox = "allow-scripts",
  title,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  /** The HTML document. */
  children?: string
  /**
   * The HTML is still arriving: the source shows, and the page runs once it is complete, so its
   * scripts start once instead of on every chunk.
   */
  streaming?: boolean
  /** The frame's `sandbox` tokens. Add `allow-same-origin` only for HTML you trust. */
  sandbox?: string
  /** The frame's accessible name. */
  title?: string
}) {
  const t = useKitStrings()
  const { mode } = React.useContext(HtmlPreviewContext)
  const html = children ?? ""
  const frame = React.useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = React.useState<number>()

  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const next = (event.data as { pkHtmlPreviewHeight?: unknown } | null)?.pkHtmlPreviewHeight
      if (typeof next === "number" && Number.isFinite(next)) setHeight(next)
    }
    window.addEventListener("message", onMessage)
    return () => window.removeEventListener("message", onMessage)
  }, [])

  const srcDoc = React.useMemo(
    () => (sandbox.split(/\s+/).includes("allow-scripts") ? html + MEASURE : html),
    [html, sandbox]
  )
  const showSource = mode === "source" || streaming

  return (
    <div
      data-slot="html-preview-content"
      data-view={showSource ? "source" : "preview"}
      className={cn("pk-html-preview-content relative flex min-h-0 min-w-0 flex-col", className)}
      {...props}
    >
      {showSource ? (
        <Source html={html} />
      ) : (
        <iframe
          ref={frame}
          data-slot="html-preview-frame"
          title={title ?? t.htmlPreview}
          sandbox={sandbox}
          srcDoc={srcDoc}
          referrerPolicy="no-referrer"
          loading="lazy"
          className="pk-html-preview-frame block w-full min-h-0 flex-1 border-0"
          style={height ? { height } : undefined}
        />
      )}
    </div>
  )
}

export {
  HtmlPreview,
  HtmlPreviewHeader,
  HtmlPreviewTitle,
  HtmlPreviewActions,
  HtmlPreviewToggle,
  HtmlPreviewContent,
}
