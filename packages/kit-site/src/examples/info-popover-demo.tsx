import { InfoPopover } from "@prismshadow/penguin-kit"

export default function InfoPopoverDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-1">
      <h3 className="flex items-center gap-1.5 text-sm font-medium">
        Monthly budget
        <InfoPopover subject="Monthly budget">
          Once it is spent, agents finish their current turn and start no new sessions.{" "}
          <a href="#budgets">How budgets work</a>
        </InfoPopover>
      </h3>
      <p className="text-2xl font-semibold tabular-nums">$64.20 / $100</p>
    </div>
  )
}
