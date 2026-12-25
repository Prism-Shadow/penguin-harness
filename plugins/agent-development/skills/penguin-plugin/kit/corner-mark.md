# Corner Mark

A count, a dot or a small icon on the corner of an icon, an avatar or a tile.

Import from `@prismshadow/penguin-kit`: `CornerMark`, `CornerCount`, `CornerDot`, `cappedCount`.

## Props

- **CornerMark** `corner?: "bottom-end" | "bottom-start" | "top-end" | "top-start"`, `size?: "default" | "lg" | "sm"`, `on?: "box" | "row"`
- **CornerCount** `count: number`, `max?: number`, `tone?: "attention" | "neutral"`
- **CornerDot** `tone?: "attention" | "neutral"`, `on?: "icon" | "row"`

## Usage

```tsx
import { Button, CornerCount, CornerDot, CornerMark, StatusIcon } from "@prismshadow/penguin-kit"
```

Put the mark last in a `relative` box, and say the same in the box’s own name.

```tsx
<Button variant="ghost" size="icon" className="relative" aria-label="Inbox, 3 waiting">
  <InboxIcon />
  <CornerCount count={3} />
</Button>
```

## A whole example

```tsx
import { InboxIcon, MessageSquareIcon, SettingsIcon } from "lucide-react"
import { AgentAvatar, Button, CornerCount, CornerDot, CornerMark, StatusIcon } from "@prismshadow/penguin-kit"

export function CornerMarkDemo() {
  return (
    <div className="flex items-center gap-6">
      <Button variant="ghost" size="icon" className="relative" aria-label="Inbox, 3 waiting">
        <InboxIcon />
        <CornerCount count={3} />
      </Button>
      <Button variant="ghost" size="icon" className="relative" aria-label="Chats, 120 mentions">
        <MessageSquareIcon />
        <CornerCount count={120} tone="attention" />
      </Button>
      <Button variant="ghost" size="icon" className="relative" aria-label="Settings, an update is ready">
        <SettingsIcon />
        <CornerDot />
      </Button>
      <span role="img" className="relative inline-flex" aria-label="Research Agent, waiting for you">
        <AgentAvatar id="research" size={32} />
        <CornerMark corner="bottom-end" className="-end-1 -bottom-1">
          <StatusIcon status="pending" />
        </CornerMark>
      </span>
    </div>
  )
}
```
