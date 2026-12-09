import { ServerIcon } from "lucide-react"

import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

export function ItemVariant() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <Item>
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>gpu-runner-eu-1</ItemTitle>
          <ItemDescription>2 sessions running</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="outline">
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>mac-studio</ItemTitle>
          <ItemDescription>Idle</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="muted">
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>build-box</ItemTitle>
          <ItemDescription>Offline since 09:12</ItemDescription>
        </ItemContent>
      </Item>
    </div>
  )
}
