import { SortableDropLine } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const rows = Object.values(sessions).slice(0, 3)

export function SortableListDropLine() {
  return (
    <ul className="flex w-full max-w-xs flex-col text-sm">
      {rows.map((session, i) => (
        <li key={session.title.en} className={i === 0 ? "text-muted-foreground px-3 py-2" : "relative px-3 py-2"}>
          {i === 1 && <SortableDropLine edge="below" />}
          <span className="block truncate">{session.title.en}</span>
        </li>
      ))}
    </ul>
  )
}
