# Input Group

Icons, text and buttons inside an input’s border.

Import from `@prismshadow/penguin-kit`: `InputGroup`, `InputGroupAddon`, `InputGroupButton`, `InputGroupText`, `InputGroupInput`, `InputGroupTextarea`, `inputGroupAddonVariants`, `inputGroupButtonVariants`.

## Props

- **InputGroup** `size?: "default" | "lg" | "sm"`, `variant?: "default" | "plain"`, `touch?: boolean`
- **InputGroupAddon** `align?: "block-end" | "block-start" | "inline-end" | "inline-start"`
- **InputGroupButton** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `focusableWhenDisabled?: boolean`, `unchanged?: boolean`, `size?: "icon-sm" | "icon-xs" | "sm" | "xs"`, `type?: "button" | "reset" | "submit"`

## Usage

```tsx
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea,
} from "@prismshadow/penguin-kit"
```

```tsx
<InputGroup>
  <InputGroupInput placeholder="Search chats…" />
  <InputGroupAddon>
    <SearchIcon />
  </InputGroupAddon>
</InputGroup>
```

## Composition

Use the following composition to build an `InputGroup`:

```text
InputGroup
├── InputGroupInput or InputGroupTextarea
├── InputGroupAddon
├── InputGroupButton
└── InputGroupText
```

## A whole example

```tsx
import { SearchIcon } from "lucide-react"

import { InputGroup, InputGroupAddon, InputGroupInput, Kbd, KbdGroup } from "@prismshadow/penguin-kit"

export function InputGroupKbd() {
  return (
    <InputGroup className="max-w-sm">
      <InputGroupInput placeholder="Search chats…" />
      <InputGroupAddon>
        <SearchIcon className="text-muted-foreground" />
      </InputGroupAddon>
      <InputGroupAddon align="inline-end">
        <KbdGroup><Kbd>⌘</Kbd><Kbd>K</Kbd></KbdGroup>
      </InputGroupAddon>
    </InputGroup>
  )
}
```
