"use client"

import { Item, ItemContent, ItemGroup, ItemSeparator, ItemTitle, Status } from "@prismshadow/penguin-kit"

/** Color only on the icon, where a run needs the person: each state keeps its shape, and the word stays muted. */
export function DesignColorNeutral() {
  return (
    <ItemGroup className="w-full max-w-sm rounded-xl border">
      <Item size="sm">
        <ItemContent>
          <ItemTitle>Bump Base UI to 1.6</ItemTitle>
          <Status status="error" className="text-muted-foreground text-sm">
            Failed · yesterday 18:40
          </Status>
        </ItemContent>
      </Item>
      <ItemSeparator />
      <Item size="sm">
        <ItemContent>
          <ItemTitle>Fix flaky e2e in session list</ItemTitle>
          <Status status="pending" className="text-muted-foreground text-sm">
            Waiting for approval · 8 min
          </Status>
        </ItemContent>
      </Item>
      <ItemSeparator />
      <Item size="sm">
        <ItemContent>
          <ItemTitle>Draft release notes for 0.3</ItemTitle>
          <Status status="success" className="text-muted-foreground text-sm">
            Done · 10:16
          </Status>
        </ItemContent>
      </Item>
    </ItemGroup>
  )
}
