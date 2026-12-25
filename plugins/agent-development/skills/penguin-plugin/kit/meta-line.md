# Meta Line

Short facts on one line, such as a version, a status and a count.

Import from `@prismshadow/penguin-kit`: `MetaLine`, `MetaLineItem`.

## Usage

```tsx
import { MetaLine, MetaLineItem } from "@prismshadow/penguin-kit"
```

```tsx
<MetaLine>
  <MetaLineItem>v2.4.1</MetaLineItem>
  <MetaLineItem>Installed</MetaLineItem>
  <MetaLineItem>Used by 3 agents</MetaLineItem>
</MetaLine>
```

## Composition

```text
MetaLine
└── MetaLineItem
```

Leave out an item when its fact is missing; separators appear only between items.

## A whole example

```tsx
import { BoxIcon, PlugIcon, TerminalIcon } from "lucide-react"

import {
  Badge,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
} from "@prismshadow/penguin-kit"

const parts = [
  { icon: <PlugIcon />, name: "github", facts: ["MCP", "stdio", "npx @modelcontextprotocol/server-github"] },
  { icon: <TerminalIcon />, name: "run-tests", facts: ["Skill", "v1.2.0"] },
  { icon: <BoxIcon />, name: "postgres", facts: ["MCP", "http", "postgres://db.internal:5432/app"] },
]

export function MetaLineFactRows() {
  return (
    <ItemGroup className="w-full max-w-md">
      {parts.map((part) => (
        <Item key={part.name} size="xs">
          <ItemMedia variant="icon" className="text-muted-foreground">
            {part.icon}
          </ItemMedia>
          <ItemContent className="flex-row items-center gap-2">
            <ItemTitle className="shrink-0 font-mono text-xs">{part.name}</ItemTitle>
            <MetaLine>
              {part.facts.map((fact) => (
                <MetaLineItem key={fact}>{fact}</MetaLineItem>
              ))}
            </MetaLine>
          </ItemContent>
          {part.name === "postgres" ? <Badge variant="secondary">Off</Badge> : null}
        </Item>
      ))}
    </ItemGroup>
  )
}
```
