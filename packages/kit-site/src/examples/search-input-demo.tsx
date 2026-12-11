"use client"

import * as React from "react"

import { SearchInput } from "@prismshadow/penguin-kit"

import { models, sessions as data } from "../blocks/demo-data"

const sessions = [
  { title: "Migrate settings forms to Field", model: models[data.migrate.model].short },
  { title: "Fix flaky e2e in session list", model: models[data.fixFlaky.model].short },
  { title: "Bump Base UI to 1.6", model: models[data.bumpBaseUi.model].short },
  { title: "Draft release notes for 0.3", model: models[data.releaseNotes.model].short },
]

export default function SearchInputDemo() {
  const [query, setQuery] = React.useState("")
  const shown = sessions.filter((s) => s.title.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="flex w-full max-w-xs flex-col gap-3">
      <SearchInput value={query} onValueChange={setQuery} placeholder="Search sessions…" aria-label="Search sessions" />
      <ul className="text-sm">
        {shown.map((s) => (
          <li key={s.title} className="flex items-baseline justify-between gap-3 py-1">
            <span className="truncate">{s.title}</span>
            <span className="text-muted-foreground shrink-0 text-xs">{s.model}</span>
          </li>
        ))}
        {shown.length === 0 ? <li className="text-muted-foreground py-1">No sessions match.</li> : null}
      </ul>
    </div>
  )
}
