import { CopyButton, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

const command = sessions.fixFlaky.waitingFor?.command ?? ""

export default function CopyButtonDemo() {
  return (
    <div className="flex max-w-full min-w-0 items-center gap-2 rounded-lg border py-1 pr-1 pl-3 font-mono text-sm">
      {/* A command is one line: it scrolls rather than breaking inside a token. */}
      <span tabIndex={0} className="scroll-fade-x scrollbar-none min-w-0 overflow-x-auto whitespace-nowrap rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {command}
      </span>
      <Tooltip>
        <TooltipTrigger render={<CopyButton value={command} />} />
        <TooltipContent>Copy command</TooltipContent>
      </Tooltip>
    </div>
  )
}
