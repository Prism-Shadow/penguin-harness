# Compaction

The line a compaction leaves in the conversation; it opens to what was kept and dropped.

Import from `@prismshadow/penguin-kit`: `Compaction`, `CompactionTrigger`, `CompactionContent`, `CompactionGroup`, `CompactionItem`, `useCompaction`.

## Props

- **Compaction** `status?: "done" | "error" | "running"`, `errorText?: string`, `before?: number`, `after?: number`, `variant?: "default" | "group"`, `sticky?: boolean`, `open?: `, `defaultOpen?: boolean`, `onOpenChange?: (open: boolean) => void`, `disabled?: boolean`
- **CompactionTrigger** `matched?: boolean`
- **CompactionContent** `hiddenUntilFound?: boolean`, `keepMounted?: boolean`
- **CompactionGroup** `kind: "dropped" | "kept" | "pinned" | "summarized"`, `title?`

## Usage

```tsx
import {
  Compaction,
  CompactionContent,
  CompactionGroup,
  CompactionItem,
  CompactionTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Compaction before={182_400} after={23_900}>
  <CompactionTrigger />
  <CompactionContent>
    <CompactionGroup kind="dropped">
      <CompactionItem value={96_000}>pnpm test output</CompactionItem>
    </CompactionGroup>
  </CompactionContent>
</Compaction>
```

## Composition

```text
Compaction
├── CompactionTrigger
└── CompactionContent
    └── CompactionGroup
        └── CompactionItem
```
