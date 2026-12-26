import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@prismshadow/penguin-kit"

import { projects } from "../blocks/demo-data"

export function ContextMenuSubmenu() {
  return (
    <ContextMenu>
      <ContextMenuTrigger tabIndex={0} render={<Item variant="outline" className="max-w-xs" />}>
        <ItemContent>
          <ItemTitle>Audit theme-pack importer</ItemTitle>
          <ItemDescription>Right click, long press or Shift+F10</ItemDescription>
        </ItemContent>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuGroup>
          <ContextMenuItem>
            Copy
            <ContextMenuShortcut>⌘C</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem>
            Cut
            <ContextMenuShortcut>⌘X</ContextMenuShortcut>
          </ContextMenuItem>
        </ContextMenuGroup>
        <ContextMenuSub>
          <ContextMenuSubTrigger>Move to Project</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            <ContextMenuGroup>
              {projects.map((project) => (
                <ContextMenuItem key={project}>{project}</ContextMenuItem>
              ))}
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ContextMenuItem>New Project…</ContextMenuItem>
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ContextMenuItem variant="destructive">Remove from Project</ContextMenuItem>
            </ContextMenuGroup>
          </ContextMenuSubContent>
        </ContextMenuSub>
      </ContextMenuContent>
    </ContextMenu>
  )
}
