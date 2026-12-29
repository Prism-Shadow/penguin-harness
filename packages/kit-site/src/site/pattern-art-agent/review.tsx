import { CircleCheckIcon, FileDiffIcon, FilePenIcon, GitBranchIcon, HistoryIcon, TriangleAlertIcon } from "lucide-react"
import {
  Bubble,
  BubbleContent,
  Button,
  Changes,
  ChangesAction,
  ChangesHeader,
  ChangesItem,
  ChangesItemIcon,
  ChangesList,
  ChangesPath,
  ChangesStat,
  ChangesTitle,
  cn,
  Diff,
  DiffActions,
  DiffContent,
  DiffHeader,
  DiffStat,
  DiffTitle,
} from "@prismshadow/penguin-kit"

import { floating, Line, Pin } from "../pattern-art"
import { AgentSays, C, Pane, useT } from "./common"
import { ThumbCard } from "../pattern-thumb"

/* Review and undo: the changed files first, keep or undo each, a checkpoint at every prompt, and
   what a rewind cannot take back. */

const files = [
  { path: "src/auth/refresh.ts", add: 2, del: 1 },
  { path: "src/api/client.ts", add: 9, del: 2 },
  { path: "src/auth/refresh.test.ts", add: 42, del: 0 },
]

const patch = `--- a/src/auth/refresh.ts
+++ b/src/auth/refresh.ts
@@ -12,3 +12,4 @@
 function schedule(t: Token) {
-  return later(refresh, t.expiresAt)
+  const at = t.expiresAt - 30_000
+  return later(refresh, at)
`

function ChangedFiles({ actions = true }: { actions?: boolean }) {
  const t = useT()
  return (
    <Changes>
      {/* On a phone with a larger font the actions take a line of their own. */}
      <ChangesHeader className="flex-wrap">
        <FileDiffIcon />
        {/* In a frame under 24rem the header shortens to the count, so the noun isn't cut next to
            the actions. By the frame's width (`art` container), not the window's. */}
        <ChangesTitle className="min-w-14">
          <span className="@sm/art:hidden">{t("3 files", "3 个文件")}</span>
          <span className="@max-sm/art:hidden">{t("3 files changed", "改动了 3 个文件")}</span>
        </ChangesTitle>
        {actions ? (
          <ChangesAction className="ms-auto gap-1">
            <Button size="xs" variant="ghost" tabIndex={-1}>
              {t("Undo all", "全部撤销")}
            </Button>
            <Button size="xs" variant="outline" tabIndex={-1}>
              {t("Keep all", "全部保留")}
            </Button>
          </ChangesAction>
        ) : null}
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
  )
}

function FileDiff() {
  const t = useT()
  return (
    <Diff patch={patch} language="ts" className="w-full text-xs">
      <DiffHeader className="flex-wrap">
        <DiffTitle className="@max-2xs/art:w-full">src/auth/refresh.ts</DiffTitle>
        <DiffStat />
        <DiffActions className="gap-1">
          <Button size="xs" variant="ghost" tabIndex={-1}>
            {t("Undo", "撤销")}
          </Button>
          <Button size="xs" variant="outline" tabIndex={-1}>
            {t("Keep", "保留")}
          </Button>
        </DiffActions>
      </DiffHeader>
      <DiffContent />
    </Diff>
  )
}

function RewindMenu() {
  const t = useT()
  const options = [
    t("Restore code and conversation", "恢复代码和对话"),
    t("Restore code only", "只恢复代码"),
    t("Restore conversation only", "只恢复对话"),
  ]
  return (
    <div className={cn(floating, "flex w-full flex-col rounded-lg p-1 text-sm")}>
      <span className="text-muted-foreground px-2 pt-1 pb-1.5 text-xs">
        {t("Rewind to before this message", "回退到这条消息之前")}
      </span>
      {options.map((o, i) => (
        <span key={o} className={cn("rounded-md px-2 py-1.5", i === 0 && "bg-accent")}>
          {o}
        </span>
      ))}
      <span className="mt-1 flex items-start gap-2 border-t px-2 pt-2 pb-1 text-xs">
        <TriangleAlertIcon aria-hidden="true" className="text-warning-mark mt-px size-3.5 shrink-0" />
        <span className="break-keep text-pretty">
          {t("Can’t be undone: ", "无法撤销：")}
          <C>git push origin fix/refresh</C>
          {t(" ran after this point.", " 已在这之后运行。")}
        </span>
      </span>
    </div>
  )
}

function Checkpoint() {
  const t = useT()
  return (
    <div className="flex items-center justify-end gap-2">
      <Button size="icon-xs" variant="ghost" tabIndex={-1} aria-label={t("Rewind", "回退")}>
        <HistoryIcon />
      </Button>
      <Bubble variant="muted" align="end">
        <BubbleContent className="@2xs/art:whitespace-nowrap">
          {t("Also retry a 401 once.", "遇到 401 也重试一次。")}
        </BubbleContent>
      </Bubble>
    </div>
  )
}

/** What a rewind leaves: the branch it pushed is still on origin. With `warn` the toast says so;
 *  without it, the toast reads done and the branch row below says otherwise. */
function RewindResult({ warn = true }: { warn?: boolean }) {
  const t = useT()
  return (
    <div className="flex w-full flex-col gap-3 text-sm">
      <Pane>
        <div className="flex items-center gap-2 px-3 py-2.5 text-sm">
          <GitBranchIcon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
          <C>fix/refresh</C>
          <span className="text-muted-foreground">· {t("pushed to origin", "已推送到 origin")}</span>
        </div>
      </Pane>
      <div className={cn(floating, "flex items-start gap-2.5 rounded-2xl px-3 py-2.5 shadow-lg")}>
        {warn ? (
          <TriangleAlertIcon aria-hidden="true" className="text-warning-mark mt-0.5 size-4 shrink-0" />
        ) : (
          <CircleCheckIcon aria-hidden="true" className="text-success mt-0.5 size-4 shrink-0" />
        )}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{t("Restored code and conversation", "已恢复代码和对话")}</span>
          {warn ? (
            <span className="text-muted-foreground text-xs break-keep text-pretty">
              <C>fix/refresh</C>
              {t(" is still pushed to origin.", " 仍在 origin 上。")}
            </span>
          ) : null}
        </span>
      </div>
    </div>
  )
}

export function ReviewHero() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4 pl-8 text-sm sm:pl-0">
      <div className="relative">
        <ChangedFiles />
        <Pin n={1} className="top-2 -left-8" />
      </div>
      <div className="relative">
        <FileDiff />
        <Pin n={2} className="top-2 -left-8" />
      </div>
      <div className="relative">
        <Checkpoint />
        <Pin n={3} className="top-1/2 -left-8 -translate-y-1/2" />
      </div>
      <div className="relative">
        <div className="ms-auto w-full @sm/art:w-80">
          <RewindMenu />
        </div>
        <Pin n={4} className="bottom-2 -left-8" />
      </div>
    </div>
  )
}

export const reviewArt = {
  "review-rewind-warns": () => <RewindResult />,
  "review-rewind-silent": () => <RewindResult warn={false} />,
  "review-changes-first": () => (
    <Pane className="flex flex-col gap-3 p-3 text-sm">
      <ChangedFiles />
      <Summary />
    </Pane>
  ),
  "review-summary-only": () => (
    <Pane className="p-3 text-sm">
      <Summary />
    </Pane>
  ),
}

function Summary() {
  const t = useT()
  return (
    <AgentSays>
      <p>
        {t(
          "Done. I fixed the refresh timing, updated the client’s retry and added tests.",
          "完成了：修好了刷新时机，改了客户端重试，补了测试。",
        )}
      </p>
    </AgentSays>
  )
}

export function ReviewThumb() {
  return (
    <ThumbCard flush>
      <span className="flex items-center gap-1.5 border-b px-2.5 py-1.5">
        <Line className="w-1/3" />
        <span className="ms-auto h-2.5 w-6 rounded-sm border" />
      </span>
      <span className="bg-code flex flex-col gap-1 p-2">
        <span className="bg-destructive/15 h-2 rounded-sm" />
        <span className="bg-success/15 h-2 rounded-sm" />
        <span className="bg-success/15 h-2 w-4/5 rounded-sm" />
      </span>
    </ThumbCard>
  )
}
