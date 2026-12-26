import { ArrowDownIcon } from "lucide-react"
import {
  Button,
  cn,
  Diff,
  DiffContent,
  DiffHeader,
  DiffTitle,
  LogView,
  LogViewContent,
  LogViewHeader,
  LogViewTitle,
  Markdown,
  Spinner,
} from "@prismshadow/penguin-kit"

import { Line } from "../pattern-art"
import { tokenRefresh } from "../../blocks/demo-data"
import { AgentSays, C, Pane, StateStage, UserSays, useT } from "./common"
import { ToolRow } from "./rows"
import { ThumbCard } from "../pattern-thumb"

const ttl = tokenRefresh.ttlMinutes

/* Streaming: follow the end only while the reader is there; logs, code and diffs as they arrive. */

const partialEn =
  "The refresh runs after the token expires. Start it 30 seconds early:\n\n```ts\nfunction schedule(t: Token) {\n  const at = t.expiresAt - 30_000\n  return later(refre"
const partialZh =
  "刷新发生在令牌过期之后。改成提前 30 秒开始：\n\n```ts\nfunction schedule(t: Token) {\n  const at = t.expiresAt - 30_000\n  return later(refre"

/** The reply as it streams: prose, then a code block still being written. */
function StreamingReply({ raw = false }: { raw?: boolean }) {
  const t = useT()
  const text = t(partialEn, partialZh)
  return (
    <AgentSays>
      {raw ? (
        <p className={cn(prose, "font-sans whitespace-pre-wrap")}>{text}</p>
      ) : (
        <Markdown streaming className={prose}>
          {text}
        </Markdown>
      )}
    </AgentSays>
  )
}

/** The agent's prose is one size in every frame of the page: 14px on a 1.625 line. */
const prose = "text-sm leading-relaxed"

const code = "```ts\nfunction schedule(t: Token) {\n  const at = t.expiresAt - 30_000\n  return later(refre"

/**
 * One conversation in a window of a fixed height: the question, then a reply still streaming a
 * code block at its end. `at="end"` shows its newest lines (the top runs off the window);
 * `at="earlier"` shows the start, where the reader is, with the end below the window.
 */
function Window({ at, jump = true }: { at: "end" | "earlier"; jump?: boolean }) {
  const t = useT()
  return (
    <Pane className="h-72 overflow-hidden text-sm">
      {/* At the end the overflow runs off the top: it fades out over 6 units instead of being sliced. */}
      <div
        className={cn(
          "flex h-full flex-col gap-4 p-3",
          at === "end" ? "justify-end [mask-image:linear-gradient(to_bottom,transparent,black_--spacing(6))]" : "justify-start",
        )}
      >
        <UserSays>{t(`Why does the session drop after ${ttl} minutes?`, `为什么会话 ${ttl} 分钟后就断了？`)}</UserSays>
        <AgentSays>
          <p>
            {t(`The access token lives for ${ttl} minutes. `, `访问令牌的有效期是 ${ttl} 分钟。`)}
            <C>scheduleRefresh</C>
            {t(
              " starts the refresh at the expiry time, so the first request after it fails with 401.",
              " 在过期的那一刻才开始刷新，所以紧接着的第一个请求会返回 401。",
            )}
          </p>
          <p>
            {t(
              "The retry then signs the person out instead of waiting for the new token.",
              "随后的重试没有等新令牌，而是直接把用户登出了。",
            )}
          </p>
          <p>
            {t(
              "The fix has two parts. First, the refresh must not wait for the expiry time.",
              "修复分两步。第一步，刷新不能等到过期那一刻。",
            )}
          </p>
          <p>{t("Start it 30 seconds early:", "改成提前 30 秒开始：")}</p>
          <Markdown streaming className={prose}>
            {code}
          </Markdown>
        </AgentSays>
      </div>
      {at === "earlier" && jump ? (
        <Button
          size="sm"
          variant="outline"
          tabIndex={-1}
          className="bg-background absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full px-3"
        >
          <ArrowDownIcon data-icon="inline-start" />
          {t("Jump to latest", "跳到最新")}
        </Button>
      ) : null}
    </Pane>
  )
}

// The counts add up to tokenRefresh.tests (24) once sso.test.ts finishes; the long log below shares them.
const logLines = [
  `$ ${tokenRefresh.testCommand}`,
  " \u001b[32m✓\u001b[39m session.test.ts (3) 41ms",
  " \u001b[32m✓\u001b[39m token.test.ts (3) 58ms",
  " \u001b[32m✓\u001b[39m login.test.ts (2) 112ms",
  " \u001b[32m✓\u001b[39m logout.test.ts (1) 37ms",
  " \u001b[32m✓\u001b[39m refresh.test.ts (2) 1.2s",
  " \u001b[2m·\u001b[22m sso.test.ts running…",
]

/** The conversation around a running command, in a window of a fixed height. */
function LogWindow({ children, at = "end" }: { children: React.ReactNode; at?: "start" | "end" }) {
  const t = useT()
  return (
    // From the top the window grows with what is in it, so both frames of the pair start their
    // first line at one height.
    <Pane className={cn("flex flex-col gap-3 overflow-hidden p-3 text-sm", at === "end" ? "h-80 justify-end" : "min-h-80 justify-start")}>
      <AgentSays>
        <p>{t("Running them now.", "现在就跑。")}</p>
      </AgentSays>
      {children}
    </Pane>
  )
}

const longLog = [
  `$ ${tokenRefresh.testCommand}`,
  " ✓ session.test.ts (3) 41ms",
  " ✓ token.test.ts (3) 58ms",
  " ✓ login.test.ts (2) 112ms",
  " ✓ logout.test.ts (1) 37ms",
  " ✓ refresh.test.ts (2) 1.2s",
  " ✓ cookie.test.ts (2) 29ms",
  " ✓ csrf.test.ts (2) 33ms",
  " ✓ mfa.test.ts (2) 140ms",
  " ✓ oauth.test.ts (2) 210ms",
  " ✓ password.test.ts (1) 64ms",
  " ✓ roles.test.ts (1) 22ms",
  " · sso.test.ts running…",
]

function RunningLog() {
  const t = useT()
  return (
    <ToolRow
      state="input-available"
      verb={["Running", "正在运行"]}
      target={tokenRefresh.testCommand}
      ms={14_000}
      open
    >
        <LogView className="text-xs" lang="en">
          <LogViewHeader>
            <LogViewTitle>{t("Output", "输出")}</LogViewTitle>
          </LogViewHeader>
          <LogViewContent
            lines={logLines}
            wrap
            highlightLast
            className="h-40"
            aria-label={t("Test output", "测试输出")}
          />
        </LogView>
    </ToolRow>
  )
}

/** The same output poured into the reply: every line pushes the conversation up. */
function DumpedLog() {
  const t = useT()
  return (
    <LogWindow at="start">
      <span className="text-muted-foreground flex items-center gap-1.5">
        <Spinner className="size-3.5" />
        {t("Running", "正在运行")} <C>{tokenRefresh.testCommand}</C>
      </span>
      <pre className="font-mono text-[11px] leading-relaxed whitespace-pre-wrap" lang="en">
        {longLog.join("\n")}
      </pre>
    </LogWindow>
  )
}

const patch = `--- a/src/auth/refresh.ts
+++ b/src/auth/refresh.ts
@@ -12,7 +12,8 @@
 function schedule(t: Token) {
-  return later(refresh, t.expiresAt)
+  const at = t.expiresAt - 30_000
+  return later(refresh, at)
 }
`

function StreamingDiff() {
  const t = useT()
  return (
    <Diff patch={patch} language="ts" className="w-full text-xs">
      <DiffHeader>
        <DiffTitle>src/auth/refresh.ts</DiffTitle>
        <span className="text-muted-foreground ms-auto flex items-center gap-1.5 text-xs">
          <Spinner className="size-3.5" />
          {t("Writing", "正在写入")}
        </span>
      </DiffHeader>
      <DiffContent />
    </Diff>
  )
}

export function StreamingHero() {
  const t = useT()
  type Id = "end" | "reading" | "log" | "diff"
  return (
    <StateStage<Id>
      label={t("State", "状态")}
      states={[
        { id: "end", label: t("At the end", "在末尾") },
        { id: "reading", label: t("Scrolled up", "往上翻") },
        { id: "log", label: t("Log", "日志") },
        { id: "diff", label: t("Diff", "Diff") },
      ]}
      render={{
        end: <Window at="end" />,
        reading: <Window at="earlier" />,
        log: <RunningLog />,
        diff: <StreamingDiff />,
      }}
      caption={{
        end: t("New text stays in view while the reader is at the end.", "读者在末尾时，新内容一直在视野里。"),
        reading: t("The view stays put until the reader comes back.", "视图不动，直到读者自己回到末尾。"),
        log: t("Output scrolls in its own box, not in the conversation.", "输出在自己的框里滚动，不挤占对话。"),
        diff: t("The file shows as being written until the edit ends.", "编辑结束前，文件一直标为正在写入。"),
      }}
    />
  )
}

export const streamingArt = {
  "streaming-reading-jump": () => <Window at="earlier" />,
  "streaming-reading-yanked": () => <Window at="end" />,
  "streaming-code-block": () => (
    <Pane className="p-3 text-sm">
      <StreamingReply />
    </Pane>
  ),
  "streaming-code-raw": () => (
    <Pane className="p-3 text-sm">
      <StreamingReply raw />
    </Pane>
  ),
  "streaming-log-boxed": () => (
    <LogWindow at="start">
      <RunningLog />
    </LogWindow>
  ),
  "streaming-log-dumped": () => <DumpedLog />,
}

export function StreamingThumb() {
  // The caret at the end of the newest line, and the chip back to it: the two marks of the pattern.
  return (
    <ThumbCard className="gap-1.5">
      <Line className="w-full" />
      <Line className="w-4/5" />
      <Line className="w-full" />
      <span className="flex items-center gap-0.5">
        <Line className="w-2/5" />
        <span className="bg-foreground h-2.5 w-0.5 rounded-full" />
      </span>
      <span className="bg-background ring-foreground/10 absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[8px] shadow-sm ring-1">
        <ArrowDownIcon aria-hidden="true" className="size-2" />
        <span className="bg-muted-foreground/40 block h-1 w-8 rounded-full" />
      </span>
    </ThumbCard>
  )
}
