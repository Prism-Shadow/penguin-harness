import { SquarePenIcon } from "lucide-react"

import { Button, Kbd, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

export function TooltipKeyboard() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="outline" size="icon-sm" aria-label="New session" />}
      >
        <SquarePenIcon />
      </TooltipTrigger>
      <TooltipContent>
        New session <Kbd>⌘N</Kbd>
      </TooltipContent>
    </Tooltip>
  )
}
