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
  KbdGroup,
  Status,
  Trace,
} from "@prismshadow/penguin-kit"

import { floating, Line } from "../pattern-art"
import { sessionAge, sessionClock, sessions, tokenRefresh } from "../../blocks/demo-data"
import { C, Pane, StateStage, UserSays, useT } from "./common"
import { ReadRow } from "./rows"
import { ThumbCard } from "../pattern-thumb"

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
          // The title is never cut for its status: when both do not fit, the status takes the next line.
          <li key={r.en} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b px-3 py-2 last:border-b-0">
            <span className="max-w-full min-w-0 truncate">{t(r.en, r.zh)}</span>
            <Status status={r.status} className="ms-auto shrink-0 text-xs">
              {t(r.noteEn, r.noteZh)}
            </Status>
          </li>
        ))}
      </ul>
    </Pane>
  )
}

const fix = tokenRefresh.title
// demo-data's other sessions, with the words and ages every list gives them.
const { bumpVite, releaseNotes } = sessions
const others: Row[] = [
  {
    ...bumpVite.title,
    status: "running",
    noteEn: `Running · ${sessionAge(bumpVite, "en", true)}`,
    noteZh: `运行中 · ${sessionAge(bumpVite, "zh")}`,
  },
  {
    ...releaseNotes.title,
    status: "success",
    noteEn: `Done · ${sessionClock(releaseNotes, "en")}`,
    noteZh: `已完成 · ${sessionClock(releaseNotes, "zh")}`,
  },
]

const running: Row = {
  ...fix,
  status: "running",
  noteEn: `Running · ${tokenRefresh.minutes - 2} min`,
  noteZh: `运行中 · ${tokenRefresh.minutes - 2} 分钟`,
}
const waiting: Row = { ...fix, status: "pending", noteEn: "Waiting for approval", noteZh: "等待审批" }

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
      <img src="/penguin-logo.svg" alt="" className="size-8 shrink-0 rounded-lg" />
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
              <C>pnpm publish</C>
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
          <img src="/penguin-logo.svg" alt="" className="size-3 shrink-0 rounded-[3px]" />
          <span className="truncate">{t("(1) Needs you · Fix token refresh", "(1) 需要你处理 · 修复令牌刷新")}</span>
        </span>
      </div>
      <div className="bg-card relative flex flex-col gap-3 px-4 pt-4 pb-16">
        {/* The page the person is on: another session, mid-conversation. */}
        <UserSays>{t("Draft the release notes for 0.3.", "起草 0.3 的发布说明。")}</UserSays>
        <span className="flex w-3/5 flex-col gap-2">
          <Line className="w-full" />
          <Line className="w-2/3" />
        </span>
        {/* The toast, as a toast: in the page's bottom corner, on the popup surface with the
            card's radius and a shadow, clear of the conversation. */}
        <div className={cn(floating, "absolute right-2 bottom-2 flex max-w-[calc(100%-1rem)] items-center gap-3 rounded-xl py-2 pr-2 pl-3 text-xs shadow-lg")}>
          <span className="min-w-0 font-medium break-keep">{t("“Fix token refresh” needs you", "「修复令牌刷新」需要你处理")}</span>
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
    ...tokenRefresh.files.map((f) => ({ path: f.path, add: f.added, del: f.removed })),
  ]
  return (
    <Pane className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{t(fix.en, fix.zh)}</span>
        <Status status="success" className="text-xs">
          {t(`Finished in ${tokenRefresh.minutes} min`, `已完成，用时 ${tokenRefresh.minutes} 分钟`)}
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
        {t(`All ${tokenRefresh.tests} tests pass`, `${tokenRefresh.tests} 个测试全部通过`)}
      </span>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" tabIndex={-1}>
          {t(`Show all ${tokenRefresh.steps} steps`, `显示全部 ${tokenRefresh.steps} 步`)}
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
        {t(`Sessions drop after ${tokenRefresh.ttlMinutes} minutes. Find out why and fix it.`, `会话 ${tokenRefresh.ttlMinutes} 分钟就断，查清原因并修复。`)}
      </UserSays>
      <Trace>
        {["src/auth/refresh.ts", "src/auth/session.ts", "src/auth/token.ts", "src/api/client.ts"].map((p) => (
          <ReadRow key={p} path={p} />
        ))}
      </Trace>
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
            {/* On a phone the title sits above its button, so neither is cut. */}
            <Pane className="flex flex-col items-start gap-2 px-3 py-2 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span className="max-w-full min-w-0 truncate font-medium">{t(fix.en, fix.zh)}</span>
              <Button size="xs" variant="outline" tabIndex={-1}>
                <PanelBottomIcon data-icon="inline-start" />
                {t("Run in background", "转到后台")}
                <KbdGroup aria-hidden="true"><Kbd>⌃</Kbd><Kbd>B</Kbd></KbdGroup>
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
    <ThumbCard flush className="justify-center">
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex items-center gap-2 border-b px-2.5 py-2 last:border-b-0">
          <Line className="w-1/2" />
          <span className={cn("ms-auto size-2 rounded-full", i === 0 ? "bg-warning" : "bg-muted-foreground/30")} />
        </span>
      ))}
    </ThumbCard>
  )
}
