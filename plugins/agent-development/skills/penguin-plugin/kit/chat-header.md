# Chat Header

The bar above a conversation: its title on one side, its actions on the other.

Import from `@prismshadow/penguin-kit`: `ChatHeader`, `ChatHeaderContent`, `ChatHeaderTitle`, `ChatHeaderDescription`, `ChatHeaderActions`.

## Usage

```tsx
import {
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderDescription,
  ChatHeaderTitle,
  Button,
} from "@prismshadow/penguin-kit"
import { EllipsisIcon } from "lucide-react"
```

```tsx
<ChatHeader>
  <ChatHeaderContent>
    <ChatHeaderTitle>Fix flaky e2e in session list</ChatHeaderTitle>
    <ChatHeaderDescription>Claude Sonnet 5.5</ChatHeaderDescription>
  </ChatHeaderContent>
  <ChatHeaderActions>
    <Button variant="ghost" size="icon-sm" aria-label="More">
      <EllipsisIcon />
    </Button>
  </ChatHeaderActions>
</ChatHeader>
```

## Composition

```text
ChatHeader
├── (Button, Avatar)
├── ChatHeaderContent
│   ├── ChatHeaderTitle
│   └── ChatHeaderDescription
└── ChatHeaderActions
```
