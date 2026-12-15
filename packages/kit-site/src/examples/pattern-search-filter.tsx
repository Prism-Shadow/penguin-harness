"use client"

import * as React from "react"
import { XIcon } from "lucide-react"

import { Badge, Button, SearchInput } from "@prismshadow/penguin-kit"

// demo-data's sessions, newest first: "flaky" matches two titles, both in penguin-harness on this machine.
const sessions = [
  { title: "Fix the flaky upload test", project: "penguin-harness", machine: "This machine" },
  { title: "Bump Vite and fix the build", project: "penguin-harness", machine: "build-box-02" },
  { title: "Fix flaky e2e in session list", project: "penguin-harness", machine: "This machine" },
  { title: "Migrate settings forms to Field", project: "penguin-harness", machine: "build-box-02" },
  { title: "Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18", project: "penguin-harness", machine: "This machine" },
  { title: "Draft release notes for 0.3", project: "docs", machine: "This machine" },
  { title: "Release checklist for 0.3", project: "penguin-harness", machine: "This machine" },
  { title: "Audit theme-pack importer", project: "theme-pack", machine: "This machine" },
  { title: "Draft the blog post on prompt caching", project: "docs", machine: "This machine" },
  { title: "Nightly dependency audit", project: "penguin-harness", machine: "build-box-02" },
  { title: "Bump Base UI to 1.6", project: "penguin-harness", machine: "build-box-02" },
  { title: "Answer the Telegram question about proxies", project: "docs", machine: "This machine" },
  { title: "Translate the docs landing page", project: "docs", machine: "This machine" },
  { title: "Profile the trace view", project: "penguin-harness", machine: "This machine" },
  { title: "Why is the dock blank on Linux?", project: "penguin-harness", machine: "This machine" },
]

// The search the list opens with. Matching ignores case.
const initialQuery = "Flaky".toLowerCase()

/** `text` with the first match of `query` marked. */
function Highlight({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-foreground/10 text-foreground rounded-[3px] px-px font-medium">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  )
}

/** An applied filter: its name and value, and an × that removes it. */
function FilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <Badge variant="secondary" className="gap-1 pr-0.5">
      {label}
      <Button variant="ghost" size="icon-xs" className="size-4 rounded-full" aria-label={`Remove the filter ${label}`} onClick={onRemove}>
        <XIcon />
      </Button>
    </Badge>
  )
}

export function PatternSearchFilter() {
  const [query, setQuery] = React.useState(initialQuery)
  const [project, setProject] = React.useState<string | null>("penguin-harness")
  const [machine, setMachine] = React.useState<string | null>("This machine")
  const q = query.trim().toLowerCase()
  const shown = sessions.filter(
    (s) => s.title.toLowerCase().includes(q) && (!project || s.project === project) && (!machine || s.machine === machine)
  )
  const filtered = Boolean(project || machine)
  return (
    <div className="flex w-full max-w-sm flex-col rounded-xl border text-sm">
      <div className="flex flex-col gap-2 border-b p-2.5">
        <SearchInput value={query} onValueChange={setQuery} placeholder="Search chats…" aria-label="Search chats" />
        <div className="flex flex-wrap items-center gap-1.5">
          {project ? (
            <FilterChip label={`Project: ${project}`} onRemove={() => setProject(null)} />
          ) : (
            <Button size="xs" variant="outline" onClick={() => setProject("penguin-harness")}>
              Project: penguin-harness
            </Button>
          )}
          {machine ? (
            <FilterChip label={`Machine: ${machine}`} onRemove={() => setMachine(null)} />
          ) : (
            <Button size="xs" variant="outline" onClick={() => setMachine("This machine")}>
              Machine: This machine
            </Button>
          )}
        </div>
        <div className="flex min-h-6 items-center justify-between gap-2">
          <span role="status" className="text-muted-foreground text-xs">
            {q || filtered ? `${shown.length} of ${sessions.length} sessions` : ""}
          </span>
          {q || filtered ? (
            <Button size="xs" variant="ghost" onClick={() => (setQuery(""), setProject(null), setMachine(null))}>
              Clear all
            </Button>
          ) : null}
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-2 p-6 text-center">
          {filtered ? (
            <>
              <span className="font-medium">{`No chats match “${query.trim()}” with these filters`}</span>
              <Button size="sm" variant="outline" onClick={() => (setProject(null), setMachine(null))}>
                Clear filters
              </Button>
            </>
          ) : (
            <>
              <span className="font-medium">{`No chats match “${query.trim()}”`}</span>
              <Button size="sm" variant="outline" onClick={() => setQuery("")}>
                Clear search
              </Button>
            </>
          )}
        </div>
      ) : (
        <ul className="max-h-72 overflow-y-auto">
          {shown.map((s) => (
            <li key={s.title} className="flex min-h-9 items-center justify-between gap-3 border-b px-3 py-2 last:border-b-0">
              <span className="min-w-0 truncate">
                <Highlight text={s.title} query={query.trim()} />
              </span>
              <span className="text-muted-foreground shrink-0">{s.machine}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
