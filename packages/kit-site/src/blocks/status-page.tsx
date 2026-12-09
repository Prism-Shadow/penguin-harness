import * as React from "react"
import { DownloadIcon, RotateCwIcon, SearchIcon } from "lucide-react"

import {
  Badge,
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Progress,
  Segmented,
  SegmentedItem,
  Separator,
  StatusDot,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { machineName, machines } from "./demo-data"

export const meta = {
  description: {
    en: "Status page with sub-pages",
    zh: "带子页面的状态页",
  },
  category: "dashboard",
  height: 680,
  replaces: "PenguinHarness StatusStrip and SubPageBar",
} as const

type SubPage = "clients" | "logs" | "routes"
type ClientState = "connected" | "idle" | "offline"

const copy = {
  en: {
    title: "Local server",
    lead: "Port 7400",
    status: "Status",
    running: "Running",
    version: "Version",
    downloading: "Downloading 0.2.20, 64%",
    download: "Update download",
    restart: "Restart",
    pages: "Server pages",
    subPages: { clients: "Clients", logs: "Logs", routes: "Routes" } as Record<SubPage, string>,
    search: { clients: "Search clients", logs: "Search logs", routes: "Search routes" } as Record<SubPage, string>,
    export: "Export",
    cols: { client: "Client", kind: "Kind", address: "Address", since: "Since", state: "State" },
    states: { connected: "Connected", idle: "Idle", offline: "Offline" } as Record<ClientState, string>,
    kinds: ["Desktop app", "CLI", "Web, Safari", "CLI"],
    since: ["09:12", "08:47", "Yesterday", "2 days ago"],
  },
  zh: {
    title: "本地服务端",
    lead: "端口 7400",
    status: "状态",
    running: "运行中",
    version: "版本",
    downloading: "正在下载 0.2.20，64%",
    download: "更新下载进度",
    restart: "重启",
    pages: "服务分页",
    subPages: { clients: "客户端", logs: "日志", routes: "路由" } as Record<SubPage, string>,
    search: { clients: "搜索客户端", logs: "搜索日志", routes: "搜索路由" } as Record<SubPage, string>,
    export: "导出",
    cols: { client: "客户端", kind: "类型", address: "地址", since: "连接时间", state: "状态" },
    states: { connected: "已连接", idle: "空闲", offline: "离线" } as Record<ClientState, string>,
    kinds: ["桌面应用", "CLI", "网页，Safari", "CLI"],
    since: ["09:12", "08:47", "昨天", "2 天前"],
  },
}

// The same machines, in the same states, as every other block (demo-data.ts), plus a phone.
const clients = (lang: "en" | "zh"): { name: string; address: string; state: ClientState }[] => [
  { name: machineName(machines.local, lang), address: machines.local.address, state: "connected" },
  { name: machines.buildBox.name, address: machines.buildBox.address, state: "connected" },
  { name: "iPhone", address: "192.168.1.23", state: "idle" },
  { name: machines.gpuRunner.name, address: machines.gpuRunner.address, state: "offline" },
]

const dot = { connected: "success", idle: "idle", offline: "stopped" } as const

export default function StatusPage() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [page, setPage] = React.useState<SubPage>("clients")
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-xl font-semibold tracking-tight">{t.title}</h1>
        <p className="text-muted-foreground text-sm">{t.lead}</p>
      </header>

      {/* Status strip: the status on the leading end, the actions held to the top of the other.
          The update installs itself once downloaded, so there is no greyed "Install" while it runs. */}
      <section aria-label={t.status} className="flex flex-wrap items-start justify-between gap-4 rounded-xl border p-4">
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1.5">
              <StatusDot status="success" />
              {t.running}
            </Badge>
            <span className="text-sm">
              {t.version} <span className="tabular-nums">0.2.19</span>
            </span>
          </div>
          <div className="flex w-72 max-w-full flex-col gap-1.5">
            <p className="text-muted-foreground text-sm tabular-nums">{t.downloading}</p>
            <Progress value={64} aria-label={t.download} />
          </div>
        </div>
        <Button variant="outline" size="sm">
          <RotateCwIcon />
          {t.restart}
        </Button>
      </section>

      <Separator />

      {/* Sub-page bar: the switch, then the current sub-page's own controls. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented value={page} onValueChange={(v) => setPage(v as SubPage)} aria-label={t.pages} className="w-full sm:w-72">
          {(Object.keys(t.subPages) as SubPage[]).map((p) => (
            <SegmentedItem key={p} value={p}>
              {t.subPages[p]}
            </SegmentedItem>
          ))}
        </Segmented>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          <InputGroup className="w-full sm:w-56">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder={t.search[page]} aria-label={t.search[page]} />
          </InputGroup>
          <Button variant="outline">
            <DownloadIcon />
            {t.export}
          </Button>
        </div>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t.cols.client}</TableHead>
            {/* On a phone the State column stays beside the name; the detail columns step out. */}
            <TableHead className="max-sm:hidden">{t.cols.kind}</TableHead>
            <TableHead className="max-sm:hidden">{t.cols.address}</TableHead>
            <TableHead className="max-sm:hidden">{t.cols.since}</TableHead>
            <TableHead className="text-end">{t.cols.state}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {clients(lang).map((c, i) => (
            <TableRow key={c.name}>
              <TableCell className="max-w-48 truncate font-medium" title={c.name}>
                {c.name}
              </TableCell>
              <TableCell className="max-sm:hidden">{t.kinds[i]}</TableCell>
              <TableCell className="font-mono max-sm:hidden">{c.address}</TableCell>
              <TableCell className="max-sm:hidden">{t.since[i]}</TableCell>
              <TableCell className="text-end">
                {/* One badge style for every state; the dot carries the color. */}
                <Badge variant="outline" className="text-muted-foreground gap-1.5">
                  <StatusDot status={dot[c.state]} />
                  {t.states[c.state]}
                </Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </main>
  )
}
