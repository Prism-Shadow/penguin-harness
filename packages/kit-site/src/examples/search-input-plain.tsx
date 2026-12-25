"use client"

import * as React from "react"

import { SearchInput } from "@prismshadow/penguin-kit"

const pages = ["Appearance", "Models", "Plugins", "Usage"]

export default function SearchInputPlain() {
  const [query, setQuery] = React.useState("")
  const shown = pages.filter((page) => page.toLowerCase().includes(query.toLowerCase()))
  return (
    <div className="w-full max-w-xs overflow-hidden rounded-xl border bg-popover">
      <div className="border-b">
        <SearchInput variant="plain" size="lg" value={query} onValueChange={setQuery} placeholder="Search settings…" aria-label="Search settings" />
      </div>
      <ul className="p-3 text-sm">
        {shown.map((page) => (
          <li key={page} className="py-1">
            {page}
          </li>
        ))}
        {shown.length === 0 ? <li className="py-1 text-muted-foreground">No settings match.</li> : null}
      </ul>
    </div>
  )
}
