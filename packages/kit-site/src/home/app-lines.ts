import counted from "virtual:app-lines"
import type { AppName } from "virtual:app-lines"
import { components } from "../site/registry"

export type { AppName } from "virtual:app-lines"

const kebab = (name: string) => name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, "-").toLowerCase()
const known = new Map(components.map((c) => [c.slug, c]))

/** The component a name belongs to: SegmentedItem is Segmented's. */
function partOf(name: string) {
  const words = kebab(name).split("-")
  while (words.length && !known.has(words.join("-"))) words.pop()
  return known.get(words.join("-"))
}

/** What the Agent wrote for an app, and what it took from the kit, as the components' pages name it, with the lines behind that. */
export function linesOf(app: AppName) {
  const { lines, drawing, kit, names } = counted[app]
  return { lines, drawing, kit, parts: [...new Set(names.map(partOf))].filter((part) => part !== undefined) }
}
