import { Button } from "@prismshadow/penguin-kit"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit"

export function TooltipDisabled() {
  return (
    <>
      <Tooltip>
        <TooltipTrigger render={<span className="inline-block w-fit" />}>
          <Button variant="outline" disabled>
            Start session
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <p>gpu-runner is offline</p>
        </TooltipContent>
      </Tooltip>
    </>
  )
}
