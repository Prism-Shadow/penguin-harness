"use client"

import * as React from "react"
import { Item, ItemContent, ItemGroup, ItemTitle, MatchText, SearchInput } from "@prismshadow/penguin-kit"

const chats = ["Fix the flaky upload test", "Bump Vite and fix the build", "Draft release notes", "Release checklist"]

export function MatchTextDemo() {
  const [query, setQuery] = React.useState("re")
  const shown = chats.filter((title) => title.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <SearchInput aria-label="Search chats" value={query} onValueChange={setQuery} />
      <ItemGroup variant="outline">
        {shown.map((title) => (
          <Item key={title} size="xs">
            <ItemContent>
              <ItemTitle>
                <MatchText match={query}>{title}</MatchText>
              </ItemTitle>
            </ItemContent>
          </Item>
        ))}
      </ItemGroup>
    </div>
  )
}
