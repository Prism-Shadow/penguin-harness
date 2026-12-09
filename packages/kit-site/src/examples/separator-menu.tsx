import { Separator } from "@prismshadow/penguin-kit"

export function SeparatorMenu() {
  return (
    <div className="flex items-center gap-2 text-sm md:gap-4">
      <div className="flex flex-col gap-1">
        <span className="font-medium">Sessions</span>
        <span className="text-xs text-muted-foreground">
          12 running
        </span>
      </div>
      <Separator orientation="vertical" />
      <div className="flex flex-col gap-1">
        <span className="font-medium">Machines</span>
        <span className="text-xs text-muted-foreground">
          2 offline
        </span>
      </div>
      <Separator orientation="vertical" className="hidden md:block" />
      <div className="hidden flex-col gap-1 md:flex">
        <span className="font-medium">Usage</span>
        <span className="text-xs text-muted-foreground">$4.20 today</span>
      </div>
    </div>
  )
}
