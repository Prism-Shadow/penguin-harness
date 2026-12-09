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
          <ItemTitle>Refactor auth</ItemTitle>
          <ItemDescription>Running for 4 min</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="outline" size="sm">
        <ItemMedia variant="icon">
          <MessageSquareIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Fix flaky tests</ItemTitle>
          <ItemDescription>Waiting for approval</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="outline" size="xs">
        <ItemMedia variant="icon">
          <MessageSquareIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>Update the README</ItemTitle>
          <ItemDescription>Done 2 hours ago</ItemDescription>
        </ItemContent>
      </Item>
    </div>
  )
}
