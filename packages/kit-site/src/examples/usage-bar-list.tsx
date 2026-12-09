import { UsageBar } from "@prismshadow/penguin-kit"

const projects = [
  { name: "penguin-harness", parts: [42, 18, 6] },
  { name: "northwind-api", parts: [12, 20, 2] },
  { name: "docs-site", parts: [3, 1, 0.4] },
]
const agents = ["Coder", "Reviewer", "Planner"]
const largest = Math.max(...projects.map((p) => p.parts.reduce((a, b) => a + b, 0)))

export default function UsageBarList() {
  return (
    <ul className="flex w-full max-w-sm flex-col gap-3">
      {projects.map((p) => {
        const total = p.parts.reduce((a, b) => a + b, 0)
        return (
          <li key={p.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
            <span className="truncate text-sm">{p.name}</span>
            <span className="text-muted-foreground text-sm tabular-nums">{"$" + total.toFixed(2)}</span>
            <UsageBar
              size="sm"
              max={largest}
              label={p.name + " spend by agent"}
              className="col-span-2"
              items={p.parts.map((value, i) => ({
                key: agents[i],
                label: agents[i],
                value,
                display: "$" + value.toFixed(2),
              }))}
            />
          </li>
        )
      })}
    </ul>
  )
}
