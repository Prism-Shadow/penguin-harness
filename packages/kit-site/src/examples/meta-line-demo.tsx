import { CheckCircle2Icon, PuzzleIcon } from "lucide-react"

import {
  Item,
  ItemContent,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
} from "@prismshadow/penguin-kit"

import { plugins } from "../blocks/demo-data"

export function MetaLineDemo() {
  return (
    // A plugin row in a narrow list: the last item gives way first, with an ellipsis.
    <Item variant="outline" className="max-w-sm">
      <ItemMedia variant="icon">
        <PuzzleIcon />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>Charts</ItemTitle>
        <MetaLine>
          <MetaLineItem>{`v${plugins.charts.version}`}</MetaLineItem>
          <MetaLineItem>
            <CheckCircle2Icon className="text-success" />
            Installed
          </MetaLineItem>
          <MetaLineItem>Used by Coder, Reviewer and Planner in every Project</MetaLineItem>
        </MetaLine>
      </ItemContent>
    </Item>
  )
}
