import { Button } from "@prismshadow/penguin-kit"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function MutedItemGroup() {
  return (
    <ItemGroup>
      <Item variant="muted">
        <ItemContent>
          <ItemTitle>README.md</ItemTitle>
          <ItemDescription>Edited 2 hours ago</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="outline" size="sm">
            Open
          </Button>
        </ItemActions>
      </Item>
      <Item variant="muted">
        <ItemContent>
          <ItemTitle>package.json</ItemTitle>
          <ItemDescription>Edited yesterday</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="outline" size="sm">
            Open
          </Button>
        </ItemActions>
      </Item>
      <Item variant="muted">
        <ItemContent>
          <ItemTitle>CHANGELOG.md</ItemTitle>
          <ItemDescription>Edited 3 days ago</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="outline" size="sm">
            Open
          </Button>
        </ItemActions>
      </Item>
    </ItemGroup>
  )
}
