import { FilePenIcon, PencilIcon } from "lucide-react"
import {
  Badge,
  Button,
  cn,
  Kbd,
  KbdGroup,
  Plan,
  PlanContent,
  PlanDescription,
  PlanHeader,
  PlanProgress,
  PlanStep,
  PlanSteps,
  PlanStepTitle,
  PlanTitle,
  Spinner,
  type PlanStepStatus,
} from "@prismshadow/penguin-kit"

import { tokenRefresh } from "../../blocks/demo-data"
import { Line, Pin } from "../pattern-art"
import { AgentSays, C, Pane, StateStage, UserSays, useT } from "./common"
import { ThumbCard } from "../pattern-thumb"

/* Plan preview: the steps and files before any edit, approve buttons that name how it runs next,
   revisions marked, and the same steps ticked off while it runs. */

type Step = { en: string; zh: string; mark?: "new" | "changed" | "removed" }

const steps: Step[] = [
  { en: "Start the refresh 30 seconds before expiry", zh: "提前 30 秒开始刷新" },
  { en: "Retry a 401 once, with the new token", zh: "遇到 401 时用新令牌重试一次" },
  { en: "Add a test that moves the clock past expiry", zh: "加一个把时钟拨到过期之后的测试" },
]

const revised: Step[] = [
  steps[0],
  { en: "Keep the old /token endpoint", zh: "保留旧的 /token 接口", mark: "new" },
  // The comment asks to keep old clients working, so the retry covers both endpoints.
  { en: "Retry a 401 once on both endpoints", zh: "两个端点上的 401 都只重试一次", mark: "changed" },
  steps[2],
]

const files = tokenRefresh.files.map((f) => f.path)

/** A step's text, with the endpoint `/token` in code face. */
function Rich({ text }: { text: string }) {
  const [before, after] = text.split("/token")
  if (after === undefined) return <>{text}</>
  return (
    <>
      {before}
      <C>/token</C>
      {after}
    </>
  )
}

function Mark({ mark }: { mark?: Step["mark"] }) {
  const t = useT()
  if (!mark) return null
  return (
    <Badge variant={mark === "removed" ? "outline" : "secondary"} className="shrink-0">
      {mark === "new" ? t("New", "新增") : mark === "changed" ? t("Changed", "已修改") : t("Removed", "已删除")}
    </Badge>
  )
}

/**
 * The decision row, one deliberate layout by the room it has (its own container, not the window):
 * wide, [Edit][Keep planning] at the start and the two approvals together at the end, on one line;
 * narrow, the approvals stack full width (the primary first) with Edit and Keep planning in one row
 * under them. The ghost Edit is pulled out by its padding, so its pencil sits on the content's
 * edge. No row ever holds a lone right-aligned button.
 */
function Approve({ plain = false, pins = false }: { plain?: boolean; pins?: boolean }) {
  const t = useT()
  return (
    <div className="@container/plan-actions relative">
      <div className="flex flex-col gap-2 @min-[35rem]/plan-actions:flex-row-reverse @min-[35rem]/plan-actions:items-center">
        <div className="flex flex-col-reverse gap-2 @min-[35rem]/plan-actions:flex-row">
          {plain ? (
            <Button size="sm" tabIndex={-1} className="rounded-full px-3">
              {t("OK", "确定")}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="outline" tabIndex={-1} className="rounded-full px-3">
                {t("Approve, ask before edits", "批准，编辑前询问")}
              </Button>
              <Button size="sm" tabIndex={-1} className="rounded-full px-3">
                {t("Approve, allow edits", "批准，放行编辑")}
              </Button>
            </>
          )}
        </div>
        <div className="flex items-center gap-2 @min-[35rem]/plan-actions:me-auto">
          <Button size="sm" variant="ghost" tabIndex={-1} className="-ms-3.25 rounded-full px-3">
            <PencilIcon data-icon="inline-start" />
            {t("Edit", "编辑")}
            <KbdGroup aria-hidden="true"><Kbd>⌃</Kbd><Kbd>G</Kbd></KbdGroup>
          </Button>
          <Button size="sm" variant="outline" tabIndex={-1} className="rounded-full px-3">
            {t("Keep planning", "继续规划")}
          </Button>
        </div>
      </div>
      {pins ? <Pin n={4} className="top-1.5 -left-8" /> : null}
    </div>
  )
}

function ProposedPlan({ pins = false }: { pins?: boolean }) {
  const t = useT()
  return (
    // The pins' gutter is this state's own (on a phone the pins sit inside the hero): the states
    // without pins keep equal insets and the width it would take.
    <div className={cn("flex w-full flex-col gap-3 text-sm", pins && "pl-8 sm:pl-0")}>
      <div className="relative">
        <Plan className="w-full" defaultOpen>
          <PlanHeader>
            <PlanTitle>{t("Plan: refresh before expiry", "计划：过期前刷新")}</PlanTitle>
          </PlanHeader>
          <PlanContent>
            <PlanSteps>
              {steps.map((s) => (
                <PlanStep key={s.en}>
                  <PlanStepTitle className="whitespace-normal">{t(s.en, s.zh)}</PlanStepTitle>
                </PlanStep>
              ))}
            </PlanSteps>
          </PlanContent>
        </Plan>
        {pins ? <Pin n={1} className="top-0.5 -left-8" /> : null}
      </div>
      <div className="relative flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">{t("Will change", "将改动")}</span>
        {files.map((f) => (
          <span key={f} className="flex items-center gap-1.5 text-xs">
            <FilePenIcon aria-hidden="true" className="text-muted-foreground size-3.5" />
            <code className="font-mono" lang="en">
              {f}
            </code>
          </span>
        ))}
        {pins ? <Pin n={2} className="top-0 -left-8" /> : null}
      </div>
      <p className="text-muted-foreground relative text-xs">
        {t("Nothing changes until you approve.", "批准之前不会改动任何文件。")}
        {pins ? <Pin n={3} className="top-1/2 -left-8 -translate-y-1/2" /> : null}
      </p>
      <Approve pins={pins} />
    </div>
  )
}

function RevisedPlan({ marked = true }: { marked?: boolean }) {
  const t = useT()
  return (
    <Plan className="w-full" defaultOpen>
      <PlanHeader>
        <PlanTitle>{t("Plan: refresh before expiry", "计划：过期前刷新")}</PlanTitle>
        {marked ? <PlanDescription>{t("Version 2", "第 2 版")}</PlanDescription> : null}
      </PlanHeader>
      <PlanContent>
        {marked ? (
          <PlanDescription className="break-keep">
            {t("Revised after your comment: “Old clients still call ", "根据你的意见修改：「旧客户端还在调用 ")}
            <C>/token</C>
            {t(".”", "。」")}
          </PlanDescription>
        ) : null}
        <PlanSteps>
          {revised.map((s) => (
            <PlanStep key={s.en}>
              <PlanStepTitle className="flex w-full items-start gap-2 whitespace-normal">
                <span className="min-w-0 flex-1">
                  <Rich text={t(s.en, s.zh)} />
                </span>
                {marked ? <Mark mark={s.mark} /> : null}
              </PlanStepTitle>
            </PlanStep>
          ))}
        </PlanSteps>
      </PlanContent>
    </Plan>
  )
}

function RunningPlan() {
  const t = useT()
  const status: PlanStepStatus[] = ["done", "running", "pending", "pending"]
  return (
    <Plan className="w-full" defaultOpen>
      <PlanHeader>
        <PlanTitle>{t("Plan: refresh before expiry", "计划：过期前刷新")}</PlanTitle>
        <PlanProgress done={1} total={revised.length} />
      </PlanHeader>
      <PlanContent>
        <PlanSteps>
          {revised.map((s, i) => (
            <PlanStep key={s.en} status={status[i]}>
              <PlanStepTitle className="whitespace-normal">
                <Rich text={t(s.en, s.zh)} />
              </PlanStepTitle>
            </PlanStep>
          ))}
        </PlanSteps>
      </PlanContent>
    </Plan>
  )
}

export function PlanHero() {
  const t = useT()
  type Id = "proposed" | "revised" | "running"
  return (
    <StateStage<Id>
      label={t("State", "状态")}
      width="max-w-xl"
      states={[
        { id: "proposed", label: t("Proposed", "待批准") },
        { id: "revised", label: t("Revised", "修订后") },
        { id: "running", label: t("Running", "运行中") },
      ]}
      render={{
        proposed: <ProposedPlan pins />,
        revised: <RevisedPlan />,
        running: <RunningPlan />,
      }}
    />
  )
}

export const planArt = {
  "plan-approve-named": () => (
    <Pane className="p-3">
      <Approve />
    </Pane>
  ),
  "plan-approve-plain": () => (
    <Pane className="p-3">
      <Approve plain />
    </Pane>
  ),
  "plan-revised-marked": () => <RevisedPlan />,
  // What an unmarked revision leads to: the person can't see their comment was taken, and makes it again.
  "plan-revised-unmarked": function PlanRevisedUnmarked() {
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-3 text-sm">
        <RevisedPlan marked={false} />
        <UserSays>
          {t("Old clients still call ", "旧客户端还在调用 ")}
          <C>/token</C>
          {t(".", "。")}
        </UserSays>
        <AgentSays>
          <p>{t("Step 2 already keeps it.", "第 2 步已经保留了它。")}</p>
        </AgentSays>
      </div>
    )
  },
  "plan-running-steps": () => <RunningPlan />,
  "plan-running-spinner": function Spinning() {
    const t = useT()
    return (
      <Pane className="text-muted-foreground flex items-center gap-2 p-3 text-sm">
        <Spinner />
        {t("Working…", "处理中…")}
      </Pane>
    )
  },
}

export function PlanThumb() {
  return (
    <ThumbCard>
      <Line className="w-2/3" />
      {[0, 1, 2].map((i) => (
        <span key={i} className="flex items-center gap-1.5">
          <span className="border-control-edge size-2 rounded-full border" />
          <Line className={cn(i === 1 ? "w-1/2" : "w-3/4")} />
        </span>
      ))}
      <span className="flex justify-end gap-1">
        <span className="h-3 w-8 rounded-full border" />
        <span className="bg-primary h-3 w-10 rounded-full" />
      </span>
    </ThumbCard>
  )
}
