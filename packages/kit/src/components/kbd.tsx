import type * as React from "react"
import { cn } from "../lib/utils"

/** A sign in the strokes of the others, on their 12px box. */
const drawn = (path: string) => (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={path} />
  </svg>
)

/**
 * Signs that the system's face draws unlike the rest, or not at all: another face would step in,
 * heavier and lower, and the first one costs a long frame while the system looks for it. ⌃ is a small
 * roof at the top of its line and comes down to the middle.
 */
const SIGNS: Readonly<Record<string, React.ReactNode>> = {
  "⌃": <span className="relative top-[0.14em]">⌃</span>,
  "↩": "⏎",
  "↵": "⏎",
  "⇥": drawn("M1 6h7.5M6 3.5 8.5 6 6 8.5M11 3v6"),
  "⇤": drawn("M11 6H3.5M6 3.5 3.5 6 6 8.5M1 3v6"),
  "⇞": drawn("M6 10.5v-9M3.5 4 6 1.5 8.5 4M4 6.5h4M4 8.5h4"),
  "⇟": drawn("M6 1.5v9M3.5 8 6 10.5 8.5 8M4 3.5h4M4 5.5h4"),
}

/** One key: a square for a sign, as high and as wide as it has to be for a word (Ctrl, Space). */
function Kbd({ className, children, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn("pk-kbd pointer-events-none inline-flex items-center justify-center select-none", className)}
      {...props}
    >
      {(typeof children === "string" ? SIGNS[children] : undefined) ?? children}
    </kbd>
  )
}

/** The keys of one shortcut, a `Kbd` each and nothing between them. */
function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("pk-kbd-group inline-flex items-center", className)}
      {...props}
    />
  )
}

export { Kbd, KbdGroup }
