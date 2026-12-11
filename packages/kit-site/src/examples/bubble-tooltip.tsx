import { CheckIcon } from "lucide-react"

import {
  Bubble,
  BubbleContent,
  BubbleReactions,
} from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"

import { sessionClock, sessions } from "../blocks/demo-data"

export function BubbleTooltipDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-4 py-12">
      <Bubble variant="secondary">
        <BubbleContent>Did you remove the old settings forms?</BubbleContent>
      </Bubble>
      <Bubble align="end">
        <BubbleContent>Yes. They’re gone from the router and their tests.</BubbleContent>
        <BubbleReactions>
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Read" />}>
              <CheckIcon />
            </TooltipTrigger>
            <TooltipContent>{`Read today at ${sessionClock(sessions.migrate, "en")}`}</TooltipContent>
          </Tooltip>
        </BubbleReactions>
      </Bubble>
    </div>
  )
}
