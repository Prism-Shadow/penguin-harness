# Find Bar

Find text on a page, with a match counter and previous and next.

Import from `@prismshadow/penguin-kit`: `FindBar`, `FindBarInput`, `FindBarControls`, `FindBarCount`, `FindBarPrevious`, `FindBarNext`, `FindBarMatchCase`, `FindBarClose`, `useFind`.

## Props

- **FindBar** `size?: "default" | "sm"`, `query: string`, `onQueryChange?: (query: string) => void`, `index: number`, `count: number`, `searching?: boolean`, `onNext?: () => void`, `onPrevious?: () => void`, `onClose?: () => void`, `matchCase?: boolean`, `onMatchCaseChange?: (matchCase: boolean) => void`, `finalFocus?: RefObject<HTMLElement | null>`
- **FindBarControls** `align?: "block-end" | "block-start" | "inline-end" | "inline-start"`
- **FindBarPrevious** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`
- **FindBarNext** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`
- **FindBarMatchCase** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`
- **FindBarClose** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`

## Usage

```tsx
import { FindBar, FindBarControls, FindBarInput, useFind } from "@prismshadow/penguin-kit"
```

```tsx fragment
const content = React.useRef<HTMLDivElement>(null)
const find = useFind(content)

<FindBar {...find}>
  <FindBarInput />
  <FindBarControls />
</FindBar>
<div ref={content}>…</div>
```

## Composition

```text
FindBar
├── FindBarInput
└── FindBarControls
    ├── FindBarCount
    ├── FindBarMatchCase
    ├── FindBarPrevious
    ├── FindBarNext
    └── FindBarClose
```

Match case shows when the bar has `onMatchCaseChange`, and close when it has `onClose`.

## A whole example

```tsx
import * as React from "react"
import { FindBar, FindBarControls, FindBarInput, Markdown, useFind } from "@prismshadow/penguin-kit"

const handbook = `## Approvals

Every tool call that changes something waits for an approval: running a command, writing a file, deploying. Reading files does not ask.

## Policies

A policy decides which tool calls ask. The project policy lives in the project config; a session can tighten it but never loosen it.

- **allow**: the tool runs without asking.
- **ask**: the tool waits for an approval.
- **deny**: the tool never runs.

## Budgets

A budget stops a session when its spend reaches the limit. An approval never raises a budget.`

export function FindBarDemo() {
  const content = React.useRef<HTMLDivElement>(null)
  const find = useFind(content)
  const { onQueryChange } = find
  React.useEffect(() => onQueryChange("Budget"), [onQueryChange])

  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <FindBar {...find} aria-label="Find in the log">
        <FindBarInput />
        <FindBarControls />
      </FindBar>
      <div
        ref={content}
        tabIndex={0}
        role="region"
        aria-label="Log"
        className="h-72 overflow-y-auto rounded-xl border p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Markdown size="sm">{handbook}</Markdown>
      </div>
    </div>
  )
}
```
