# Bubble

One message in a conversation, aligned to the side of who sent it.

Import from `@prismshadow/penguin-kit`: `BubbleGroup`, `Bubble`, `BubbleContent`, `BubbleReactions`, `bubbleVariants`, `bubbleReactionsVariants`.

## Props

- **Bubble** `variant?: "default" | "destructive" | "ghost" | "muted" | "outline" | "secondary" | "tinted"`, `align?: "end" | "start"`
- **BubbleReactions** `align?: "end" | "start"`, `side?: "bottom" | "top"`

## Usage

```tsx
import {
  Bubble,
  BubbleContent,
  BubbleReactions,
  Button,
} from "@prismshadow/penguin-kit"
```

```tsx
<Bubble>
  <BubbleContent>
    I checked the registry output and removed the stale route.
  </BubbleContent>
  <BubbleReactions>
    <span>👍</span>
  </BubbleReactions>
</Bubble>
```

## Composition

Use the following composition to build a bubble:

```text
Bubble
├── BubbleContent
└── BubbleReactions
```

Use `BubbleGroup` to group consecutive bubbles from the same sender:

```text
BubbleGroup
├── Bubble
│   └── BubbleContent
└── Bubble
    └── BubbleContent
```

## A whole example

```tsx
import { Bubble, BubbleContent, BubbleGroup, toast } from "@prismshadow/penguin-kit"

export function BubbleLinkButtonDemo() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-8 py-12">
      <Bubble variant="muted">
        <BubbleContent>The fix is in. What next?</BubbleContent>
      </Bubble>
      <BubbleGroup>
        <Bubble variant="tinted" align="end">
          <BubbleContent
            render={<button onClick={() => toast("Running the tests")} />}
          >
            Run the tests
          </BubbleContent>
        </Bubble>
        <Bubble variant="tinted" align="end">
          <BubbleContent
            render={<button onClick={() => toast("Showing the diff")} />}
          >
            Show the diff
          </BubbleContent>
        </Bubble>
        <Bubble variant="tinted" align="end">
          <BubbleContent
            render={<button onClick={() => toast("Opening a PR")} />}
          >
            Open a PR
          </BubbleContent>
        </Bubble>
      </BubbleGroup>
    </div>
  )
}
```
