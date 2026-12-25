import { Item, ItemContent, ItemGroup, ItemTitle } from "@prismshadow/penguin-kit"

export function ItemGroupMuted() {
  return (
    <ItemGroup variant="muted" aria-label="Goes with the Agent" className="w-full max-w-sm">
      {["12 chats", "2 scheduled tasks", "Its own files"].map((what) => (
        <Item key={what} size="xs">
          <ItemContent>
            <ItemTitle className="font-normal">{what}</ItemTitle>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  )
}
