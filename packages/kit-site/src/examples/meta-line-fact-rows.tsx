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
