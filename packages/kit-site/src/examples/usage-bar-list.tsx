import { UsageBar } from "@prismshadow/penguin-kit"

import { agentList, spendByProject as projects, usd } from "../blocks/demo-data"

const agents = agentList.map((agent) => agent.name)
const largest = Math.max(...projects.map((p) => p.parts.reduce((a, b) => a + b, 0)))

export default function UsageBarList() {
  return (
    <ul className="flex w-full max-w-sm flex-col gap-3">
      {projects.map((p) => {
        const total = p.parts.reduce((a, b) => a + b, 0)
        return (
          <li key={p.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
            <span className="truncate text-sm">{p.name}</span>
            <span className="text-muted-foreground text-sm tabular-nums">{usd(total)}</span>
            <UsageBar
              size="sm"
              max={largest}
              label={`${p.name} spend by agent`}
              className="col-span-2"
              items={p.parts.map((value, i) => ({
                key: agents[i],
                label: agents[i],
                value,
                display: usd(value),
              }))}
            />
          </li>
        )
      })}
    </ul>
  )
}
