# Trace

The building block for reasoning, tool calls, sources and more.

Import from `@prismshadow/penguin-kit`: `Trace`, `TraceLine`, `TraceIcon`, `TraceTitle`, `TraceTarget`, `TraceMeta`, `TraceDescription`, `TraceCollapsible`, `TraceCollapsibleTrigger`, `TraceCollapsibleContent`, `TraceHeadRowContext`, `useTraceStickyHead`, `metaWraps`.

## Props

- **TraceLine** `status?: "error" | "pending" | "running"`
- **TraceIcon** `kind?: 1 | 2 | 3 | 4 | 5 | 6 | 7`
- **TraceTarget** `code?: boolean`, `position?: "end" | "middle"`
- **TraceCollapsible** `disabled?: boolean`, `onOpenChange?: (open: boolean) => void`, `defaultOpen?: boolean`, `variant?: "default" | "group"`, `sticky?: boolean`, `open?: `
- **TraceCollapsibleTrigger** `matched?: boolean`
- **TraceCollapsibleContent** `hiddenUntilFound?: boolean`, `keepMounted?: boolean`

## Usage

Use a `TraceLine` for a single step:

```tsx
import {
  Trace,
  TraceIcon,
  TraceLine,
  TraceTitle,
  Dialog,
  DialogContent,
  DialogTrigger,
} from "@prismshadow/penguin-kit"
```

```tsx
<Trace>
  <TraceLine>
    <TraceIcon>
      <SearchIcon />
    </TraceIcon>
    <TraceTitle>Searched for minimumReleaseAge</TraceTitle>
  </TraceLine>
</Trace>
```

Wrap the line in a `TraceCollapsible` to show more detail when it expands:

```tsx
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<Trace>
  <TraceCollapsible>
    <TraceCollapsibleTrigger>
      <TraceLine>
        <TraceIcon>
          <TerminalIcon />
        </TraceIcon>
        <TraceTitle>Ran node --version</TraceTitle>
      </TraceLine>
    </TraceCollapsibleTrigger>
    <TraceCollapsibleContent>v24.18.0</TraceCollapsibleContent>
  </TraceCollapsible>
</Trace>
```

## Composition

Use the following composition to build a trace line:

```text
Trace
└── TraceLine
    ├── TraceIcon
    ├── TraceTitle
    ├── TraceTarget
    ├── TraceMeta
    └── TraceIcon
```

With a collapsible line:

```text
Trace
└── TraceCollapsible
    ├── TraceCollapsibleTrigger
    │   └── TraceLine
    └── TraceCollapsibleContent
```

`TraceLine` is always the line. To make a line do something, wrap it in that thing’s trigger.

## A whole example

```tsx
import { GitBranchIcon } from "lucide-react"

import {
  Trace,
  TraceIcon,
  TraceLine,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

export function TraceStatic() {
  return (
    <Trace className="max-w-sm">
      <TraceLine>
        <TraceIcon>
          <GitBranchIcon />
        </TraceIcon>
        <TraceTitle>Created branch</TraceTitle>
        <TraceTarget code>fix/session-list</TraceTarget>
      </TraceLine>
    </Trace>
  )
}
```
