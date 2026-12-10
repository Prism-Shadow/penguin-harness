"use client"

import {
  Compaction,
  CompactionContent,
  CompactionGroup,
  CompactionItem,
  CompactionTrigger,
  Context,
  ContextContent,
  ContextContentHeader,
  ContextTrigger,
  Trace,
} from "@prismshadow/penguin-kit"

// After a compaction: the line in the conversation says what was kept and what was dropped, and
// the meter beside the composer is low again. The meter turns orange from 80% on its own.
export function PatternContextCompaction() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <Trace>
        <Compaction before={190_400} after={23_900} defaultOpen>
          <CompactionTrigger />
          <CompactionContent>
            <CompactionGroup kind="pinned">
              <CompactionItem value={1_200}>
                <code className="font-mono">AGENTS.md</code>
              </CompactionItem>
            </CompactionGroup>
            <CompactionGroup kind="summarized">
              <CompactionItem value={61_000}>The first 40 turns</CompactionItem>
            </CompactionGroup>
            <CompactionGroup kind="dropped">
              <CompactionItem value={96_000}>
                <code className="font-mono">pnpm test</code> output, 3 runs
              </CompactionItem>
            </CompactionGroup>
          </CompactionContent>
        </Compaction>
      </Trace>
      <div className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm">
        <span className="text-muted-foreground min-w-0 flex-1 truncate">Claude Opus 5.5</span>
        <Context usedTokens={23_900} maxTokens={200_000}>
          <ContextTrigger />
          <ContextContent>
            <ContextContentHeader />
          </ContextContent>
        </Context>
      </div>
    </div>
  )
}
