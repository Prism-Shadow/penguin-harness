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

/**
 * A ref for an element whose text may end in an ellipsis: while it (or, with `deep`, a descendant
 * span) overflows, the element carries the cut text as its `title` (api-spec 7.2). Re-checks on
 * resize and on text changes.
 */
export function useOverflowTitle<T extends HTMLElement>({ deep = false }: { deep?: boolean } = {}) {
  const ref = React.useRef<T>(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const cut = (node: HTMLElement) => node.scrollWidth > node.clientWidth + 1
    const update = () => {
      const over = cut(el) ? el : deep ? Array.from(el.querySelectorAll("span")).find(cut) : undefined
      const text = over?.textContent?.trim()
      if (text) el.title = text
      else el.removeAttribute("title")
    }
    update()
    const resize = new ResizeObserver(update)
    resize.observe(el)
    const text = new MutationObserver(update)
    text.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      resize.disconnect()
      text.disconnect()
    }
  }, [deep])
  return ref
}

/** Combines refs into one callback ref. */
export function composeRefs<T>(...refs: (React.Ref<T> | undefined)[]) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node)
      else if (ref) (ref as React.RefObject<T | null>).current = node
    }
  }
}
