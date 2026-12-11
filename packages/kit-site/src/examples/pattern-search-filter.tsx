"use client"

import * as React from "react"
import { XIcon } from "lucide-react"

import { Badge, Button, SearchInput, Status } from "@prismshadow/penguin-kit"

const words = { pending: "Waiting for approval", running: "Running", success: "Done" } as const
type State = keyof typeof words

// demo-data's sessions on This Mac: "flaky" matches two of them.
const sessions: { name: string; status: State }[] = [
  { name: "Fix the flaky upload test", status: "running" },
  { name: "Fix flaky e2e in session list", status: "pending" },
  { name: "Draft release notes for 0.3", status: "success" },
  { name: "Audit theme-pack importer", status: "success" },
]

function Highlight({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-foreground/10 text-foreground rounded-[3px] font-medium">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  )
}

export function PatternSearchFilter() {
  const [query, setQuery] = React.useState("flaky")
  const [status, setStatus] = React.useState<State | null>("pending")
  const shown = sessions.filter((s) => s.name.toLowerCase().includes(query.trim().toLowerCase()) && (!status || s.status === status))
  return (
    <div className="flex w-full max-w-sm flex-col rounded-xl border text-sm">
      <div className="flex flex-col gap-2 border-b p-2.5">
        <SearchInput value={query} onValueChange={setQuery} placeholder="Search sessions…" aria-label="Search sessions" />
        <div className="flex flex-wrap items-center gap-1.5">
          {status ? (
            <Badge variant="secondary" className="gap-1 pr-0.5">
              {`Status: ${words[status]}`}
              <Button variant="ghost" size="icon-xs" className="size-4 rounded-full" aria-label={`Remove the filter Status: ${words[status]}`} onClick={() => setStatus(null)}>
                <XIcon />
              </Button>
            </Badge>
          ) : (
            <Button size="xs" variant="outline" onClick={() => setStatus("pending")}>
              Status: Waiting for approval
            </Button>
          )}
          {query || status ? (
            <Button size="xs" variant="ghost" onClick={() => (setQuery(""), setStatus(null))}>
              Clear all
            </Button>
          ) : null}
        </div>
        <span role="status" className="text-muted-foreground text-xs">
          {query || status ? `${shown.length} of ${sessions.length} sessions` : ""}
        </span>
      </div>
      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-2 p-6 text-center">
          {status ? (
            <>
              <span className="font-medium">{`No sessions match “${query.trim()}” with these filters`}</span>
              <Button size="sm" variant="outline" onClick={() => setStatus(null)}>
                Clear filters
              </Button>
            </>
          ) : (
            <>
              <span className="font-medium">{`No sessions match “${query.trim()}”`}</span>
              <Button size="sm" variant="outline" onClick={() => setQuery("")}>
                Clear search
              </Button>
            </>
          )}
        </div>
      ) : null}
      <ul>
        {shown.map((s) => (
          <li key={s.name} className="flex justify-between gap-3 border-b px-3 py-2 last:border-b-0">
            <span className="min-w-0 truncate">
              <Highlight text={s.name} query={query.trim()} />
            </span>
            <Status status={s.status} className="shrink-0">
              {words[s.status]}
            </Status>
          </li>
        ))}
      </ul>
    </div>
  )
}
