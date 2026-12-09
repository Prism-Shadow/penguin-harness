"use client"

import { Compaction, CompactionTrigger } from "@prismshadow/penguin-kit"

export function CompactionStates() {
  return (
    <div className="flex flex-col gap-3">
      <Compaction status="running" before={182_400}>
        <CompactionTrigger />
      </Compaction>
      <Compaction before={182_400} after={23_900}>
        <CompactionTrigger />
      </Compaction>
      <Compaction status="error" before={182_400}>
        <CompactionTrigger />
      </Compaction>
    </div>
  )
}
