import { FileCodeIcon, GlobeIcon, TerminalIcon } from "lucide-react"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuTrigger,
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function ContextMenuIcons() {
  return (
    <ContextMenu>
      <ContextMenuTrigger tabIndex={0} render={<Item variant="outline" className="max-w-xs" />}>
        <ItemContent>
          <ItemTitle>upload.spec.ts</ItemTitle>
          <ItemDescription>Right click, long press or Shift+F10</ItemDescription>
        </ItemContent>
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
