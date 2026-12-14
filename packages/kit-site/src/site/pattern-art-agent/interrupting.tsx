import { OctagonXIcon, WifiIcon } from "lucide-react"
import {
  Alert,
  AlertBanner,
  AlertDescription,
  AlertTitle,
  Bubble,
  BubbleContent,
  Button,
  Message,
  MessageContent,
  MessageFooter,
  Separator,
  ToolAction,
  Trace,
} from "@prismshadow/penguin-kit"

import { e2eRun, tokenRefresh } from "../../blocks/demo-data"
import { Line } from "../pattern-art"
import { AgentSays, C, Composer, Pane, StateStage, UserSays, useT } from "./common"
import { EditedRow, StatusRow, ToolRow } from "./rows"

/* Interrupting: stop, steer, cancel one call, come back after a drop, retry. Each its own control,
   each saying what was kept. */

/** demo-data's token-refresh run changes three files: refresh.ts, client.ts and refresh.test.ts. */
const [refresh, client, refreshTest] = tokenRefresh.files

function Edited({ file = refresh }: { file?: typeof refresh }) {
  return <EditedRow file={file} />
}

function Stopped() {
  const t = useT()
  return (
    <div className="flex flex-col gap-2">
      <StatusRow status="stopped">{t("Stopped. The edit made so far is kept.", "已停止，已做的编辑保留。")}</StatusRow>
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
    <div className="flex w-full flex-col gap-3 text-sm">
      <AgentSays>
        <p>{t("I’ll move the refresh earlier, then update the client.", "我先把刷新提前，再改客户端。")}</p>
      </AgentSays>
      <Trace>
        <Edited />
        <Stopped />
      </Trace>
    </div>
  )
}

function Editing() {
  return <ToolRow state="input-available" verb={["Editing", "正在编辑"]} target={client.path} />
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
    <div className="flex w-full flex-col gap-3 text-sm">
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
    <ToolRow
      state="input-available"
      verb={["Running", "正在运行"]}
      verbOnPhone={false}
      target={e2eRun.command}
      ms={252_000}
      action={
        <ToolAction>
          <Button size="xs" variant="outline" tabIndex={-1}>
            {t("Cancel", "取消")}
          </Button>
        </ToolAction>
      }
    />
  )
}

function CancelScene() {
  return (
    <div className="flex w-full flex-col gap-3 text-sm">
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
          <Edited file={client} />
          <Edited file={refreshTest} />
          <ToolRow
            verb={["Ran", "运行了"]}
            verbOnPhone={false}
            target={tokenRefresh.testCommand}
            note={t(`${tokenRefresh.tests} passed`, `${tokenRefresh.tests} 个通过`)}
            ms={3200}
          />
        </Trace>
      </div>
    </Pane>
  )
}

function RetryScene() {
  const t = useT()
  return (
    <div className="flex w-full flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <Edited file={client} />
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
    <div className="flex w-full flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <StatusRow status="stopped">{t("Stopped. The edit made so far is kept.", "已停止，已做的编辑保留。")}</StatusRow>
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
    <div className="flex w-full flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <StatusRow status="stopped">{t("Stopped", "已停止")}</StatusRow>
      </Trace>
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
    <div className="flex w-full flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <ToolRow state="output-cancelled" verb={["Cancelled", "已取消"]} target={e2eRun.command} ms={252_000} />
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
    <div className="flex w-full flex-col gap-3 text-sm">
      <Trace>
        <Edited />
        <ToolRow state="output-cancelled" verb={["Stopped", "已停止"]} target={e2eRun.command} ms={252_000} />
        <StatusRow status="stopped">
          {t("Stopped. Updating the client never started.", "已停止，更新客户端这一步没有开始。")}
        </StatusRow>
      </Trace>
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
