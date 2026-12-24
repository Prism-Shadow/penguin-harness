import { SortableDropLine } from "@prismshadow/penguin-kit"

import { models } from "../blocks/demo-data"

const rows = [models.opus.name, models.sonnet.name, models.haiku.name]

export function SortableListDropLine() {
  return (
    <ul className="flex w-full max-w-xs flex-col text-sm">
      {rows.map((name, i) => (
        <li key={name} className={i === 0 ? "text-muted-foreground px-3 py-2" : "relative px-3 py-2"}>
          {i === 1 && <SortableDropLine edge="below" />}
          <span className="block truncate">{name}</span>
        </li>
      ))}
    </ul>
  )
}
