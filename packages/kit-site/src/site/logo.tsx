import { cn } from "@prismshadow/penguin-kit"

export const GITHUB_URL = "https://github.com/mizorewww/penguin-harness"

/**
 * The PenguinHarness mark, the file the app and the docs ship as public/penguin-logo.svg: the penguin
 * on a white rounded tile. A hairline keeps the tile's shape where the ground is white too.
 */
export function Logo({ className }: { className?: string }) {
  return <img src="/penguin-logo.svg" alt="" aria-hidden className={cn("ring-foreground/15 size-5 shrink-0 rounded-[5px] ring-1", className)} />
}
