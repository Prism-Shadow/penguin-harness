import { CircleCheckIcon, FileDiffIcon, FilePenIcon, PanelBottomIcon } from "lucide-react"
import {
  Button,
  Changes,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
  cn,
  Kbd,
  Status,
  Tool,
  ToolHeader,
  ToolTitle,
  Trace,
} from "@prismshadow/penguin-kit"

import { floating, Line } from "../pattern-art"
import { C, Pane, StateStage, UserSays, useT } from "./common"

/* Background tasks: leave a run, see that it needs you wherever you are, and come back to what
   changed. */

type Row = {
  en: string
  zh: string
  status: "running" | "pending" | "success"
  noteEn: string
  noteZh: string
}

function Sessions({ rows }: { rows: Row[] }) {
  const t = useT()
  return (
    <Pane className="text-sm">
      <div className="text-muted-foreground border-b px-3 py-2 text-xs">{t("Tasks", "任务")}</div>
      <ul>
        {rows.map((r) => (
          <li key={r.en} className="flex items-center gap-2 border-b px-3 py-2 last:border-b-0">
            <span className="min-w-0 flex-1 truncate">{t(r.en, r.zh)}</span>
            <Status status={r.status} className="shrink-0 text-xs">
              {t(r.noteEn, r.noteZh)}
            </Status>
          </li>
        ))}
      </ul>
    </Pane>
  )
}

const fix = { en: "Fix token refresh", zh: "修复令牌刷新" }
const others: Row[] = [
  {
    en: "Upgrade to React 20",
    zh: "升级到 React 20",
    status: "running",
    noteEn: "Running · 3 min",
    noteZh: "运行中 · 3 分钟",
  },
  { en: "Release notes", zh: "发布说明", status: "success", noteEn: "Finished", noteZh: "已完成" },
]

const running: Row = {
  ...fix,
  status: "running",
  noteEn: "Running · 12 min",
  noteZh: "运行中 · 12 分钟",
}
const waiting: Row = { ...fix, status: "pending", noteEn: "Needs you", noteZh: "需要你处理" }

function Notification({
  step = false,
  path = "src/auth/session.ts",
  className,
}: {
  step?: boolean
  path?: string
  className?: string
}) {
  const t = useT()
  return (
    <div className={cn(floating, "flex w-full items-start gap-2.5 rounded-2xl p-3 text-xs shadow-lg", className)}>
      <span className="bg-foreground text-background flex size-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-semibold">
        PH
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-muted-foreground">PenguinHarness</span>
        <span className="font-medium">
          {step ? t(fix.en, fix.zh) : t("“Fix token refresh” needs you", "「修复令牌刷新」需要你处理")}
        </span>
        <span className="break-keep">
          {step ? (
            <>
              {t("Read ", "读取了 ")}
              <C>{path}</C>
            </>
          ) : (
            <>
              {t("Allow ", "是否允许 ")}
              <C>npm publish</C>
              {t("?", "？")}
            </>
          )}
        </span>
      </span>
    </div>
  )
}

/** A browser window on another page: the tab title counts what waits, and a toast says what. */
function BrowserTab() {
  const t = useT()
  return (
    <div className="ring-foreground/10 flex w-full flex-col overflow-hidden rounded-lg ring-1">
      <div className="bg-muted flex items-end px-2 pt-2">
        <span className="bg-card flex max-w-full min-w-0 items-center gap-1.5 rounded-t-md px-2.5 py-1.5 text-xs">
          <span className="bg-foreground size-2.5 shrink-0 rounded-[3px]" />
          <span className="truncate">{t("(1) Needs you · Fix token refresh", "(1) 需要你处理 · 修复令牌刷新")}</span>
        </span>
      </div>
      <div className="bg-card flex h-24 flex-col justify-end gap-1.5 p-3">
        <Line className="w-2/3" />
        <div className={cn(floating, "ms-auto flex items-center gap-2 rounded-2xl px-3 py-2 text-xs")}>
          <span className="font-medium">{t("“Fix token refresh” needs you", "「修复令牌刷新」需要你处理")}</span>
          <Button size="xs" variant="outline" tabIndex={-1}>
            {t("Open", "打开")}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Summary() {
  const t = useT()
  const files = [
    { path: "src/auth/refresh.ts", add: 18, del: 4 },
    { path: "src/api/client.ts", add: 9, del: 2 },
    { path: "src/auth/refresh.test.ts", add: 42, del: 0 },
  ]
  return (
    <Pane className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{t(fix.en, fix.zh)}</span>
        <Status status="success" className="text-xs">
          {t("Finished in 14 min", "已完成，用时 14 分钟")}
        </Status>
      </div>
      <Changes>
        <ChangesHeader>
          <FileDiffIcon />
          <ChangesTitle>{t("3 files changed", "改动了 3 个文件")}</ChangesTitle>
        </ChangesHeader>
        <ChangesList>
          {files.map((f) => (
            <ChangesItem key={f.path}>
              <ChangesItemIcon>
                <FilePenIcon />
              </ChangesItemIcon>
              <ChangesPath path={f.path} />
              <ChangesStat additions={f.add} deletions={f.del} />
            </ChangesItem>
          ))}
        </ChangesList>
      </Changes>
      <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <CircleCheckIcon aria-hidden="true" className="text-success size-3.5" />
        {t("All 24 tests pass", "24 个测试全部通过")}
      </span>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" tabIndex={-1}>
          {t("Show all 86 steps", "显示全部 86 步")}
        </Button>
        <Button size="sm" tabIndex={-1}>
          {t("Review changes", "审阅改动")}
        </Button>
      </div>
    </Pane>
  )
}

/** Coming back to the top of the conversation instead. */
function FromTheTop() {
  const t = useT()
  return (
    <Pane className="flex h-56 flex-col gap-3 p-3 text-sm">
      <UserSays>
        {t("Sessions drop after an hour. Find out why and fix it.", "会话一小时后就断，查清原因并修好。")}
      </UserSays>
      <Trace>
        {["src/auth/refresh.ts", "src/auth/session.ts", "src/auth/token.ts", "src/api/client.ts"].map((p) => (
          <Tool key={p} state="output-available">
            <ToolHeader>
              <ToolTitle>
                {t("Read", "读取了")} <C>{p}</C>
              </ToolTitle>
            </ToolHeader>
          </Tool>
        ))}
      </Trace>
      <span className="bg-muted-foreground/30 absolute top-2 right-1 h-6 w-1 rounded-full" />
    </Pane>
  )
}

export function BackgroundHero() {
  const t = useT()
  type Id = "running" | "needs" | "finished"
  return (
    <StateStage<Id>
      label={t("State", "状态")}
      states={[
        { id: "running", label: t("Running", "运行中") },
        { id: "needs", label: t("Needs you", "需要你处理") },
        { id: "finished", label: t("Finished", "已完成") },
      ]}
      render={{
        running: (
          <>
            <Pane className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 truncate font-medium">{t(fix.en, fix.zh)}</span>
              <Button size="xs" variant="outline" tabIndex={-1}>
                <PanelBottomIcon data-icon="inline-start" />
                {t("Run in background", "转到后台")}
                <Kbd aria-hidden="true">⌃B</Kbd>
              </Button>
            </Pane>
            <Sessions rows={[running, ...others]} />
          </>
        ),
        needs: (
          <>
            <Sessions rows={[waiting, ...others]} />
            <div className="flex flex-col gap-3">
              <figure className="flex min-w-0 flex-col gap-1.5">
                <figcaption className="text-muted-foreground text-xs">{t("Desktop", "桌面端")}</figcaption>
                <Notification />
              </figure>
              <figure className="flex min-w-0 flex-col gap-1.5">
                <figcaption className="text-muted-foreground text-xs">{t("Web", "网页端")}</figcaption>
                <BrowserTab />
              </figure>
            </div>
          </>
        ),
        finished: <Summary />,
      }}
    />
  )
}

export const backgroundArt = {
  "background-return-summary": () => <Summary />,
  "background-return-top": () => <FromTheTop />,
  "background-notify-needs": () => <Notification />,
  "background-notify-step": () => (
    <div className="flex w-full flex-col gap-2">
      <Notification step path="src/auth/refresh.ts" />
      <Notification step path="src/auth/session.ts" />
      <Notification step path="src/auth/token.ts" />
    </div>
  ),
  "background-row-needs": () => <Sessions rows={[waiting, others[1]]} />,
  "background-row-spinner": () => <Sessions rows={[running, others[1]]} />,
}

export function BackgroundThumb() {
  return (
    <div className="bg-card ring-foreground/10 flex w-44 flex-col rounded-lg ring-1">
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex items-center gap-2 border-b px-2.5 py-2 last:border-b-0">
          <Line className="w-1/2" />
          <span className={cn("ms-auto size-2 rounded-full", i === 0 ? "bg-warning" : "bg-muted-foreground/30")} />
        </span>
      ))}
    </div>
  )
}
