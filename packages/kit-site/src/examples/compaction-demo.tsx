"use client"

import {
  Compaction,
  CompactionContent,
  CompactionGroup,
  CompactionItem,
  CompactionTrigger,
} from "@prismshadow/penguin-kit"

export function CompactionDemo() {
  return (
    <Compaction before={182_400} after={23_900} defaultOpen className="w-full max-w-sm">
      <CompactionTrigger />
      <CompactionContent>
        <CompactionGroup kind="pinned">
          <CompactionItem value={1_200}>
            <code className="font-mono">AGENTS.md</code>
          </CompactionItem>
          <CompactionItem value={2_800}>
            <code className="font-mono">src/auth/session.ts</code>
          </CompactionItem>
        </CompactionGroup>
        <CompactionGroup kind="summarized">
          <CompactionItem value={61_000}>The first 40 turns</CompactionItem>
        </CompactionGroup>
        <CompactionGroup kind="dropped">
          <CompactionItem value={96_000}>
            <code className="font-mono">npm test</code> output, 3 runs
          </CompactionItem>
          <CompactionItem value={18_000}>
            <code className="font-mono">pnpm-lock.yaml</code>
          </CompactionItem>
        </CompactionGroup>
      </CompactionContent>
    </Compaction>
  )
}
