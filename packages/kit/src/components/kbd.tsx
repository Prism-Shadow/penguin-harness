import type * as React from "react"
import { cn } from "../lib/utils"

/**
 * Signs that the system's face draws unlike the rest, or not at all: another face would step in,
 * heavier and lower, and the first one costs a long frame while the system looks for it. ⌃ is a small
 * roof at the top of its line and comes down to the middle.
 */
const SIGNS: Readonly<Record<string, React.ReactNode>> = {
  "⌃": <span className="relative top-[0.14em]">⌃</span>,
  "↩": "⏎",
  "↵": "⏎",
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
