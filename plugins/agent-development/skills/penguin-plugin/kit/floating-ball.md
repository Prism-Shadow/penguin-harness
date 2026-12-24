# Floating Ball

A round button over the page that users drag to either side or tuck into the edge.

Import from `@prismshadow/penguin-kit`: `FloatingBall`, `FloatingBallTrigger`.

## Props

- **FloatingBall** `value?: FloatingBallValue`, `defaultValue?: FloatingBallValue`, `onValueChange?: (value: FloatingBallValue) => void`, `tuckable?: boolean`, `hideBelow?: number`, `showLabel?: string`

## Usage

```tsx
import { FloatingBall, FloatingBallTrigger } from "@prismshadow/penguin-kit"
import { SparklesIcon } from "lucide-react"
```

```tsx
<div className="relative h-svh">
  <FloatingBall>
    <FloatingBallTrigger aria-label="Ask the agent">
      <SparklesIcon />
    </FloatingBallTrigger>
  </FloatingBall>
</div>
```

## Composition

```text
FloatingBall
└── FloatingBallTrigger
```

## A whole example

```tsx
import { SparklesIcon } from "lucide-react"

import { FloatingBall, FloatingBallTrigger } from "@prismshadow/penguin-kit"

export default function FloatingBallDemo() {
  return (
    <div className="bg-background relative h-96 w-full max-w-2xl overflow-hidden rounded-xl border">
      <div className="text-muted-foreground p-4 text-sm">
        Drag it to a side and it stays there.
      </div>
      <FloatingBall>
        <FloatingBallTrigger aria-label="Ask the agent">
          <SparklesIcon />
        </FloatingBallTrigger>
      </FloatingBall>
    </div>
  )
}
```
