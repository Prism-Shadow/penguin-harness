"use client"

import * as React from "react"
import { FindBar, FindBarControls, FindBarInput, Item, ItemContent, ItemGroup, ItemTitle } from "@prismshadow/penguin-kit"

const sessions = [
  "Migrate the billing schema",
  "Fix flaky deploy test",
  "Write the deploy runbook",
  "Refactor session list",
  "Review deploy approvals",
]

export function FindBarCustom() {
  const [query, setQuery] = React.useState("")
  const [index, setIndex] = React.useState(0)
  const hits = query
    ? sessions.flatMap((title, i) => (title.toLowerCase().includes(query.toLowerCase()) ? [i] : []))
    : []
  const step = (delta: number) => setIndex((i) => (i + delta + hits.length) % hits.length)

  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <FindBar
        aria-label="Find in the list"
        query={query}
        onQueryChange={(next) => {
          setQuery(next)
          setIndex(0)
        }}
        index={hits.length ? index : -1}
        count={hits.length}
        onNext={() => step(1)}
        onPrevious={() => step(-1)}
      >
        <FindBarInput />
        <FindBarControls />
      </FindBar>
      <ItemGroup>
        {sessions.map((title, i) => (
          <Item key={title} size="sm" variant={hits[index] === i ? "muted" : "default"}>
            <ItemContent>
              <ItemTitle>{title}</ItemTitle>
            </ItemContent>
          </Item>
        ))}
      </ItemGroup>
    </div>
  )
}
