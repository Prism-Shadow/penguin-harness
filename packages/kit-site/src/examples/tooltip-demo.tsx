import { CopyIcon } from "lucide-react"

import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

export function TooltipDemo() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="outline" size="icon" aria-label="Copy session link" />
        }
      >
        <CopyIcon />
      </TooltipTrigger>
      <TooltipContent>Copy session link</TooltipContent>
    </Tooltip>
  )
}
