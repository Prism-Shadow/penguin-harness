import { DiffStat, Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@prismshadow/penguin-kit"

import { sessionChanges, sessions } from "../blocks/demo-data"

// The changes of the waiting session, summed from its files: 3 files, +38 −13.
const changes = sessionChanges(sessions.fixFlaky)

export function DiffStatDemo() {
  return (
    <Item variant="outline" className="w-full max-w-sm">
      <ItemContent>
        <ItemTitle>Fix flaky e2e in session list</ItemTitle>
        <ItemDescription>{`${changes.files} files changed`}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <DiffStat added={changes.added} removed={changes.removed} />
      </ItemActions>
    </Item>
  )
}
