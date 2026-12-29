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
import { Arrives, Asked, Did } from "./parts"
import { at, type Script } from "./use-script"

const RUNS = 20
/** Which of the twenty runs fail before the repair: about one in five. */
const FAILS = new Set([3, 8, 13, 19])
const runs = (name: string) => Array.from({ length: RUNS }, (_, i) => [i === 0 ? name : `${name}-${i}`, 105] as const)

export const fixScript: Script = [
  ["ask", 900],
  ["read", 800],
  ...runs("first"),
  ["found", 1700],
  ["edit", 1500],
  ...runs("second"),
  ["request", 1500],
  ["reach", 700],
  ["press", 260],
  ["pushed", 900],
  ["done", 4200],
]
const S = Object.fromEntries(["read", "first", "found", "edit", "second", "request", "reach", "press", "pushed", "done"].map((n) => [n, at(fixScript, n)]))

const copy = {
  en: {
    ask: "The upload test fails about one run in five. Find out why and fix it.",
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
    ask: "上传测试大约跑五次就失败一次。找出原因，修好它。",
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

const before = `await input.setInputFiles("report.pdf")
await page.waitForTimeout(500)
await expect(row).toBeVisible()`
const after = `await input.setInputFiles("report.pdf")
await expect(status).toHaveText("Uploaded")
await expect(row).toBeVisible()`

/** One chat of the app: a test that fails now and then is found, repaired and pushed, once the person says yes. */
export function FixScene({ step, go, lang }: { step: number; go: (step: number) => void; lang: Lang }) {
  const t = copy[lang]
  const [denied, setDenied] = React.useState(false)
  const past = (name: string) => step >= S[name]
  const command = "pnpm test upload --repeat-each 20"
  return (
    <div className="grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-2 md:grid-rows-1">
      <div className="flex min-h-0 flex-col gap-3 p-4 max-md:order-2 md:p-6">
        <Asked>{t.ask}</Asked>
        <div className="flex flex-col gap-1.5">
          <Arrives here={past("read")}>
            <Did status={past("first") ? "success" : "running"} title={t.read} target="e2e/upload.spec.ts" />
          </Arrives>
          <Arrives here={past("first")}>
            <Did status={past("found") ? "error" : "running"} title={t.ran} target={command} />
          </Arrives>
        </div>
        <Arrives here={past("found")}>
          <p className="text-pretty">{t.why}</p>
        </Arrives>
        <div className="flex flex-col gap-1.5">
          <Arrives here={past("edit")}>
            <Did status={past("second") ? "success" : "running"} title={t.edited} target="e2e/upload.spec.ts" />
          </Arrives>
          <Arrives here={past("second")}>
            <Did status={past("request") ? "success" : "running"} title={t.ran} target={command} />
          </Arrives>
        </div>
        {/* The question and what follows it share one place: answering moves nothing. */}
        <div className="relative grid">
          <Arrives here={past("request") && !past("pushed")} className="[grid-area:1/1]">
            <Confirmation>
              <ConfirmationTitle>{t.may}</ConfirmationTitle>
              <ConfirmationRequest>
                <CodeBlock size="sm">
                  <CodeBlockContent wrap>git push origin fix/upload-test</CodeBlockContent>
                </CodeBlock>
              </ConfirmationRequest>
              <ConfirmationActions>
                <ConfirmationAction decision="deny" onClick={() => {
                    setDenied(true)
                    go(S.pushed)
                  }}>
                  {t.deny}
                </ConfirmationAction>
                <ConfirmationAction decision="allow" onClick={() => go(S.pushed)}>
                  {t.allow}
                </ConfirmationAction>
              </ConfirmationActions>
            </Confirmation>
            <MousePointer2Icon
              aria-hidden
              className={cn(
                "pointer-events-none absolute end-8 bottom-2 size-6 fill-foreground text-background transition-[translate,opacity,scale] duration-(--duration-spring-spatial-slow) ease-(--ease-spring-spatial-slow) motion-reduce:hidden",
                past("reach") ? "translate-0 opacity-100" : "translate-x-10 translate-y-24 opacity-0",
                past("press") && "scale-80 duration-(--duration-spring-effects-fast)"
              )}
            />
          </Arrives>
          <Arrives here={past("pushed")} className="[grid-area:1/1] flex flex-col gap-3">
            <Did status={denied ? "stopped" : "success"} title={denied ? t.kept : t.pushed} target="fix/upload-test" />
            <Arrives here={past("done")}>
              <p className="text-pretty">{denied ? t.keptText : t.done}</p>
            </Arrives>
          </Arrives>
        </div>
      </div>
      <TestBoard
        first={Math.min(RUNS, Math.max(0, step - S.first + 1))}
        second={Math.min(RUNS, Math.max(0, step - S.second + 1))}
        edited={past("edit")}
        lang={lang}
      />
    </div>
  )
}

/** The panel beside the chat: twenty runs, one field each, before and after the repair, and the repair itself. */
const TestBoard = React.memo(function TestBoard({ first, second, edited, lang }: { first: number; second: number; edited: boolean; lang: Lang }) {
  const t = copy[lang]
  const repaired = second > 0
  const done = repaired ? second : first
  const failed = repaired ? 0 : [...FAILS].filter((i) => i < done).length
  return (
    <div className="flex min-h-0 flex-col gap-4 border-b bg-surface p-4 max-md:order-1 md:gap-5 md:border-s md:border-b-0 md:p-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">{t.board}</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="min-w-[2ch] text-end text-4xl leading-none tabular-nums md:text-6xl">
              <AnimatedNumber value={done - failed} />
            </span>
            <span className="text-muted-foreground">
              / {RUNS} {t.passed}
            </span>
          </p>
        </div>
        <p className="shrink-0 text-sm">{repaired ? t.after : t.before}</p>
      </div>
      <ol className="grid grid-cols-10 gap-1 md:gap-1.5">
        {Array.from({ length: RUNS }, (_, i) => {
          const state = i >= done ? "open" : !repaired && FAILS.has(i) ? "failed" : "passed"
          return (
            // One run of the test: a mark of this chart, which no part of the kit draws.
            <li
              key={i}
              className={cn(
                "flex h-7 items-center justify-center rounded-md transition-colors duration-(--duration-spring-effects-default) md:h-10",
                state === "open" && "bg-foreground/5",
                state === "passed" && "bg-success/15 text-success-ink",
                state === "failed" && "bg-destructive text-background"
              )}
            >
              {state === "passed" ? <CheckIcon className="size-4" /> : state === "failed" ? <XIcon className="size-4" /> : null}
            </li>
          )
        })}
      </ol>
      <Arrives here={edited} className="mt-auto max-md:hidden">
        <Diff before={before} after={after} language="ts">
          <DiffHeader>
            <DiffTitle>e2e/upload.spec.ts</DiffTitle>
            <DiffStat />
          </DiffHeader>
          <DiffContent />
        </Diff>
      </Arrives>
    </div>
  )
})
