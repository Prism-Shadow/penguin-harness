"use client"

import { ArchiveIcon, FileCodeIcon, GitBranchIcon, PaperclipIcon, PlayIcon } from "lucide-react"

import { Button, IconText, Item, ItemActions, ItemContent, ItemMedia, ItemTitle, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit"

/** 16px icons beside their labels, an icon-only button with its tooltip open, and a dense 14px row. */
export function DesignIcons() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <figure className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3 pt-10">
          <Button>
            <PlayIcon />
            Run
          </Button>
          <Button variant="outline">
            <ArchiveIcon />
            Archive
          </Button>
          {/* Open on load to show it; the button's accessible name already says what the tooltip says, so
            the tooltip is hidden from screen readers rather than read twice. */}
          <Tooltip defaultOpen>
            <TooltipTrigger
              render={<Button variant="ghost" size="icon" aria-label="Attach file" />}
            >
              <PaperclipIcon />
            </TooltipTrigger>
            <TooltipContent aria-hidden>Attach file</TooltipContent>
          </Tooltip>
        </div>
        <figcaption className="text-muted-foreground text-xs tabular-nums">
          Lucide at 16px · controls
        </figcaption>
      </figure>
      <figure className="flex flex-col gap-2">
        <Item variant="outline" size="xs">
          <ItemMedia variant="icon">
            <FileCodeIcon aria-hidden className="text-muted-foreground size-3.5" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle>upload.spec.ts</ItemTitle>
          </ItemContent>
          <ItemActions>
            <IconText icon={<GitBranchIcon aria-hidden />} className="text-muted-foreground text-sm">
              main
            </IconText>
          </ItemActions>
        </Item>
        <figcaption className="text-muted-foreground text-xs tabular-nums">
          Lucide at 14px · dense rows
        </figcaption>
      </figure>
    </div>
  )
}
