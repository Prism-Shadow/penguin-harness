# Keep Room

Shows a value in the room of its widest version, so nothing beside it moves.

Import from `@prismshadow/penguin-kit`: `KeepRoom`.

## Props

- **KeepRoom** `room`

## Usage

```tsx
import { KeepRoom } from "@prismshadow/penguin-kit"
```

```tsx
<KeepRoom room={["Back up all", "Back up 2 parts"]}>Back up all</KeepRoom>
```

The room is as wide as the widest entry of `room` and as tall as the tallest. Place the value in it with `className`, such as `justify-items-center` in a button or `justify-items-end` for a number at a row’s end.

## A whole example

```tsx
import { useState } from "react"
import { Button, Checkbox, KeepRoom, Label } from "@prismshadow/penguin-kit"

const parts = ["Projects", "Plugins", "Chats"]
const words = (count: number) => (count === parts.length ? "Back up all" : `Back up ${count} parts`)

export default function KeepRoomDemo() {
  const [chosen, setChosen] = useState(parts)
  return (
    <div className="flex flex-wrap items-center gap-4">
      {parts.map((part) => (
        <Label key={part}>
          <Checkbox
            checked={chosen.includes(part)}
            onCheckedChange={(on) => setChosen(parts.filter((p) => (p === part ? on : chosen.includes(p))))}
          />
          {part}
        </Label>
      ))}
      <Button size="sm" disabled={chosen.length === 0}>
        <KeepRoom room={[words(parts.length), words(2)]} className="justify-items-center">
          {words(chosen.length)}
        </KeepRoom>
      </Button>
    </div>
  )
}
```
