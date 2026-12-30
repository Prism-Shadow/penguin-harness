import counted from "./app-lines.json"
import { components } from "../site/registry"

export type AppName = keyof typeof counted

const kebab = (name: string) => name.replace(/(?<=[a-z0-9])(?=[A-Z])/g, "-").toLowerCase()
const known = new Map(components.map((c) => [c.slug, c]))

/** The component a name belongs to: SegmentedItem is Segmented's. */
function partOf(name: string) {
  const words = kebab(name).split("-")
  while (words.length && !known.has(words.join("-"))) words.pop()
  return known.get(words.join("-"))
}

/** What the Agent wrote for an app, and what it took from the kit, as the components' pages name it. */
export function linesOf(app: AppName) {
  const { lines, drawing, names } = counted[app]
  return { lines, drawing, parts: [...new Set(names.map(partOf))].filter((part) => part !== undefined) }
}
