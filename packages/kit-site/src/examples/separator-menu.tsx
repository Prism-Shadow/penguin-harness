import { Separator } from "@prismshadow/penguin-kit"

import { machines, runningSessions, todayCost, usd } from "../blocks/demo-data"

const offline = Object.values(machines).filter((m) => !m.online).length

export function SeparatorMenu() {
  return (
    <div className="flex items-center gap-2 text-sm md:gap-4">
      <div className="flex flex-col gap-1">
        <span className="font-medium">Sessions</span>
        <span className="text-xs text-muted-foreground">{`${runningSessions.length} running`}</span>
      </div>
      <Separator orientation="vertical" />
      <div className="flex flex-col gap-1">
        <span className="font-medium">Machines</span>
        <span className="text-xs text-muted-foreground">{`${offline} offline`}</span>
      </div>
      <Separator orientation="vertical" className="hidden md:block" />
      <div className="hidden flex-col gap-1 md:flex">
        <span className="font-medium">Usage</span>
        <span className="text-xs text-muted-foreground">{`${usd(todayCost)} today`}</span>
      </div>
    </div>
  )
}
