import * as React from "react"

/** A stretch of the text, from the first character to after the last. */
type MatchRange = readonly [from: number, to: number]

/** Where `words` stand in `text`, letter case aside, as ranges that never touch. */
function matchRanges(text: string, words: readonly string[]): MatchRange[] {
  const lower = text.toLowerCase()
  // A letter whose lower case is longer than itself (İ) would shift every place after it.
  if (lower.length !== text.length) return []
  const found: [number, number][] = []
  for (const word of words) {
    const want = word.toLowerCase()
    if (want === "") continue
    for (let at = lower.indexOf(want); at >= 0; at = lower.indexOf(want, at + 1)) found.push([at, at + want.length])
  }
  const ranges: [number, number][] = []
  for (const [from, to] of found.sort((a, b) => a[0] - b[0])) {
    const last = ranges.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else ranges.push([from, to])
  }
  return ranges
}

/**
 * A text with what a search found in it set apart by weight, full ink and a wash. `match` is what
 * was searched for, one text or several words; `ranges` says the places instead, for a search that
 * already knows them (sorted, not overlapping). It adds no element round the text.
 */
function MatchText({
  children,
  match,
  ranges,
}: {
  children: string
  match?: string | readonly string[]
  ranges?: readonly MatchRange[]
}) {
  const places = ranges ?? matchRanges(children, typeof match === "string" ? [match] : (match ?? []))
  if (places.length === 0) return children
  const parts: React.ReactNode[] = []
  let at = 0
  for (const [from, to] of places) {
    if (from > at) parts.push(children.slice(at, from))
    parts.push(
      <mark key={from} data-slot="match-text-mark" className="rounded-xs bg-ring/15 font-medium text-foreground">
        {children.slice(from, to)}
      </mark>
    )
    at = to
  }
  if (at < children.length) parts.push(children.slice(at))
  return parts
}

export { MatchText, matchRanges, type MatchRange }
