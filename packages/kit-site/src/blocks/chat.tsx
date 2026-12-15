import * as React from "react"
import { BotIcon, FileCodeIcon, FolderIcon, MonitorIcon, TerminalIcon } from "lucide-react"
// PenguinHarness's own sidebar draws Kubai icons through NavIcon, destinations in colour and controls in line, toggle included.
import { HourglassIcon, LoaderCircleIcon, PlusIcon, SearchIcon, SidebarIcon } from "kubai-icons-react/line"
import { NavIcon } from "../site/nav-icon"

import {
  Bubble,
  ChatHeader,
  ChatHeaderContent,
  ChatHeaderDescription,
  ChatHeaderTitle,
  BubbleContent,
  Button,
  CodeBlock,
  CodeBlockContent,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  Marker,
  MarkerContent,
  MarkerIcon,
  Message,
  Diff,
  DiffContent,
  DiffHeader,
  DiffStat,
  DiffTitle,
  Markdown,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  PromptInputTray,
  PromptInputTrayBar,
  Separator,
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  Spinner,
  StatusDot,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTarget,
  TraceTitle,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import { agents, machineName, machines, models as allModels, sessionAge, sessionDay, sessionList, sessionModels, sessions, type Lang, type Session as DemoSession } from "./demo-data"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "Chat screen with tool calls",
    zh: "带工具调用的对话界面",
  },
  category: "chat",
  featured: true,
  height: 760,
  replaces: "PenguinHarness session list and chat screen",
}

type Session = { title: string; meta: string; running?: boolean; waiting?: boolean; active?: boolean }

// The sessions in the sidebar, from the shared list (demo-data.ts), newest first: the chats the
// person started, so not the scheduled runs or the ones relayed from a messaging channel.
const chatSession = sessions.uploadTest
// The Agent that runs it: the one whose default model the chat runs on.
const sessionAgent = (Object.keys(agents) as (keyof typeof agents)[]).find((a) => agents[a].model === chatSession.model) ?? "coder"
const sidebarSessions = sessionList.filter((s) => !s.scheduled && !s.channel)
// Grouped by day as the session list groups them (sessionDay): Today, Yesterday, Earlier.
const onDay = (day: ReturnType<typeof sessionDay>) => sidebarSessions.filter((s) => sessionDay(s) === day)
function listed(list: DemoSession[], lang: Lang): Session[] {
  return list.map((s) => ({
    title: s.title[lang],
    meta: `${allModels[s.model].short} · ${sessionAge(s, lang)}`,
    running: s.status === "running",
    waiting: s.status === "waiting",
    active: s === chatSession,
  }))
}

const copy = {
  en: {
    newSession: "New chat",
    search: "Search chats",
    today: "Today",
    yesterday: "Yesterday",
    earlier: "Earlier",
    running: "Running",
    waiting: "Waiting for your approval",
    todayItems: listed(onDay("today"), "en"),
    yesterdayItems: listed(onDay("yesterday"), "en"),
    earlierItems: listed(onDay("earlier"), "en"),
    title: chatSession.title.en,
    where: `${chatSession.project} · ${machineName(machines[chatSession.machine], "en")}`,
    ask: "The upload e2e test fails about one run in five. Find out why and fix it.",
    read: "Read `e2e/upload.spec.ts`",
    ran: "Ran `pnpm test:e2e upload --repeat-each 10`",
    output: "8 passed, 2 failed\nTimed out waiting for getByText(\"report.pdf\")",
    rerun: "10 passed",
    answer:
      "The test waits a fixed 500 ms for the upload to finish, and on a slow run the upload takes longer. I replaced the `waitForTimeout` with an assertion on the status message, which retries until it appears.",
    followUp: "Ten runs in a row now pass. Want me to look for other fixed waits in the suite?",
    reply: "Yes, fix any you find.",
    searching: "Searching `e2e/` for `waitForTimeout`",
    placeholder: "Ask for a follow-up change...",
    model: "Model",
    agent: agents[sessionAgent].name,
    machine: machineName(machines[chatSession.machine], "en"),
    streamed:
      "I searched e2e/ and found two more fixed waits, in login.spec.ts and settings.spec.ts. Both now wait for the element they need instead of a set time, and the suite passes ten runs in a row.",
  },
  zh: {
    newSession: "新建对话",
    search: "搜索对话",
    today: "今天",
    yesterday: "昨天",
    earlier: "更早",
    running: "运行中",
    waiting: "等待审批",
    todayItems: listed(onDay("today"), "zh"),
    yesterdayItems: listed(onDay("yesterday"), "zh"),
    earlierItems: listed(onDay("earlier"), "zh"),
    title: chatSession.title.zh,
    where: `${chatSession.project} · ${machineName(machines[chatSession.machine], "zh")}`,
    ask: "上传的 e2e 测试大约 5 次失败 1 次。找出原因并修好它。",
    read: "读取了 `e2e/upload.spec.ts`",
    ran: "运行了 `pnpm test:e2e upload --repeat-each 10`",
    output: "8 passed, 2 failed\nTimed out waiting for getByText(\"report.pdf\")",
    rerun: "10 passed",
    answer:
      "测试固定等 500 毫秒让上传完成，运行慢的时候上传会更久。我把 `waitForTimeout` 换成了对状态消息的断言，它会一直重试直到消息出现。",
    followUp: "现在连续跑 10 次都通过了。要我再找找测试里其他固定等待吗？",
    reply: "好，找到的都修掉。",
    searching: "正在 `e2e/` 中搜索 `waitForTimeout`",
    placeholder: "让它接着改点什么…",
    model: "模型",
    agent: agents[sessionAgent].name,
    machine: machineName(machines[chatSession.machine], "zh"),
    streamed:
      "我在 e2e/ 里又找到两处固定等待，分别在 login.spec.ts 和 settings.spec.ts。现在它们都改为等待所需的元素出现，而不是等一段固定时间，整套测试连续十次都通过了。",
  },
}

const models = sessionModels.map((m) => ({ label: m.name, value: m.id }))

const before = `test("uploads a file", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "fixtures/report.pdf")
  await page.waitForTimeout(500)
  await expect(page.getByText("report.pdf")).toBeVisible()
})`

const after = `test("uploads a file", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "fixtures/report.pdf")
  await expect(page.getByRole("status")).toHaveText("Uploaded")
  await expect(page.getByText("report.pdf")).toBeVisible()
})`

/** A tool row's text with its commands and paths (between backticks in the copy) in the code face. */
function withCode(text: string) {
  return text.split("`").map((part, i) =>
    i % 2 ? (
      <code key={i} className="font-mono text-[0.92em]">
        {part}
      </code>
    ) : (
      part
    )
  )
}

/**
 * A tool row's verb and what it acted on: "Ran `cmd`" is the title "Ran" and a code TraceTarget, so
 * the row stays on one line and the command is what gives way (ruling DE). Other copy stays the title.
 */
function ToolTitle({ text }: { text: string }) {
  const m = /^([^`]*?)\s*`([^`]+)`$/.exec(text)
  if (!m) return <TraceTitle>{withCode(text)}</TraceTitle>
  return (
    <>
      <TraceTitle>{m[1]}</TraceTitle>
      <TraceTarget code>{m[2]}</TraceTarget>
    </>
  )
}

/** A command the agent ran, with its output folded under it. */
function RanCommand({ title, output }: { title: string; output: string }) {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon>
            <TerminalIcon />
          </TraceIcon>
          <ToolTitle text={title} />
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>{output}</CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}


function SessionList({ label, items, running, waiting }: { label: string; items: Session[]; running: string; waiting: string }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((s) => (
            <SidebarMenuItem key={s.title}>
              <SidebarMenuButton isActive={s.active} className="h-auto items-start py-2">
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="truncate">{s.title}</span>
                  <span className="text-muted-foreground truncate text-xs">{s.meta}</span>
                </div>
                {s.running ? <NavIcon icon={LoaderCircleIcon} data-slot="spinner" role="status" aria-hidden={false} aria-label={running} className="mt-0.5 animate-spin" /> : null}
                {s.waiting ? (
                  <>
                    <NavIcon icon={HourglassIcon} className="text-warning mt-0.5" />
                    <span className="sr-only">{waiting}</span>
                  </>
                ) : null}
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

/** A read-only place on the tray: where this chat runs, fixed once it started. */
const place = "flex h-7 min-w-0 shrink-0 items-center gap-1.5 px-2 [&_svg]:size-3.5 [&_svg]:shrink-0"

function Composer({ t, onSend }: { t: (typeof copy)["en"]; onSend: (text: string) => void }) {
  return (
    // The two-layer composer, as on the new-chat page: the tray holds where the chat runs (the
    // Agent, the project, the machine), the raised card on it what is said and how.
    <PromptInputTray>
      <PromptInputTrayBar className="@container/tray">
        <span className={place}>
          <BotIcon aria-hidden />
          <span className="min-w-0 truncate @max-[24rem]/tray:sr-only">{t.agent}</span>
        </span>
        <span aria-hidden className="text-muted-foreground/60 shrink-0 px-0.5 text-xs">
          /
        </span>
        <span className={`${place} shrink`}>
          <FolderIcon aria-hidden />
          <span className="min-w-0 truncate">{chatSession.project}</span>
        </span>
        <span aria-hidden className="min-w-2 flex-1" />
        <span className={place}>
          <MonitorIcon aria-hidden />
          <span className="min-w-0 truncate @max-[26rem]/tray:sr-only">{t.machine}</span>
          <StatusDot status="success" className="size-1.5" />
        </span>
      </PromptInputTrayBar>
      <PromptInput variant="raised" className="w-full" onSubmit={({ text }) => {
          if (text.trim()) onSend(text.trim())
        }}>
        <PromptInputBody>
          <PromptInputTextarea placeholder={t.placeholder} />
        </PromptInputBody>
        <PromptInputFooter>
          <PromptInputTools>
            <PromptInputActionMenu>
              <PromptInputActionMenuTrigger />
              <PromptInputActionMenuContent>
                <PromptInputActionAddAttachments />
              </PromptInputActionMenuContent>
            </PromptInputActionMenu>
            <PromptInputSelect items={models} defaultValue="opus">
              <PromptInputSelectTrigger aria-label={t.model}>
                <PromptInputSelectValue />
              </PromptInputSelectTrigger>
              <PromptInputSelectContent>
                {models.map((m) => (
                  <PromptInputSelectItem key={m.value} value={m.value}>
                    {m.label}
                  </PromptInputSelectItem>
                ))}
              </PromptInputSelectContent>
            </PromptInputSelect>
          </PromptInputTools>
          <PromptInputSubmit />
        </PromptInputFooter>
      </PromptInput>
    </PromptInputTray>
  )
}

type Turn = { id: number; role: "user" | "assistant"; text: string }

/**
 * What the person sends is appended and a scripted reply streams in under it: the new turn enters
 * on the spatial spring and the scroller keeps the end in view as the reply grows (DESIGN.md
 * §Motion).
 */
function useScriptedTurns(reply: string) {
  const [turns, setTurns] = React.useState<Turn[]>([])
  const next = React.useRef(0)
  const timers = React.useRef<number[]>([])
  React.useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), [])
  const send = (text: string) => {
    const userId = next.current++
    const replyId = next.current++
    setTurns((t) => [...t, { id: userId, role: "user", text }])
    const stream = (shown: number) => {
      setTurns((t) =>
        t.some((x) => x.id === replyId)
          ? t.map((x) => (x.id === replyId ? { ...x, text: reply.slice(0, shown) } : x))
          : [...t, { id: replyId, role: "assistant", text: reply.slice(0, shown) }]
      )
      if (shown < reply.length) timers.current.push(window.setTimeout(() => stream(shown + 4), 30))
    }
    timers.current.push(window.setTimeout(() => stream(4), 600))
  }
  return { turns, send }
}

export default function ChatBlock() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  const { turns, send } = useScriptedTurns(t.streamed)
  return (
    <SidebarProvider className="h-svh min-h-0">
      <Sidebar variant="inset">
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1">
            <img src="/penguin-logo.svg" alt="" className="size-5 rounded-[5px]" />
            <span lang="en" className="font-heading text-sm font-semibold">
              PenguinHarness
            </span>
          </div>
          <Button variant="outline" className="justify-start">
            <NavIcon icon={PlusIcon} />
            {t.newSession}
          </Button>
          <InputGroup>
            <InputGroupAddon>
              <NavIcon icon={SearchIcon} />
            </InputGroupAddon>
            <InputGroupInput placeholder={t.search} aria-label={t.search} />
          </InputGroup>
        </SidebarHeader>
        <SidebarContent>
          <SessionList label={t.today} items={t.todayItems} running={t.running} waiting={t.waiting} />
          <SessionList label={t.yesterday} items={t.yesterdayItems} running={t.running} waiting={t.waiting} />
          <SessionList label={t.earlier} items={t.earlierItems} running={t.running} waiting={t.waiting} />
        </SidebarContent>
      </Sidebar>
      <SidebarInset className="min-h-0">
        <ChatHeader>
          <SidebarTrigger className="-ms-1">
            <NavIcon icon={SidebarIcon} className="pk-rtl-flip" />
          </SidebarTrigger>
          <Separator orientation="vertical" className="data-vertical:h-4 data-vertical:self-center" />
          <ChatHeaderContent>
            <ChatHeaderTitle>{t.title}</ChatHeaderTitle>
            <ChatHeaderDescription>{t.where}</ChatHeaderDescription>
          </ChatHeaderContent>
        </ChatHeader>
        <MessageScrollerProvider>
          <MessageScroller className="min-h-0 flex-1">
            <MessageScrollerViewport className="[scrollbar-gutter:stable_both-edges]!">
              <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-6 px-4 py-6">
                <MessageScrollerItem>
                  <Message align="end">
                    <MessageContent>
                      <Bubble align="end" variant="muted">
                        <BubbleContent>{t.ask}</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
                <MessageScrollerItem>
                  <Message>
                    <MessageContent className="gap-4 text-sm">
                      <Trace>
                        <TraceLine>
                          <TraceIcon>
                            <FileCodeIcon />
                          </TraceIcon>
                          <ToolTitle text={t.read} />
                        </TraceLine>
                        <RanCommand title={t.ran} output={t.output} />
                      </Trace>
                      <Markdown size="sm">{t.answer}</Markdown>
                      <Diff before={before} after={after} language="ts">
                        <DiffHeader>
                          <DiffTitle>e2e/upload.spec.ts</DiffTitle>
                          <DiffStat />
                        </DiffHeader>
                        <DiffContent />
                      </Diff>
                      {/* The fix is checked the same way the failure was found. */}
                      <Trace>
                        <RanCommand title={t.ran} output={t.rerun} />
                      </Trace>
                      <Markdown size="sm">{t.followUp}</Markdown>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
                <MessageScrollerItem>
                  <Message align="end">
                    <MessageContent>
                      <Bubble align="end" variant="muted">
                        <BubbleContent>{t.reply}</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
                {turns.length === 0 ? (
                  <MessageScrollerItem>
                    <Marker role="status">
                      <MarkerIcon>
                        <Spinner />
                      </MarkerIcon>
                      <MarkerContent className="shimmer">{withCode(t.searching)}</MarkerContent>
                    </Marker>
                  </MessageScrollerItem>
                ) : null}
                {turns.map((turn) => (
                  <MessageScrollerItem key={turn.id} scrollAnchor={turn.role === "user"}>
                    {turn.role === "user" ? (
                      <Message align="end">
                        <MessageContent>
                          <Bubble align="end" variant="muted">
                            <BubbleContent>{turn.text}</BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                    ) : (
                      <Message>
                        <MessageContent className="text-sm">
                          <Markdown size="sm">{turn.text}</Markdown>
                        </MessageContent>
                      </Message>
                    )}
                  </MessageScrollerItem>
                ))}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
        {/* The composer keeps the transcript's gutters, so both share one centred column. */}
        <div className="-mt-1 shrink-0 overflow-hidden pt-1 scrollbar-thin [scrollbar-gutter:stable_both-edges]">
          <div className="mx-auto w-full max-w-3xl px-4 pb-4">
            <Composer t={t} onSend={send} />
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
