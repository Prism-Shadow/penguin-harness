import { SquarePenIcon } from "lucide-react"

import { Button, Kbd, KbdGroup, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

export function TooltipKeyboard() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="outline" size="icon-sm" aria-label="New chat" />}
      >
        <SquarePenIcon />
      </TooltipTrigger>
      <TooltipContent>
        New chat <KbdGroup><Kbd>⌘</Kbd><Kbd>N</Kbd></KbdGroup>
      </TooltipContent>
    </Tooltip>
  )
}
