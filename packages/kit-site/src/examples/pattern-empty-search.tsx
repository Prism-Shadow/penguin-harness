"use client"

import * as React from "react"
import { SearchXIcon } from "lucide-react"

import { Button, Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle, SearchInput } from "@prismshadow/penguin-kit"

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
    <div className="flex w-full max-w-sm flex-col rounded-xl border">
      <div className="border-b p-2">
        <SearchInput value={query} onValueChange={setQuery} placeholder="Search sessions…" aria-label="Search sessions" />
      </div>
      {shown.length ? (
        <ul className="text-sm">
          {shown.map((s) => (
            <li key={s} className="border-b px-3 py-2 last:border-b-0">
              {s}
            </li>
          ))}
        </ul>
      ) : (
        <Empty className="p-6">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchXIcon />
            </EmptyMedia>
            <EmptyTitle>{`No sessions match “${query.trim()}”`}</EmptyTitle>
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
