"use client"

import * as React from "react"
import { cn } from "../lib/utils"

/** Numbered lines from a trusted highlighter. Plain rows contain only text. */
interface SourceLayout {
  surfaceRef: React.Ref<HTMLDivElement>
  gutterRef: React.Ref<HTMLDivElement>
  setLayer: (el: HTMLElement | null) => void
  numbers: string
  lines: readonly string[] | null
  longest: number
  split: { pre: { className: string; style: React.CSSProperties; tabIndex: number | undefined } } | null
  chunks:
    | readonly {
        start: number
        rows: readonly { key: number; text: string; html: { __html: string } | null }[]
      }[]
    | null
  htmlProp: { __html: string } | undefined
}

/** Source preview and edit share the line layout so one scroll position works in both modes. */
function SourceCode({
  layout,
  wrap,
  className,
  children,
}: {
  layout: SourceLayout
  wrap: boolean
  className?: string
  children?: React.ReactNode
}) {
  const { surfaceRef, gutterRef, setLayer, numbers, lines, longest, chunks, split, htmlProp } = layout
  return (
    <div
      ref={surfaceRef}
      data-slot="source-code"
      className={cn("pk-source-code", wrap ? "pk-source-wrap" : "pk-source-nowrap", className)}
      style={
        {
          "--code-gutter": `${String(lines?.length ?? 0).length + 2}ch`,
          "--code-longest": longest,
        } as React.CSSProperties
      }
    >
      {!wrap && (
        <div ref={gutterRef} className="pk-source-gutter" aria-hidden="true">
          {numbers}
        </div>
      )}
      {chunks ? (
        <pre key={wrap ? "wrap" : "nowrap"} ref={setLayer} {...split?.pre}>
          <code>
            {chunks.map(({ start, rows }) => (
              <span
                key={start}
                className="line-chunk"
                style={{ "--chunk-start": start, "--chunk-lines": rows.length } as React.CSSProperties}
              >
                {rows.map(({ key, html, text }) => (
                  <span key={key} className="line">
                    {html ? (
                      <span key="h" className="line-code" dangerouslySetInnerHTML={html} />
                    ) : (
                      <span key="t" className="line-code">
                        {text}
                      </span>
                    )}
                  </span>
                ))}
              </span>
            ))}
          </code>
        </pre>
      ) : htmlProp ? (
        <div ref={setLayer} dangerouslySetInnerHTML={htmlProp} />
      ) : null}
      {children}
    </div>
  )
}

export { SourceCode, type SourceLayout }
