"use client"

import {
  Compaction,
  CompactionContent,
  CompactionGroup,
  CompactionItem,
  CompactionTrigger,
} from "@prismshadow/penguin-kit"

import { sessions, testRun } from "../blocks/demo-data"

const { before, after } = sessions.migrate.compaction!

export function CompactionDemo() {
  return (
    <Compaction before={before} after={after} defaultOpen className="w-full max-w-sm">
      <CompactionTrigger />
      <CompactionContent>
        <CompactionGroup kind="pinned">
          <CompactionItem value={1_200}>
            <code className="font-mono">AGENTS.md</code>
          </CompactionItem>
          <CompactionItem value={2_800}>
            <code className="font-mono">{sessions.migrate.files?.[0].path}</code>
          </CompactionItem>
        </CompactionGroup>
        <CompactionGroup kind="summarized">
          <CompactionItem value={61_000}>The first 40 turns</CompactionItem>
        </CompactionGroup>
        <CompactionGroup kind="dropped">
          <CompactionItem value={96_000}>
            <code className="font-mono">{testRun.command}</code> output, 3 runs
          </CompactionItem>
          <CompactionItem value={18_000}>
            <code className="font-mono">pnpm-lock.yaml</code>
          </CompactionItem>
        </CompactionGroup>
      </CompactionContent>
    </Compaction>
  )
}
