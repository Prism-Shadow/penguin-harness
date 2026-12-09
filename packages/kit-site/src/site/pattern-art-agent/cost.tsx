import { CirclePauseIcon, OctagonXIcon, TriangleAlertIcon } from "lucide-react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  cn,
  Tool,
  ToolDescription,
  ToolHeader,
  ToolTitle,
  Trace,
  UsageBar,
  UsageBarLegend,
  UsageBarTrack,
} from "@prismshadow/penguin-kit"

import { dialogSurface, Line, scrim } from "../pattern-art"
import { AgentSays, C, Composer, Pane, StateStage, UserSays, useT } from "./common"

/* Cost and usage: the running cost beside the composer, a warning on the cost itself, a pause at
   the limit, and the cost by tool. */

const limit = 2

/** The session's cost so far against its limit, at the end of the composer's toolbar. */
function CostMeter({ value }: { value: number }) {
  const t = useT()
  const near = value / limit >= 0.8
  return (
    <span className="text-muted-foreground me-1 flex shrink-0 items-center gap-1.5 text-xs tabular-nums" lang="en">
      {near ? (
        <TriangleAlertIcon role="img" aria-label={t("Near the limit", "接近上限")} className="text-warning size-3.5" />
      ) : null}
      <span>
        <span className={cn(near && "text-foreground")}>${value.toFixed(2)}</span> / ${limit.toFixed(2)}
      </span>
    </span>
  )
}

function Streaming({ value }: { value: number }) {
  const t = useT()
  return (
    <div className="flex flex-col gap-3 text-sm">
      <AgentSays>
        <p>
          {t(
            "The suite passes. Now I’ll update the client’s retry so a 401 waits for the new token…",
            "测试全部通过。接下来改客户端的重试，让 401 等新令牌就绪…",
          )}
        </p>
      </AgentSays>
      <Composer status="streaming" end={<CostMeter value={value} />} />
    </div>
  )
}

function Edits() {
  const t = useT()
  return (
    <Trace>
      {[
        ["src/auth/refresh.ts", "+2 −1"],
        ["src/api/client.ts", "+9 −2"],
        ["src/auth/refresh.test.ts", "+42"],
      ].map(([p, n]) => (
        <Tool key={p} state="output-available">
          <ToolHeader>
            <ToolTitle>
              {t("Edited", "编辑了")} <C>{p}</C>
            </ToolTitle>
            <ToolDescription>{n}</ToolDescription>
          </ToolHeader>
        </Tool>
      ))}
    </Trace>
  )
}

function AtLimit() {
  const t = useT()
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Edits />
      <Alert>
        <CirclePauseIcon className="text-warning" />
        <AlertTitle>{t("Paused at your $2.00 limit", "已在 $2.00 上限处暂停")}</AlertTitle>
        <AlertDescription className="break-keep text-pretty">
          {t(
            "The run paused between steps. The 3 edits so far are kept.",
            "运行在两步之间暂停，之前的 3 处编辑都保留。",
          )}
        </AlertDescription>
      </Alert>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="outline" tabIndex={-1} className="rounded-full px-3">
          {t("End here", "到此为止")}
        </Button>
        <Button size="sm" tabIndex={-1} className="rounded-full px-3">
          {t("Raise to $4.00 and continue", "上限提到 $4.00 并继续")}
        </Button>
      </div>
    </div>
  )
}

function KilledMidEdit() {
  const t = useT()
  return (
    <div className="flex w-full flex-col gap-3 text-sm">
      <Edits />
      <Trace>
        <Tool state="output-error">
          <ToolHeader>
            <ToolTitle>
              {t("Editing", "正在编辑")} <C>src/api/client.ts</C>
            </ToolTitle>
          </ToolHeader>
        </Tool>
      </Trace>
      <Alert variant="destructive">
        <OctagonXIcon />
        <AlertTitle>{t("Request failed (402)", "请求失败（402）")}</AlertTitle>
      </Alert>
    </div>
  )
}

function ByTool({ split = true }: { split?: boolean }) {
  const t = useT()
  const items = [
    { key: "model", label: t("Replies and thinking", "回复与思考"), value: 0.71, display: "$0.71" },
    { key: "bash", label: "Bash", value: 0.38, display: "$0.38" },
    { key: "read", label: t("File reads", "读取文件"), value: 0.24, display: "$0.24" },
    {
      key: "sub",
      label: t("Sub-agent “Researcher”", "子 Agent「Researcher」"),
      value: 0.31,
      display: "$0.31",
    },
  ]
  return (
    <Pane className="flex flex-col gap-2 p-3 text-sm">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">{t("This session", "本会话")}</span>
        <span className="text-muted-foreground tabular-nums">$1.64 / $2.00</span>
      </div>
      {split ? (
        <UsageBar items={items} max={limit} label={t("Cost by tool", "按工具的费用")}>
          <UsageBarTrack />
          <UsageBarLegend />
        </UsageBar>
      ) : null}
    </Pane>
  )
}

function WarningDialog() {
  const t = useT()
  return (
    <div className="relative flex min-h-48 w-full flex-col overflow-hidden rounded-lg">
      <div className="p-3">
        <Streaming value={1.64} />
      </div>
      <span className={scrim} />
      <div className={cn(dialogSurface, "absolute inset-x-4 top-6 flex flex-col gap-2 rounded-xl p-3 text-xs")}>
        <span className="text-sm font-medium">{t("You’ve used 82% of your limit", "你已用掉上限的 82%")}</span>
        <span className="flex justify-end">
          <Button size="xs" tabIndex={-1}>
            {t("OK", "确定")}
          </Button>
        </span>
      </div>
    </div>
  )
}

export function CostHero() {
  const t = useT()
  type Id = "running" | "near" | "limit" | "tools"
  return (
    <StateStage<Id>
      label={t("State", "状态")}
      states={[
        { id: "running", label: t("Running", "运行中") },
        { id: "near", label: t("Near limit", "接近上限") },
        { id: "limit", label: t("At limit", "到达上限") },
        { id: "tools", label: t("By tool", "按工具") },
      ]}
      render={{
        running: <Streaming value={0.42} />,
        near: <Streaming value={1.64} />,
        limit: <AtLimit />,
        tools: <ByTool />,
      }}
      caption={{
        running: t("The cost stays beside the composer, quiet until 80%.", "费用一直显示在输入框旁，到 80% 前都不提醒。"),
        near: t("Past 80%, the cost itself turns into the warning.", "超过 80% 时，费用本身变成提醒。"),
        limit: t(
          "At the limit the run pauses after the current step and asks.",
          "到了上限，运行在这一步结束后暂停并询问。",
        ),
        tools: t(
          "What each tool and sub-agent cost, so the person knows what to cut.",
          "每个工具和子 Agent 各花了多少，用户就知道该省哪里。",
        ),
      }}
    />
  )
}

export const costArt = {
  "cost-limit-paused": () => <AtLimit />,
  "cost-limit-killed": () => <KilledMidEdit />,
  "cost-near-meter": () => <Streaming value={1.64} />,
  "cost-near-dialog": () => <WarningDialog />,
  "cost-by-tool": () => <ByTool />,
  // What a bare total leads to: the person guesses, and cuts the cheaper of the two tools.
  "cost-total-only": function CostTotalOnly() {
    const t = useT()
    return (
      <div className="flex w-full flex-col gap-3">
        <ByTool split={false} />
        <UserSays>{t("Read fewer files to save money.", "少读点文件，省点钱。")}</UserSays>
      </div>
    )
  },
}

export function CostThumb() {
  return (
    <div className="flex w-44 flex-col gap-2">
      <span className="bg-card ring-foreground/10 flex flex-col gap-1.5 rounded-lg p-2.5 ring-1">
        <Line className="w-1/3" />
        <span className="flex h-2 overflow-hidden rounded-full">
          <span className="bg-chart-1 w-2/5" />
          <span className="bg-chart-2 w-1/5" />
          <span className="bg-chart-3 w-1/6" />
          <span className="bg-muted flex-1" />
        </span>
      </span>
    </div>
  )
}
