import { Link, Markdown, toast } from "@prismshadow/penguin-kit"
import type { ComponentProps } from "react"

const source = `Open [session-list.tsx](src/session-list.tsx) to see the change, or read the [docs](https://example.com/docs).`

// A module constant: Markdown uses each component as an element type, so a new object
// on every render would remount everything it draws.
const components = {
  a: ({ href, children, ...props }: ComponentProps<"a">) =>
    href && /^https?:/.test(href) ? (
      <a href={href} target="_blank" rel="noreferrer" {...props}>
        {children}
      </a>
    ) : (
      // Your viewer opens the file here.
      <Link render={<button type="button" />} onClick={() => toast(href)}>
        {children}
      </Link>
    ),
}

export function MarkdownComponents() {
  return (
    <Markdown className="w-full max-w-xl" components={components}>
      {source}
    </Markdown>
  )
}
