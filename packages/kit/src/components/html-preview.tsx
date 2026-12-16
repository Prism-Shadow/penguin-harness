"use client"

import * as React from "react"
import { useHighlightedCode } from "../hooks/use-highlighted-code"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { pathTitleRow, usePathTitle } from "../lib/path-title"
import { useSwapAnimation } from "../lib/presence"
import { cn } from "../lib/utils"
import { useKitLocale, useKitStrings } from "./kit-provider"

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

function HtmlPreviewTitle({ className, ref, children, ...props }: React.ComponentProps<"div">) {
  const path = usePathTitle(children)
  const titleRef = useOverflowTitle<HTMLDivElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="html-preview-title"
      className={cn("pk-html-preview-title min-w-0 truncate", path.path && pathTitleRow, className)}
      {...props}
    >
      {path.children}
    </div>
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

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)

/**
 * Gives the framed document a language and a title when its author left them out, so a screen
 * reader reads it in the right voice and names it (axe html-has-lang, document-title). The
 * author's own `<html lang>` and `<title>` are kept.
 */
type FrameTheme = { scheme: "light" | "dark"; background: string; foreground: string }

/**
 * The kit's colour scheme, background and text colour where the preview sits, re-read when the
 * theme class on the root changes, so a page with no colours of its own matches the app.
 */
function useFrameTheme(ref: React.RefObject<HTMLElement | null>) {
  const [theme, setTheme] = React.useState<FrameTheme | null>(null)
  React.useLayoutEffect(() => {
    const read = () => {
      const el = ref.current
      if (!el) return
      const style = getComputedStyle(el)
      const next: FrameTheme = {
        scheme: el.closest(".dark") ? "dark" : "light",
        background: style.getPropertyValue("--background").trim() || "Canvas",
        foreground: style.getPropertyValue("--foreground").trim() || "CanvasText",
      }
      setTheme((prev) =>
        prev && prev.scheme === next.scheme && prev.background === next.background && prev.foreground === next.foreground
          ? prev
          : next
      )
    }
    read()
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] })
    observer.observe(document.body, { attributes: true, attributeFilter: ["class", "style", "data-theme"] })
    return () => observer.disconnect()
  }, [ref])
  return theme
}

/**
 * Defaults with no specificity (`:where`), so any colour the page sets wins over them.
 */
function themeStyle(theme: FrameTheme | null) {
  if (!theme) return ""
  const clean = (value: string) => value.replace(/[<>{};]/g, "")
  return `<style>:where(html){color-scheme:${theme.scheme};background:${clean(theme.background)};color:${clean(theme.foreground)}}</style>`
}

function withDocumentDefaults(html: string, lang: string, title: string, style = "") {
  let out = html
  const tag = /<html\b[^>]*>/i.exec(out)
  if (tag) {
    if (!/\slang\s*=/i.test(tag[0])) {
      const at = tag.index + 5
      out = `${out.slice(0, at)} lang="${lang}"${out.slice(at)}`
    }
  } else {
    const doctype = /^\s*<!doctype[^>]*>/i.exec(out)
    const at = doctype ? doctype[0].length : 0
    out = `${out.slice(0, at)}<html lang="${lang}">${out.slice(at)}`
  }
  const head = /<head\b[^>]*>/i.exec(out) ?? /<html\b[^>]*>/i.exec(out)!
  const at = head.index + head[0].length
  const titleTag = /<title[\s>]/i.test(out) ? "" : `<title>${escapeHtml(title)}</title>`
  // First in the head, so the page's own styles come after it.
  out = `${out.slice(0, at)}${titleTag}${style}${out.slice(at)}`
  return out
}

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
  ref,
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
  const locale = useKitLocale()
  const { mode } = React.useContext(HtmlPreviewContext)
  const html = children ?? ""
  const frame = React.useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = React.useState<number>()
  // A frame never matches :focus or :focus-visible once focus is inside its page, so the wrapper is
  // told while the frame holds focus and draws the ring.
  const [frameFocused, setFrameFocused] = React.useState(false)

  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const next = (event.data as { pkHtmlPreviewHeight?: unknown } | null)?.pkHtmlPreviewHeight
      if (typeof next === "number" && Number.isFinite(next)) setHeight(next)
    }
    // Focus moving into the frame blurs this window; moving back focuses it.
    const onFocusChange = () =>
      requestAnimationFrame(() => setFrameFocused(document.activeElement === frame.current && frame.current !== null))
    window.addEventListener("message", onMessage)
    window.addEventListener("blur", onFocusChange)
    window.addEventListener("focus", onFocusChange)
    return () => {
      window.removeEventListener("message", onMessage)
      window.removeEventListener("blur", onFocusChange)
      window.removeEventListener("focus", onFocusChange)
    }
  }, [])

  const wrapper = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(ref, wrapper)
  const theme = useFrameTheme(wrapper)
  const name = title ?? t.htmlPreview
  const srcDoc = React.useMemo(() => {
    const page = withDocumentDefaults(html, locale, name, themeStyle(theme))
    return sandbox.split(/\s+/).includes("allow-scripts") ? page + MEASURE : page
  }, [html, sandbox, locale, name, theme])
  const showSource = mode === "source" || streaming
  // Page and source swap with a fade, the box easing to the new height.
  useSwapAnimation(wrapper, showSource, { height: true })
  // A page that streamed in mounts its frame as the reader watches it finish: load it at once. A
  // lazy frame that mounts after the page settled can stay blank until it is scrolled again.
  const streamed = React.useRef(streaming)
  if (streaming) streamed.current = true

  return (
    <div
      ref={composedRef}
      data-slot="html-preview-content"
      data-view={showSource ? "source" : "preview"}
      data-streaming={streaming || undefined}
      data-frame-focused={(!showSource && frameFocused) || undefined}
      className={cn("pk-html-preview-content relative flex min-h-0 min-w-0 flex-col", className)}
      {...props}
    >
      {showSource ? (
        <Source html={html} />
      ) : (
        <iframe
          ref={frame}
          data-slot="html-preview-frame"
          title={name}
          sandbox={sandbox}
          srcDoc={srcDoc}
          referrerPolicy="no-referrer"
          loading={streamed.current ? "eager" : "lazy"}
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
