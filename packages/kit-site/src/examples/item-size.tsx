import { MessageSquareIcon } from "lucide-react"

import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function ItemSizeDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <Item variant="outline">
        <ItemMedia variant="icon">
          <MessageSquareIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Migrate settings forms to Field</ItemTitle>
          <ItemDescription>Running for 14 min</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="outline" size="sm">
        <ItemMedia variant="icon">
          <MessageSquareIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Fix flaky e2e in session list</ItemTitle>
          <ItemDescription>Waiting for approval</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="outline" size="xs">
        <ItemMedia variant="icon">
          <MessageSquareIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Draft release notes for 0.3</ItemTitle>
          <ItemDescription>Done an hour ago</ItemDescription>
        </ItemContent>
      </Item>
    </div>
  )
}
