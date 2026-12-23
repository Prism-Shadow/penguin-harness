import { FileCodeIcon, GlobeIcon, TerminalIcon } from "lucide-react"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuTrigger,
} from "@prismshadow/penguin-kit"

export function ContextMenuIcons() {
  return (
    <ContextMenu>
      <ContextMenuTrigger
        tabIndex={0}
        className="flex aspect-video w-full max-w-xs items-center justify-center rounded-xl border border-dashed text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <span className="hidden pointer-fine:inline-block">
          Right click or press Shift+F10
        </span>
        <span className="hidden pointer-coarse:inline-block">
          Long press here
        </span>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuGroup>
          <ContextMenuLabel>Open in</ContextMenuLabel>
          <ContextMenuItem>
            <FileCodeIcon />
            Editor
          </ContextMenuItem>
          <ContextMenuItem>
            <GlobeIcon />
            Browser
          </ContextMenuItem>
          <ContextMenuItem>
            <TerminalIcon />
            Terminal
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  )
}
