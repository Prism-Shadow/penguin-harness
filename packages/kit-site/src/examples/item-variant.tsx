import { ServerIcon } from "lucide-react"

import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export function ItemVariant() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <Item>
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{machines.buildBox.name}</ItemTitle>
          <ItemDescription>2 sessions running</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="outline">
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>This Mac</ItemTitle>
          <ItemDescription>1 session running, 1 waiting</ItemDescription>
        </ItemContent>
      </Item>
      <Item variant="muted">
        <ItemMedia variant="icon">
          <ServerIcon />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{machines.gpuRunner.name}</ItemTitle>
          <ItemDescription>Offline, last seen 2 days ago</ItemDescription>
        </ItemContent>
      </Item>
    </div>
  )
}
