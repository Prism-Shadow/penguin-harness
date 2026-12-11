import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"

const sides = [
  { side: "left", label: "Left", icon: ArrowLeftIcon },
  { side: "top", label: "Top", icon: ArrowUpIcon },
  { side: "bottom", label: "Bottom", icon: ArrowDownIcon },
  { side: "right", label: "Right", icon: ArrowRightIcon },
] as const

export function TooltipSides() {
  return (
    <div className="flex flex-wrap gap-2">
      {sides.map(({ side, label, icon: Icon }) => (
        <Tooltip key={side}>
          <TooltipTrigger
            render={<Button variant="outline" size="icon" aria-label={label} />}
          >
            <Icon />
          </TooltipTrigger>
          <TooltipContent side={side}>{label}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}
