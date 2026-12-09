import * as React from "react"
import { DownloadIcon, RotateCwIcon, SearchIcon } from "lucide-react"

import {
  Badge,
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Progress,
  Separator,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ToggleGroup,
  ToggleGroupItem,
} from "@prismshadow/penguin-kit"

export const meta = {
  description: {
    en: "A status page: where the subject stands with its actions held top right, then the tab's sub-pages as one switch with that page's own controls.",
    zh: "状态页：顶部是当前状态与版本，操作固定在右上；下面是分页切换和当前子页自己的控件。",
  },
  category: "dashboard",
  height: 680,
  replaces: "PenguinHarness StatusStrip and SubPageBar",
} as const

const subPages = ["Clients", "Logs", "Routes"] as const

const clients = [
  { name: "MacBook Pro", kind: "Desktop app", address: "127.0.0.1", since: "09:12", state: "Connected" },
  { name: "build-box-02", kind: "CLI", address: "10.0.4.18", since: "08:47", state: "Connected" },
  { name: "iPhone", kind: "Web, Safari", address: "192.168.1.23", since: "Yesterday", state: "Idle" },
  { name: "gpu-runner", kind: "CLI", address: "10.0.4.31", since: "2 days ago", state: "Offline" },
]

export default function StatusPage() {
  const [page, setPage] = React.useState<(typeof subPages)[number]>("Clients")
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-xl font-semibold">Local server</h1>
        <p className="text-muted-foreground text-sm">Serves the app, the CLI and paired devices on port 7400.</p>
      </header>

      {/* Status strip: the status on the leading end, the actions held to the top of the other. */}
      <section aria-label="Status" className="flex flex-wrap items-start justify-between gap-4 rounded-xl border p-4">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1.5">
              <span className="bg-success size-1.5 rounded-full" aria-hidden />
              Running
            </Badge>
            <span className="text-sm">
              Version <span className="font-mono">0.2.19</span>
            </span>
          </div>
          <div className="flex w-72 max-w-full flex-col gap-1.5">
            <p className="text-muted-foreground text-sm">Downloading 0.2.20 — 64%</p>
            <Progress value={64} aria-label="Update download" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm">
            <RotateCwIcon />
            Restart
          </Button>
          <Button size="sm" disabled>
            Install update
          </Button>
        </div>
      </section>

      <Separator />

      {/* Sub-page bar: the switch, then the current sub-page's own controls. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-full sm:w-72">
        <ToggleGroup
          variant="outline"
          value={[page]}
          onValueChange={(v) => v[0] && setPage(v[0] as (typeof subPages)[number])}
          aria-label="Server pages"
          className="grid w-full grid-cols-3"
        >
          {subPages.map((p) => (
            <ToggleGroupItem key={p} value={p}>
              {p}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          <InputGroup className="w-full sm:w-56">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder={`Search ${page.toLowerCase()}`} aria-label={`Search ${page.toLowerCase()}`} />
          </InputGroup>
          <Button variant="outline">
            <DownloadIcon />
            Export
          </Button>
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Client</TableHead>
            <TableHead>Kind</TableHead>
            <TableHead>Address</TableHead>
            <TableHead>Since</TableHead>
            <TableHead className="text-right">State</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {clients.map((c) => (
            <TableRow key={c.name}>
              <TableCell className="font-medium">{c.name}</TableCell>
              <TableCell>{c.kind}</TableCell>
              <TableCell className="font-mono">{c.address}</TableCell>
              <TableCell>{c.since}</TableCell>
              <TableCell className="text-right">
                <Badge variant={c.state === "Connected" ? "secondary" : "outline"}>{c.state}</Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </main>
  )
}
