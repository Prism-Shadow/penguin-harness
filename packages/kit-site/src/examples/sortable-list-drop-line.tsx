import { SortableDropLine } from "@prismshadow/penguin-kit"

const chats = ["Fix the flaky upload test", "Bump Vite and fix the build", "Draft release notes"]

export function SortableListDropLine() {
  return (
    <ul className="flex w-full max-w-xs flex-col text-sm">
      {chats.map((title, i) => (
        <li key={title} className={i === 0 ? "text-muted-foreground px-3 py-2" : "relative px-3 py-2"}>
          {i === 1 && <SortableDropLine edge="below" />}
          <span className="block truncate">{title}</span>
        </li>
      ))}
    </ul>
  )
}
