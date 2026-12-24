"use client"

import * as React from "react"
import { SearchXIcon } from "lucide-react"

import {
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Item,
  ItemGroup,
  ItemTitle,
  SearchInput,
} from "@prismshadow/penguin-kit"

const sessions = [
  "Fix flaky e2e in session list",
  "Migrate settings forms to Field",
  "Draft release notes for 0.3",
  "Bump Base UI to 1.6",
]

export function PatternEmptySearch() {
  const [query, setQuery] = React.useState("deploy")
  const shown = sessions.filter((s) => s.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <div className="flex w-full max-w-sm flex-col gap-2">
      <SearchInput value={query} onValueChange={setQuery} placeholder="Search chats…" aria-label="Search chats" />
      {shown.length ? (
        <ItemGroup className="gap-0">
          {shown.map((s) => (
            <Item key={s} size="sm">
              <ItemTitle>{s}</ItemTitle>
            </Item>
          ))}
        </ItemGroup>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchXIcon />
            </EmptyMedia>
            <EmptyTitle>{`No chats match “${query.trim()}”`}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>
              Clear search
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </div>
  )
}
