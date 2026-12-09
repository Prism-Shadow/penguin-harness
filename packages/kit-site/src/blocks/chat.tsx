import * as React from "react"
import { FileCodeIcon, PlusIcon, SearchIcon, TerminalIcon } from "lucide-react"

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
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
  useKitLocale,
} from "@prismshadow/penguin-kit"

import type { BlockMeta } from "../site/blocks"

export const meta: BlockMeta = {
  description: {
    en: "A session screen: the session list, a conversation with tool calls, and the composer",
    zh: "会话界面：会话列表、带工具调用的对话和输入框",
  },
  category: "chat",
  featured: true,
  height: 760,
  replaces: "PenguinHarness session list and chat screen",
}

type Session = { title: string; meta: string; running?: boolean; active?: boolean }

const copy = {
  en: {
    newSession: "New session",
    search: "Search sessions",
    today: "Today",
    earlier: "Earlier",
    running: "Running",
    todayItems: [
      { title: "Fix the flaky upload test", meta: "Opus · now", running: true, active: true },
      { title: "Migrate settings forms to Field", meta: "Sonnet · 12m" },
      { title: "Draft release notes for 0.3", meta: "Haiku · 1h" },
    ] as Session[],
    earlierItems: [
      { title: "Audit theme-pack importer", meta: "Opus · Mon" },
      { title: "Bump Base UI to 1.6", meta: "Sonnet · Sun" },
      { title: "Why is the dock blank on Linux?", meta: "Opus · Jun 2" },
    ] as Session[],
    title: "Fix the flaky upload test",
    where: "penguin-harness · This Mac",
    ask: "The upload e2e test fails about one run in five. Find out why and fix it.",
    read: "Read e2e/upload.spec.ts",
    ran: "Ran pnpm test:e2e upload --repeat-each 10",
    output: "8 passed, 2 failed\nTimeout: expected 1 upload, found 0",
    answer:
      "The test waits a fixed 500 ms for the upload to finish, and on a slow run the upload takes longer. I replaced the `waitForTimeout` with an assertion on the status message, which retries until it appears.",
    followUp: "Ten runs in a row now pass. Want me to look for other fixed waits in the suite?",
    reply: "Yes, fix any you find.",
    searching: "Searching e2e/ for waitForTimeout",
    placeholder: "Ask for a follow-up change...",
    model: "Model",
  },
  zh: {
    newSession: "新建会话",
    search: "搜索会话",
    today: "今天",
    earlier: "更早",
    running: "运行中",
    todayItems: [
      { title: "修复不稳定的上传测试", meta: "Opus · 刚刚", running: true, active: true },
      { title: "把设置表单迁移到 Field", meta: "Sonnet · 12 分钟前" },
      { title: "起草 0.3 的发布说明", meta: "Haiku · 1 小时前" },
    ] as Session[],
    earlierItems: [
      { title: "审查主题包导入器", meta: "Opus · 周一" },
      { title: "把 Base UI 升到 1.6", meta: "Sonnet · 周日" },
      { title: "为什么 Linux 上的停靠栏是空的？", meta: "Opus · 6月2日" },
    ] as Session[],
    title: "修复不稳定的上传测试",
    where: "penguin-harness · 这台 Mac",
    ask: "上传的 e2e 测试大约五次失败一次。找出原因并修好它。",
    read: "读取了 e2e/upload.spec.ts",
    ran: "运行了 pnpm test:e2e upload --repeat-each 10",
    output: "8 passed, 2 failed\nTimeout: expected 1 upload, found 0",
    answer:
      "测试固定等 500 毫秒让上传完成，运行慢的时候上传会更久。我把 `waitForTimeout` 换成了对状态消息的断言，它会一直重试直到消息出现。",
    followUp: "现在连续跑十次都通过了。要我再找找测试里其他固定等待吗？",
    reply: "好，找到的都修掉。",
    searching: "正在 e2e/ 中搜索 waitForTimeout",
    placeholder: "让它接着改点什么……",
    model: "模型",
  },
}

const models = [
  { label: "Claude Opus", value: "opus" },
  { label: "Claude Sonnet", value: "sonnet" },
  { label: "Claude Haiku", value: "haiku" },
]

const before = `test("uploads a file", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "fixtures/report.pdf")
  await page.waitForTimeout(500)
  expect(await upload.count()).toBe(1)
})`

const after = `test("uploads a file", async ({ page }) => {
  await page.setInputFiles("input[type=file]", "fixtures/report.pdf")
  await expect(page.getByRole("status")).toHaveText("Uploaded")
  expect(await upload.count()).toBe(1)
})`

function SessionList({ label, items, running }: { label: string; items: Session[]; running: string }) {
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
                {s.running ? <Spinner className="mt-0.5" aria-label={running} /> : null}
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function Composer({ t }: { t: (typeof copy)["en"] }) {
  return (
    <PromptInput className="mx-auto max-w-3xl" onSubmit={() => {}}>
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
  )
}

export default function ChatBlock() {
  const t = copy[useKitLocale() === "zh" ? "zh" : "en"]
  return (
    <SidebarProvider className="h-svh min-h-0">
      <Sidebar>
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1">
            <img src="/penguin-logo.svg" alt="" className="size-5 rounded-[5px]" />
            <span lang="en" className="font-heading text-sm font-semibold">
              PenguinHarness
            </span>
          </div>
          <Button variant="outline" className="justify-start">
            <PlusIcon />
            {t.newSession}
          </Button>
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder={t.search} aria-label={t.search} />
          </InputGroup>
        </SidebarHeader>
        <SidebarContent>
          <SessionList label={t.today} items={t.todayItems} running={t.running} />
          <SessionList label={t.earlier} items={t.earlierItems} running={t.running} />
        </SidebarContent>
      </Sidebar>
      <SidebarInset className="min-h-0">
        <ChatHeader>
          <SidebarTrigger className="-ms-1" />
          <Separator orientation="vertical" className="data-vertical:h-4 data-vertical:self-center" />
          <ChatHeaderContent>
            <ChatHeaderTitle>{t.title}</ChatHeaderTitle>
            <ChatHeaderDescription>{t.where}</ChatHeaderDescription>
          </ChatHeaderContent>
        </ChatHeader>
        <MessageScrollerProvider>
          <MessageScroller className="min-h-0 flex-1">
            <MessageScrollerViewport>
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
                          <TraceTitle>{t.read}</TraceTitle>
                        </TraceLine>
                        <TraceCollapsible>
                          <TraceCollapsibleTrigger>
                            <TraceLine>
                              <TraceIcon>
                                <TerminalIcon />
                              </TraceIcon>
                              <TraceTitle>{t.ran}</TraceTitle>
                            </TraceLine>
                          </TraceCollapsibleTrigger>
                          <TraceCollapsibleContent>
                            <CodeBlock size="sm">
                              <CodeBlockContent wrap>{t.output}</CodeBlockContent>
                            </CodeBlock>
                          </TraceCollapsibleContent>
                        </TraceCollapsible>
                      </Trace>
                      <Markdown size="sm">{t.answer}</Markdown>
                      <Diff before={before} after={after} language="ts">
                        <DiffHeader>
                          <DiffTitle>e2e/upload.spec.ts</DiffTitle>
                          <DiffStat />
                        </DiffHeader>
                        <DiffContent />
                      </Diff>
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
                <MessageScrollerItem>
                  <Marker role="status">
                    <MarkerIcon>
                      <Spinner />
                    </MarkerIcon>
                    <MarkerContent className="shimmer">{t.searching}</MarkerContent>
                  </Marker>
                </MessageScrollerItem>
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
        <div className="shrink-0 p-4 pt-0">
          <Composer t={t} />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
