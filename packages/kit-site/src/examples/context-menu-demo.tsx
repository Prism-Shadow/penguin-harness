import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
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

import { machines, projects } from "../blocks/demo-data"

export function ContextMenuDemo() {
  return (
    <ContextMenu>
      <ContextMenuTrigger tabIndex={0} render={<Item variant="outline" className="max-w-xs" />}>
        <ItemContent>
          <ItemTitle>Fix flaky e2e in session list</ItemTitle>
          <ItemDescription>Right click, long press or Shift+F10</ItemDescription>
        </ItemContent>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextMenuGroup>
          <ContextMenuItem>
            Open
            <ContextMenuShortcut>↵</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem disabled>
            Resume
            <ContextMenuShortcut>⌘↵</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem>
            Rename
            <ContextMenuShortcut>F2</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger>Move to Project</ContextMenuSubTrigger>
            <ContextMenuSubContent className="w-44">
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
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuCheckboxItem checked>Show cost</ContextMenuCheckboxItem>
          <ContextMenuCheckboxItem>Show machine</ContextMenuCheckboxItem>
        </ContextMenuGroup>
        <ContextMenuSeparator />
        <ContextMenuGroup>
          <ContextMenuRadioGroup value={machines.buildBox.name}>
            <ContextMenuLabel>Machine</ContextMenuLabel>
            <ContextMenuRadioItem value="local">This machine</ContextMenuRadioItem>
            <ContextMenuRadioItem value={machines.buildBox.name}>
              {machines.buildBox.name}
            </ContextMenuRadioItem>
          </ContextMenuRadioGroup>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  )
}
