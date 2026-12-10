import { ChevronRightIcon, PlugIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

import { machines, pluginUpdates } from "../blocks/demo-data"

export function ItemDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <Item variant="outline">
        <ItemContent>
          <ItemTitle>{machines.buildBox.name}</ItemTitle>
          <ItemDescription>{`SSH · ${machines.buildBox.sessions} sessions`}</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button variant="outline" size="sm">
            Open
          </Button>
        </ItemActions>
      </Item>
      <Item variant="outline" size="sm" render={<a href="#" />}>
        <ItemMedia>
          <PlugIcon className="size-5" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{`${pluginUpdates} plugins have updates`}</ItemTitle>
        </ItemContent>
        <ItemActions>
          <ChevronRightIcon className="size-4" />
        </ItemActions>
      </Item>
    </div>
  )
}
