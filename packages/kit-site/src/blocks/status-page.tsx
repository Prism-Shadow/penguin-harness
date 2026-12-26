import * as React from "react"
import { DownloadIcon, RotateCwIcon } from "lucide-react"

import {
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  LogView,
  LogViewContent,
  PageBar,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
  Progress,
  ProgressLabel,
  ProgressValue,
  SearchInput,
  Segmented,
  SegmentedItem,
  Status,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { machineName, machines, updateDownloadPercent, versions, type Lang } from "./demo-data"

export const meta = {
  description: {
    en: "Status page with sub-pages",
    zh: "带子页面的状态页",
  },
  category: "dashboard",
  height: 680,
} as const

type SubPage = "clients" | "logs" | "routes"
type ClientState = "connected" | "idle" | "offline"

const copy = {
  en: {
    title: "Local server",
    running: "Running on port 7400",
    version: (v: string) => `Version ${v}`,
    downloading: (v: string) => `Downloading version ${v}`,
    restart: "Restart",
    pages: "Server pages",
    subPages: { clients: "Clients", logs: "Logs", routes: "Routes" } as Record<SubPage, string>,
    search: { clients: "Search clients", logs: "Search logs", routes: "Search routes" } as Record<SubPage, string>,
    export: "Export",
    client: "Client",
    address: "Address",
    state: "State",
    route: "Route",
    requests: "Requests today",
    states: { connected: "Connected", idle: "Idle", offline: "Offline" } as Record<ClientState, string>,
    kinds: ["Desktop app, since 09:12", "CLI, since 08:47", "Safari, since yesterday", "CLI, last seen 2 days ago"],
    none: (query: string) => `Nothing matches “${query}”`,
    clear: "Clear search",
  },
  zh: {
    title: "本地服务端",
    running: "正在端口 7400 上运行",
    version: (v: string) => `版本 ${v}`,
    downloading: (v: string) => `正在下载版本 ${v}`,
    restart: "重启",
    pages: "服务分页",
    subPages: { clients: "客户端", logs: "日志", routes: "路由" } as Record<SubPage, string>,
    search: { clients: "搜索客户端", logs: "搜索日志", routes: "搜索路由" } as Record<SubPage, string>,
    export: "导出",
    client: "客户端",
    address: "地址",
    state: "状态",
    route: "路由",
    requests: "今日请求数",
    states: { connected: "已连接", idle: "空闲", offline: "离线" } as Record<ClientState, string>,
    kinds: ["桌面应用，09:12 起", "CLI，08:47 起", "Safari，昨天起", "CLI，2 天前在线"],
    none: (query: string) => `没有匹配「${query}」的内容`,
    clear: "清除搜索",
  },
}

const clients = (lang: Lang): { name: string; kind: string; address: string; state: ClientState }[] => {
  const { kinds } = copy[lang]
  return [
    { name: machineName(machines.local, lang), kind: kinds[0], address: machines.local.address, state: "connected" },
    { name: machines.buildBox.name, kind: kinds[1], address: machines.buildBox.address, state: "connected" },
    { name: "iPhone", kind: kinds[2], address: "192.168.1.23", state: "idle" },
    { name: machines.gpuRunner.name, kind: kinds[3], address: machines.gpuRunner.address, state: "offline" },
  ]
}

const logs = [
  `11:16:02 GET /api/chats 200 4ms`,
  `11:16:04 POST /api/chats/upload/messages 202 11ms`,
  `11:16:09 ${machines.buildBox.name} connected from ${machines.buildBox.address}`,
  `11:16:31 GET /api/machines 200 3ms`,
  `11:17:20 ${machines.gpuRunner.name} did not answer in 5s`,
]

const routes = [
  { path: "/api/chats", requests: 1204 },
  { path: "/api/chats/:id/messages", requests: 386 },
  { path: "/api/machines", requests: 291 },
  { path: "/api/usage", requests: 18 },
]

const status = { connected: "success", idle: "idle", offline: "stopped" } as const

export default function StatusPage() {
  const lang = useKitLocale() === "zh" ? "zh" : "en"
  const t = copy[lang]
  const [page, setPage] = React.useState<SubPage>("clients")
  // One query for all three pages: a switch keeps what was typed.
  const [query, setQuery] = React.useState("")
  const matches = (...words: string[]) => words.join(" ").toLowerCase().includes(query.trim().toLowerCase())
  const shown = {
    clients: clients(lang).filter((c) => matches(c.name, c.kind, c.address, t.states[c.state])),
    logs: logs.filter((line) => matches(line)),
    routes: routes.filter((r) => matches(r.path)),
  }

  return (
    <PageBar className="h-svh">
      <PageFrame>
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{t.title}</PageHeaderTitle>
            <PageHeaderDescription>{t.version(versions.app)}</PageHeaderDescription>
          </PageHeaderContent>
          <PageHeaderActions>
            <Button variant="outline" size="sm">
              <RotateCwIcon />
              {t.restart}
            </Button>
          </PageHeaderActions>
        </PageHeader>

        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <Status status="success">{t.running}</Status>
            <Progress value={updateDownloadPercent} className="max-w-sm">
              <ProgressLabel>{t.downloading(versions.update)}</ProgressLabel>
              <ProgressValue />
            </Progress>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Segmented value={page} onValueChange={(value) => setPage(value as SubPage)} aria-label={t.pages}>
                {(Object.keys(t.subPages) as SubPage[]).map((p) => (
                  <SegmentedItem key={p} value={p}>
                    {t.subPages[p]}
                  </SegmentedItem>
                ))}
              </Segmented>
              <SearchInput
                value={query}
                onValueChange={setQuery}
                placeholder={t.search[page]}
                aria-label={t.search[page]}
                className="min-w-40 flex-1 sm:ms-auto sm:max-w-56"
              />
              <Button variant="outline">
                <DownloadIcon />
                {t.export}
              </Button>
            </div>

            {shown[page].length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{t.none(query.trim())}</EmptyTitle>
                </EmptyHeader>
                <EmptyContent>
                  <Button variant="outline" onClick={() => setQuery("")}>
                    {t.clear}
                  </Button>
                </EmptyContent>
              </Empty>
            ) : page === "clients" ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.client}</TableHead>
                    <TableHead className="max-sm:hidden">{t.address}</TableHead>
                    <TableHead className="text-end">{t.state}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.clients.map((c) => (
                    <TableRow key={c.name}>
                      <TableCell className="whitespace-normal">
                        <div className="font-medium">{c.name}</div>
                        <div className="text-muted-foreground">{c.kind}</div>
                      </TableCell>
                      <TableCell className="font-mono max-sm:hidden">{c.address}</TableCell>
                      <TableCell className="text-end">
                        <Status status={status[c.state]}>{t.states[c.state]}</Status>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : page === "logs" ? (
              <LogView>
                <LogViewContent lines={shown.logs} aria-label={t.subPages.logs} />
              </LogView>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.route}</TableHead>
                    <TableHead className="text-end">{t.requests}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.routes.map((r) => (
                    <TableRow key={r.path}>
                      <TableCell className="font-mono">{r.path}</TableCell>
                      <TableCell className="text-end tabular-nums">{r.requests.toLocaleString("en")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </div>
      </PageFrame>
    </PageBar>
  )
}
