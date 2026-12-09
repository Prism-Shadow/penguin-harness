"use client"

import * as React from "react"
import { XIcon } from "lucide-react"

import { Badge, Button, SearchInput } from "@prismshadow/penguin-kit"

const sessions = [
  { name: "Refactor auth middleware", status: "Waiting" },
  { name: "Fix the auth token refresh", status: "Running" },
  { name: "Upgrade Base UI", status: "Waiting" },
  { name: "Write release notes", status: "Completed" },
]

function Highlight({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-warning/25 text-foreground rounded-[3px]">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  )
}

export function PatternSearchFilter() {
  const [query, setQuery] = React.useState("auth")
  const [status, setStatus] = React.useState<string | null>("Waiting")
  const shown = sessions.filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase()) && (!status || s.status === status))
  return (
    <div className="flex w-full max-w-sm flex-col rounded-xl border text-sm">
      <div className="flex flex-col gap-2 border-b p-2.5">
        <SearchInput value={query} onValueChange={setQuery} placeholder="Search sessions…" aria-label="Search sessions" />
        <div className="flex flex-wrap items-center gap-1.5">
          {status ? (
            <Badge variant="secondary" className="gap-1 pr-0.5">
              Status: {status}
              <Button variant="ghost" size="icon-xs" className="size-4 rounded-full" aria-label={`Remove the filter Status: ${status}`} onClick={() => setStatus(null)}>
                <XIcon />
              </Button>
            </Badge>
          ) : (
            <Button size="xs" variant="outline" onClick={() => setStatus("Waiting")}>
              Status: Waiting
            </Button>
          )}
          {query || status ? (
            <Button size="xs" variant="ghost" onClick={() => (setQuery(""), setStatus(null))}>
              Clear all
            </Button>
          ) : null}
        </div>
        <span role="status" className="text-muted-foreground text-xs">
          {`${shown.length} of ${sessions.length} sessions`}
        </span>
      </div>
      <ul>
        {shown.map((s) => (
          <li key={s.name} className="flex justify-between gap-3 border-b px-3 py-2 last:border-b-0">
            <span className="min-w-0 truncate">
              <Highlight text={s.name} query={query.trim()} />
            </span>
            <span className="text-muted-foreground">{s.status}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
