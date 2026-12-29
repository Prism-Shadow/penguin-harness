"use client"

import { Item, ItemContent, ItemGroup, ItemTitle, Status } from "@prismshadow/penguin-kit"

/** Color only on the icon, where a run needs the person: each state keeps its shape, and the word stays muted. */
export function DesignColorNeutral() {
  return (
    <ItemGroup variant="outline" className="w-full max-w-sm">
      <Item size="sm">
        <ItemContent>
          <ItemTitle lines={2}>Bump Base UI to 1.6</ItemTitle>
          <Status status="error" className="text-muted-foreground text-sm">
            Failed
          </Status>
        </ItemContent>
      </Item>
      <Item size="sm">
        <ItemContent>
          <ItemTitle lines={2}>Fix flaky e2e in session list</ItemTitle>
          <Status status="pending" className="text-muted-foreground text-sm">
            Waiting
          </Status>
        </ItemContent>
      </Item>
      <Item size="sm">
        <ItemContent>
          <ItemTitle lines={2}>Draft release notes for 0.3</ItemTitle>
          <Status status="success" className="text-muted-foreground text-sm">
            Done
          </Status>
        </ItemContent>
      </Item>
    </ItemGroup>
  )
}
