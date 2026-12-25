# Chat Header

The bar above a conversation: its title on one side, its actions on the other.

Import from `@prismshadow/penguin-kit`: `ChatHeader`, `ChatHeaderContent`, `ChatHeaderTitle`, `ChatHeaderDescription`, `ChatHeaderFind`, `ChatHeaderStats`, `ChatHeaderActions`.

## Props

- **ChatHeaderStats** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `icon?`, `label: string`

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
├── ChatHeaderFind
└── ChatHeaderActions
    └── ChatHeaderStats
        └── (IconText)
```

## A whole example

```tsx
import { ClockIcon, DatabaseIcon } from "lucide-react"

import {
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderStats,
  ChatHeaderTitle,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  IconText,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

const facts = [
  { term: "Tokens", value: "19.9k" },
  { term: "Time taken", value: "1m 12s" },
]

export function ChatHeaderStatsDemo() {
  return (
    <div className="w-full max-w-xl">
      <ChatHeader>
        <ChatHeaderContent>
          <ChatHeaderTitle>Fix flaky e2e in session list</ChatHeaderTitle>
        </ChatHeaderContent>
        <ChatHeaderActions>
          <Popover>
            <PopoverTrigger render={<ChatHeaderStats label="Session details" />}>
              <IconText icon={<DatabaseIcon />} label="Tokens">
                19.9k
              </IconText>
              <IconText icon={<ClockIcon />} label="Time taken">
                1m 12s
              </IconText>
            </PopoverTrigger>
            <PopoverContent align="end">
              <DescriptionList size="sm">
                {facts.map((fact) => (
                  <DescriptionListItem key={fact.term}>
                    <DescriptionListTerm>{fact.term}</DescriptionListTerm>
                    <DescriptionListDetails>{fact.value}</DescriptionListDetails>
                  </DescriptionListItem>
                ))}
              </DescriptionList>
            </PopoverContent>
          </Popover>
        </ChatHeaderActions>
      </ChatHeader>
    </div>
  )
}
```
