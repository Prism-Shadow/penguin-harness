import { StatusIcon, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

export function StatusAlone() {
  return (
    <div className="flex items-center gap-3">
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex" />}>
          <StatusIcon status="error" aria-label="Failed: the port is in use" />
        </TooltipTrigger>
        <TooltipContent>Failed: the port is in use</TooltipContent>
      </Tooltip>
      <span className="text-sm">gpu-runner</span>
    </div>
  )
}
