import { OctagonXIcon, WifiIcon } from "lucide-react"
import {
  Alert,
  AlertBanner,
  AlertDescription,
  AlertTitle,
  Bubble,
  BubbleContent,
  Button,
  ElapsedTime,
  Message,
  MessageContent,
  MessageFooter,
  Separator,
  Status,
  Tool,
  ToolAction,
  ToolDescription,
  ToolHeader,
  ToolTitle,
  Trace,
} from "@prismshadow/penguin-kit"

import { e2eRun, tokenRefresh } from "../../blocks/demo-data"
import { Line } from "../pattern-art"
import { AgentSays, C, Composer, Pane, StateStage, UserSays, useT } from "./common"

/* Interrupting: stop, steer, cancel one call, come back after a drop, retry. Each its own control,
   each saying what was kept. */

/** demo-data's token-refresh run changes three files: refresh.ts, client.ts and refresh.test.ts. */
const [refresh, client, refreshTest] = tokenRefresh.files
const lines = (f: { added: number; removed: number }) => (f.removed ? `+${f.added} −${f.removed}` : `+${f.added}`)

function Edited({ path = refresh.path, note = lines(refresh) }: { path?: string; note?: string }) {
  const t = useT()
  return (
    <Tool state="output-available">
      <ToolHeader>
        <ToolTitle>
          {t("Edited", "编辑了")} <C>{path}</C>
        </ToolTitle>
        <ToolDescription>{note}</ToolDescription>
      </ToolHeader>
    </Tool>
  )
}

function Stopped() {
  const t = useT()
  return (
    <div className="flex flex-col gap-2">
      <Status status="stopped" className="text-sm break-keep">
        {t("Stopped. The edit made so far is kept.", "已停止，已做的编辑保留。")}
      </Status>
      <div className="flex flex-wrap gap-2 pl-6">
        <Button size="sm" variant="outline" tabIndex={-1} className="rounded-full px-3">
          {t("Continue", "继续")}
        </Button>
        <Button size="sm" variant="outline" tabIndex={-1} className="rounded-full px-3">
          {t("Undo the edit", "撤销这处编辑")}
        </Button>
      </div>
    </div>
  )
}

function StopScene() {
  const t = useT()
  return (
    <div className="flex flex-col gap-3 text-sm">
      <AgentSays>
        <p>{t("I’ll move the refresh earlier, then update the client.", "我先把刷新提前，再改客户端。")}</p>
      </AgentSays>
      <Trace>
        <Edited />
      </Trace>
      <Stopped />
    </div>
  )
}

function Editing() {
  const t = useT()
  return (
    <Tool state="input-available">
      <ToolHeader>
        <ToolTitle>
          {t("Editing", "正在编辑")} <C>src/api/client.ts</C>
        </ToolTitle>
      </ToolHeader>
    </Tool>
  )
}

function Queued({ marked = true }: { marked?: boolean }) {
  const t = useT()
  return (
    <Message align="end">
      <MessageContent>
        <Bubble variant="muted" align="end" className={marked ? "text-muted-foreground" : undefined}>
          <BubbleContent>
            {t("Keep the old ", "旧的 ")}
            <C>/token</C>
            {t(" endpoint too.", " 接口也保留。")}
          </BubbleContent>
        </Bubble>
        {marked ? (
          <MessageFooter className="flex items-center gap-2">
            <span className="break-keep">{t("Sends after this step", "这一步结束后发送")}</span>
            <Button size="xs" variant="ghost" tabIndex={-1} className="rounded-full px-3">
              {t("Send now", "立即发送")}
            </Button>
          </MessageFooter>
        ) : null}
      </MessageContent>
    </Message>
  )
}

function SteerScene({ marked = true }: { marked?: boolean }) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <Editing />
      </Trace>
      <Queued marked={marked} />
    </div>
  )
}

function SlowCall() {
  const t = useT()
  return (
    <Tool state="input-available">
      <ToolHeader>
        <ToolTitle>
          <span className="max-sm:sr-only">{t("Running", "正在运行")} </span>
          <C>{e2eRun.command}</C>
        </ToolTitle>
        <ToolDescription>
          <ElapsedTime offset={252_000} running={false} />
        </ToolDescription>
        <ToolAction>
          <Button size="xs" variant="outline" tabIndex={-1}>
            {t("Cancel", "取消")}
          </Button>
        </ToolAction>
      </ToolHeader>
    </Tool>
  )
}

function CancelScene() {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <SlowCall />
      </Trace>
      <Composer status="streaming" />
    </div>
  )
}

function ReconnectScene() {
  const t = useT()
  return (
    <Pane className="text-sm">
      <AlertBanner variant="info">
        <WifiIcon />
        <AlertDescription className="break-keep">{t("Reconnected.", "已重新连接。")}</AlertDescription>
      </AlertBanner>
      <div className="flex flex-col gap-3 p-3">
        <Trace>
          <Edited />
        </Trace>
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          <Separator className="flex-1" />
          <span className="shrink-0">{t("While you were away · 3 steps", "你离开期间 · 3 步")}</span>
          <Separator className="flex-1" />
        </div>
        <Trace>
          <Edited path={client.path} note={lines(client)} />
          <Edited path={refreshTest.path} note={lines(refreshTest)} />
          <Tool state="output-available">
            <ToolHeader>
              <ToolTitle>
                {t("Ran", "运行了")} <C>{tokenRefresh.testCommand}</C>
              </ToolTitle>
              <ToolDescription>{t(`${tokenRefresh.tests} passed`, `${tokenRefresh.tests} 个通过`)}</ToolDescription>
            </ToolHeader>
          </Tool>
        </Trace>
      </div>
    </Pane>
  )
}

function RetryScene() {
  const t = useT()
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <Edited path={client.path} note={lines(client)} />
      </Trace>
      <Alert variant="destructive">
        <OctagonXIcon />
        <AlertTitle>{t("The model is overloaded", "模型当前过载")}</AlertTitle>
        <AlertDescription className="break-keep text-pretty">
          {t("Retried 3 times. The 2 edits so far are kept.", "已自动重试 3 次，之前的 2 处编辑都保留。")}
        </AlertDescription>
      </Alert>
      <div className="flex justify-end">
        <Button size="sm" tabIndex={-1} className="rounded-full px-3">
          {t("Retry", "重试")}
        </Button>
      </div>
    </div>
  )
}

/** After Continue: the stop said what stayed, and the run picks up after the kept edit. */
function ContinuedScene() {
  const t = useT()
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Trace>
        <Edited />
      </Trace>
      <Status status="stopped" className="text-sm break-keep">
        {t("Stopped. The edit made so far is kept.", "已停止，已做的编辑保留。")}
      </Status>
      <Trace>
        <Editing />
      </Trace>
    </div>
  )
}

/** A bare stop: nothing said the edit stayed, so the person asked for it again and it was made
 *  twice. */
function RedoneScene() {
  const t = useT()
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Trace>
        <Edited />
      </Trace>
      <Status status="stopped" className="text-sm">
        {t("Stopped", "已停止")}
      </Status>
      <UserSays>{t("Move the refresh earlier again.", "再把刷新提前一次。")}</UserSays>
      <Trace>
        <Edited />
      </Trace>
    </div>
  )
}

/** After Cancel on the slow call: that call is cancelled, the run goes on to the next step. */
function CancelledScene() {
  const t = useT()
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <Tool state="output-cancelled">
          <ToolHeader>
            <ToolTitle>
              {t("Cancelled", "已取消")} <C>{e2eRun.command}</C>
            </ToolTitle>
          </ToolHeader>
        </Tool>
        <Editing />
      </Trace>
      <Composer status="streaming" />
    </div>
  )
}

/** No Cancel on a call: to end the slow one the person pressed Stop, and the whole run ended. */
function StoppedAllScene() {
  const t = useT()
  return (
    <div className="flex flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <Tool state="output-cancelled">
          <ToolHeader>
            <ToolTitle>
              {t("Stopped", "已停止")} <C>{e2eRun.command}</C>
            </ToolTitle>
          </ToolHeader>
        </Tool>
      </Trace>
      <Status status="stopped" className="text-sm">
        {t("Stopped. Updating the client never started.", "已停止，更新客户端这一步没有开始。")}
      </Status>
      <Composer />
    </div>
  )
}

export function InterruptingHero() {
  const t = useT()
  type Id = "stop" | "steer" | "cancel" | "reconnect" | "retry"
  return (
    <StateStage<Id>
      label={t("Way of stepping in", "介入方式")}
      states={[
        { id: "stop", label: t("Stop", "停止") },
        { id: "steer", label: t("Steer", "引导") },
        { id: "cancel", label: t("Cancel", "取消调用") },
        { id: "reconnect", label: t("Reconnect", "重新连接") },
        { id: "retry", label: t("Retry", "重试") },
      ]}
      render={{
        stop: <StopScene />,
        steer: <SteerScene />,
        cancel: <CancelScene />,
        reconnect: <ReconnectScene />,
        retry: <RetryScene />,
      }}
      caption={{
        stop: t("Esc stops the run; what was done stays.", "按 Esc 停止运行，已经做完的保留。"),
        steer: t("A message sent mid-run waits for the next step.", "运行中发的消息，等到下一步再交给 Agent。"),
        cancel: t(
          "Cancel ends one call; the stop button ends the run.",
          "「取消」只结束一次调用，停止按钮结束整次运行。",
        ),
        reconnect: t(
          "What ran while the person was away is marked, never run again.",
          "用户离开期间运行过的会被标出，不会再运行一遍。",
        ),
        retry: t("Retry repeats the failed step, not the whole turn.", "重试只重做失败的那一步，而不是整轮。"),
      }}
    />
  )
}

export const interruptingArt = {
  "interrupt-stop-said": () => <ContinuedScene />,
  "interrupt-stop-bare": () => <RedoneScene />,
  "interrupt-steer-queued": () => <SteerScene />,
  "interrupt-steer-sent": () => <SteerScene marked={false} />,
  "interrupt-cancel-call": () => <CancelledScene />,
  "interrupt-cancel-none": () => <StoppedAllScene />,
}

export function InterruptingThumb() {
  return (
    <div className="bg-card ring-foreground/10 flex w-44 flex-col gap-2 rounded-lg p-2.5 ring-1">
      <Line className="w-3/4" />
      <Line className="w-1/2" />
      <span className="flex h-7 items-end justify-end rounded-md border p-1">
        <span className="bg-primary flex size-4 items-center justify-center rounded-full">
          <span className="bg-primary-foreground size-1.5 rounded-[1px]" />
        </span>
      </span>
    </div>
  )
}
