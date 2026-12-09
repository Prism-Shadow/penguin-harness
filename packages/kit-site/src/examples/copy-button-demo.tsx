import { CopyButton, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

export default function CopyButtonDemo() {
  return (
    <div className="flex items-center gap-2 rounded-lg border py-1 pr-1 pl-3 font-mono text-sm">
      <span>pnpm add @prismshadow/penguin-kit</span>
      <Tooltip>
        <TooltipTrigger render={<CopyButton value="pnpm add @prismshadow/penguin-kit" />} />
        <TooltipContent>Copy command</TooltipContent>
      </Tooltip>
    </div>
  )
}
