"use client"

import * as React from "react"
import {
  ArrowUpDownIcon,
  ChevronDownIcon,
  MoreHorizontalIcon,
} from "lucide-react"

import {
  Badge,
  Button,
  Checkbox,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit"

type Session = {
  id: string
  title: string
  machine: string
  status: "running" | "waiting" | "done" | "failed"
  cost: number
}

const data: Session[] = [
  { id: "ses_8f2k1", title: "Fix the flaky upload test", machine: "build-01", status: "waiting", cost: 1.42 },
  { id: "ses_3m9x7", title: "Bump the lockfile after the zod upgrade", machine: "build-02", status: "done", cost: 0.38 },
  { id: "ses_7q4n2", title: "Write release notes for 0.9", machine: "laptop", status: "running", cost: 0.91 },
  { id: "ses_1c6v8", title: "Profile the slow session list query", machine: "gpu-west", status: "failed", cost: 2.07 },
  { id: "ses_5h0p3", title: "Translate the settings page to Chinese", machine: "build-01", status: "done", cost: 0.64 },
  { id: "ses_9t2r5", title: "Triage new GitHub issues", machine: "staging", status: "running", cost: 0.12 },
  { id: "ses_4b8w6", title: "Migrate the docs site to the kit", machine: "build-02", status: "waiting", cost: 3.55 },
]

const statusLabel: Record<Session["status"], string> = {
  running: "Running",
  waiting: "Needs approval",
  done: "Done",
  failed: "Failed",
}

const hideable = [
  { id: "status", label: "Status" },
  { id: "machine", label: "Machine" },
  { id: "cost", label: "Cost" },
] as const

type HideableColumn = (typeof hideable)[number]["id"]

const PAGE_SIZE = 5

const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

export function DataTableDemo() {
  const [filter, setFilter] = React.useState("")
  const [sort, setSort] = React.useState<{ key: "title" | "cost"; desc: boolean } | null>(null)
  const [hidden, setHidden] = React.useState<Set<HideableColumn>>(new Set())
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [page, setPage] = React.useState(0)

  const filtered = React.useMemo(() => {
    const query = filter.trim().toLowerCase()
    const rows = data.filter((row) => row.title.toLowerCase().includes(query))
    if (!sort) return rows
    return [...rows].sort((a, b) => {
      const order =
        sort.key === "cost" ? a.cost - b.cost : a.title.localeCompare(b.title)
      return sort.desc ? -order : order
    })
  }, [filter, sort])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const current = Math.min(page, pageCount - 1)
  const rows = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)
  const allOnPage = rows.length > 0 && rows.every((row) => selected.has(row.id))
  const someOnPage = rows.some((row) => selected.has(row.id))
  const show = (column: HideableColumn) => !hidden.has(column)
  const columnCount = 3 + hideable.filter((column) => show(column.id)).length

  function toggleSort(key: "title" | "cost") {
    setSort((value) =>
      value?.key === key ? { key, desc: !value.desc } : { key, desc: false }
    )
  }

  function toggleRow(id: string, checked: boolean) {
    setSelected((value) => {
      const next = new Set(value)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  return (
    <div className="w-full">
      <div className="flex items-center gap-2 py-4">
        <Input
          placeholder="Filter sessions…"
          aria-label="Filter sessions"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value)
            setPage(0)
          }}
          className="max-w-sm"
        />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" className="ml-auto" />}>
            Columns <ChevronDownIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuGroup>
              {hideable.map((column) => (
                <DropdownMenuCheckboxItem
                  key={column.id}
                  checked={show(column.id)}
                  onCheckedChange={(checked) =>
                    setHidden((value) => {
                      const next = new Set(value)
                      if (checked) next.delete(column.id)
                      else next.add(column.id)
                      return next
                    })
                  }
                >
                  {column.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="overflow-hidden rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Select all on this page"
                  checked={allOnPage}
                  indeterminate={someOnPage && !allOnPage}
                  onCheckedChange={(checked) =>
                    rows.forEach((row) => toggleRow(row.id, checked))
                  }
                />
              </TableHead>
              {show("status") && <TableHead>Status</TableHead>}
              <TableHead>
                <Button variant="ghost" size="sm" className="-ml-2.5" onClick={() => toggleSort("title")}>
                  Session <ArrowUpDownIcon />
                </Button>
              </TableHead>
              {show("machine") && <TableHead>Machine</TableHead>}
              {show("cost") && (
                <TableHead className="text-right">
                  <Button variant="ghost" size="sm" className="-mr-2.5" onClick={() => toggleSort("cost")}>
                    Cost <ArrowUpDownIcon />
                  </Button>
                </TableHead>
              )}
              <TableHead className="w-10">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length ? (
              rows.map((row) => (
                <TableRow key={row.id} data-state={selected.has(row.id) ? "selected" : undefined}>
                  <TableCell>
                    <Checkbox
                      aria-label={`Select ${row.title}`}
                      checked={selected.has(row.id)}
                      onCheckedChange={(checked) => toggleRow(row.id, checked)}
                    />
                  </TableCell>
                  {show("status") && (
                    <TableCell>
                      <Badge variant={row.status === "failed" ? "destructive" : row.status === "waiting" ? "default" : "outline"}>
                        {statusLabel[row.status]}
                      </Badge>
                    </TableCell>
                  )}
                  <TableCell className="max-w-64 truncate" title={row.title}>
                    {row.title}
                  </TableCell>
                  {show("machine") && <TableCell className="font-mono text-xs">{row.machine}</TableCell>}
                  {show("cost") && (
                    <TableCell className="text-right font-medium tabular-nums">
                      {currency.format(row.cost)}
                    </TableCell>
                  )}
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={<Button variant="ghost" size="icon-xs" aria-label={`Actions for ${row.title}`} />}
                      >
                        <MoreHorizontalIcon />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>Actions</DropdownMenuLabel>
                          <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(row.id)}>
                            Copy session ID
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          <DropdownMenuItem>Open transcript</DropdownMenuItem>
                          <DropdownMenuItem>View machine</DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columnCount} className="h-24 text-center">
                  No sessions match.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 py-4">
        <div className="flex-1 text-sm text-muted-foreground">
          {filtered.filter((row) => selected.has(row.id)).length} of {filtered.length} sessions selected.
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setPage(current - 1)} disabled={current === 0}>
            Previous
          </Button>
          <Button variant="outline" size="sm" onClick={() => setPage(current + 1)} disabled={current >= pageCount - 1}>
            Next
          </Button>
        </div>
      </div>
    </div>
  )
}
