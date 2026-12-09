"use client"

import * as React from "react"

import { SearchInput } from "@prismshadow/penguin-kit"

const sessions = ["Refactor settings forms", "Fix flaky e2e test", "Upgrade Base UI", "Write release notes"]

export default function SearchInputDemo() {
  const [query, setQuery] = React.useState("")
  const shown = sessions.filter((s) => s.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="flex w-full max-w-xs flex-col gap-3">
      <SearchInput value={query} onValueChange={setQuery} placeholder="Search sessions…" aria-label="Search sessions" />
      <ul className="text-sm">
        {shown.map((s) => (
          <li key={s} className="py-1">
            {s}
          </li>
        ))}
        {shown.length === 0 ? <li className="text-muted-foreground py-1">No sessions match.</li> : null}
      </ul>
    </div>
  )
}
