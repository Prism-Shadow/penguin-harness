import { Button, Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@prismshadow/penguin-kit"

export function PatternApprovalApproveAll() {
  return (
    <Item variant="outline" className="w-full max-w-md">
      <ItemContent>
        <ItemTitle>3 commands waiting</ItemTitle>
        <ItemDescription>The agent needs your approval to continue.</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button size="sm">Approve all</Button>
      </ItemActions>
    </Item>
  )
}
