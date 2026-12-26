"use client"

import { Compaction, CompactionTrigger } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The running session's compaction, in tokens, from the shared demo data.
const { before, after } = sessions.migrate.compaction!

export function CompactionStates() {
  return (
    <div className="flex w-full max-w-md flex-col gap-3">
      <Compaction status="running" before={before}>
        <CompactionTrigger />
      </Compaction>
      <Compaction before={before} after={after}>
        <CompactionTrigger />
      </Compaction>
      <Compaction status="error" errorText="The summary model timed out" before={before}>
        <CompactionTrigger />
      </Compaction>
    </div>
  )
}
