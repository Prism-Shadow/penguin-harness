"use client"

import * as React from "react"
import { cn } from "../lib/utils"
import { Button } from "./button"
import { Markdown, type MarkdownOptions } from "./markdown"

/** Keys that scroll the box: pressed in it, they release a chosen outline row. */
const SCROLL_KEYS = new Set(["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "])

/** An outline row's indent, by heading depth. */
const INDENT: Record<number, string> = { 0: "", 1: "ps-3", 2: "ps-6", 3: "ps-9" }

/** Hands `value` to a ref the caller passed, whichever kind it is. */
function assignRef<T>(ref: React.Ref<T> | undefined, value: T | null): void {
  if (typeof ref === "function") ref(value)
  else if (ref) ref.current = value
}

/** Structural heading entry read from an external reader's outline. */
interface DocumentReaderOutlineEntry {
  readonly depth: number
  readonly text: string
}

/** Structural wiring shared with an external reader controller (refs and scroll hooks). */
interface DocumentReaderWiring {
  root: React.RefObject<HTMLDivElement | null>
  body: { current: HTMLDivElement | null }
  content: React.RefObject<HTMLDivElement | null>
  rail: React.RefObject<HTMLElement | null>
  attach: () => void
  detach: () => void
  scheduleActive: () => void
  unpin: () => void
}

/**
 * Structural subset of an external Markdown reader's state. Compatible with a host's
 * `useMarkdownReader` return value without coupling Kit to the host package.
 */
interface DocumentReaderState {
  rail: boolean
  outline: readonly DocumentReaderOutlineEntry[]
  active: number
  outlineOpen: boolean
  goTo: (index: number) => void
  findOpen: boolean
  openFind: () => void
  closeFind: () => void
  isFindKey: (event: KeyboardEvent) => boolean
  wiring: DocumentReaderWiring
}

type DocumentReaderProps = {
  [K in keyof MarkdownOptions]?: MarkdownOptions[K] | undefined
} & {
  /** State from the host's external reader hook, whose controls live in the host's toolbar. */
  reader: DocumentReaderState
  /** The Markdown source, rendered through Kit's Markdown pipeline. */
  text?: string | undefined
  /** Rendered reading content in place of `text`, for a host with its own pipeline. */
  children?: React.ReactNode
  /** Accessible name and heading text for the outline rail. */
  outlineLabel: string
  /** The scroll box's accessible name (for example, the document's name). */
  label?: string | undefined
  /** Rendered under the text inside the scroll box (for example, a truncation notice). */
  footer?: React.ReactNode
  /** Classes on the scroll container (defaults to padding). */
  bodyClassName?: string | undefined
  /** Classes on the reading content box (forwarded to Kit's Markdown when rendering `text`). */
  contentClassName?: string | undefined
  /** Ref to the scroll box element, for a host that hangs menus or gestures off it. */
  bodyRef?: React.Ref<HTMLDivElement> | undefined
  /** Extra attributes and handlers on the scroll box (context menu gestures, link interceptors). */
  bodyProps?:
    Omit<React.HTMLAttributes<HTMLDivElement>, "className" | "tabIndex" | "children"> | undefined
  /** The reader's size and layout in its host (for example, `flex-1` or an explicit height). */
  className?: string | undefined
}

/**
 * A scrollable Markdown document surface with an optional side outline rail, driven by external
 * reader state whose toolbar controls (outline popover and find bar) live in the host.
 */
function DocumentReader({
  reader,
  text,
  children,
  pipeline,
  renderFence,
  components,
  remarkPlugins,
  rehypePlugins,
  citations,
  blockTrailer,
  outlineLabel,
  label,
  footer,
  bodyClassName = "p-3",
  contentClassName,
  bodyRef: hostBodyRef,
  bodyProps,
  className,
}: DocumentReaderProps) {
  const { wiring } = reader

  React.useEffect(() => {
    wiring.attach()
    return wiring.detach
  }, [wiring.attach, wiring.detach])

  const onRootKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.defaultPrevented) return
    if (reader.isFindKey(e.nativeEvent)) {
      // Kept from the browser's find and from the page's: the reader has focus.
      e.preventDefault()
      reader.openFind()
      return
    }
    // The outline popover takes its own Escape; with it closed, Escape closes find and stops
    // propagation so an enclosing dialog stays open.
    if (e.key === "Escape" && reader.findOpen && !reader.outlineOpen && !e.nativeEvent.isComposing) {
      e.preventDefault()
      e.stopPropagation()
      reader.closeFind()
    }
  }

  const setBody = React.useCallback(
    (el: HTMLDivElement | null): void => {
      wiring.body.current = el
      assignRef(hostBodyRef, el)
    },
    [wiring.body, hostBodyRef]
  )

  const { onScroll, onWheel, onTouchMove, onKeyDown, ...restBodyProps } = bodyProps ?? {}

  const markdownOptions: MarkdownOptions = { pipeline, renderFence }
  if (components !== undefined) markdownOptions.components = components
  if (remarkPlugins !== undefined) markdownOptions.remarkPlugins = remarkPlugins
  if (rehypePlugins !== undefined) markdownOptions.rehypePlugins = rehypePlugins
  if (citations !== undefined) markdownOptions.citations = citations
  if (blockTrailer !== undefined) markdownOptions.blockTrailer = blockTrailer

  return (
    <div
      ref={wiring.root}
      data-slot="document-reader"
      className={cn("flex min-h-0 min-w-0", className)}
      onKeyDown={onRootKeyDown}
    >
      <div
        {...restBodyProps}
        ref={setBody}
        data-slot="document-reader-body"
        tabIndex={0}
        {...(label !== undefined ? { role: "region", "aria-label": label } : {})}
        onScroll={(e) => {
          onScroll?.(e)
          wiring.scheduleActive()
        }}
        onWheel={(e) => {
          onWheel?.(e)
          wiring.unpin()
        }}
        onTouchMove={(e) => {
          onTouchMove?.(e)
          wiring.unpin()
        }}
        onKeyDown={(e) => {
          onKeyDown?.(e)
          if (SCROLL_KEYS.has(e.key)) wiring.unpin()
        }}
        className={cn(
          "min-h-0 min-w-0 flex-1 overflow-auto outline-none [scrollbar-gutter:stable] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50",
          bodyClassName
        )}
      >
        <div
          ref={wiring.content}
          data-slot="document-reader-content"
          {...(text === undefined
            ? { className: cn("font-sans text-sm leading-relaxed text-foreground", contentClassName) }
            : {})}
        >
          {text !== undefined ? (
            <Markdown
              {...markdownOptions}
              {...(contentClassName !== undefined ? { className: contentClassName } : {})}
            >
              {text}
            </Markdown>
          ) : (
            children
          )}
        </div>
        {footer}
      </div>

      {reader.rail && (
        <nav
          ref={wiring.rail}
          data-slot="document-reader-rail"
          data-fits=""
          aria-label={outlineLabel}
          className="relative w-56 shrink-0 overflow-y-auto border-l border-border px-2 py-3"
        >
          <p className="px-2 pb-1.5 text-xs font-medium text-muted-foreground">{outlineLabel}</p>
          <ul className="flex flex-col gap-0.5">
            {reader.outline.map((entry, index) => {
              const isActive = index === reader.active
              return (
                <li key={index}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    {...(isActive ? { "aria-current": "location" as const } : {})}
                    onClick={() => reader.goTo(index)}
                    className={cn(
                      "w-full justify-start px-2 text-left",
                      isActive
                        ? "bg-accent font-medium text-accent-foreground"
                        : "font-normal text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span className={cn("min-w-0 truncate", INDENT[entry.depth])}>{entry.text}</span>
                  </Button>
                </li>
              )
            })}
          </ul>
        </nav>
      )}
    </div>
  )
}

export {
  DocumentReader,
  type DocumentReaderOutlineEntry,
  type DocumentReaderProps,
  type DocumentReaderState,
  type DocumentReaderWiring,
}
