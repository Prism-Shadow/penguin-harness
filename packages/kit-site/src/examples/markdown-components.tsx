import { Markdown } from "@prismshadow/penguin-kit"
import type { ComponentProps } from "react"

const source = `Open [session-list.tsx](file:///src/session-list.tsx) to see the change, or read the [docs](https://example.com/docs).`

// A module constant: Markdown uses each component as an element type, so a new object
// on every render would remount everything it draws.
const components = {
  a: ({ href, children, ...props }: ComponentProps<"a">) =>
    href?.startsWith("file://") ? (
      <button
        type="button"
        className="rounded-sm bg-muted px-1 font-mono text-[0.875em]"
        onClick={() => alert(href.slice("file://".length))}
      >
        {children}
      </button>
    ) : (
      <a href={href} target="_blank" rel="noreferrer" {...props}>
        {children}
      </a>
    ),
}

export function MarkdownComponents() {
  return (
    <Markdown className="w-full max-w-xl" components={components}>
      {source}
    </Markdown>
  )
}
