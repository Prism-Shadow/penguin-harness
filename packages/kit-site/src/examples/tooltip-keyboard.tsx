import { SaveIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import { Kbd } from "@prismshadow/penguin-kit"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"

export function TooltipKeyboard() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="outline" size="icon-sm" aria-label="Save changes" />}
      >
        <SaveIcon />
      </TooltipTrigger>
      <TooltipContent>
        Save changes <Kbd>⌘S</Kbd>
      </TooltipContent>
    </Tooltip>
  )
}
