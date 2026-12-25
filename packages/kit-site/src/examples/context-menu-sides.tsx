import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const sides = [
  { side: "top", label: "Top" },
  { side: "right", label: "Right" },
  { side: "bottom", label: "Bottom" },
  { side: "left", label: "Left" },
] as const

export function ContextMenuSides() {
  return (
    <div className="grid w-full max-w-sm grid-cols-2 gap-4">
      {sides.map(({ side, label }) => (
        <ContextMenu key={side}>
          <ContextMenuTrigger tabIndex={0} render={<Item variant="outline" />}>
            <ItemContent>
              <ItemTitle>{label}</ItemTitle>
              <ItemDescription>Right click or long press</ItemDescription>
            </ItemContent>
          </ContextMenuTrigger>
          <ContextMenuContent side={side}>
            <ContextMenuItem>Open</ContextMenuItem>
            <ContextMenuItem>Rename</ContextMenuItem>
            <ContextMenuItem>Pin</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ))}
    </div>
  )
}
