/**
 * The colors that tell kinds apart, by name: `kind-1`…`kind-7` in tokens.css, in this order. Never a
 * status: that is a part's `variant`. Every part that takes a `color` takes one of these.
 */
export const KIND_COLORS = ["blue", "orange", "teal", "violet", "olive", "pink", "green"] as const
export type KindColor = (typeof KIND_COLORS)[number]

/** A part's props with `color`. */
export type Colored<P> = Omit<P, "color"> & { color?: KindColor }

/** The four that no theme lets be read as a warning, a success or an error. */
const CALM: readonly KindColor[] = ["blue", "teal", "violet", "pink"]

/** FNV-1a: the same number for the same id, on every machine. */
export function idHash(id: string): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
  return hash >>> 0
}

const isKind = (color: string | null | undefined): color is KindColor => KIND_COLORS.includes(color as KindColor)

/**
 * The color of a thing, from its id: the same in a list, on a tag and in a chart, today and after a
 * rename. `own` is what a person chose for it, which wins.
 */
export function kindColorOf(id: string, own?: string | null): KindColor {
  return isKind(own) ? own : CALM[idHash(id) % CALM.length]
}

/**
 * The colors of things that stand together: each its own (`colorOf`), but while there are at most four
 * no two alike. The later of two that share one takes a free one, so give the ids in an order that
 * stays (sorted, or as they were made).
 */
export function kindColorsOf(ids: readonly string[], colorOf: (id: string) => KindColor = kindColorOf): Map<string, KindColor> {
  const colors = new Map<string, KindColor>()
  const taken = new Set<KindColor>()
  const doubles: string[] = []
  for (const id of ids) {
    const color = colorOf(id)
    if (taken.has(color)) doubles.push(id)
    taken.add(color)
    colors.set(id, color)
  }
  for (const id of doubles) {
    const free = CALM.find((color) => !taken.has(color))
    if (!free) break
    taken.add(free)
    colors.set(id, free)
  }
  return colors
}

/** The same colors as a CSS value, for a chart (`fill={kindPaint("violet")}`); any other color stays as it is. */
export function kindPaint(color: KindColor | (string & {})): string {
  return isKind(color) ? `var(--kind-${KIND_COLORS.indexOf(color) + 1})` : color
}
