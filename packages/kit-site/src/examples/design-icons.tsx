"use client"

import { ArchiveIcon, PaperclipIcon, PlayIcon } from "lucide-react"

import { Button, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

export function DesignIcons() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button>
        <PlayIcon />
        Run
      </Button>
      <Button variant="outline">
        <ArchiveIcon />
        Archive
      </Button>
      <Tooltip>
        <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="Attach files" />}>
          <PaperclipIcon />
        </TooltipTrigger>
        <TooltipContent>Attach files</TooltipContent>
      </Tooltip>
    </div>
  )
}
