import * as React from "react"
import { CheckIcon, MousePointer2Icon, XIcon } from "lucide-react"
import {
  AnimatedNumber,
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
  Diff,
  DiffContent,
  DiffHeader,
  DiffStat,
  DiffTitle,
  cn,
} from "@prismshadow/penguin-kit"

import type { Lang } from "../site/prefs"
import { Arrives, Asked, Did, Hanging } from "./parts"
import { at, type Script } from "./use-script"

const RUNS = 20
/** Which of the twenty runs fail before the repair: about one in five. */
const FAILS = new Set([3, 8, 13, 19])

/** It opens on the fault as it was found; the repair is what happens. */
export const fixScript: Script = [
  ["found", 2200],
  ["edit", 1600],
  ...Array.from({ length: RUNS }, (_, i) => [i === 0 ? "again" : `again-${i}`, 105] as const),
  ["request", 1600],
  ["reach", 700],
  ["press", 260],
  ["pushed", 900],
  ["done", 4600],
]
/** The parts of the chat, whatever the count of the runs is at. */
const PHASES = ["found", "edit", "again", "request", "reach", "press", "pushed", "done"] as const
type Phase = (typeof PHASES)[number]
const START = Object.fromEntries(PHASES.map((n) => [n, at(fixScript, n)])) as Record<Phase, number>

const copy = {
  en: {
    why0: "Why is last night’s build red?",
    log: "the build’s log",
    red: "411 of 412 tests pass. The upload test failed once and passed on the second run, so it is flaky.",
    ask: "Find out why and fix it.",
    read: "Read",
    ran: "Ran",
    edited: "Edited",
    pushed: "Pushed",
    why: "The test waits a fixed 500 ms. On a slow run the upload takes longer. It should wait for the status message instead.",
    may: "Push the fix to fix/upload-test?",
    deny: "Deny",
    allow: "Allow once",
    done: "Fixed. Twenty runs in a row pass, and pull request #412 is open for you to review.",
    kept: "Not pushed",
    keptText: "The fix stays on this machine. Look at it first, and push it when you like.",
    board: "Upload test, 20 runs",
    before: "Before the fix",
    after: "After the fix",
    passed: "passed",
  },
  zh: {
    why0: "昨晚的构建为什么红了？",
    log: "构建日志",
    red: "412 个测试通过了 411 个。上传测试失败了一次，重跑又过了，它不稳定。",
    ask: "找出原因，修好它。",
    read: "读取",
    ran: "运行",
    edited: "编辑",
    pushed: "推送",
    why: "测试固定等 500 毫秒，运行慢的时候上传还没完成。应该改成等状态消息出现。",
    may: "把修复推送到 fix/upload-test？",
    deny: "拒绝",
    allow: "允许一次",
    done: "修好了。连跑 20 次全部通过，拉取请求 #412 已经开好，等你来看。",
    kept: "没有推送",
    keptText: "修复留在这台机器上。你可以先看一遍，想推送的时候再推。",
    board: "上传测试，跑 20 次",
    before: "修复前",
    after: "修复后",
    passed: "次通过",
  },
} satisfies Record<Lang, Record<string, string>>

const before = `test("uploads a report", async ({ page }) => {
  await page.goto("/files")
  const input = page.getByLabel("Add files")
  const row = page.getByText("report.pdf")
  const status = page.getByRole("status")
  await input.setInputFiles("report.pdf")
  await page.waitForTimeout(500)
  await expect(row).toBeVisible()
})`
const after = before.replace("page.waitForTimeout(500)", 'expect(status).toHaveText("Uploaded")')
/** The file as it is, in the diff's own lines: nothing moves when the change comes. */
const unchanged = `@@ -1,9 +1,9 @@\n${before.replace(/^/gm, " ")}`

/** One chat of the app: a test that fails now and then is repaired and pushed, once the person says yes. */
export function FixScene({ step, go, lang }: { step: number; go: (step: number) => void; lang: Lang }) {
  const phase = PHASES.findLast((p) => step >= START[p])!
  return (
    <div className="grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)] @[40rem]/stage:grid-cols-2 @[40rem]/stage:grid-rows-1">
      <FixChat phase={phase} go={go} lang={lang} />
      <div className="flex min-h-0 flex-col gap-4 border-b bg-surface p-4 @max-[40rem]/stage:order-1 @[40rem]/stage:gap-5 @[40rem]/stage:border-s @[40rem]/stage:border-b-0 @[40rem]/stage:p-6">
        <TestBoard again={Math.min(RUNS, Math.max(0, step - START.again + 1))} lang={lang} />
        <TestFile edited={step >= START.edit} />
      </div>
    </div>
  )
}

const FixChat = React.memo(function FixChat({ phase, go, lang }: { phase: Phase; go: (step: number) => void; lang: Lang }) {
  const t = copy[lang]
  const [denied, setDenied] = React.useState(false)
  const past = (name: Phase) => START[phase] >= START[name]
  if (denied && !past("pushed")) setDenied(false)
  const command = "pnpm test upload --repeat-each 20"
  // The last child that is on screen: the question and its answer share the last place.
  const upto = past("request") ? 8 : past("again") ? 7 : past("edit") ? 6 : 5
  return (
    <Hanging upto={upto} className="@max-[40rem]/stage:order-2">
      <Asked>{t.why0}</Asked>
      <Did status="success" title={t.read} target={t.log} code={false} />
      <p className="text-pretty">{t.red}</p>
      <Asked>{t.ask}</Asked>
      <div className="flex flex-col gap-1.5">
        <Did status="success" title={t.read} target="e2e/upload.spec.ts" />
        <Did status="error" title={t.ran} target={command} />
      </div>
      <p className="text-pretty">{t.why}</p>
      <Arrives here={past("edit")}>
        <Did status={past("again") ? "success" : "running"} title={t.edited} target="e2e/upload.spec.ts" />
      </Arrives>
      <Arrives here={past("again")} className="-mt-1.5">
        <Did status={past("request") ? "success" : "running"} title={t.ran} target={command} />
      </Arrives>
      {/* The question and what follows it share one place: answering moves nothing. */}
      <div className="relative grid">
        <Arrives acts here={past("request") && !past("pushed")} className="[grid-area:1/1]">
          <Confirmation>
            <ConfirmationTitle>{t.may}</ConfirmationTitle>
            <ConfirmationRequest>
              <CodeBlock size="sm">
                <CodeBlockContent wrap>git push origin fix/upload-test</CodeBlockContent>
              </CodeBlock>
            </ConfirmationRequest>
            <ConfirmationActions>
              <ConfirmationAction
                decision="deny"
                onClick={() => {
                  setDenied(true)
                  go(START.pushed)
                }}
              >
                {t.deny}
              </ConfirmationAction>
              <ConfirmationAction decision="allow" onClick={() => go(START.pushed)}>
                {t.allow}
              </ConfirmationAction>
            </ConfirmationActions>
          </Confirmation>
          <MousePointer2Icon
            aria-hidden
            className={cn(
              "pointer-events-none absolute end-8 bottom-2 size-6 fill-foreground text-background transition-[translate,opacity,scale] duration-(--duration-spring-spatial-slow) ease-(--ease-spring-spatial-slow) motion-reduce:hidden",
              past("reach") ? "translate-0 opacity-100" : "translate-x-10 translate-y-16 opacity-0",
              past("press") && "scale-80 duration-(--duration-spring-effects-fast)"
            )}
          />
        </Arrives>
        <Arrives here={past("pushed")} className="flex flex-col gap-3 [grid-area:1/1]">
          <Did status={denied ? "stopped" : "success"} title={denied ? t.kept : t.pushed} target="fix/upload-test" />
          <Arrives here={past("done")}>
            <p className="text-pretty">{denied ? t.keptText : t.done}</p>
          </Arrives>
        </Arrives>
      </div>
    </Hanging>
  )
})

/** Twenty runs, one field each: as they were, and each anew once the test is repaired. */
const TestBoard = React.memo(function TestBoard({ again, lang }: { again: number; lang: Lang }) {
  const t = copy[lang]
  return (
    <>
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">{t.board}</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="min-w-[2ch] text-4xl leading-none tabular-nums @[40rem]/stage:text-6xl">
              <AnimatedNumber value={again || RUNS - FAILS.size} />
            </span>
            <span className="text-muted-foreground">
              / {RUNS} {t.passed}
            </span>
          </p>
        </div>
        <p className="shrink-0 text-sm">{again ? t.after : t.before}</p>
      </div>
      <ol className="grid grid-cols-10 gap-1 @[40rem]/stage:gap-1.5">
        {Array.from({ length: RUNS }, (_, i) => (
          <Run key={i} failed={i >= again && FAILS.has(i)} old={again > 0 && i >= again} />
        ))}
      </ol>
    </>
  )
})

const Run = React.memo(function Run({ failed, old }: { failed: boolean; old: boolean }) {
  return (
    // One run of the test: a mark of this chart, which no part of the kit draws.
    <li
      className={cn(
        "flex h-7 items-center justify-center rounded-md transition-[background-color,color,opacity] duration-(--duration-spring-effects-default) @[40rem]/stage:h-10",
        failed ? "bg-destructive text-background" : "bg-success/15 text-success-ink",
        old && "opacity-40"
      )}
    >
      {failed ? <XIcon className="size-4" /> : <CheckIcon className="size-4" />}
    </li>
  )
})

/** The test's file, there from the start; the repair is one line of it. */
const TestFile = React.memo(function TestFile({ edited }: { edited: boolean }) {
  return (
    <div inert className="mt-auto grid grid-cols-[minmax(0,1fr)] @max-[40rem]/stage:hidden">
      <Arrives here={!edited} className="[grid-area:1/1]">
        <FileDiff patch={unchanged} />
      </Arrives>
      <Arrives here={edited} className="[grid-area:1/1]">
        <FileDiff before={before} after={after} />
      </Arrives>
    </div>
  )
})

function FileDiff({ patch, ...texts }: { patch?: string; before?: string; after?: string }) {
  return (
    <Diff patch={patch} {...texts} context={Infinity} language="ts">
      <DiffHeader>
        <DiffTitle>e2e/upload.spec.ts</DiffTitle>
        {patch ? null : <DiffStat />}
      </DiffHeader>
      <DiffContent />
    </Diff>
  )
}
