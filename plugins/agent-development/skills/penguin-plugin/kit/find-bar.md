# Find Bar

Find text on a page, with a match counter and previous and next.

Import from `@prismshadow/penguin-kit`: `paintFind`, `FindBar`, `FindBarInput`, `FindBarControls`, `FindBarCount`, `FindBarPrevious`, `FindBarNext`, `FindBarMatchCase`, `FindBarClose`, `FindBarRow`, `FindBarAction`, `FindBarExtra`, `useFind`.

## Props

- **FindBar** `variant?: "default" | "plain"`, `size?: "default" | "lg" | "sm"`, `touch?: boolean`, `query: string`, `onQueryChange?: (query: string) => void`, `index: number`, `count: number`, `searching?: boolean`, `onNext?: () => void`, `onPrevious?: () => void`, `onClose?: () => void`, `matchCase?: boolean`, `onMatchCaseChange?: (matchCase: boolean) => void`, `finalFocus?: RefObject<HTMLElement | null>`
- **FindBarControls** `align?: "block-end" | "block-start" | "inline-end" | "inline-start"`
- **FindBarPrevious** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`
- **FindBarNext** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`
- **FindBarMatchCase** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`, `active?: boolean`, `fit?: "menu" | "row"`
- **FindBarClose** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`
- **FindBarAction** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`, `active?: boolean`, `fit?: "menu" | "row"`
- **FindBarExtra** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `icon`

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
import { FindBar, FindBarControls, FindBarInput, Markdown, ScrollArea, useFind } from "@prismshadow/penguin-kit"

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
    <>
      <FindBar {...find} aria-label="Find in the log">
        <FindBarInput />
        <FindBarControls />
      </FindBar>
      <ScrollArea aria-label="Log" role="region" className="min-h-0 flex-1">
        <div ref={content} className="p-4">
          <Markdown size="sm">{handbook}</Markdown>
        </div>
      </ScrollArea>
    </>
  )
}
```
