# Tab Bar

The phone’s bottom tab bar: three to five destinations, each an icon over a short label.

Import from `@prismshadow/penguin-kit`: `TabBar`, `TabBarItem`.

## Props

- **TabBarItem** `isActive?: boolean`

## Usage

```tsx
import { TabBar, TabBarItem } from "@prismshadow/penguin-kit"
import { BotIcon, MessageSquareIcon } from "lucide-react"
```

```tsx
<TabBar aria-label="App" className="md:hidden">
  <TabBarItem render={<a href="/sessions" />} isActive>
    <MessageSquareIcon />
    <span>Sessions</span>
  </TabBarItem>
  <TabBarItem render={<a href="/agents" />}>
    <BotIcon />
    <span>Agents</span>
  </TabBarItem>
</TabBar>
```

## Composition

```text
TabBar
└── TabBarItem
    ├── icon
    ├── label (span)
    └── Badge
```
