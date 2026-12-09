import { DiffStat, Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@prismshadow/penguin-kit"

export function DiffStatDemo() {
  return (
    <Item variant="outline" className="w-full max-w-sm">
      <ItemContent>
        <ItemTitle>Refactor the session list</ItemTitle>
        <ItemDescription>4 files changed</ItemDescription>
      </ItemContent>
      <ItemActions>
        <DiffStat added={128} removed={41} />
      </ItemActions>
    </Item>
  )
}
