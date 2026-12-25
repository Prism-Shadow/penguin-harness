import { SortableDropLine } from "@prismshadow/penguin-kit"

const rows = ["Fix flaky e2e in session list", "Migrate settings forms to Field", "Draft release notes for 0.3"]

export function SortableListDropLine() {
  return (
    <ul className="flex w-full max-w-xs flex-col text-sm">
      {rows.map((title, i) => (
        <li key={title} className={i === 0 ? "text-muted-foreground px-3 py-2" : "relative px-3 py-2"}>
          {i === 1 && <SortableDropLine edge="below" />}
          <span className="block truncate">{title}</span>
        </li>
      ))}
    </ul>
  )
}
