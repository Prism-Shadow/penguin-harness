# Usage Bar

One stacked bar that shows how a total splits into its parts.

Import from `@prismshadow/penguin-kit`: `UsageBar`, `UsageBarLegend`, `UsageBarTrack`, `usageBarPlaces`, `usageBarVariants`.

## Props

- **UsageBar** `size?: "default" | "sm"`, `items: readonly UsageBarItem[]`, `max?: number`, `label: string`
- **UsageBarLegend** `showEmpty?: boolean`, `columns?: boolean`

## Usage

```tsx
import { UsageBar, UsageBarLegend, UsageBarTrack } from "@prismshadow/penguin-kit"
```

```tsx
<UsageBar
  label="Storage used"
  max={64}
  items={[
    { key: "sessions", label: "Sessions", value: 18.4, display: "18.4 GB" },
    { key: "models", label: "Models", value: 9.1, display: "9.1 GB" },
  ]}
>
  <UsageBarTrack />
  <UsageBarLegend />
</UsageBar>
```

Leave out `max` and the parts fill the track. A tiny part still shows as a sliver; a part of zero is left out. Screen readers read the legend; without one, they read `label` and each part.

## Composition

```text
UsageBar
├── UsageBarTrack
└── UsageBarLegend
```

With no children, `UsageBar` renders a track alone.

## A whole example

```tsx
import { UsageBar, UsageBarLegend, UsageBarTrack } from "@prismshadow/penguin-kit"

const storage = [
  { key: "sessions", label: "Sessions", value: 18.4, display: "18.4 GB" },
  { key: "models", label: "Models", value: 9.1, display: "9.1 GB" },
  { key: "worktrees", label: "Worktrees", value: 4.7, display: "4.7 GB" },
  { key: "logs", label: "Logs", value: 1.2, display: "1.2 GB" },
  { key: "cache", label: "Cache", value: 0.08, display: "80 MB" },
]

export default function UsageBarDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">Storage</span>
        <span className="text-muted-foreground tabular-nums">33.5 GB of 64 GB</span>
      </div>
      <UsageBar items={storage} max={64} label="Storage used">
        <UsageBarTrack />
        <UsageBarLegend />
      </UsageBar>
    </div>
  )
}
```
