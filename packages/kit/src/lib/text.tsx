import * as React from "react"

/** The plain text of `children` when it is only strings and numbers, for a `title`; otherwise undefined. */
export function textOf(children: React.ReactNode): string | undefined {
  const parts = React.Children.toArray(children)
  if (parts.length === 0) return undefined
  if (!parts.every((p) => typeof p === "string" || typeof p === "number")) return undefined
  const text = parts.join("").trim()
  return text || undefined
}

/**
 * Wraps each run of text children in a truncating span that carries the run as its `title`, so a
 * label that ends in an ellipsis still exposes its full text (api-spec 7.2). Elements pass through.
 */
export function truncateText(children: React.ReactNode, className = "min-w-0 truncate") {
  const out: React.ReactNode[] = []
  let run: (string | number)[] = []
  const flush = () => {
    const text = run.join("")
    run = []
    if (text.trim() === "") return
    out.push(
      <span key={`text-${out.length}`} className={className} title={text}>
        {text}
      </span>
    )
  }
  // toArray drops null/boolean children and keys the elements, so the result renders as a list.
  for (const child of React.Children.toArray(children)) {
    if (typeof child === "string" || typeof child === "number") run.push(child)
    else {
      flush()
      out.push(child)
    }
  }
  flush()
  return out
}
