# Button Group

Related buttons joined into one control, such as a split button.

Import from `@prismshadow/penguin-kit`: `ButtonGroup`, `ButtonGroupSeparator`, `ButtonGroupText`, `buttonGroupVariants`.

## Props

- **ButtonGroup** `orientation?: "horizontal" | "vertical"`
- **ButtonGroupSeparator** `orientation?: "horizontal" | "vertical"`

## Usage

```tsx
import {
  ButtonGroup,
  ButtonGroupSeparator,
  ButtonGroupText,
  Button,
  Input,
} from "@prismshadow/penguin-kit"
```

```tsx
<ButtonGroup>
  <Button>Button 1</Button>
  <Button>Button 2</Button>
</ButtonGroup>
```

## Composition

Use the following composition to build a `ButtonGroup`:

```text
ButtonGroup
├── Button or Input
├── ButtonGroupSeparator
└── ButtonGroupText
```

## A whole example

```tsx
import { SearchIcon } from "lucide-react"

import { Button, ButtonGroup, Input } from "@prismshadow/penguin-kit"

export default function ButtonGroupInput() {
  return (
    <ButtonGroup>
      <Input placeholder="Search chats…" />
      <Button variant="outline" aria-label="Search">
        <SearchIcon />
      </Button>
    </ButtonGroup>
  )
}
```
